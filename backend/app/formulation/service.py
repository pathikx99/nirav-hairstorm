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
    MixStrategyEnum,
    ProcessModeEnum,
    SafetyStatusEnum,
    ServiceClassificationEnum,
)
from backend.app.formulation.schemas import (
    BrandFallbackRecommendation,
    CrossBrandPlanSummary,
    FallbackBlendComponent,
    FormulationEvaluateRequest,
    FormulationResultResponse,
    HairAssessmentInput,
    MultiBowlBrandPair,
    TargetColourInput,
)
from backend.app.manufacturers.enums import ManufacturerStatusEnum
from backend.app.universal_colour.colour_science import delta_e00_to_match_int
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

    @staticmethod
    def _resolve_mix_strategy(request: FormulationEvaluateRequest) -> MixStrategyEnum:
        if request.mix_strategy is not None:
            return request.mix_strategy
        return MixStrategyEnum.AUTO if request.optimize_multi_tube else MixStrategyEnum.SINGLE_TUBE

    @staticmethod
    def _build_plan_summary(res: FormulationResultResponse) -> CrossBrandPlanSummary:
        dye_stage = next(
            (
                st
                for st in res.stages
                if st.service_type != ServiceClassificationEnum.LIGHTENING
                and any(p.product_type not in ("LIGHTENER", "CHELATING_TREATMENT", "FILLER") for p in st.products)
            ),
            res.stages[-1] if res.stages else None,
        )
        dye_prods = (
            [
                p
                for p in dye_stage.products
                if p.product_type not in ("LIGHTENER", "CHELATING_TREATMENT")
            ]
            if dye_stage is not None
            else []
        )
        shades_used = [p.shade_code for st in res.stages for p in st.products if p.shade_code]
        devs_used = [
            int(st.developer.volume_in_vol)
            for st in res.stages
            if st.developer and st.developer.volume_in_vol is not None
        ]
        de = (
            float(res.predicted_result.predicted_delta_e00)
            if (res.predicted_result and res.predicted_result.predicted_delta_e00 is not None)
            else None
        )
        match_pct = (
            res.predicted_result.match_percentage
            if (res.predicted_result and res.predicted_result.match_percentage is not None)
            else delta_e00_to_match_int(de)
        )
        single_de = (
            res.fallback_recommendation.single_closest_delta_e00
            if (res.fallback_recommendation and res.fallback_recommendation.single_closest_delta_e00 is not None)
            else de
        )
        single_match_pct = delta_e00_to_match_int(single_de)

        total_g = sum(float(p.weight_grams or Decimal("0.0")) for p in dye_prods) or 1.0
        blend_comps: list[FallbackBlendComponent] = []
        used_pct = 0
        for idx, p in enumerate(dye_prods):
            if not p.shade_code:
                continue
            g = p.weight_grams or Decimal("0.0")
            if idx == len(dye_prods) - 1:
                pct = max(1, 100 - used_pct)
            else:
                pct = max(1, round((float(g) / total_g) * 100))
                used_pct += pct
            blend_comps.append(
                FallbackBlendComponent(
                    shade_code=p.shade_code,
                    shade_name=p.shade_name or p.product_name,
                    percentage=pct,
                    weight_grams=g,
                    swatch_hex=p.swatch_hex,
                    component_role=p.component_role,
                )
            )
        if not dye_prods:
            sel_type = "LIGHTENING_ONLY"
        elif len(blend_comps) <= 1:
            sel_type = "SINGLE_TUBE"
        elif (
            res.fallback_recommendation
            and res.fallback_recommendation.tier == "SAME_BRAND_BLEND"
            and any("TIER1_SAME_BRAND_BLEND" in (st.rules_applied or []) for st in res.stages)
        ):
            sel_type = "MULTI_TUBE_BLEND"
        else:
            sel_type = "INTERMIX" if any(p.product_type == "SPECIAL_MIX" for p in dye_prods) else "MULTI_TUBE_BLEND"

        svc_type_str = dye_stage.service_type.value if dye_stage is not None else None
        if dye_stage and dye_stage.developer and any(
            tok in (dye_stage.developer.developer_name or "").lower()
            for tok in ("emulsion", "color touch", "diactivateur", "vibrance")
        ):
            svc_type_str = "DEMI_PERMANENT_COLOUR"
        elif dye_stage and dye_stage.service_type != ServiceClassificationEnum.LIGHTENING:
            svc_type_str = "PERMANENT_COLOUR"

        return CrossBrandPlanSummary(
            manufacturer_id=res.manufacturer_id,
            manufacturer_name=res.manufacturer_name or "",
            status=res.status,
            service_classification=res.service_classification,
            stages_count=len(res.stages),
            primary_shades=list(dict.fromkeys(shades_used)),
            developer_volumes=devs_used,
            predicted_delta_e00=de,
            match_percentage=match_pct,
            single_tube_match_percentage=single_match_pct,
            selection_type=sel_type,
            tube_count=len(blend_comps),
            blend_components=blend_comps,
            predicted_swatch_hex=(
                res.predicted_result.predicted_swatch_hex if res.predicted_result else None
            ),
            calibration_coverage=(
                res.predicted_result.calibration_coverage if res.predicted_result else 0.0
            ),
            product_line_name=(
                dye_stage.products[0].product_name.split(" (")[0]
                if (dye_stage and dye_stage.products)
                else None
            ),
            service_type=svc_type_str,
            warnings_count=len(res.warnings),
        )

    @staticmethod
    def _plan_rank_key(res: FormulationResultResponse) -> tuple[int, int, int, float, int, int, int]:
        viable_tier = {
            FormulationResultStatusEnum.ELIGIBLE_FOR_REVIEW: 0,
            FormulationResultStatusEnum.REQUIRES_PROFESSIONAL_REVIEW: 0,
            FormulationResultStatusEnum.APPROVED_BY_COLOURIST: 0,
            FormulationResultStatusEnum.DRAFT: 0,
            FormulationResultStatusEnum.INSUFFICIENT_INFORMATION: 1,
            FormulationResultStatusEnum.BLOCKED: 2,
        }
        status_tie = {
            FormulationResultStatusEnum.ELIGIBLE_FOR_REVIEW: 0,
            FormulationResultStatusEnum.APPROVED_BY_COLOURIST: 0,
            FormulationResultStatusEnum.REQUIRES_PROFESSIONAL_REVIEW: 1,
            FormulationResultStatusEnum.DRAFT: 2,
            FormulationResultStatusEnum.INSUFFICIENT_INFORMATION: 3,
            FormulationResultStatusEnum.BLOCKED: 4,
        }
        de = (
            float(res.predicted_result.predicted_delta_e00)
            if (res.predicted_result and res.predicted_result.predicted_delta_e00 is not None)
            else 999.0
        )
        match_pct = (
            res.predicted_result.match_percentage
            if (res.predicted_result and res.predicted_result.match_percentage is not None)
            else (delta_e00_to_match_int(de) or 0)
        )
        dye_stage = next(
            (st for st in res.stages if st.service_type != ServiceClassificationEnum.LIGHTENING),
            None,
        )
        tubes = len(dye_stage.products) if dye_stage is not None else 0
        return (
            viable_tier.get(res.status, 3),
            0 if res.stages else 1,
            -int(match_pct),
            de,
            status_tie.get(res.status, 9),
            tubes,
            len(res.warnings),
        )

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
        eff_strategy = cls._resolve_mix_strategy(request)
        excluded_mfg_ids = set(request.excluded_manufacturer_ids or [])

        if assessment is None or target is None:
            raise HTTPException(
                status_code=400,
                detail="Inline assessment and target_colour objects are currently required.",
            )

        # -------------------------------------------------------------------
        # Mode 1: Preferred Manufacturer (with automatic brand failover if excluded)
        # -------------------------------------------------------------------
        if request.mode == ProcessModeEnum.PREFERRED_MANUFACTURER:
            mfg_id = request.manufacturer_id
            mfg: Any = None
            failover_from_name: str | None = None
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
                        and m.id not in excluded_mfg_ids
                    ),
                    None,
                )

            if mfg is None:
                raise HTTPException(
                    status_code=404,
                    detail="No active available manufacturer catalogue found in system.",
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

            # If preferred brand is marked unavailable/excluded, auto-promote best available brand
            if mfg.id in excluded_mfg_ids:
                avail_mfgs = [
                    m
                    for m in db.manufacturers.values()
                    if m.status == ManufacturerStatusEnum.ACTIVE.value
                    and m.id not in excluded_mfg_ids
                ]
                if not avail_mfgs:
                    raise HTTPException(
                        status_code=400,
                        detail="All active brands are excluded — enable at least one available brand.",
                    )
                failover_from_name = mfg.name
                avail_evals = []
                for cand_m in avail_mfgs:
                    c_excl = cls._excluded_codes_for_brand(
                        excluded_by_brand, set(), cand_m.id, include_flat=False
                    )
                    c_eval = await cls._evaluate_single_manufacturer(
                        assessment=assessment,
                        target=target,
                        manufacturer=cand_m,
                        market=request.market,
                        technique=request.technique.value if request.technique else None,
                        db=db,
                        excluded_shade_codes=c_excl,
                        optimize_multi_tube=eff_strategy != MixStrategyEnum.SINGLE_TUBE,
                        mix_strategy=eff_strategy,
                        scale_precision_grams=request.scale_precision_grams,
                    )
                    avail_evals.append((cand_m, c_eval))
                avail_evals.sort(key=lambda pair: cls._plan_rank_key(pair[1]))
                mfg = avail_evals[0][0]

            primary_excluded = cls._excluded_codes_for_brand(
                excluded_by_brand,
                excluded_codes if failover_from_name is None else set(),
                mfg.id,
                include_flat=(failover_from_name is None),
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
                optimize_multi_tube=eff_strategy != MixStrategyEnum.SINGLE_TUBE,
                mix_strategy=eff_strategy,
                scale_precision_grams=request.scale_precision_grams,
            )
            if failover_from_name:
                primary = primary.model_copy(
                    update={
                        "warnings": [
                            f"Brand failover: {failover_from_name} is marked unavailable — "
                            f"automatically selected {mfg.name} as the highest-matching available brand.",
                            *primary.warnings,
                        ]
                    }
                )

            # Option B: Separate-bowl cross-brand multi-stage workflow (Principle 4)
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
                    mix_strategy=eff_strategy,
                    scale_precision_grams=request.scale_precision_grams,
                )
                if primary.status == FormulationResultStatusEnum.BLOCKED:
                    return primary

            # Tier 2: Always rank available rival brands so UI has live 8-brand recipe comparison
            missing_catalogue = "CatalogueVersion" in (primary.missing_information or [])
            should_check_tier2 = (
                ENABLE_TIER2_FALLBACK
                and primary.status != FormulationResultStatusEnum.BLOCKED
                and not missing_catalogue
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
                    excluded_manufacturer_ids=excluded_mfg_ids,
                    optimize_multi_tube=eff_strategy != MixStrategyEnum.SINGLE_TUBE,
                    mix_strategy=eff_strategy,
                    scale_precision_grams=request.scale_precision_grams,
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
                and m.id not in excluded_mfg_ids
                and (not unique_mfg_ids or m.id in unique_mfg_ids)
            ]

            if not manufacturers:
                raise HTTPException(
                    status_code=404,
                    detail="No active available manufacturers found matching comparison request.",
                )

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
                    optimize_multi_tube=eff_strategy != MixStrategyEnum.SINGLE_TUBE,
                    mix_strategy=eff_strategy,
                    scale_precision_grams=request.scale_precision_grams,
                )
                evaluated_results.append(eval_res)

            ranked_results = sorted(evaluated_results, key=cls._plan_rank_key)
            primary = ranked_results[0]
            alternatives = [
                cls._build_plan_summary(r)
                for r in ranked_results
                if r.manufacturer_id is not None and r.manufacturer_name is not None
            ]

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
        mix_strategy: MixStrategyEnum = MixStrategyEnum.AUTO,
        scale_precision_grams: Decimal = Decimal("1.0"),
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
                    optimize_multi_tube=mix_strategy != MixStrategyEnum.SINGLE_TUBE,
                    mix_strategy=mix_strategy,
                    scale_precision_grams=scale_precision_grams,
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
        excluded_manufacturer_ids: set[Any] | None = None,
        optimize_multi_tube: bool = True,
        mix_strategy: MixStrategyEnum = MixStrategyEnum.AUTO,
        scale_precision_grams: Decimal = Decimal("1.0"),
    ) -> FormulationResultResponse:
        """Evaluates rival available brands for a higher-accuracy whole-bowl Brand 2 switch."""
        del excluded_shade_codes  # Flat exclusions apply strictly to Brand 1 shelf stock
        per_brand_map = excluded_by_brand or {}
        excl_mfgs = excluded_manufacturer_ids or set()
        all_mfgs: list[Any] = [
            m
            for m in db.manufacturers.values()
            if m.status == ManufacturerStatusEnum.ACTIVE.value
            and m.id != primary.manufacturer_id
            and m.id not in excl_mfgs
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
                mix_strategy=mix_strategy,
                scale_precision_grams=scale_precision_grams,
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

        rival_results.sort(key=cls._plan_rank_key)

        all_ranked = sorted([primary, *rival_results], key=cls._plan_rank_key)
        alternatives: list[CrossBrandPlanSummary] = [
            cls._build_plan_summary(r)
            for r in all_ranked
            if r.manufacturer_id is not None and r.manufacturer_name is not None
        ]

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

        # Recommend a whole-bowl switch using unified Match % (never mix Brand 1 + Brand 2 — Principle 4)
        primary_match_pct = (
            primary.predicted_result.match_percentage
            if (primary.predicted_result and primary.predicted_result.match_percentage is not None)
            else (delta_e00_to_match_int(primary_de) if primary_de < 900.0 else 0)
        ) or 0
        best_match_pct = (
            best.predicted_result.match_percentage
            if (best.predicted_result and best.predicted_result.match_percentage is not None)
            else (delta_e00_to_match_int(best_de) if best_de < 900.0 else 0)
        ) or 0
        recommend_switch = (
            (not primary.stages)
            or has_placeholder_shade
            or (primary_missing_exact and best_exact and best_de <= primary_de + 0.2)
            or (best_match_pct >= primary_match_pct + 4)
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
        optimize_multi_tube: bool = True,
        mix_strategy: MixStrategyEnum | None = None,
        scale_precision_grams: Decimal = Decimal("1.0"),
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
            mix_strategy=mix_strategy,
            scale_precision_grams=scale_precision_grams,
        )
