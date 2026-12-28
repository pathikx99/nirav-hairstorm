"""
Formulation Service — Version 1.0.

Orchestrates formulation evaluation workflows for both PREFERRED_MANUFACTURER
and CROSS_BRAND_COMPARISON modes. Loads versioned catalogues, executes the
FormulationEngine, and formats standardized responses.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Any

from fastapi import HTTPException

from backend.app.catalogue.store import CatalogueVersionRecord, JsonCatalogueStore
from backend.app.config import ENABLE_TIER2_FALLBACK
from backend.app.formulation.engine import FormulationEngine
from backend.app.formulation.enums import (
    FormulationResultStatusEnum,
    ProcessModeEnum,
    SafetyStatusEnum,
    ServiceClassificationEnum,
)
from backend.app.formulation.schemas import (
    BrandFallbackRecommendation,
    CrossBrandPlanSummary,
    FormulationEvaluateRequest,
    FormulationResultResponse,
    HairAssessmentInput,
    MultiBowlBrandPair,
    TargetColourInput,
)
from backend.app.manufacturers.enums import ManufacturerStatusEnum
from backend.app.universal_colour.enums import HairRegionEnum


class FormulationService:

    @staticmethod
    def _excluded_codes_for_brand(
        excluded_by_brand: dict[str, set[str]],
        flat_excluded: set[str],
        manufacturer_id: Any,
        *,
        include_flat: bool = False,
    ) -> set[str]:
        merged = set(excluded_by_brand.get(str(manufacturer_id), set()))
        if include_flat and flat_excluded:
            merged.update(flat_excluded)
        return merged

    @classmethod
    async def evaluate_formulation(
        cls,
        request: FormulationEvaluateRequest,
        db: JsonCatalogueStore,
    ) -> FormulationResultResponse:
        """
        Evaluates a formulation request.
        """
        assessment = request.assessment
        target = request.target_colour

        if assessment is None or target is None:
            raise HTTPException(
                status_code=400,
                detail="Inline assessment and target_colour objects are currently required.",
            )

        # -------------------------------------------------------------------
        # Mode 1: Preferred Manufacturer
        # -------------------------------------------------------------------
        if request.mode == ProcessModeEnum.PREFERRED_MANUFACTURER:
            mfg_id = request.manufacturer_id
            mfg: Any = None
            if mfg_id is not None:
                mfg = db.get_manufacturer(mfg_id)
                if mfg is None:
                    raise HTTPException(
                        status_code=404,
                        detail=f"Manufacturer '{mfg_id}' not found.",
                    )
            else:
                mfg = next(
                    (
                        m
                        for m in db.manufacturers.values()
                        if m.status == ManufacturerStatusEnum.ACTIVE.value
                    ),
                    None,
                )

            if mfg is None:
                raise HTTPException(
                    status_code=404,
                    detail="No active manufacturer catalogue found in system.",
                )

            excluded_codes = {
                c.strip().upper()
                for c in (request.excluded_shade_codes or [])
                if c and c.strip()
            }
            excluded_by_brand: dict[str, set[str]] = {
                k.strip(): {c.strip().upper() for c in v if c and c.strip()}
                for k, v in (request.excluded_shade_codes_by_brand or {}).items()
            }
            primary_excluded = cls._excluded_codes_for_brand(
                excluded_by_brand,
                excluded_codes,
                mfg.id,
                include_flat=True,
            )
            primary_shades_out: list[Any] = []
            primary = await cls._evaluate_single_manufacturer(
                assessment=assessment,
                target=target,
                manufacturer=mfg,
                market=request.market,
                technique=request.technique.value if request.technique else None,
                db=db,
                excluded_shade_codes=primary_excluded,
                out_shades=primary_shades_out,
                optimize_multi_tube=request.optimize_multi_tube,
            )

            # Option B: Separate-bowl cross-brand multi-stage workflow (Principle 4)
            # Each bowl uses strictly one manufacturer's products + matched developer.
            if (
                request.stage_manufacturer_ids
                and primary.status != FormulationResultStatusEnum.BLOCKED
                and primary.stages
            ):
                primary = await cls._apply_separate_bowl_brand_overrides(
                    primary=primary,
                    primary_shades=primary_shades_out,
                    stage_manufacturer_ids=request.stage_manufacturer_ids,
                    assessment=assessment,
                    target=target,
                    market=request.market,
                    technique=request.technique.value if request.technique else None,
                    db=db,
                    excluded_by_brand=excluded_by_brand,
                    flat_excluded=excluded_codes,
                )
                if primary.status == FormulationResultStatusEnum.BLOCKED:
                    return primary

            # Tier 2: When Brand 1 lacks the exact shade OR has high ΔE₀₀ (> 4.0)
            # OR had stock exclusions (and is NOT safety-blocked or missing catalogue),
            # evaluate other active brands for a safe WHOLE-BOWL Brand 2 alternative.
            primary_de = (
                float(primary.predicted_result.predicted_delta_e00)
                if (primary.predicted_result and primary.predicted_result.predicted_delta_e00 is not None)
                else 999.0
            )
            missing_catalogue = "CatalogueVersion" in (primary.missing_information or [])
            should_check_tier2 = (
                ENABLE_TIER2_FALLBACK
                and primary.status != FormulationResultStatusEnum.BLOCKED
                and not missing_catalogue
                and (
                    (not primary.is_cross_brand_multi_bowl and primary.fallback_recommendation is not None)
                    or primary_de > 4.0
                    or bool(primary_excluded)
                    or request.optimize_multi_tube
                    or not primary.stages
                )
            )
            if should_check_tier2:
                return await cls._attach_tier2_brand_alternatives(
                    primary=primary,
                    assessment=assessment,
                    target=target,
                    market=request.market,
                    technique=request.technique.value if request.technique else None,
                    db=db,
                    excluded_shade_codes=primary_excluded,
                    excluded_by_brand=excluded_by_brand,
                    optimize_multi_tube=request.optimize_multi_tube,
                )
            return primary

        # -------------------------------------------------------------------
        # Mode 2: Cross-Brand Comparison
        # -------------------------------------------------------------------
        elif request.mode == ProcessModeEnum.CROSS_BRAND_COMPARISON:
            unique_mfg_ids = list(dict.fromkeys(request.manufacturer_ids))
            manufacturers: list[Any] = [
                m
                for m in db.manufacturers.values()
                if m.status == ManufacturerStatusEnum.ACTIVE.value
                and (not unique_mfg_ids or m.id in unique_mfg_ids)
            ]

            if not manufacturers:
                raise HTTPException(
                    status_code=404,
                    detail="No active manufacturers found matching comparison request.",
                )

            # Evaluate each manufacturer (respecting per-brand and flat exclusions)
            cb_flat_excluded = {
                c.strip().upper()
                for c in (request.excluded_shade_codes or [])
                if c and c.strip()
            }
            cb_excluded_by_brand: dict[str, set[str]] = {
                k.strip(): {c.strip().upper() for c in v if c and c.strip()}
                for k, v in (request.excluded_shade_codes_by_brand or {}).items()
            }
            evaluated_results: list[FormulationResultResponse] = []
            for m in manufacturers:
                m_excl = cls._excluded_codes_for_brand(
                    cb_excluded_by_brand,
                    cb_flat_excluded,
                    m.id,
                    include_flat=True,
                )
                eval_res = await cls._evaluate_single_manufacturer(
                    assessment=assessment,
                    target=target,
                    manufacturer=m,
                    market=request.market,
                    technique=request.technique.value if request.technique else None,
                    db=db,
                    excluded_shade_codes=m_excl,
                )
                evaluated_results.append(eval_res)

            # Rank evaluated results: ELIGIBLE_FOR_REVIEW > REQUIRES_PROFESSIONAL_REVIEW > others,
            # preferring lower predicted CIEDE2000 and non-empty stages.
            status_rank = {
                FormulationResultStatusEnum.ELIGIBLE_FOR_REVIEW: 0,
                FormulationResultStatusEnum.REQUIRES_PROFESSIONAL_REVIEW: 1,
                FormulationResultStatusEnum.APPROVED_BY_COLOURIST: 2,
                FormulationResultStatusEnum.DRAFT: 3,
                FormulationResultStatusEnum.INSUFFICIENT_INFORMATION: 4,
                FormulationResultStatusEnum.BLOCKED: 5,
            }

            def _rank_key(res: FormulationResultResponse) -> tuple[int, int, float, int]:
                de = res.predicted_result.predicted_delta_e00 if res.predicted_result else None
                return (
                    status_rank.get(res.status, 9),
                    0 if res.stages else 1,
                    float(de) if de is not None else 999.0,
                    len(res.warnings),
                )

            ranked_results = sorted(evaluated_results, key=_rank_key)
            primary = ranked_results[0]

            alternatives: list[CrossBrandPlanSummary] = []
            for r in ranked_results:
                if r.manufacturer_id is None or r.manufacturer_name is None:
                    continue
                shades_used = [
                    p.shade_code
                    for st in r.stages
                    for p in st.products
                    if p.shade_code
                ]
                devs_used = [
                    int(st.developer.volume_in_vol)
                    for st in r.stages
                    if st.developer and st.developer.volume_in_vol is not None
                ]
                alternatives.append(
                    CrossBrandPlanSummary(
                        manufacturer_id=r.manufacturer_id,
                        manufacturer_name=r.manufacturer_name,
                        status=r.status,
                        service_classification=r.service_classification,
                        stages_count=len(r.stages),
                        primary_shades=list(dict.fromkeys(shades_used)),
                        developer_volumes=devs_used,
                        predicted_delta_e00=(
                            r.predicted_result.predicted_delta_e00 if r.predicted_result else None
                        ),
                        warnings_count=len(r.warnings),
                    )
                )

            comp_warnings = list(primary.warnings)
            comp_warnings.append(
                f"Cross-brand evaluation performed across {len(evaluated_results)} manufacturers: "
                + ", ".join(
                    [f"{r.manufacturer_name} ({r.status.value})" for r in ranked_results]
                )
            )

            return primary.model_copy(
                update={
                    "warnings": comp_warnings,
                    "cross_brand_alternatives": alternatives,
                }
            )

        raise HTTPException(status_code=400, detail=f"Unsupported mode: {request.mode}")

    @classmethod
    async def _apply_separate_bowl_brand_overrides(
        cls,
        primary: FormulationResultResponse,
        primary_shades: list[Any],
        stage_manufacturer_ids: dict[Any, Any],
        assessment: HairAssessmentInput,
        target: TargetColourInput,
        market: str,
        technique: str | None,
        db: JsonCatalogueStore,
        excluded_by_brand: dict[str, set[str]],
        flat_excluded: set[str],
    ) -> FormulationResultResponse:
        """
        Replaces individual bowls/stages with another brand's matching standalone stage
        (its own shades, developer, and mixing ratio) without ever mixing two brands
        inside the same bowl (Principle 4).
        """
        from backend.app.formulation.safety import SafetyValidationService
        from backend.app.universal_colour.kubelka_munk import lookup_physical_swatch_lab

        override_eval_cache: dict[str, tuple[Any, FormulationResultResponse, list[Any]]] = {}
        updated_stages = list(primary.stages)
        combined_shades = list(primary_shades)
        updated_warnings = list(primary.warnings)
        severity_rank = {
            SafetyStatusEnum.PASS: 0,
            SafetyStatusEnum.WARNING: 1,
            SafetyStatusEnum.NEEDS_ASSESSMENT: 2,
            SafetyStatusEnum.BLOCKED: 3,
        }
        checks_by_code: dict[str, tuple[int, Any]] = {
            c.check_code: (idx, c) for idx, c in enumerate(primary.safety_checks)
        }
        updated_checks = list(primary.safety_checks)
        updated_refs = set(primary.source_references)
        region_inputs = {
            HairRegionEnum.ROOTS: assessment.roots,
            HairRegionEnum.MID_LENGTHS: assessment.mid_lengths,
            HairRegionEnum.ENDS: assessment.ends,
        }
        applied_overrides = False

        for stg_idx, orig_stage in enumerate(updated_stages):
            target_mfg_id = stage_manufacturer_ids.get(orig_stage.stage_number)
            if target_mfg_id is None or target_mfg_id == primary.manufacturer_id:
                continue

            key = str(target_mfg_id)
            if key not in override_eval_cache:
                o_mfg: Any = db.get_manufacturer(target_mfg_id)
                if o_mfg is None:
                    raise HTTPException(
                        status_code=404,
                        detail=f"Stage manufacturer '{target_mfg_id}' not found.",
                    )
                o_excl = cls._excluded_codes_for_brand(
                    excluded_by_brand,
                    flat_excluded,
                    o_mfg.id,
                    include_flat=False,
                )
                o_shades: list[Any] = []
                o_eval = await cls._evaluate_single_manufacturer(
                    assessment=assessment,
                    target=target,
                    manufacturer=o_mfg,
                    market=market,
                    technique=technique,
                    db=db,
                    excluded_shade_codes=o_excl,
                    out_shades=o_shades,
                )
                override_eval_cache[key] = (o_mfg, o_eval, o_shades)

            o_mfg, o_eval, o_shades = override_eval_cache[key]

            # Principle 6: safety block in any assigned bowl stops the entire workflow
            if o_eval.status == FormulationResultStatusEnum.BLOCKED:
                return o_eval

            if not o_eval.stages:
                updated_warnings.append(
                    f"Bowl {orig_stage.stage_number} could not switch to {o_mfg.name}: "
                    "no compatible in-stock stage found; kept on "
                    f"{orig_stage.manufacturer_name or primary.manufacturer_name}."
                )
                continue

            # Match by service_type first; fallback to matching stage position only for non-chelating stages
            matched_stage = next(
                (s for s in o_eval.stages if s.service_type == orig_stage.service_type),
                None,
            )
            if matched_stage is None and len(o_eval.stages) == len(primary.stages):
                candidate = o_eval.stages[stg_idx]
                if not any(p.product_type == "CHELATING_TREATMENT" for p in candidate.products):
                    matched_stage = candidate

            if matched_stage is None:
                updated_warnings.append(
                    f"Bowl {orig_stage.stage_number} ({orig_stage.service_type.value}) could not switch to "
                    f"{o_mfg.name}: no compatible {orig_stage.service_type.value} bowl available."
                )
                continue

            new_rules = list(matched_stage.rules_applied)
            if "SEPARATE_BOWL_CROSS_BRAND" not in new_rules:
                new_rules.append("SEPARATE_BOWL_CROSS_BRAND")
            new_stage = matched_stage.model_copy(
                update={
                    "stage_number": orig_stage.stage_number,
                    "target_regions": orig_stage.target_regions,
                    "manufacturer_id": o_mfg.id,
                    "manufacturer_name": o_mfg.name,
                    "rules_applied": new_rules,
                }
            )

            # Re-verify product/developer scalp safety against the reassigned target_regions
            reassigned_on_scalp = any(
                region_inputs[reg].is_on_scalp
                for reg in new_stage.target_regions
                if reg in region_inputs
            )
            stage_dev_pct = (
                new_stage.developer.concentration_percent
                if new_stage.developer
                else Decimal("0.0")
            )
            stage_has_wellaplex = any(
                "wellaplex" in (p.product_name or "").lower()
                or "wellaplex" in (p.shade_name or "").lower()
                for p in new_stage.products
            )
            recheck_results = list(o_eval.safety_checks)
            for prod in new_stage.products:
                family_probe = f"{prod.product_name or ''} {prod.shade_name or ''}".strip()
                recheck_results.extend(
                    SafetyValidationService.validate_product_and_application_rules(
                        product_family=family_probe,
                        service_type=new_stage.service_type.value,
                        developer_percentage=stage_dev_pct,
                        is_on_scalp=reassigned_on_scalp,
                        has_wellaplex=stage_has_wellaplex,
                    )
                )

            for chk in recheck_results:
                existing = checks_by_code.get(chk.check_code)
                if existing is None:
                    checks_by_code[chk.check_code] = (len(updated_checks), chk)
                    updated_checks.append(chk)
                elif severity_rank.get(chk.status, 0) > severity_rank.get(existing[1].status, 0):
                    updated_checks[existing[0]] = chk
                    checks_by_code[chk.check_code] = (existing[0], chk)

            blocked_checks = [c for c in recheck_results if c.status == SafetyStatusEnum.BLOCKED]
            if blocked_checks:
                return primary.model_copy(
                    update={
                        "status": FormulationResultStatusEnum.BLOCKED,
                        "stages": [],
                        "regions": [],
                        "safety_checks": updated_checks,
                        "warnings": [c.blocked_reason or c.detail for c in blocked_checks],
                    }
                )

            updated_stages[stg_idx] = new_stage
            combined_shades.extend(o_shades)
            updated_refs.update(o_eval.source_references)
            applied_overrides = True

        if not applied_overrides:
            return primary.model_copy(update={"warnings": updated_warnings})

        # Ensure every stage carries explicit manufacturer provenance
        updated_stages = [
            s.model_copy(
                update={
                    "manufacturer_id": s.manufacturer_id or primary.manufacturer_id,
                    "manufacturer_name": s.manufacturer_name or primary.manufacturer_name,
                }
            )
            for s in updated_stages
        ]

        # Prepend Principle 4 separation instructions whenever adjacent bowls use different brands
        # — regardless of whether Bowl 1 OR Bowl 2 was overridden.
        for stg_idx, cur_stage in enumerate(updated_stages):
            base_instr = cur_stage.application_instructions or ""
            if base_instr.startswith(("CROSS-BOWL SEPARATION", "SEPARATE-BOWL BRAND")):
                continue
            prev_stage = updated_stages[stg_idx - 1] if stg_idx > 0 else None
            cur_brand = cur_stage.manufacturer_name or primary.manufacturer_name or "Bowl Brand"
            if (
                prev_stage is not None
                and prev_stage.manufacturer_id is not None
                and cur_stage.manufacturer_id is not None
                and prev_stage.manufacturer_id != cur_stage.manufacturer_id
            ):
                prev_brand = prev_stage.manufacturer_name or primary.manufacturer_name or "Brand 1"
                if prev_stage.service_type == ServiceClassificationEnum.LIGHTENING:
                    sep_note = (
                        f"CROSS-BOWL SEPARATION (Principle 4): Rinse Bowl {prev_stage.stage_number} "
                        f"({prev_brand}) thoroughly until water runs clear and towel-dry. "
                        f"Mix Bowl {cur_stage.stage_number} in a fresh clean bowl, whisk, and brush "
                        f"using strictly {cur_brand} products and {cur_brand} developer. "
                        f"Never mix {prev_brand} and {cur_brand} in the same bowl.\n"
                    )
                elif any(p.product_type == "FILLER" for p in prev_stage.products):
                    sep_note = (
                        f"CROSS-BOWL SEPARATION (Principle 4): Blot excess Bowl {prev_stage.stage_number} "
                        f"({prev_brand}) filler with a towel (do not rinse). Mix Bowl {cur_stage.stage_number} "
                        f"in a fresh clean bowl with strictly {cur_brand} products and {cur_brand} developer. "
                        f"Never combine {prev_brand} and {cur_brand} in the same bowl.\n"
                    )
                else:
                    sep_note = (
                        f"CROSS-BOWL SEPARATION (Principle 4): Prepare Bowl {cur_stage.stage_number} "
                        f"in a fresh clean bowl using strictly {cur_brand} products and {cur_brand} developer "
                        f"— never mix {prev_brand} and {cur_brand} in the same bowl.\n"
                    )
                cur_rules = list(cur_stage.rules_applied)
                if "SEPARATE_BOWL_CROSS_BRAND" not in cur_rules:
                    cur_rules.append("SEPARATE_BOWL_CROSS_BRAND")
                updated_stages[stg_idx] = cur_stage.model_copy(
                    update={
                        "application_instructions": f"{sep_note}{base_instr}",
                        "rules_applied": cur_rules,
                    }
                )
            elif "SEPARATE_BOWL_CROSS_BRAND" in cur_stage.rules_applied:
                sep_note = (
                    f"SEPARATE-BOWL BRAND ({cur_brand} — Principle 4): Mix Bowl {cur_stage.stage_number} "
                    f"with strictly {cur_brand} products and {cur_brand} developer; keep bowls and tools separate "
                    "from any other brand.\n"
                )
                updated_stages[stg_idx] = cur_stage.model_copy(
                    update={"application_instructions": f"{sep_note}{base_instr}"}
                )

        distinct_brands = {s.manufacturer_id for s in updated_stages if s.manufacturer_id is not None}
        is_multi_brand = len(distinct_brands) > 1

        # Re-sync regional plans with updated stages
        stages_by_num = {s.stage_number: s for s in updated_stages}
        updated_regions = [
            rp.model_copy(
                update={
                    "stages": [stages_by_num.get(st.stage_number, st) for st in rp.stages]
                }
            )
            for rp in primary.regions
        ]

        # Recompute Kubelka-Munk spectral outcome over the actual mixed-stage recipe
        new_pred = FormulationEngine._compute_spectral_prediction(
            assessment=assessment,
            target=target,
            stages=updated_stages,
            shades=combined_shades,
            target_shade=None,
            warnings=updated_warnings,
        )
        # Check physical swatch calibration on the primary dye stage's manufacturer
        dye_stage = next(
            (
                s
                for s in updated_stages
                if s.service_type != ServiceClassificationEnum.LIGHTENING
                and any(p.product_type == "SHADE" for p in s.products)
            ),
            None,
        )
        if dye_stage is not None:
            shade_prods = [p for p in dye_stage.products if p.product_type == "SHADE" and p.shade_code]
            if (
                len(shade_prods) == 1
                and dye_stage.manufacturer_name
                and "TIER1_SAME_BRAND_BLEND" not in dye_stage.rules_applied
                and lookup_physical_swatch_lab(dye_stage.manufacturer_name, shade_prods[0].shade_code or "") is not None
            ):
                new_pred = new_pred.model_copy(update={"swatch_lab_calibrated": True})

        if is_multi_brand:
            bowl_summary = ", ".join(
                f"Bowl {s.stage_number}: {s.manufacturer_name}" for s in updated_stages
            )
            updated_warnings.append(
                f"Separate-Bowl Cross-Brand Workflow active (Principle 4): {bowl_summary}. "
                "Rinse or separate tools between brands — never mix two brands' oxidative creams in the same bowl."
            )

        updated_status = primary.status
        if any(
            c.status in (SafetyStatusEnum.WARNING, SafetyStatusEnum.NEEDS_ASSESSMENT)
            for c in updated_checks
        ):
            updated_status = FormulationResultStatusEnum.REQUIRES_PROFESSIONAL_REVIEW

        new_fallback = primary.fallback_recommendation
        if new_pred.predicted_delta_e00 is not None and new_pred.predicted_delta_e00 <= 0.5:
            new_fallback = None
        elif new_fallback is not None and new_pred.predicted_delta_e00 is not None:
            new_fallback = new_fallback.model_copy(
                update={"same_brand_delta_e00": new_pred.predicted_delta_e00}
            )

        return primary.model_copy(
            update={
                "status": updated_status,
                "stages": updated_stages,
                "regions": updated_regions,
                "safety_checks": updated_checks,
                "warnings": updated_warnings,
                "predicted_result": new_pred,
                "source_references": list(updated_refs),
                "is_cross_brand_multi_bowl": is_multi_brand,
                "fallback_recommendation": new_fallback,
            }
        )

    @classmethod
    async def _attach_tier2_brand_alternatives(
        cls,
        primary: FormulationResultResponse,
        assessment: HairAssessmentInput,
        target: TargetColourInput,
        market: str,
        technique: str | None,
        db: JsonCatalogueStore,
        excluded_shade_codes: set[str] | None = None,
        excluded_by_brand: dict[str, set[str]] | None = None,
        optimize_multi_tube: bool = False,
    ) -> FormulationResultResponse:
        """Evaluates rival brands for a safer, higher-accuracy whole-bowl Brand 2 switch."""
        del excluded_shade_codes  # Flat exclusions apply strictly to Brand 1 shelf stock
        per_brand_map = excluded_by_brand or {}
        all_mfgs: list[Any] = [
            m
            for m in db.manufacturers.values()
            if m.status == ManufacturerStatusEnum.ACTIVE.value and m.id != primary.manufacturer_id
        ]

        rival_results: list[FormulationResultResponse] = []
        for rival in all_mfgs:
            rival_excluded = per_brand_map.get(str(rival.id), set())
            r_eval = await cls._evaluate_single_manufacturer(
                assessment=assessment,
                target=target,
                manufacturer=rival,
                market=market,
                technique=technique,
                db=db,
                excluded_shade_codes=rival_excluded,
                optimize_multi_tube=optimize_multi_tube,
            )
            if (
                r_eval.status not in (
                    FormulationResultStatusEnum.BLOCKED,
                    FormulationResultStatusEnum.INSUFFICIENT_INFORMATION,
                )
                and r_eval.stages
            ):
                rival_results.append(r_eval)

        if not rival_results:
            return primary

        def _rival_rank(r: FormulationResultResponse) -> tuple[int, float, int]:
            exact_flag = 0 if (r.fallback_recommendation is None or r.fallback_recommendation.exact_match_available) else 1
            de = (
                float(r.predicted_result.predicted_delta_e00)
                if (r.predicted_result and r.predicted_result.predicted_delta_e00 is not None)
                else 999.0
            )
            return (exact_flag, de, len(r.warnings))

        rival_results.sort(key=_rival_rank)

        alternatives: list[CrossBrandPlanSummary] = []
        for r in [primary, *rival_results]:
            if r.manufacturer_id is None or r.manufacturer_name is None:
                continue
            shades_used = [
                p.shade_code
                for st in r.stages
                for p in st.products
                if p.shade_code
            ]
            devs_used = [
                int(st.developer.volume_in_vol)
                for st in r.stages
                if st.developer and st.developer.volume_in_vol is not None
            ]
            alternatives.append(
                CrossBrandPlanSummary(
                    manufacturer_id=r.manufacturer_id,
                    manufacturer_name=r.manufacturer_name,
                    status=r.status,
                    service_classification=r.service_classification,
                    stages_count=len(r.stages),
                    primary_shades=list(dict.fromkeys(shades_used)),
                    developer_volumes=devs_used,
                    predicted_delta_e00=(
                        r.predicted_result.predicted_delta_e00 if r.predicted_result else None
                    ),
                    warnings_count=len(r.warnings),
                )
            )

        has_placeholder_shade = any(
            (p.shade_code or "").endswith(("/xx", ".xx", "-xx"))
            for st in primary.stages
            for p in st.products
        )
        best = rival_results[0]
        primary_de = (
            999.0
            if has_placeholder_shade
            else (
                float(primary.predicted_result.predicted_delta_e00)
                if (primary.predicted_result and primary.predicted_result.predicted_delta_e00 is not None)
                else 999.0
            )
        )
        best_de = (
            float(best.predicted_result.predicted_delta_e00)
            if (best.predicted_result and best.predicted_result.predicted_delta_e00 is not None)
            else 999.0
        )
        best_exact = best.fallback_recommendation is None or best.fallback_recommendation.exact_match_available
        primary_missing_exact = has_placeholder_shade or (
            primary.fallback_recommendation is not None and not primary.fallback_recommendation.exact_match_available
        )
        best_shades = list(
            dict.fromkeys(
                p.shade_code for st in best.stages for p in st.products if p.shade_code
            )
        )

        # Recommend a whole-bowl switch when Brand 2 is materially more accurate
        # (never mix Brand 1 + Brand 2 in the same bowl — Principle 4).
        recommend_switch = (
            (not primary.stages)
            or has_placeholder_shade
            or (primary_missing_exact and best_exact and best_de <= primary_de + 0.2)
            or (best_de + 1.0 < primary_de)
            or (primary_de > 4.0 and best_de <= 4.0)
        )

        updated_rec = primary.fallback_recommendation
        updated_warnings = list(primary.warnings)
        if recommend_switch and best.manufacturer_id is not None and best.manufacturer_name is not None:
            primary_gap_label = (
                "has no in-stock matching shade"
                if (not primary.stages or has_placeholder_shade or primary_de >= 900.0)
                else (
                    f"reaches ΔE₀₀ {primary_de:.1f} via a multi-tube blend"
                    if primary_de <= 0.5
                    else f"(ΔE₀₀ {primary_de:.1f}) lacks an exact close match"
                )
            )
            switch_reason = (
                f"{primary.manufacturer_name} {primary_gap_label}; "
                f"switching the entire bowl to {best.manufacturer_name} ({', '.join(best_shades[:3])}) "
                f"achieves ΔE₀₀ {best_de:.1f}. Never mix {primary.manufacturer_name} and "
                f"{best.manufacturer_name} in the same bowl."
            )
            # Separate-bowl cross-brand stage pairing (Principle 4):
            # Suggest switching only the final dye/toning bowl when multiple stages exist.
            separate_dye_stage = (
                next(
                    (
                        st
                        for st in reversed(primary.stages)
                        if st.service_type != ServiceClassificationEnum.LIGHTENING
                        and not all(p.product_type == "CHELATING_TREATMENT" for p in st.products)
                    ),
                    None,
                )
                if len(primary.stages) >= 2
                else None
            )
            rec_stage_num = separate_dye_stage.stage_number if separate_dye_stage is not None else None
            multi_bowl_pairs: list[MultiBowlBrandPair] = []
            if rec_stage_num is not None and primary.manufacturer_name is not None:
                earlier_stage = next(
                    (st for st in primary.stages if st.stage_number != rec_stage_num),
                    primary.stages[0],
                )
                for r_alt in rival_results[:3]:
                    if r_alt.manufacturer_id is None or r_alt.manufacturer_name is None:
                        continue
                    r_de = (
                        float(r_alt.predicted_result.predicted_delta_e00)
                        if (r_alt.predicted_result and r_alt.predicted_result.predicted_delta_e00 is not None)
                        else 999.0
                    )
                    r_shades = list(
                        dict.fromkeys(
                            p.shade_code
                            for st in r_alt.stages
                            if st.service_type != ServiceClassificationEnum.LIGHTENING
                            for p in st.products
                            if p.shade_code
                        )
                    )[:3]
                    if r_de <= primary_de + 0.5:
                        multi_bowl_pairs.append(
                            MultiBowlBrandPair(
                                primary_stage_number=earlier_stage.stage_number,
                                primary_manufacturer_name=primary.manufacturer_name,
                                secondary_stage_number=rec_stage_num,
                                secondary_manufacturer_id=r_alt.manufacturer_id,
                                secondary_manufacturer_name=r_alt.manufacturer_name,
                                secondary_shades=r_shades,
                                predicted_delta_e00=round(r_de, 2),
                                stage_manufacturer_ids={rec_stage_num: r_alt.manufacturer_id},
                            )
                        )
            if rec_stage_num is not None:
                switch_reason = (
                    f"{switch_reason} Or keep {primary.manufacturer_name} for earlier bowl(s) and use "
                    f"{best.manufacturer_name} in a separate clean bowl for Bowl {rec_stage_num}."
                )
            if best_de > 4.0:
                close_match_note = (
                    f"Close Match Only (ΔE₀₀ {best_de:.1f} > 4.0): True pastel/vivid accuracy may require "
                    "pre-lightening or a direct/semi-permanent dye — always run a strand test first."
                )
                switch_reason = f"{switch_reason} {close_match_note}"
                updated_warnings.append(close_match_note)
            if updated_rec is not None:
                updated_rec = updated_rec.model_copy(
                    update={
                        "tier": "BRAND_SWITCH_RECOMMENDED",
                        "recommended_manufacturer_id": best.manufacturer_id,
                        "recommended_manufacturer_name": best.manufacturer_name,
                        "recommended_shades": best_shades[:4],
                        "recommended_delta_e00": best_de,
                        "recommended_stage_number": rec_stage_num,
                        "recommended_multi_bowl_pairs": multi_bowl_pairs,
                        "reason": f"{updated_rec.reason} Alternative: {switch_reason}",
                    }
                )
            else:
                updated_rec = BrandFallbackRecommendation(
                    tier="BRAND_SWITCH_RECOMMENDED",
                    exact_match_available=(primary_de <= 0.5 and not has_placeholder_shade),
                    same_brand_delta_e00=primary_de,
                    recommended_manufacturer_id=best.manufacturer_id,
                    recommended_manufacturer_name=best.manufacturer_name,
                    recommended_shades=best_shades[:4],
                    recommended_delta_e00=best_de,
                    recommended_stage_number=rec_stage_num,
                    recommended_multi_bowl_pairs=multi_bowl_pairs,
                    reason=switch_reason,
                )
            updated_warnings.append(f"Tier 2 Whole-Bowl Brand Switch Available: {switch_reason}")
        elif primary_de > 4.0:
            close_match_note = (
                f"Close Match Only (ΔE₀₀ {primary_de:.1f} > 4.0): True pastel/vivid accuracy may require "
                "pre-lightening or a direct/semi-permanent dye — always run a strand test first."
            )
            updated_warnings.append(close_match_note)

        return primary.model_copy(
            update={
                "warnings": updated_warnings,
                "cross_brand_alternatives": alternatives,
                "fallback_recommendation": updated_rec,
            }
        )

    @classmethod
    async def _evaluate_single_manufacturer(
        cls,
        assessment: HairAssessmentInput,
        target: TargetColourInput,
        manufacturer: Any,
        market: str,
        db: JsonCatalogueStore,
        technique: str | None = None,
        excluded_shade_codes: set[str] | None = None,
        out_shades: list[Any] | None = None,
        optimize_multi_tube: bool = False,
    ) -> FormulationResultResponse:
        """Loads manufacturer records from the JSON catalogue store and runs FormulationEngine."""
        catalogue_version: CatalogueVersionRecord | None = db.get_catalogue_version(
            manufacturer.id, market
        )
        if catalogue_version is None:
            return FormulationResultResponse(
                status=FormulationResultStatusEnum.BLOCKED,
                market=market,
                manufacturer_id=manufacturer.id,
                manufacturer_name=manufacturer.name,
                catalogue_version_id=None,
                assessment_id=assessment.assessment_id,
                target_colour_id=target.target_colour_id,
                service_classification=ServiceClassificationEnum.INSUFFICIENT_INFORMATION,
                stages=[],
                regions=[],
                safety_checks=[],
                warnings=[
                    f"No verified or published catalogue found for {manufacturer.name} in market {market}."
                ],
                missing_information=["CatalogueVersion"],
            )
        product_lines = db.list_product_lines(manufacturer.id, market=market)
        shades = db.get_manufacturer_shades(manufacturer.id, market=market)
        if excluded_shade_codes:
            shades = [
                s
                for s in shades
                if (getattr(s, "shade_code", "") or "").strip().upper() not in excluded_shade_codes
            ]
        if out_shades is not None:
            out_shades.extend(shades)
        developers = db.list_developers(manufacturer_id=manufacturer.id, market=market)
        rules = db.get_manufacturer_rules(manufacturer.id, market=market)
        return FormulationEngine.evaluate(
            assessment=assessment,
            target=target,
            manufacturer=manufacturer,
            product_lines=product_lines,
            shades=shades,
            developers=developers,
            rules=rules,
            catalogue_version=catalogue_version,
            technique=technique,
            optimize_multi_tube=optimize_multi_tube,
        )
