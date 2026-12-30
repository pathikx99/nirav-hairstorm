"""
Deterministic Formulation Engine — Version 1.0.

Translates starting hair assessment, target colour specification, and verified
manufacturer technical rules into structured, reproducible formulation plans.
Conforms strictly to Technical Specification §5.4, §5.5, §5.6, §5.7, §5.10, §5.11, §5.12.
"""

from __future__ import annotations

import logging
import re
from decimal import Decimal, InvalidOperation
from typing import Any, Literal

from backend.app.catalogue.store import (
    CatalogueVersionRecord as CatalogueVersion,
)
from backend.app.catalogue.store import (
    DeveloperRecord as Developer,
)
from backend.app.catalogue.store import (
    ManufacturerRecord as Manufacturer,
)
from backend.app.catalogue.store import (
    ManufacturerShadeRecord as ManufacturerShade,
)
from backend.app.catalogue.store import (
    ProductRuleRecord as ProductRule,
)
from backend.app.formulation.classifier import FeasibilityClassifier
from backend.app.formulation.enums import (
    FormulationResultStatusEnum,
    HairConditionEnum,
    MixStrategyEnum,
    PorosityEnum,
    SafetyStatusEnum,
    ServiceClassificationEnum,
)
from backend.app.formulation.fallback_solver import (
    BowlSubstrateContext,
    _is_clear_diluent,
    _is_corrector_tube,
    _line_name,
    _service_type,
    solve_same_brand_blend,
)
from backend.app.formulation.repigmentation import (
    build_two_step_repigmentation_stages,
    calculate_repigmentation_strategy,
    find_filler_shade,
)
from backend.app.formulation.safety import SafetyValidationService
from backend.app.formulation.schemas import (
    BrandFallbackRecommendation,
    DeveloperComponentFormula,
    FallbackBlendComponent,
    FormulationResultResponse,
    FormulationStage,
    HairAssessmentInput,
    HairRegionInput,
    PredictedResult,
    ProductComponentFormula,
    RegionFormulationPlan,
    SafetyCheckResult,
    TargetColourInput,
)
from backend.app.manufacturers.enums import CatalogueStatusEnum
from backend.app.universal_colour.enums import (
    ColourFamilyEnum,
    HairRegionEnum,
    MeasurementStatusEnum,
    ToneFamilyEnum,
    ToneIntensityEnum,
)
from backend.app.universal_colour.kubelka_munk import (
    estimate_shade_cielab,
    lab_d65_to_srgb_hex,
    lookup_physical_swatch_lab,
    predict_formulation_spectral_outcome,
)
from backend.app.universal_colour.schemas import CIELABMeasurement, UHCRRecord

logger = logging.getLogger(__name__)


def _placement(regions: list[HairRegionEnum]) -> str:
    """Use exactly the zones assigned to this stage, even in mixed lift/deposit plans."""
    names = [region.value.lower().replace("_", "-") for region in regions]
    return " and ".join(names) if len(names) < 3 else "roots, mid-lengths and ends"


def _zonal_stage(
    *, target_regions: list[HairRegionEnum], development_time_minutes: int, **fields: Any
) -> FormulationStage:
    """Build the directions from the same duration and regions as the bowl timer."""
    return FormulationStage(
        target_regions=target_regions,
        development_time_minutes=development_time_minutes,
        application_instructions=(
            f"Apply to {_placement(target_regions)} only. Process for {development_time_minutes} minutes. "
            "Track the processing time for each region separately."
        ),
        **fields,
    )


class FormulationEngine:
    """
    Deterministic, constraint-based formulation engine.
    """

    @classmethod
    def evaluate(
        cls,
        assessment: HairAssessmentInput,
        target: TargetColourInput,
        manufacturer: Any,
        product_lines: list[Any],
        shades: list[Any],
        developers: list[Any],
        rules: list[Any],
        catalogue_version: Any,
        technique: str | None = None,
        optimize_multi_tube: bool = True,
        mix_strategy: MixStrategyEnum | None = None,
        scale_precision_grams: Decimal = Decimal("1.0"),
    ) -> FormulationResultResponse:
        """
        Executes the full formulation evaluation pipeline.
        """
        eff_strategy = (
            mix_strategy
            if mix_strategy is not None
            else (MixStrategyEnum.AUTO if optimize_multi_tube else MixStrategyEnum.SINGLE_TUBE)
        )
        missing_info: list[str] = []
        warnings: list[str] = []
        source_refs: list[str] = []

        # -------------------------------------------------------------------
        # Step 1: Input & Completeness Validation
        # -------------------------------------------------------------------
        # Principle 6: Unverified data must never generate executable formulations
        cat_status_val = (
            catalogue_version.status.value
            if hasattr(catalogue_version.status, "value")
            else str(catalogue_version.status)
        )
        if cat_status_val not in (
            CatalogueStatusEnum.APPROVED.value,
            CatalogueStatusEnum.PUBLISHED.value,
        ):
            return FormulationResultResponse(
                status=FormulationResultStatusEnum.BLOCKED,
                market=assessment.market,
                manufacturer_id=manufacturer.id,
                manufacturer_name=manufacturer.name,
                catalogue_version_id=catalogue_version.id,
                assessment_id=assessment.assessment_id,
                target_colour_id=target.target_colour_id,
                service_classification=ServiceClassificationEnum.INSUFFICIENT_INFORMATION,
                stages=[],
                regions=[],
                safety_checks=[],
                warnings=[
                    f"Principle 6 Violation: Catalogue version '{catalogue_version.version}' is {cat_status_val}. Unverified catalogues cannot generate executable formulations."
                ],
                missing_information=["VerifiedCatalogue"],
            )

        assess_mkt = assessment.market.upper()
        cat_mkt = (getattr(catalogue_version, "market", None) or "").upper()
        supp_mkts = getattr(manufacturer, "supported_markets", None)
        supported_set: set[str] = set()
        if isinstance(supp_mkts, dict):
            if isinstance(supp_mkts.get("markets"), list):
                supported_set = {str(x).upper() for x in supp_mkts["markets"]}
            else:
                supported_set = {str(k).upper() for k, v in supp_mkts.items() if v}
        elif isinstance(supp_mkts, (list, tuple, set)):
            supported_set = {str(x).upper() for x in supp_mkts}
        if (cat_mkt and cat_mkt != assess_mkt) or (supported_set and assess_mkt not in supported_set):
            return FormulationResultResponse(
                status=FormulationResultStatusEnum.BLOCKED,
                market=assessment.market,
                manufacturer_id=manufacturer.id,
                manufacturer_name=manufacturer.name,
                catalogue_version_id=catalogue_version.id,
                assessment_id=assessment.assessment_id,
                target_colour_id=target.target_colour_id,
                service_classification=ServiceClassificationEnum.INSUFFICIENT_INFORMATION,
                stages=[],
                regions=[],
                safety_checks=[],
                warnings=[
                    f"Market '{assessment.market}' is not supported or verified for {manufacturer.name}."
                ],
                missing_information=["VerifiedMarketCatalogue"],
            )

        if assessment.roots.observed_level is None:
            missing_info.append("Roots observed level is missing.")
        if assessment.mid_lengths.observed_level is None:
            missing_info.append("Mid-lengths observed level is missing.")
        if assessment.ends.observed_level is None:
            missing_info.append("Ends observed level is missing.")
        if target.universal_level is None:
            missing_info.append("Target universal level is missing.")

        if missing_info:
            return FormulationResultResponse(
                status=FormulationResultStatusEnum.INSUFFICIENT_INFORMATION,
                market=assessment.market,
                manufacturer_id=manufacturer.id,
                manufacturer_name=manufacturer.name,
                catalogue_version_id=catalogue_version.id,
                assessment_id=assessment.assessment_id,
                target_colour_id=target.target_colour_id,
                service_classification=ServiceClassificationEnum.INSUFFICIENT_INFORMATION,
                stages=[],
                regions=[],
                safety_checks=[],
                warnings=[
                    "Cannot formulate without complete regional starting level observations."
                ],
                missing_information=missing_info,
            )

        # -------------------------------------------------------------------
        # Step 2: Feasibility & Service Classification
        # -------------------------------------------------------------------
        overall_classification, region_classes = FeasibilityClassifier.classify_overall(
            assessment, target
        )

        # -------------------------------------------------------------------
        # Step 3: Safety & Contraindication Validation
        # -------------------------------------------------------------------
        safety_status, safety_checks, blocking_reasons = (
            SafetyValidationService.validate_assessment_and_target(
                assessment,
                target,
                overall_classification,
                region_classes=region_classes,
                technique=technique,
            )
        )

        # Hard constraint: if blocked, STOP immediately. Do NOT generate executable formulas.
        if safety_status == SafetyStatusEnum.BLOCKED:
            return FormulationResultResponse(
                status=FormulationResultStatusEnum.BLOCKED,
                market=assessment.market,
                manufacturer_id=manufacturer.id,
                manufacturer_name=manufacturer.name,
                catalogue_version_id=catalogue_version.id,
                assessment_id=assessment.assessment_id,
                target_colour_id=target.target_colour_id,
                service_classification=overall_classification,
                stages=[],
                regions=[],
                safety_checks=safety_checks,
                warnings=blocking_reasons,
                missing_information=[],
            )

        # -------------------------------------------------------------------
        # Classify the requested work independently of the untreated lengths.
        if technique in ("ROOT_TOUCH_UP", "REGROWTH_ONLY"):
            roots_class = region_classes[HairRegionEnum.ROOTS]
            needs_multiple_stages = (
                roots_class in (ServiceClassificationEnum.LIGHTENING, ServiceClassificationEnum.COLOUR_REMOVAL)
                or int(assessment.roots.observed_level) - int(target.universal_level) >= 4
            )
            overall_classification = (
                ServiceClassificationEnum.MULTI_STAGE_PROCESS if needs_multiple_stages else roots_class
            )

        # Step 4: Resolve Target Shade & Pure Natural Shade (Verified Only)
        # -------------------------------------------------------------------
        shades = [
            s
            for s in shades
            if getattr(s, "active_status", True) is not False
            and (
                (
                    s.verification_status.value
                    if hasattr(s.verification_status, "value")
                    else str(getattr(s, "verification_status", ""))
                )
                == "VERIFIED"
            )
        ]
        rules = [
            r
            for r in rules
            if getattr(r, "verification_status", None) is None
            or (
                (
                    r.verification_status.value
                    if hasattr(r.verification_status, "value")
                    else str(r.verification_status)
                )
                == "VERIFIED"
            )
        ]
        roots_delta = int(target.universal_level) - int(assessment.roots.observed_level)
        max_grey_pct = max(
            float(assessment.roots.grey_percentage),
            float(assessment.mid_lengths.grey_percentage),
            float(assessment.ends.grey_percentage),
        )
        all_bleached_or_gloss = (
            technique == "GLOSS_TONING"
            or all(
                getattr(z, "is_bleached", False)
                for z in (assessment.roots, assessment.mid_lengths, assessment.ends)
            )
        )
        prefer_demi = (
            all_bleached_or_gloss
            and roots_delta <= 0
            and max_grey_pct < 50.0
        )
        prefer_highlift = (
            4 <= roots_delta <= 5
            and not assessment.roots.existing_artificial_colour
            and float(assessment.roots.grey_percentage) < 50.0
        )
        target_shade, pure_natural_shade, special_mix_shade, lightener_prod, is_closest_target_match = (
            cls._resolve_products(
                shades,
                rules,
                target,
                prefer_highlift=prefer_highlift,
                prefer_demi=prefer_demi,
            )
        )

        missing_secondary_tone = False
        if (
            not is_closest_target_match
            and target.secondary_tone is not None
            and target.secondary_tone != ToneFamilyEnum.NATURAL
            and target_shade is not None
            and getattr(target_shade, "shade_mappings", None)
        ):
            tm = target_shade.shade_mappings[0]
            sec_req = target.secondary_tone.value
            sec_got = tm.secondary_tone
            if sec_got != sec_req and not (
                sec_req in ("COPPER", "RED") and sec_got in ("COPPER", "RED")
            ):
                missing_secondary_tone = True

        uses_booster_intermix = cls._should_use_booster_intermix(
            target=target,
            target_shade=target_shade,
            pure_natural_shade=pure_natural_shade,
            special_mix_shade=special_mix_shade,
            is_closest_target_match=is_closest_target_match,
        )
        fallback_rec: BrandFallbackRecommendation | None = None
        if target_shade is None and overall_classification not in (
            ServiceClassificationEnum.LIGHTENING,
        ):
            missing_msg = (
                f"No in-stock verified shade in {manufacturer.name} catalogue matches "
                f"Level {int(target.universal_level)} {target.primary_tone.value} — "
                "switch the entire bowl to an alternative brand or restore out-of-stock tubes."
            )
            warnings.append(missing_msg)
            return FormulationResultResponse(
                status=FormulationResultStatusEnum.INSUFFICIENT_INFORMATION,
                market=assessment.market,
                manufacturer_id=manufacturer.id,
                manufacturer_name=manufacturer.name,
                catalogue_version_id=catalogue_version.id,
                assessment_id=assessment.assessment_id,
                target_colour_id=target.target_colour_id,
                service_classification=overall_classification,
                stages=[],
                regions=[],
                safety_checks=safety_checks,
                warnings=warnings,
                missing_information=["InStockTargetShade"],
                technique=technique or "ALL_OVER",
                fallback_recommendation=BrandFallbackRecommendation(
                    tier="SINGLE_CLOSEST",
                    exact_match_available=False,
                    same_brand_delta_e00=999.0,
                    single_closest_delta_e00=999.0,
                    reason=missing_msg,
                ),
            )
        elif is_closest_target_match and target_shade is not None and not uses_booster_intermix:
            warnings.append(
                f"Exact Level {target.universal_level.value} {target.primary_tone.value} tube is not in "
                f"{manufacturer.name}'s catalogue — using closest shade {target_shade.shade_code} "
                f"({target_shade.shade_name})."
            )

        # -------------------------------------------------------------------
        # Step 5: Natural Contributing Pigment (NRP) & Neutralization
        # -------------------------------------------------------------------
        exposed_nrp: str | None = None
        counter_toner_rec: str | None = None
        roots_delta = int(target.universal_level) - int(assessment.roots.observed_level)

        has_green_canvas = any(
            r.observed_undertone == ToneFamilyEnum.GREEN
            for r in (assessment.roots, assessment.mid_lengths, assessment.ends)
        )
        has_yellow_bleached_canvas = any(
            r.observed_undertone == ToneFamilyEnum.YELLOW
            and bool(getattr(r, "is_bleached", False) or (r.existing_artificial_colour and int(r.observed_level) >= 8))
            for r in (assessment.roots, assessment.mid_lengths, assessment.ends)
        )
        if roots_delta > 0:
            from backend.app.formulation.repigmentation import UNDERLYING_PIGMENT_MAP

            target_lvl_int = int(target.universal_level)
            nrp_entry = UNDERLYING_PIGMENT_MAP.get(target_lvl_int, {})
            warmth = nrp_entry.get("warmth_name", "WARM")
            exposed_nrp = f"Level {target_lvl_int} {warmth}"

            if target.primary_tone in (
                ToneFamilyEnum.ASH,
                ToneFamilyEnum.BLUE,
                ToneFamilyEnum.PEARL,
                ToneFamilyEnum.VIOLET,
            ):
                if "YELLOW" in warmth:
                    counter_tone = "Violet / Pearl"
                    g_amt = "2–3g"
                elif "ORANGE" in warmth:
                    counter_tone = "Blue / Ash"
                    g_amt = "3–5g"
                else:
                    counter_tone = "Green / Ash"
                    g_amt = "2–4g"
                counter_toner_rec = (
                    f"Exposed {warmth} natural undertone: add {g_amt} {counter_tone} counter-neutralizer "
                    f"per 60g formula to cancel brassiness and lock in target {target.primary_tone.value} reflect."
                )
                warnings.append(counter_toner_rec)
        elif has_green_canvas:
            target_lvl_int = int(target.universal_level)
            exposed_nrp = f"Level {target_lvl_int} GREEN CAST (chlorine / copper / ash buildup)"
            counter_toner_rec = (
                "Green cast detected: neutralize with Red / warm red-copper counter-tone "
                "(never ash/blue) and clarify/chelate chlorine or copper buildup before toning."
            )
        elif has_yellow_bleached_canvas:
            target_lvl_int = int(target.universal_level)
            warmth_label = "PALE YELLOW" if target_lvl_int >= 9 else "YELLOW"
            exposed_nrp = f"Level {target_lvl_int} {warmth_label} (pre-lightened)"
            counter_toner_rec = (
                "Yellow cast detected on pre-lightened hair: neutralize with Violet / Pearl counter-toner "
                "(avoid pure Blue/Ash 0/11 alone, which turns yellow hair green/muddy)."
            )
            warnings.append(counter_toner_rec)

        # -------------------------------------------------------------------
        # Step 6: Generate Stages and Regional Plans
        # -------------------------------------------------------------------
        stages, region_plans, shared_reg = cls._generate_stages_and_plans(
            assessment=assessment,
            target=target,
            overall_classification=overall_classification,
            region_classes=region_classes,
            manufacturer=manufacturer,
            shades=shades,
            target_shade=target_shade,
            is_closest_target_match=is_closest_target_match,
            pure_natural_shade=pure_natural_shade,
            special_mix_shade=special_mix_shade,
            lightener_prod=lightener_prod,
            developers=developers,
            rules=rules,
            catalogue_version=catalogue_version,
            safety_checks=safety_checks,
            warnings=warnings,
            source_refs=source_refs,
            technique=technique,
        )

        # -------------------------------------------------------------------
        # Step 6a: Tier 1 Same-Brand 2–3 Tube Auto-Blend (when exact shade is absent or optimize_multi_tube)
        # -------------------------------------------------------------------
        # Deduplicate any identical shade_code already in a stage (e.g. Rule of 12 Special Mix + intermix)
        for stg_i, stg_obj in enumerate(stages):
            seen_sm: set[str] = set()
            deduped: list[ProductComponentFormula] = []
            changed = False
            for p_item in stg_obj.products:
                key_c = (p_item.shade_code or "").strip().upper()
                if p_item.product_type == "SPECIAL_MIX" and key_c in seen_sm:
                    changed = True
                    continue
                if p_item.product_type == "SPECIAL_MIX" and key_c:
                    seen_sm.add(key_c)
                deduped.append(p_item)
            if changed:
                stages[stg_i] = stg_obj.model_copy(update={"products": deduped})

        intermix_comps: list[FallbackBlendComponent] = []
        if uses_booster_intermix and pure_natural_shade is not None and special_mix_shade is not None:
            intermix_stage = next(
                (
                    s
                    for s in stages
                    if s.service_type != ServiceClassificationEnum.LIGHTENING
                    and any(p.product_type == "SPECIAL_MIX" for p in s.products)
                ),
                None,
            )
            if intermix_stage is not None:
                im_prods = [
                    p
                    for p in intermix_stage.products
                    if p.product_type in ("PURE_NATURAL", "SPECIAL_MIX") and p.shade_code
                ]
                im_total = sum(float(p.weight_grams or Decimal("0.0")) for p in im_prods) or 1.0
                used_pct = 0
                for idx_im, p_im in enumerate(im_prods):
                    g_im = p_im.weight_grams or Decimal("0.0")
                    if idx_im == len(im_prods) - 1:
                        pct_im = max(1, 100 - used_pct)
                    else:
                        pct_im = max(1, int(round((float(g_im) / im_total) * 100)))
                        used_pct += pct_im
                    intermix_comps.append(
                        FallbackBlendComponent(
                            shade_code=p_im.shade_code or "",
                            shade_name=p_im.shade_name or p_im.product_name,
                            percentage=pct_im,
                            weight_grams=g_im,
                        )
                    )
        has_valid_intermix = len(intermix_comps) >= 2
        if has_valid_intermix:
            im_parts_txt = " + ".join(f"{c.percentage}% {c.shade_code}" for c in intermix_comps)
            fallback_rec = BrandFallbackRecommendation(
                tier="SAME_BRAND_BLEND",
                exact_match_available=False,
                blend_components=intermix_comps,
                reason=(
                    f"Standalone L{int(target.universal_level)} {target.primary_tone.value} tube unavailable in "
                    f"{manufacturer.name} — using verified same-brand 5:1 base + booster intermix ({im_parts_txt})."
                ),
            )

        # Unified real-substrate single vs unconstrained N-tube simplex optimization.
        # Compares baseline (single tube / named beige / 5:1 intermix) head-to-head against
        # the full compatible line on the exact client substrate — single tube wins on tie
        # in AUTO/MAX_3_TUBES; MULTI_TUBE explicitly surfaces the best >=2 tube mix.
        should_run_solver = (
            target_shade is not None
            and overall_classification != ServiceClassificationEnum.LIGHTENING
            and (
                eff_strategy != MixStrategyEnum.SINGLE_TUBE
                or is_closest_target_match
                or missing_secondary_tone
            )
        )
        if should_run_solver and target_shade is not None:
            # Determine primary dye stage & its real substrate for the optimizer
            opt_stage = next(
                (
                    s
                    for s in stages
                    if s.service_type != ServiceClassificationEnum.LIGHTENING
                    and any(p.product_type not in ("LIGHTENER", "CHELATING_TREATMENT", "FILLER") for p in s.products)
                    and "root shadow" not in (s.stage_description or "").lower()
                    and "depth anchor" not in (s.stage_description or "").lower()
                ),
                None,
            )
            if opt_stage is not None:
                opt_zone = (
                    assessment.roots
                    if HairRegionEnum.ROOTS in opt_stage.target_regions
                    else (
                        assessment.ends
                        if HairRegionEnum.ENDS in opt_stage.target_regions
                        else assessment.mid_lengths
                    )
                )
                opt_has_pre_light = any(
                    s.service_type == ServiceClassificationEnum.LIGHTENING
                    and opt_zone.region in s.target_regions
                    for s in stages
                )
                opt_dev_pct = (
                    float(opt_stage.developer.concentration_percent)
                    if opt_stage.developer
                    else 6.0
                )
                opt_raw = [
                    p
                    for p in opt_stage.products
                    if p.product_type not in ("LIGHTENER", "CHELATING_TREATMENT")
                ]
                opt_total_w = sum(
                    float(p.weight_grams if p.weight_grams is not None else p.parts)
                    for p in opt_raw
                ) or 1.0
                shades_by_id_opt = {s.id: s for s in shades if s.id is not None}

                # Lock clinical base components (grey-coverage Pure Natural / repigmentation Filler)
                # — but NEVER lock a heuristic 5:1 booster intermix so the solver can beat it!
                locked_list: list[tuple[str, str | None, int, str, float]] = []
                if not has_valid_intermix:
                    for p in opt_raw:
                        if p.product_type == "PURE_NATURAL" or p.is_pure_natural:
                            pw = float(p.weight_grams if p.weight_grams is not None else p.parts) / opt_total_w
                            if 0.0 < pw < 0.99:
                                ml = int(target.universal_level)
                                mi = target.tone_intensity.value
                                if p.shade_id and p.shade_id in shades_by_id_opt and shades_by_id_opt[p.shade_id].shade_mappings:
                                    mp = shades_by_id_opt[p.shade_id].shade_mappings[0]
                                    ml = int(mp.uhcr_level)
                                    mi = str(mp.tone_intensity or mi)
                                locked_list.append((ToneFamilyEnum.NATURAL.value, None, ml, mi, pw))
                        elif p.product_type == "FILLER":
                            pw = float(p.weight_grams if p.weight_grams is not None else p.parts) / opt_total_w
                            if 0.0 < pw < 0.99:
                                code_s = p.shade_code or ""
                                if target.primary_tone == ToneFamilyEnum.NATURAL:
                                    fp = ToneFamilyEnum.NATURAL.value
                                    fs = ToneFamilyEnum.GOLD.value if int(target.universal_level) >= 6 else None
                                else:
                                    fp = (
                                        ToneFamilyEnum.GOLD.value
                                        if ("/3" in code_s or ".3" in code_s)
                                        else ToneFamilyEnum.COPPER.value
                                    )
                                    fs = None
                                locked_list.append((fp, fs, int(target.universal_level), target.tone_intensity.value, pw))

                # Keep solver service_type aligned with the developer assigned to this stage
                opt_dev_name = (opt_stage.developer.developer_name.lower() if opt_stage.developer else "")
                opt_is_demi_dev = any(
                    tok in opt_dev_name for tok in ("emulsion", "color touch", "diactivateur", "vibrance")
                )
                opt_pref_svc = (
                    "DEMI_PERMANENT_COLOUR"
                    if opt_is_demi_dev
                    else (_service_type(target_shade) if prefer_demi else None)
                )
                opt_ctx = BowlSubstrateContext(
                    start_level=int(opt_zone.observed_level),
                    target_level=int(target.universal_level),
                    developer_pct=opt_dev_pct,
                    grey_percentage=float(opt_zone.grey_percentage),
                    porosity=opt_zone.porosity.value,
                    has_artificial_colour=opt_zone.existing_artificial_colour,
                    is_bleached=bool(getattr(opt_zone, "is_bleached", False) or opt_has_pre_light),
                    locked_components=tuple(locked_list),
                    prefer_demi=prefer_demi or opt_is_demi_dev,
                    prefer_highlift=prefer_highlift,
                    preferred_service_type=opt_pref_svc,
                    scale_precision_grams=float(scale_precision_grams),
                    bowl_grams=opt_total_w if opt_total_w >= 20.0 else 60.0,
                )
                blend_plan = solve_same_brand_blend(
                    shades=shades,
                    target=target,
                    prefer_highlift=prefer_highlift,
                    manufacturer_name=manufacturer.name,
                    substrate_context=opt_ctx,
                    mix_strategy=eff_strategy,
                )
            else:
                blend_plan = None

            if blend_plan is not None and blend_plan.components:
                original_stages_snapshot = list(stages)
                real_single_pred = cls._compute_spectral_prediction(
                    assessment=assessment,
                    target=target,
                    stages=original_stages_snapshot,
                    shades=shades,
                    target_shade=target_shade,
                    warnings=[],
                )
                rs_de = (
                    float(real_single_pred.predicted_delta_e00)
                    if real_single_pred.predicted_delta_e00 is not None
                    else 999.0
                )

                # Decide whether to replace the variable target slot (or entire 5:1 intermix)
                replace_entire_intermix = has_valid_intermix and len(blend_plan.components) >= 2
                is_single_upgrade = (
                    not blend_plan.is_multi_tube
                    and blend_plan.single_closest_shade is not None
                    and blend_plan.single_closest_shade.id != target_shade.id
                    and (blend_plan.single_closest_delta_e00 + 0.25 < rs_de)
                )
                can_try_blend = (blend_plan.is_multi_tube and len(blend_plan.components) >= 2) or is_single_upgrade

                if can_try_blend:
                    blend_comp_records: list[FallbackBlendComponent] = []
                    primary_stage_found = False
                    replaced_stage_indices: list[int] = []

                    for stg_idx, stg in enumerate(stages):
                        if stg.service_type == ServiceClassificationEnum.LIGHTENING:
                            continue
                        new_products: list[ProductComponentFormula] = []
                        replaced_in_stage = False
                        if replace_entire_intermix:
                            im_slots = [
                                p for p in stg.products if p.product_type in ("PURE_NATURAL", "SPECIAL_MIX")
                            ]
                            if len(im_slots) >= 2:
                                base_parts = sum((p.parts for p in im_slots), Decimal("0.0")) or Decimal("1.0")
                                base_grams = sum(
                                    ((p.weight_grams or Decimal("0.0")) for p in im_slots),
                                    Decimal("0.0"),
                                ) or Decimal("60.0")
                                new_products = [
                                    p for p in stg.products if p.product_type not in ("PURE_NATURAL", "SPECIAL_MIX")
                                ]
                                replaced_in_stage = True
                                used_g = Decimal("0.0")
                                used_p = Decimal("0.0")
                                used_pct = 0
                                stg_recs: list[FallbackBlendComponent] = []
                                for c_idx, (c_shade, frac) in enumerate(blend_plan.components):
                                    is_last = c_idx == len(blend_plan.components) - 1
                                    is_clr = _is_clear_diluent(c_shade)
                                    is_cor = _is_corrector_tube(c_shade)
                                    if is_last:
                                        c_g = max(Decimal("0.0"), (base_grams - used_g).quantize(Decimal("0.1")))
                                        c_p = max(Decimal("0.01"), (base_parts - used_p).quantize(Decimal("0.01")))
                                        c_pct = max(1, 100 - used_pct)
                                    else:
                                        step_d = (
                                            Decimal("0.5")
                                            if (is_cor or scale_precision_grams <= Decimal("0.5"))
                                            else Decimal("1.0")
                                        )
                                        raw_g = base_grams * Decimal(str(round(frac, 6)))
                                        c_g = ((raw_g / step_d).quantize(Decimal("1")) * step_d).quantize(Decimal("0.1"))
                                        c_p = max(Decimal("0.01"), (base_parts * Decimal(str(round(frac, 6)))).quantize(Decimal("0.01")))
                                        c_pct = max(1, int(round(frac * 100)))
                                        used_g += c_g
                                        used_p += c_p
                                        used_pct += c_pct
                                    note_txt = (
                                        f"Same-brand clear diluent ({c_pct}% share)."
                                        if is_clr
                                        else (
                                            f"Same-brand corrector micro-dose ({c_pct}% share)."
                                            if is_cor
                                            else f"Same-brand auto-blend ({c_pct}% share)."
                                        )
                                    )
                                    new_products.append(
                                        ProductComponentFormula(
                                            product_type="SPECIAL_MIX" if (is_cor or is_clr) else "SHADE",
                                            product_id=c_shade.product_id,
                                            product_name=f"{c_shade.shade_name} (Auto-Blend {c_pct}%)",
                                            shade_id=c_shade.id,
                                            shade_code=c_shade.shade_code,
                                            shade_name=c_shade.shade_name,
                                            parts=c_p,
                                            weight_grams=c_g,
                                            notes=note_txt,
                                        )
                                    )
                                    stg_recs.append(
                                        FallbackBlendComponent(
                                            shade_code=c_shade.shade_code,
                                            shade_name=c_shade.shade_name,
                                            percentage=c_pct,
                                            weight_grams=c_g,
                                        )
                                    )
                                if not primary_stage_found:
                                    blend_comp_records = stg_recs
                                    primary_stage_found = True
                        else:
                            for prod in stg.products:
                                # When replacing the target slot with a multi-tube blend, drop the
                                # heuristic secondary-tone booster because the optimizer already
                                # accounts for secondary_tone inside the bowl (avoids fighting 0/11
                                # or degrading a 100% 2-tube blend down to 89%).
                                is_heuristic_sec_booster = (
                                    not is_single_upgrade
                                    and prod.product_type == "SPECIAL_MIX"
                                    and bool(prod.notes)
                                    and (prod.notes or "").startswith("Secondary tone booster (")
                                )
                                if is_heuristic_sec_booster:
                                    continue
                                is_target_slot = (
                                    not prod.is_pure_natural
                                    and prod.product_type in ("SHADE", "MELT_GLAZE")
                                    and (
                                        (prod.shade_id is not None and prod.shade_id == target_shade.id)
                                        or prod.shade_code == target_shade.shade_code
                                    )
                                )
                                if not is_target_slot or replaced_in_stage:
                                    new_products.append(prod)
                                    continue
                                replaced_in_stage = True
                                base_parts = prod.parts
                                base_grams = prod.weight_grams or Decimal("60.0")
                                used_grams = Decimal("0.0")
                                used_parts = Decimal("0.0")
                                used_pct = 0
                                stage_blend_records: list[FallbackBlendComponent] = []

                                for c_idx, (c_shade, frac) in enumerate(blend_plan.components):
                                    is_last = c_idx == len(blend_plan.components) - 1
                                    is_clear_comp = _is_clear_diluent(c_shade)
                                    is_corrector_comp = _is_corrector_tube(c_shade)
                                    if is_last:
                                        c_grams = max(Decimal("0.0"), (base_grams - used_grams).quantize(Decimal("0.1")))
                                        c_parts = max(Decimal("0.01"), (base_parts - used_parts).quantize(Decimal("0.01")))
                                        c_pct = max(1, 100 - used_pct)
                                    else:
                                        frac_d = Decimal(str(round(frac, 6)))
                                        step_d = (
                                            Decimal("0.5")
                                            if (is_corrector_comp or scale_precision_grams <= Decimal("0.5"))
                                            else Decimal("1.0")
                                        )
                                        raw_g = base_grams * frac_d
                                        c_grams = ((raw_g / step_d).quantize(Decimal("1")) * step_d).quantize(Decimal("0.1"))
                                        c_parts = max(Decimal("0.01"), (base_parts * frac_d).quantize(Decimal("0.01")))
                                        c_pct = max(1, int(round(frac * 100)))
                                        used_grams += c_grams
                                        used_parts += c_parts
                                        used_pct += c_pct
                                    if is_single_upgrade:
                                        note_txt = f"Closest single shade on client substrate ({c_shade.shade_code})."
                                        disp_name = f"{c_shade.shade_name} (Best Single)"
                                    elif is_clear_comp:
                                        note_txt = f"Same-brand clear diluent ({c_pct}% share)."
                                        disp_name = f"{c_shade.shade_name} (Auto-Blend {c_pct}%)"
                                    elif is_corrector_comp:
                                        note_txt = f"Same-brand corrector micro-dose ({c_pct}% share)."
                                        disp_name = f"{c_shade.shade_name} (Auto-Blend {c_pct}%)"
                                    else:
                                        note_txt = f"Same-brand auto-blend ({c_pct}% share)."
                                        disp_name = f"{c_shade.shade_name} (Auto-Blend {c_pct}%)"
                                    new_products.append(
                                        ProductComponentFormula(
                                            product_type="SPECIAL_MIX" if (is_corrector_comp or is_clear_comp) else "SHADE",
                                            product_id=c_shade.product_id,
                                            product_name=disp_name,
                                            shade_id=c_shade.id,
                                            shade_code=c_shade.shade_code,
                                            shade_name=c_shade.shade_name,
                                            parts=c_parts,
                                            weight_grams=c_grams,
                                            notes=note_txt,
                                        )
                                    )
                                    stage_blend_records.append(
                                        FallbackBlendComponent(
                                            shade_code=c_shade.shade_code,
                                            shade_name=c_shade.shade_name,
                                            percentage=c_pct,
                                            weight_grams=c_grams,
                                        )
                                    )
                                if not primary_stage_found:
                                    blend_comp_records = stage_blend_records
                                    primary_stage_found = True

                        if replaced_in_stage:
                            updated_rules = list(stg.rules_applied)
                            if not is_single_upgrade and "TIER1_SAME_BRAND_BLEND" not in updated_rules:
                                updated_rules.append("TIER1_SAME_BRAND_BLEND")
                            if blend_plan.uses_cross_line_same_brand and "SAME_BRAND_CROSS_LINE" not in updated_rules:
                                updated_rules.append("SAME_BRAND_CROSS_LINE")
                            updated_instr = cls._rewrite_stage_weigh_instruction(
                                stg.application_instructions,
                                new_products,
                            )
                            stages[stg_idx] = stg.model_copy(
                                update={
                                    "products": new_products,
                                    "rules_applied": updated_rules,
                                    "application_instructions": updated_instr,
                                }
                            )
                            replaced_stage_indices.append(stg_idx)

                    if primary_stage_found and blend_comp_records:
                        real_blend_pred = cls._compute_spectral_prediction(
                            assessment=assessment,
                            target=target,
                            stages=stages,
                            shades=shades,
                            target_shade=target_shade,
                            warnings=[],
                        )
                        rb_de = (
                            float(real_blend_pred.predicted_delta_e00)
                            if real_blend_pred.predicted_delta_e00 is not None
                            else 999.0
                        )
                        # Decision #4: Single tube wins on tie in AUTO/MAX_3_TUBES;
                        # explicit MULTI_TUBE returns best >=2 tube mix when matching or better.
                        accept_mix = (
                            (eff_strategy == MixStrategyEnum.MULTI_TUBE and not is_single_upgrade and rb_de <= rs_de + 0.10)
                            or (is_single_upgrade and rb_de + 0.25 < rs_de)
                            or (not is_single_upgrade and rb_de + 0.15 < rs_de)
                        )
                        if accept_mix:
                            for stg_idx in replaced_stage_indices:
                                stg = stages[stg_idx]
                                synced_products: list[ProductComponentFormula] = []
                                for prod in stg.products:
                                    if prod.notes and (
                                        prod.notes.startswith("Same-brand auto-blend (")
                                        or prod.notes.startswith("Same-brand corrector micro-dose (")
                                        or prod.notes.startswith("Same-brand clear diluent (")
                                    ):
                                        pct_prefix = prod.notes.split(").")[0]
                                        prod = prod.model_copy(
                                            update={
                                                "notes": (
                                                    f"{pct_prefix}, ΔE₀₀ {rb_de:.1f} vs target; "
                                                    f"baseline {target_shade.shade_code} was ΔE₀₀ {rs_de:.1f})."
                                                )
                                            }
                                        )
                                    synced_products.append(prod)
                                # Merge duplicate tubes sharing (product_id, shade_code) within one bowl
                                # (e.g. solver blend + appended secondary-tone booster both picking 0-55).
                                merged_products: list[ProductComponentFormula] = []
                                merged_idx: dict[tuple[object, str], int] = {}
                                for mp in synced_products:
                                    m_key = (mp.product_id, (mp.shade_code or "").strip().upper())
                                    if m_key[1] and m_key in merged_idx:
                                        existing_i = merged_idx[m_key]
                                        prev = merged_products[existing_i]
                                        comb_w = (
                                            (prev.weight_grams or Decimal("0.0"))
                                            + (mp.weight_grams or Decimal("0.0"))
                                        ).quantize(Decimal("0.1"))
                                        comb_p = (prev.parts + mp.parts).quantize(Decimal("0.01"))
                                        comb_note = (
                                            f"{prev.notes} + {mp.notes}"
                                            if (prev.notes and mp.notes and mp.notes not in prev.notes)
                                            else (prev.notes or mp.notes)
                                        )
                                        merged_products[existing_i] = prev.model_copy(
                                            update={
                                                "weight_grams": comb_w,
                                                "parts": comb_p,
                                                "notes": comb_note,
                                            }
                                        )
                                    else:
                                        if m_key[1]:
                                            merged_idx[m_key] = len(merged_products)
                                        merged_products.append(mp)
                                # Rescale developer to match the final poured tube weight when a
                                # heuristic secondary-tone booster was dropped (preserves exact 1:1 / 1:1.5 / 1:2 ratio).
                                updated_dev = stg.developer
                                orig_stg = original_stages_snapshot[stg_idx]
                                if updated_dev is not None and orig_stg.developer is not None:
                                    orig_tube_g = sum(
                                        (
                                            p.weight_grams or Decimal("0.0")
                                            for p in orig_stg.products
                                            if p.product_type not in ("LIGHTENER", "CHELATING_TREATMENT")
                                        ),
                                        Decimal("0.0"),
                                    )
                                    new_tube_g = sum(
                                        (
                                            p.weight_grams or Decimal("0.0")
                                            for p in merged_products
                                            if p.product_type not in ("LIGHTENER", "CHELATING_TREATMENT")
                                        ),
                                        Decimal("0.0"),
                                    )
                                    orig_dev_g = orig_stg.developer.weight_grams or Decimal("0.0")
                                    if (
                                        orig_tube_g > Decimal("0.0")
                                        and new_tube_g > Decimal("0.0")
                                        and orig_dev_g > Decimal("0.0")
                                        and new_tube_g != orig_tube_g
                                    ):
                                        ratio = orig_dev_g / orig_tube_g
                                        scaled_dev_g = (new_tube_g * ratio).quantize(Decimal("0.1"))
                                        orig_parts = sum((p.parts for p in orig_stg.products), Decimal("0.0"))
                                        new_parts = sum((p.parts for p in merged_products), Decimal("0.0"))
                                        scaled_dev_p = (
                                            (new_parts * (orig_stg.developer.parts / orig_parts)).quantize(Decimal("0.01"))
                                            if orig_parts > Decimal("0.0")
                                            else updated_dev.parts
                                        )
                                        updated_dev = updated_dev.model_copy(
                                            update={"weight_grams": scaled_dev_g, "parts": scaled_dev_p}
                                        )
                                updated_instructions = stg.application_instructions
                                if updated_instructions and "Step 2 • DIGITAL SCALE MIXING:" in updated_instructions:
                                    updated_mix_summary = " + ".join(
                                        f"{p.weight_grams}g of {p.shade_code or p.product_name}"
                                        for p in merged_products
                                    )
                                    updated_dev_text = (
                                        f"{updated_dev.weight_grams:g}g"
                                        if updated_dev is not None and updated_dev.weight_grams is not None
                                        else ""
                                    )
                                    updated_dev_name = (
                                        updated_dev.developer_name
                                        if updated_dev is not None and updated_dev.developer_name
                                        else "developer"
                                    )
                                    new_step2 = (
                                        f"Step 2 • DIGITAL SCALE MIXING: Place bowl on digital scale, tare to 0.0g. "
                                        f"Weigh {updated_mix_summary} and {updated_dev_text} of {updated_dev_name} "
                                        f"({stg.mixing_ratio_text} ratio). Whisk with colour whisk until completely homogeneous."
                                    )
                                    updated_instructions = "\n".join(
                                        new_step2 if line.startswith("Step 2 • DIGITAL SCALE MIXING:") else line
                                        for line in updated_instructions.splitlines()
                                    )
                                stages[stg_idx] = stg.model_copy(
                                    update={
                                        "products": merged_products,
                                        "developer": updated_dev,
                                        "application_instructions": updated_instructions,
                                    }
                                )

                            stages_by_num = {s.stage_number: s for s in stages}
                            region_plans = [
                                rp.model_copy(
                                    update={
                                        "stages": [
                                            stages_by_num.get(st.stage_number, st)
                                            for st in rp.stages
                                        ]
                                    }
                                )
                                for rp in region_plans
                            ]
                            if is_single_upgrade:
                                new_sh = blend_plan.components[0][0]
                                target_shade = new_sh
                                fallback_rec = BrandFallbackRecommendation(
                                    tier="SINGLE_CLOSEST",
                                    exact_match_available=not is_closest_target_match,
                                    same_brand_delta_e00=round(rb_de, 2),
                                    single_closest_delta_e00=round(rb_de, 2),
                                    reason=(
                                        f"Selected closest single shade {new_sh.shade_code} "
                                        f"({new_sh.shade_name}) on client canvas (ΔE₀₀ {rb_de:.1f} vs {rs_de:.1f})."
                                    ),
                                )
                            else:
                                # Sync banner blend_components with ALL poured tubes in the primary
                                # dye stage (including any appended secondary-tone boosters like 0/11).
                                if replaced_stage_indices:
                                    p_prods = [
                                        p
                                        for p in stages[replaced_stage_indices[0]].products
                                        if (p.weight_grams or Decimal("0.0")) > Decimal("0.0")
                                    ]
                                    tot_g = sum(
                                        (p.weight_grams or Decimal("0.0") for p in p_prods),
                                        Decimal("0.0"),
                                    )
                                    if p_prods and tot_g > Decimal("0.0"):
                                        synced_recs: list[FallbackBlendComponent] = []
                                        pct_used = 0
                                        for idx_p, prod_p in enumerate(p_prods):
                                            wg = prod_p.weight_grams or Decimal("0.0")
                                            if idx_p == len(p_prods) - 1:
                                                p_pct = max(1, 100 - pct_used)
                                            else:
                                                p_pct = max(1, int(round(float(wg / tot_g) * 100.0)))
                                                pct_used += p_pct
                                            synced_recs.append(
                                                FallbackBlendComponent(
                                                    shade_code=prod_p.shade_code or prod_p.product_name,
                                                    shade_name=prod_p.shade_name or prod_p.product_name,
                                                    percentage=p_pct,
                                                    weight_grams=wg,
                                                )
                                            )
                                        blend_comp_records = synced_recs
                                parts_txt = " + ".join(
                                    f"{c.percentage}% {c.shade_code}" for c in blend_comp_records
                                )
                                cross_txt = (
                                    f" Combines same-brand lines within {blend_plan.service_type} — verify bowl consistency."
                                    if blend_plan.uses_cross_line_same_brand
                                    else ""
                                )
                                exact_reason = (
                                    f"Same-brand {len(blend_comp_records)}-tube blend ({parts_txt}) "
                                    f"shifts ΔE₀₀ {rs_de:.1f} → {rb_de:.1f}.{cross_txt}"
                                )
                                fallback_rec = BrandFallbackRecommendation(
                                    tier="SAME_BRAND_BLEND",
                                    exact_match_available=not is_closest_target_match and not missing_secondary_tone,
                                    same_brand_delta_e00=round(rb_de, 2),
                                    single_closest_delta_e00=round(rs_de, 2),
                                    blend_components=blend_comp_records,
                                    reason=exact_reason,
                                )
                                warnings.append(f"Tier 1 Same-Brand Auto-Blend: {exact_reason}")
                                if blend_plan.uses_cross_line_same_brand:
                                    warnings.append(
                                        f"Same-brand cross-line bowl ({blend_plan.product_line_name}): "
                                        f"both lines share {blend_plan.service_type} chemistry."
                                    )
                        else:
                            # Revert cleanly — single tube wins ties!
                            stages = original_stages_snapshot
                            if not has_valid_intermix and (is_closest_target_match or rs_de > 1.5):
                                fallback_rec = BrandFallbackRecommendation(
                                    tier="SINGLE_CLOSEST",
                                    exact_match_available=False,
                                    same_brand_delta_e00=round(rs_de, 2),
                                    single_closest_delta_e00=round(rs_de, 2),
                                    reason=(
                                        f"Exact L{int(target.universal_level)} {target.primary_tone.value}"
                                        f"{f'/{target.secondary_tone.value}' if target.secondary_tone else ''} "
                                        f"tube unavailable — using closest single shade {target_shade.shade_code} "
                                        f"(ΔE₀₀ {rs_de:.1f})."
                                    ),
                                )
                elif not has_valid_intermix:
                    actual_de = rs_de
                    if is_closest_target_match or actual_de > 1.5:
                        fallback_rec = BrandFallbackRecommendation(
                            tier="SINGLE_CLOSEST",
                            exact_match_available=False,
                            same_brand_delta_e00=round(actual_de, 2),
                            single_closest_delta_e00=round(actual_de, 2),
                            reason=(
                                f"Exact L{int(target.universal_level)} {target.primary_tone.value}"
                                f"{f'/{target.secondary_tone.value}' if target.secondary_tone else ''} "
                                f"tube unavailable — using closest single shade {target_shade.shade_code} "
                                f"(ΔE₀₀ {actual_de:.1f})."
                            ),
                        )

        # -------------------------------------------------------------------
        # Step 6b: Product & Developer Safety Rule Verification on Stages
        # -------------------------------------------------------------------
        has_wellaplex = any(
            "wellaplex" in (p.product_name or "").lower()
            or "wellaplex" in (p.shade_name or "").lower()
            for stg in stages
            for p in stg.products
        )
        region_inputs = {
            HairRegionEnum.ROOTS: assessment.roots,
            HairRegionEnum.MID_LENGTHS: assessment.mid_lengths,
            HairRegionEnum.ENDS: assessment.ends,
        }
        for stg in stages:
            dev_pct = stg.developer.concentration_percent if stg.developer else Decimal("0.0")
            stage_on_scalp = any(
                region_inputs[reg].is_on_scalp
                for reg in stg.target_regions
                if reg in region_inputs
            )
            for prod in stg.products:
                family_probe = f"{prod.product_name or ''} {prod.shade_name or ''}".strip()
                prod_checks = SafetyValidationService.validate_product_and_application_rules(
                    product_family=family_probe,
                    service_type=stg.service_type.value,
                    developer_percentage=dev_pct,
                    is_on_scalp=stage_on_scalp,
                    has_wellaplex=has_wellaplex,
                )
                for chk in prod_checks:
                    safety_checks.append(chk)
                    if chk.status == SafetyStatusEnum.BLOCKED:
                        blocking_reasons.append(chk.blocked_reason or chk.detail)
                        return FormulationResultResponse(
                            status=FormulationResultStatusEnum.BLOCKED,
                            market=assessment.market,
                            manufacturer_id=manufacturer.id,
                            manufacturer_name=manufacturer.name,
                            catalogue_version_id=catalogue_version.id,
                            assessment_id=assessment.assessment_id,
                            target_colour_id=target.target_colour_id,
                            service_classification=overall_classification,
                            stages=[],
                            regions=[],
                            safety_checks=safety_checks,
                            warnings=blocking_reasons,
                            missing_information=[],
                        )

        # Determine final status
        closest_primary_shifted = False
        target_shade_used = target_shade is not None and any(
            p.shade_id == target_shade.id or (target_shade.shade_code and p.shade_code == target_shade.shade_code)
            for st in stages
            for p in st.products
        )
        if (
            is_closest_target_match
            and target_shade is not None
            and target_shade_used
            and target_shade.shade_mappings
            and target_shade.shade_mappings[0].primary_tone != target.primary_tone.value
        ):
            closest_primary_shifted = True
            warnings.append(
                f"Primary tone fallback: requested {target.primary_tone.value} at Level {int(target.universal_level)} "
                f"is unavailable in {manufacturer.name}; substituted {target_shade.shade_code} "
                f"({target_shade.shade_mappings[0].primary_tone}). Verify visually via strand test."
            )

        if (
            safety_status == SafetyStatusEnum.NEEDS_ASSESSMENT
            or any(c.status == SafetyStatusEnum.NEEDS_ASSESSMENT for c in safety_checks)
            or safety_status == SafetyStatusEnum.WARNING
            or closest_primary_shifted
        ):
            final_status = FormulationResultStatusEnum.REQUIRES_PROFESSIONAL_REVIEW
        else:
            final_status = FormulationResultStatusEnum.ELIGIBLE_FOR_REVIEW

        # Build predicted result via Kubelka-Munk spectral simulation
        predicted_result = cls._compute_spectral_prediction(
            assessment=assessment,
            target=target,
            stages=stages,
            shades=shades,
            target_shade=target_shade,
            warnings=warnings,
            manufacturer_name=manufacturer.name,
        )

        # Stamp explicit bowl-level provenance and per-tube colorimetric swatch metadata
        stages = cls._enrich_stages_metadata(
            stages=stages,
            shades=shades,
            manufacturer=manufacturer,
            target=target,
        )
        stamped_by_num = {s.stage_number: s for s in stages}
        region_plans = [
            rp.model_copy(
                update={
                    "stages": [stamped_by_num.get(st.stage_number, st) for st in rp.stages]
                }
            )
            for rp in region_plans
        ]

        if fallback_rec is not None:
            meta_by_code: dict[str, tuple[str | None, str | None]] = {}
            for stg in stages:
                for p in stg.products:
                    if p.shade_code:
                        meta_by_code.setdefault(p.shade_code, (p.swatch_hex, p.component_role))
            enriched_comps = [
                c.model_copy(
                    update={
                        "swatch_hex": c.swatch_hex or meta_by_code.get(c.shade_code, (None, None))[0],
                        "component_role": c.component_role or meta_by_code.get(c.shade_code, (None, None))[1],
                    }
                )
                for c in fallback_rec.blend_components
            ]
            fallback_rec = fallback_rec.model_copy(
                update={
                    "same_brand_delta_e00": (
                        predicted_result.predicted_delta_e00
                        if predicted_result.predicted_delta_e00 is not None
                        else fallback_rec.same_brand_delta_e00
                    ),
                    "blend_components": enriched_comps,
                }
            )

        return FormulationResultResponse(
            status=final_status,
            market=assessment.market,
            manufacturer_id=manufacturer.id,
            manufacturer_name=manufacturer.name,
            catalogue_version_id=catalogue_version.id,
            assessment_id=assessment.assessment_id,
            target_colour_id=target.target_colour_id,
            service_classification=overall_classification,
            stages=stages,
            regions=region_plans,
            shared_regional_formulation=shared_reg,
            safety_checks=safety_checks,
            warnings=warnings,
            missing_information=[],
            predicted_result=predicted_result,
            source_references=list(set(source_refs)),
            technique=technique or "ALL_OVER",
            exposed_underlying_pigment=exposed_nrp,
            counter_toner_recommendation=counter_toner_rec,
            fallback_recommendation=fallback_rec,
        )

    # -----------------------------------------------------------------------
    # Helper: Product & Shade Resolution
    # -----------------------------------------------------------------------

    @staticmethod
    def _is_demi_shade(shade: ManufacturerShade | None) -> bool:
        """Returns True when a shade belongs to a DEMI_PERMANENT_COLOUR product line."""
        if shade is None:
            return False
        prod = getattr(shade, "product", None)
        pline = getattr(prod, "product_line", None) if prod is not None else None
        svc = getattr(pline, "service_type", None) if pline is not None else None
        if svc is not None and hasattr(svc, "value"):
            svc = svc.value
        return str(svc or "").upper() == "DEMI_PERMANENT_COLOUR"

    @staticmethod
    def _is_additive_or_lightener(shade: ManufacturerShade) -> bool:
        """Returns True for boosters, correctors, special mixes, and lighteners."""
        code_upper = (shade.shade_code or "").strip().upper()
        name_lower = (shade.shade_name or "").lower()
        if any(tok in name_lower for tok in ("blondor", "lightener", "lifting reinforcer", "booster", "neutraliser", "neutralizer", "corrector")):
            return True
        if code_upper.startswith(("0/", "0-", "0.", "E-", "L-")) or code_upper in (
            "000SSS", "0SP", "PASTELFIER", "CLEAR", "RB", "410", "7000", "2000",
            "BLUE", "GREEN", "VIOLET", "RED", "SILVER", "YELLOW", "ORANGE",
        ):
            return True
        if shade.shade_mappings:
            cf = shade.shade_mappings[0].colour_family
            if cf in ("CORRECTOR", "SPECIAL_MIX"):
                return True
        return False

    _TONE_SIMILARITY: dict[str, tuple[str, ...]] = {
        "COPPER": ("ORANGE", "RED", "GOLD", "MAHOGANY"),
        "ORANGE": ("COPPER", "RED", "GOLD"),
        "RED": ("COPPER", "MAHOGANY", "VIOLET", "PINK"),
        "GOLD": ("YELLOW", "COPPER", "BEIGE", "NATURAL"),
        "YELLOW": ("GOLD", "BEIGE", "NATURAL"),
        "ASH": ("PEARL", "BLUE", "GREEN", "BEIGE", "NATURAL"),
        "PEARL": ("ASH", "VIOLET", "BLUE", "BEIGE"),
        "BLUE": ("ASH", "PEARL", "GREEN"),
        "GREEN": ("ASH", "BEIGE", "BLUE", "NATURAL"),
        "VIOLET": ("PEARL", "MAHOGANY", "RED", "PINK", "ASH"),
        "MAHOGANY": ("RED", "VIOLET", "COPPER", "BEIGE"),
        "BEIGE": ("NATURAL", "GOLD", "ASH", "PEARL"),
        "PINK": ("RED", "VIOLET", "MAHOGANY"),
        "NATURAL": ("BEIGE", "GOLD", "ASH"),
    }

    @classmethod
    def _find_closest_target_shade(
        cls,
        shades: list[ManufacturerShade],
        target: TargetColourInput,
        prefer_highlift: bool = False,
        prefer_demi: bool = False,
    ) -> ManufacturerShade | None:
        """Finds the closest non-additive catalogue shade when an exact match is absent."""
        target_lvl = int(target.universal_level)
        req_primary = target.primary_tone.value
        req_secondary = target.secondary_tone.value if target.secondary_tone else None
        similar_tones = cls._TONE_SIMILARITY.get(req_primary, ())

        candidates: list[tuple[int, ManufacturerShade]] = []
        for s in shades:
            if cls._is_additive_or_lightener(s) or not s.shade_mappings:
                continue
            m = s.shade_mappings[0]
            lvl_diff = abs(int(m.uhcr_level) - target_lvl)
            if lvl_diff > 2:
                continue

            score = 0
            if m.primary_tone == req_primary:
                score += 90 - lvl_diff * 20
            elif m.secondary_tone == req_primary:
                score += 82 - lvl_diff * 18
            elif m.primary_tone in similar_tones:
                rank = similar_tones.index(m.primary_tone)
                score += 78 - rank * 6 - lvl_diff * 20
            elif m.primary_tone == ToneFamilyEnum.NATURAL.value:
                score += 42 - lvl_diff * 15
            else:
                score += 20 - lvl_diff * 10

            if req_secondary and req_secondary in (m.primary_tone, m.secondary_tone):
                score += 10
            if m.tone_intensity == target.tone_intensity.value:
                score += 8
            if req_primary == ToneFamilyEnum.BEIGE.value:
                if "beige" in (s.shade_name or "").lower():
                    score += 16
                elif m.primary_tone == ToneFamilyEnum.NATURAL.value and m.secondary_tone in (
                    ToneFamilyEnum.GOLD.value,
                    ToneFamilyEnum.ASH.value,
                    ToneFamilyEnum.PEARL.value,
                ):
                    score += 12

            is_hl = m.colour_family in ("SPECIAL_BLONDE", "HIGH_LIFT") or any(
                s.shade_code.startswith(pre) for pre in ("12/", "12-", "11.", "12.", "13.")
            )
            if prefer_highlift and is_hl:
                score += 20
            elif not prefer_highlift and (is_hl or m.colour_family == "PASTEL"):
                score -= 15

            is_demi = cls._is_demi_shade(s)
            if prefer_demi and is_demi and not is_hl:
                score += 20
            elif not prefer_demi and is_demi:
                score -= 20

            candidates.append((score, s))

        if not candidates:
            # Widen search across all universal levels so real catalogues never emit placeholder codes
            for s in shades:
                if cls._is_additive_or_lightener(s) or not s.shade_mappings:
                    continue
                m = s.shade_mappings[0]
                lvl_diff = abs(int(m.uhcr_level) - target_lvl)
                score = -lvl_diff * 25
                if m.primary_tone == req_primary:
                    score += 90
                elif m.secondary_tone == req_primary:
                    score += 80
                elif m.primary_tone in similar_tones:
                    score += 70 - similar_tones.index(m.primary_tone) * 6
                elif m.primary_tone == ToneFamilyEnum.NATURAL.value:
                    score += 40
                if req_secondary and req_secondary in (m.primary_tone, m.secondary_tone):
                    score += 10
                is_demi = cls._is_demi_shade(s)
                if prefer_demi and is_demi:
                    score += 20
                elif not prefer_demi and is_demi:
                    score -= 20
                candidates.append((score, s))
        if not candidates:
            return None
        candidates.sort(key=lambda item: item[0], reverse=True)
        return candidates[0][1]

    @staticmethod
    def _make_target_shade_component(
        target_shade: ManufacturerShade | None,
        target_lvl: int,
        parts: Decimal,
        weight_grams: Decimal,
        is_closest_match: bool = False,
        closest_note: str | None = None,
        product_type: str = "SHADE",
        fallback_name: str = "Target Shade",
        default_notes: str | None = None,
    ) -> ProductComponentFormula:
        """Builds a target shade ProductComponentFormula with clear closest-shade labelling."""
        if target_shade is None:
            return ProductComponentFormula(
                product_type=product_type,
                product_id=None,
                product_name=fallback_name,
                shade_id=None,
                shade_code=f"{target_lvl}/xx",
                shade_name=fallback_name,
                parts=parts,
                weight_grams=weight_grams,
                notes=default_notes,
            )

        display_name = (
            f"{target_shade.shade_name} (Closest Shade)"
            if is_closest_match
            else target_shade.shade_name
        )
        return ProductComponentFormula(
            product_type=product_type,
            product_id=target_shade.product_id,
            product_name=display_name,
            shade_id=target_shade.id,
            shade_code=target_shade.shade_code,
            shade_name=display_name,
            parts=parts,
            weight_grams=weight_grams,
            notes=closest_note if is_closest_match else default_notes,
        )

    @classmethod
    def _resolve_products(
        cls,
        shades: list[ManufacturerShade],
        rules: list[ProductRule],
        target: TargetColourInput,
        prefer_highlift: bool = False,
        prefer_demi: bool = False,
    ) -> tuple[
        ManufacturerShade | None,
        ManufacturerShade | None,
        ManufacturerShade | None,
        ManufacturerShade | None,
        bool,
    ]:
        """Resolves target shade (or closest available match), Pure Natural, and Special Mix."""
        target_shade: ManufacturerShade | None = None
        pure_natural_shade: ManufacturerShade | None = None
        special_mix_shade: ManufacturerShade | None = None
        lightener_prod: ManufacturerShade | None = None
        is_closest_match = False

        target_lvl = int(target.universal_level)

        target_candidates: list[tuple[int, ManufacturerShade]] = []
        pure_natural_candidates: list[tuple[int, ManufacturerShade]] = []
        special_mix_candidates: list[tuple[int, ManufacturerShade]] = []

        for s in shades:
            s_name = (s.shade_name or "").lower()
            # Check for lightener
            if (
                "blondor" in s_name or "lighten" in s_name
            ) and lightener_prod is None:
                lightener_prod = s

            if s.shade_mappings:
                m = s.shade_mappings[0]

                # Special Mix / Corrector matching
                if (
                    (s.shade_code.startswith("0/") or m.colour_family in ("SPECIAL_MIX", "CORRECTOR"))
                    and s.shade_code not in ("0/00", "0-00", "0.00", "000SSS", "0SP", "Pastelfier")
                    and m.primary_tone == target.primary_tone.value
                ):
                    sm_score = 10
                    if (
                        target.secondary_tone is not None
                        and m.secondary_tone == target.secondary_tone.value
                    ):
                        sm_score += 20
                    if cls._is_demi_shade(s) and not prefer_demi:
                        sm_score -= 15
                    elif cls._is_demi_shade(s) and prefer_demi:
                        sm_score += 5
                    special_mix_candidates.append((sm_score, s))

                # Skip additive-only tubes (correctors, boosters, special mix, lighteners)
                # when selecting standalone target shades or pure natural bases.
                if cls._is_additive_or_lightener(s):
                    continue

                # Pure Natural candidates
                if (
                    m.uhcr_level == target_lvl
                    and m.primary_tone == ToneFamilyEnum.NATURAL.value
                    and m.secondary_tone is None
                ):
                    pn_score = 10
                    if s.shade_code in (f"{target_lvl}/0", f"{target_lvl}.0", f"{target_lvl}-0", f"{target_lvl}/", str(target_lvl)):
                        pn_score += 20
                    if cls._is_demi_shade(s):
                        pn_score -= 20
                    pure_natural_candidates.append((pn_score, s))

                # Target shade candidate matching
                if m.uhcr_level == target_lvl and m.primary_tone == target.primary_tone.value:
                    score = 10
                    if (target.secondary_tone is None and m.secondary_tone is None) or (
                        target.secondary_tone is not None
                        and m.secondary_tone == target.secondary_tone.value
                    ):
                        score += 20
                    elif (
                        target.secondary_tone is not None
                        and m.secondary_tone in ("COPPER", "RED")
                        and target.secondary_tone.value in ("COPPER", "RED")
                    ):
                        # European charts (/4) commonly tag Red-Copper interchangeably as RED
                        score += 16

                    # Match intensity
                    if m.tone_intensity == target.tone_intensity.value:
                        score += 15
                    # Penalize double digit depth (e.g. 77/xx) if standard intensity requested
                    if target.tone_intensity == ToneIntensityEnum.STANDARD and (
                        s.shade_code.startswith(f"{target_lvl}/")
                        or s.shade_code.startswith(f"{target_lvl}.")
                        or s.shade_code.startswith(f"{target_lvl}-")
                    ):
                        score += 5

                    is_hl = m.colour_family in ("SPECIAL_BLONDE", "HIGH_LIFT") or any(
                        s.shade_code.startswith(pre) for pre in ("12/", "12-", "11.", "12.", "13.")
                    )
                    if prefer_highlift:
                        if is_hl:
                            score += 25
                    else:
                        if is_hl or m.colour_family == "PASTEL":
                            score -= 15

                    is_demi = cls._is_demi_shade(s)
                    if prefer_demi and is_demi and not is_hl:
                        score += 20
                    elif not prefer_demi and is_demi:
                        score -= 25

                    target_candidates.append((score, s))

        if target_candidates:
            target_candidates.sort(key=lambda x: x[0], reverse=True)
            target_shade = target_candidates[0][1]

        if pure_natural_candidates:
            # Prefer a Pure Natural from the same product line / source document as target_shade
            def _pn_key(item: tuple[int, ManufacturerShade]) -> int:
                sc, cand = item
                if target_shade is not None and getattr(cand, "source_document_id", None) == getattr(target_shade, "source_document_id", None):
                    sc += 15
                return sc

            pure_natural_candidates.sort(key=_pn_key, reverse=True)
            pure_natural_shade = pure_natural_candidates[0][1]

        if special_mix_candidates:
            special_mix_candidates.sort(key=lambda x: x[0], reverse=True)
            special_mix_shade = special_mix_candidates[0][1]

        # Fallback for target shade: find any non-additive shade matching level and primary tone
        if target_shade is None:
            for s in sorted(shades, key=lambda sh: 0 if (cls._is_demi_shade(sh) == prefer_demi) else 1):
                if cls._is_additive_or_lightener(s):
                    continue
                if s.shade_mappings:
                    m = s.shade_mappings[0]
                    if m.uhcr_level == target_lvl and m.primary_tone == target.primary_tone.value:
                        target_shade = s
                        break

        # If still missing, resolve the closest available shade across tone affinity / adjacent level
        if target_shade is None:
            closest = cls._find_closest_target_shade(
                shades, target, prefer_highlift=prefer_highlift, prefer_demi=prefer_demi
            )
            if closest is not None:
                target_shade = closest
                is_closest_match = True

        # Fallback for pure natural shade
        if pure_natural_shade is None:
            for s in sorted(shades, key=lambda sh: 1 if cls._is_demi_shade(sh) else 0):
                if cls._is_additive_or_lightener(s):
                    continue
                if s.shade_mappings:
                    m = s.shade_mappings[0]
                    if m.uhcr_level == target_lvl and (
                        m.primary_tone == ToneFamilyEnum.NATURAL.value
                        or s.shade_code.endswith(("/0", ".0", "-0", "/"))
                    ):
                        pure_natural_shade = s
                        break

        return target_shade, pure_natural_shade, special_mix_shade, lightener_prod, is_closest_match

    @classmethod
    def _should_use_booster_intermix(
        cls,
        target: TargetColourInput,
        target_shade: ManufacturerShade | None,
        pure_natural_shade: ManufacturerShade | None,
        special_mix_shade: ManufacturerShade | None,
        is_closest_target_match: bool,
    ) -> bool:
        """Returns True when a 5:1 Pure Natural + Special Mix/Corrector intermix gives a truer tone than fallback."""
        if pure_natural_shade is None or special_mix_shade is None:
            return False
        if target_shade is None:
            return True
        if is_closest_target_match and target_shade.shade_mappings:
            return target_shade.shade_mappings[0].primary_tone != target.primary_tone.value
        return False

    @staticmethod
    def _build_booster_intermix_products(
        pure_natural_shade: ManufacturerShade,
        booster_shade: ManufacturerShade,
        target: TargetColourInput,
        base_grams: Decimal,
    ) -> list[ProductComponentFormula]:
        """Builds a verified 5:1 Pure Natural + concentrated Special Mix / Corrector formula."""
        nat_grams = (base_grams * Decimal("0.8333")).quantize(Decimal("0.1"))
        mix_grams = (base_grams - nat_grams).quantize(Decimal("0.1"))
        return [
            ProductComponentFormula(
                product_type="PURE_NATURAL",
                product_id=pure_natural_shade.product_id,
                product_name=pure_natural_shade.shade_name,
                shade_id=pure_natural_shade.id,
                shade_code=pure_natural_shade.shade_code,
                shade_name=pure_natural_shade.shade_name,
                parts=Decimal("0.83"),
                weight_grams=nat_grams,
                is_pure_natural=True,
                notes="Custom 5:1 Intermix base depth.",
            ),
            ProductComponentFormula(
                product_type="SPECIAL_MIX",
                product_id=booster_shade.product_id,
                product_name=booster_shade.shade_name,
                shade_id=booster_shade.id,
                shade_code=booster_shade.shade_code,
                shade_name=booster_shade.shade_name,
                parts=Decimal("0.17"),
                weight_grams=mix_grams,
                notes=f"Custom 5:1 Intermix concentrated {target.primary_tone.value} booster.",
            ),
        ]

    @classmethod
    def _find_secondary_modifier(
        cls,
        shades: list[ManufacturerShade],
        target: TargetColourInput,
        target_shade: ManufacturerShade | None,
    ) -> ManufacturerShade | None:
        """
        Finds a verified Special Mix / Corrector booster when ``target.secondary_tone``
        is requested but ``target_shade`` is single-tone.
        """
        if (
            target.secondary_tone is None
            or target.secondary_tone in (ToneFamilyEnum.NATURAL, target.primary_tone)
            or target_shade is None
            or not target_shade.shade_mappings
        ):
            return None

        if target_shade.shade_mappings[0].secondary_tone == target.secondary_tone.value:
            return None
        if (
            target.secondary_tone.value in ("COPPER", "RED")
            and target_shade.shade_mappings[0].secondary_tone in ("COPPER", "RED")
        ):
            return None

        sec_val = target.secondary_tone.value
        equiv = ("COPPER", "RED", "ORANGE") if sec_val in ("COPPER", "RED") else (sec_val,)
        for cand_s in shades:
            if not cls._is_additive_or_lightener(cand_s) or not cand_s.shade_mappings:
                continue
            if cand_s.shade_code in ("0/00", "0-00", "0.00", "000SSS", "0SP", "Pastelfier"):
                continue
            cm = cand_s.shade_mappings[0]
            if cm.colour_family in ("CORRECTOR", "SPECIAL_MIX") and cm.primary_tone in equiv:
                return cand_s
        return None

    @staticmethod
    def _append_secondary_modifier(
        products: list[ProductComponentFormula],
        sec_mod: ManufacturerShade | None,
        target: TargetColourInput,
        bowl_grams: Decimal,
    ) -> None:
        """Appends a secondary tone booster without altering primary tube identity."""
        if sec_mod is None or target.secondary_tone is None:
            return
        if any(p.shade_id == sec_mod.id or p.shade_code == sec_mod.shade_code for p in products):
            return
        products.append(
            ProductComponentFormula(
                product_type="SPECIAL_MIX",
                product_id=sec_mod.product_id,
                product_name=sec_mod.shade_name,
                shade_id=sec_mod.id,
                shade_code=sec_mod.shade_code,
                shade_name=sec_mod.shade_name,
                parts=Decimal("0.15"),
                weight_grams=(bowl_grams * Decimal("0.15")).quantize(Decimal("0.1")),
                notes=f"Secondary tone booster ({target.secondary_tone.value}) for exact reflect match.",
            )
        )

    # -----------------------------------------------------------------------
    # Helper: Developer Resolution
    # -----------------------------------------------------------------------

    @classmethod
    def _resolve_developer(
        cls,
        developers: list[Developer],
        required_pct: Decimal,
        is_freelights: bool = False,
        prefer_demi: bool = False,
    ) -> Developer | None:
        """Finds developer matching target peroxide concentration."""
        def _is_demi_dev(dev: Developer) -> bool:
            name_l = dev.product_name.lower()
            return any(tok in name_l for tok in ("emulsion", "color touch", "diactivateur", "vibrance"))

        candidates = [
            d
            for d in developers
            if abs(d.concentration_percent - required_pct) < Decimal("0.2")
        ]
        for d in candidates:
            name_l = d.product_name.lower()
            if is_freelights:
                if "freelights" in name_l:
                    return d
            elif "freelights" not in name_l and _is_demi_dev(d) == prefer_demi:
                return d
        for d in candidates:
            if not is_freelights and "freelights" not in d.product_name.lower():
                return d
        # fallback to any developer close to required percentage
        return candidates[0] if candidates else None

    # -----------------------------------------------------------------------
    # Helper: Stage & Plan Generation
    # -----------------------------------------------------------------------

    @classmethod
    def _generate_stages_and_plans(
        cls,
        assessment: HairAssessmentInput,
        target: TargetColourInput,
        overall_classification: ServiceClassificationEnum,
        region_classes: dict[HairRegionEnum, ServiceClassificationEnum],
        manufacturer: Manufacturer,
        shades: list[ManufacturerShade],
        target_shade: ManufacturerShade | None,
        pure_natural_shade: ManufacturerShade | None,
        special_mix_shade: ManufacturerShade | None,
        lightener_prod: ManufacturerShade | None,
        developers: list[Developer],
        rules: list[ProductRule],
        catalogue_version: CatalogueVersion,
        safety_checks: list[SafetyCheckResult],
        warnings: list[str],
        source_refs: list[str],
        technique: str | None = None,
        is_closest_target_match: bool = False,
    ) -> tuple[list[FormulationStage], list[RegionFormulationPlan], bool]:
        """Builds ordered stages and per-region plans."""
        stages: list[FormulationStage] = []
        region_plans: list[RegionFormulationPlan] = []
        closest_note = (
            f"Closest shade in {manufacturer.name} for Level {int(target.universal_level)} "
            f"{target.primary_tone.value} (exact tube not in catalogue)."
            if is_closest_target_match
            else None
        )

        m_name_lower = manufacturer.name.lower()
        is_wella = "wella" in m_name_lower
        is_loreal = "l'oréal" in m_name_lower or "loreal" in m_name_lower
        is_schwarzkopf = "schwarzkopf" in m_name_lower
        is_alfaparf = "alfaparf" in m_name_lower
        is_proads = "proads" in m_name_lower
        is_keune = "keune" in m_name_lower
        is_goldwell = "goldwell" in m_name_lower
        is_matrix = "matrix" in m_name_lower
        is_one_to_one_brand = (
            is_wella or is_schwarzkopf or is_proads or is_keune or is_goldwell or is_matrix
        )
        brand_rule_prefix = (
            "WELLA"
            if is_wella
            else (
                "LOREAL"
                if is_loreal
                else (
                    "SCHWARZKOPF"
                    if is_schwarzkopf
                    else (
                        "ALFAPARF"
                        if is_alfaparf
                        else (
                            "PROADS"
                            if is_proads
                            else (
                                "KEUNE"
                                if is_keune
                                else (
                                    "GOLDWELL"
                                    if is_goldwell
                                    else (
                                        "MATRIX"
                                        if is_matrix
                                        else "".join(
                                            c if c.isalnum() else "-"
                                            for c in manufacturer.name.upper()
                                        ).strip("-")
                                    )
                                )
                            )
                        )
                    )
                )
            )
        )

        has_direct_dye = any(
            tok in s.lower()
            for s in assessment.history.previous_chemical_services
            for tok in ("direct_dye", "direct dye", "vivid")
        )
        if has_direct_dye:
            warnings.append(
                "Direct/vivid fashion dye history detected: perform a non-ammonia clarifying or direct-dye "
                "extractor prep prior to oxidative deposit to avoid driving synthetic pigment deeper into the cortex."
            )

        # Check if conditions across regions differ
        roots = assessment.roots
        mid = assessment.mid_lengths
        ends = assessment.ends

        conditions_uniform = (
            roots.observed_level == mid.observed_level == ends.observed_level
            and roots.existing_artificial_colour
            == mid.existing_artificial_colour
            == ends.existing_artificial_colour
            and roots.grey_percentage == mid.grey_percentage == ends.grey_percentage
            and roots.condition == mid.condition == ends.condition
            and roots.porosity == mid.porosity == ends.porosity
        )

        target_lvl = int(target.universal_level)
        roots_lvl = int(roots.observed_level)
        roots_delta = target_lvl - roots_lvl
        darkening_deltas = [target_lvl - int(r.observed_level) for r in (roots, mid, ends)]
        max_darkening_delta = min(darkening_deltas)

        stage_counter = 1

        # -------------------------------------------------------------------
        # Pre-Stage: Hard Water & Heavy Metal Chelation Pre-Treatment
        # -------------------------------------------------------------------
        has_hard_water = assessment.history.has_hard_water or any(
            "hard water" in s.lower() or "well water" in s.lower() or "borewell" in s.lower()
            for s in assessment.history.previous_chemical_services
        )
        is_root_touch_up = technique in ("ROOT_TOUCH_UP", "REGROWTH_ONLY")
        active_zones = (roots,) if is_root_touch_up else (roots, mid, ends)
        if has_hard_water:
            chelation_name = (
                "Metal Detox Pre-Treatment Spray"
                if is_loreal
                else (
                    "Wella Invigo Aqua Pure Chelating Treatment"
                    if is_wella
                    else f"{manufacturer.name} Heavy Metal Chelating Pre-Treatment"
                )
            )
            chelation_stage = FormulationStage(
                stage_number=stage_counter,
                service_type=ServiceClassificationEnum.DEPOSIT,
                stage_description=f"Stage {stage_counter}: Metal Detox & Heavy Metal Chelation Pre-Treatment.",
                target_regions=[zone.region for zone in active_zones],
                products=[
                    ProductComponentFormula(
                        product_type="CHELATING_TREATMENT",
                        product_name=chelation_name,
                        shade_code="CHELATING-PREP",
                        shade_name=chelation_name,
                        parts=Decimal("1.0"),
                        weight_grams=Decimal("20.0"),
                        notes="Chelating pre-treatment to neutralize copper and mineral deposits prior to chemical oxidation.",
                    )
                ],
                developer=None,
                mixing_ratio_text="Ready-to-use spray",
                development_time_minutes=10,
                development_time_range="5–10 min without heat",
                heat_permitted=False,
                application_instructions=(
                    "Spray evenly on the specified regions on dry hair prior to service. "
                    "Comb through for uniform saturation. Air-dry or towel-blot excess. Do not rinse."
                ),
                rules_applied=["HARD-WATER-METAL-DETOX-PROTOCOL"],
                source_document_references=["Salon Hard Water & Heavy Metal Safety Guidelines"],
            )
            stages.append(chelation_stage)
            stage_counter += 1
            source_refs.append("Salon Hard Water & Heavy Metal Safety Guidelines")

        has_green_cast = any(
            r.observed_undertone == ToneFamilyEnum.GREEN for r in active_zones
        )
        green_neutralizer_note: str | None = None
        if has_green_cast:
            green_neutralizer_note = (
                "Chlorine / Green Cast Detected: Add 1–2 g of warm red/copper neutralizer "
                "(e.g., red/mahogany concentrate or warm base pre-tone) before neutral/beige deposit "
                "to cancel green. Do NOT apply ash, matte, or violet toners directly over green hair."
            )
            warnings.append(green_neutralizer_note)

        # -------------------------------------------------------------------
        # Multi-Stage: Pre-lightening required
        # (e.g. artificial color lift where target > observed, or virgin lift > 3/5 levels)
        # -------------------------------------------------------------------
        artificial_needs_lift = any(
            r.existing_artificial_colour and (target_lvl > int(r.observed_level))
            for r in active_zones
        )
        virgin_needs_bleach = any(
            not r.existing_artificial_colour
            and region_classes.get(r.region) == ServiceClassificationEnum.LIGHTENING
            for r in active_zones
        )
        if (
            technique not in ("BALAYAGE", "BALAYAGE_FOIL", "GLOSS_TONING")
            and overall_classification
            in (
                ServiceClassificationEnum.MULTI_STAGE_PROCESS,
                ServiceClassificationEnum.LIGHTENING,
                ServiceClassificationEnum.COLOUR_REMOVAL,
            )
            and (artificial_needs_lift or roots_delta > 3 or virgin_needs_bleach)
            and (roots_delta > 0 or artificial_needs_lift or virgin_needs_bleach)
        ):
            # Stage 1 (or 2 if hard water): Lightening / Cleansing
            dev_6 = cls._resolve_developer(developers, Decimal("6.0"))
            dev_comp_1 = DeveloperComponentFormula(
                developer_id=dev_6.id if dev_6 else None,
                developer_name=(
                    dev_6.product_name
                    if dev_6
                    else f"{manufacturer.name} 6% (20 Vol) Cream Developer"
                ),
                concentration_percent=Decimal("6.0"),
                volume_in_vol=20,
                parts=Decimal("1.5"),
                weight_grams=Decimal("45.0"),
            )
            default_lightener_name = (
                "Blondor Multi-Blonde Powder"
                if is_wella
                else f"{manufacturer.name} Persulfate Lightener"
            )
            default_lightener_code = "BLONDOR-MBP" if is_wella else "LIGHTENER-POWDER"
            lightener_comp = ProductComponentFormula(
                product_type="LIGHTENER",
                product_id=lightener_prod.product_id if lightener_prod else None,
                product_name=lightener_prod.shade_name
                if lightener_prod
                else default_lightener_name,
                shade_id=lightener_prod.id if lightener_prod else None,
                shade_code=lightener_prod.shade_code if lightener_prod else default_lightener_code,
                shade_name=lightener_prod.shade_name if lightener_prod else default_lightener_name,
                parts=Decimal("1.0"),
                weight_grams=Decimal("30.0"),
            )

            lightening_regions = (
                [HairRegionEnum.ROOTS]
                if is_root_touch_up
                else (
                    [
                        r.region
                        for r in active_zones
                        if (r.existing_artificial_colour and target_lvl > int(r.observed_level))
                        or (
                            not r.existing_artificial_colour
                            and target_lvl > int(r.observed_level)
                            and float(r.grey_percentage) < 50.0
                            and (
                                (target_lvl - int(r.observed_level)) > 3
                                or any(
                                    z.existing_artificial_colour and target_lvl > int(z.observed_level)
                                    for z in active_zones
                                )
                            )
                        )
                    ]
                    or [
                        HairRegionEnum.ROOTS,
                        HairRegionEnum.MID_LENGTHS,
                        HairRegionEnum.ENDS,
                    ]
                )
            )
            lightening_rules = (
                ["WELLA-BLONDOR-POWDER-MIX", "WELLA-BLONDOR-SCALP-SAFETY"]
                if is_wella
                else [f"{brand_rule_prefix}-LIGHTENER-MIX", f"{brand_rule_prefix}-SCALP-SAFETY"]
            )
            lightening_doc = (
                "Blondor Technical Folder"
                if is_wella
                else f"{manufacturer.name} Lightening Technical Guidelines"
            )
            lightening_doc_detail = (
                "Blondor Technical Folder Page 7, 10, 14"
                if is_wella
                else f"{manufacturer.name} Lightening Technical Guidelines"
            )

            lightening_zone_objs = [r for r in active_zones if r.region in lightening_regions]
            extreme_artificial_lift = any(
                r.existing_artificial_colour and (target_lvl - int(r.observed_level)) >= 5
                for r in lightening_zone_objs
            )
            if extreme_artificial_lift:
                warnings.append(
                    "Extreme Artificial Pigment Lift (>= 5 levels, e.g. dark/black box dye): "
                    "A single 20 Vol bleach pass may stall at red-orange. Perform a reductive/oxidative "
                    "colour remover first and plan 2 spaced lightening sessions with bond builder to protect hair integrity."
                )

            dark_art_zones = [
                r
                for r in lightening_zone_objs
                if r.existing_artificial_colour and int(r.observed_level) < roots_lvl
            ]
            split_staggered_lift = (
                not is_root_touch_up
                and roots.region in lightening_regions
                and not roots.existing_artificial_colour
                and len(dark_art_zones) > 0
                and (roots_lvl - min(int(r.observed_level) for r in dark_art_zones)) >= 1
                and (target_lvl - min(int(r.observed_level) for r in dark_art_zones)) >= 4
            )

            if split_staggered_lift:
                dark_regions = [r.region for r in dark_art_zones]
                remaining_regions = [r for r in lightening_regions if r not in dark_regions]
                stage_1a = FormulationStage(
                    stage_number=stage_counter,
                    service_type=ServiceClassificationEnum.LIGHTENING,
                    stage_description=f"Stage {stage_counter}: Staggered Cleansing on darker artificially coloured lengths first.",
                    target_regions=dark_regions,
                    products=[lightener_comp],
                    developer=dev_comp_1,
                    mixing_ratio_text="1:1.5",
                    development_time_minutes=40,
                    development_time_range="Up to 50 min (visual control)",
                    heat_permitted=False,
                    application_instructions=(
                        f"Apply to {_placement(dark_regions)} FIRST (avoid virgin regrowth). "
                        "Process under visual inspection until artificial dye lifts toward exposed mid-level warmth "
                        "before moving to virgin roots to prevent hot roots."
                    ),
                    rules_applied=lightening_rules + ["STAGGERED-DARK-LENGTHS-FIRST"],
                    source_document_references=[lightening_doc],
                )
                stages.append(stage_1a)
                stage_counter += 1
                source_refs.append(lightening_doc_detail)

                if remaining_regions:
                    stage_1b = FormulationStage(
                        stage_number=stage_counter,
                        service_type=ServiceClassificationEnum.LIGHTENING,
                        stage_description=f"Stage {stage_counter}: Virgin regrowth pre-lightening (applied last to prevent hot roots).",
                        target_regions=remaining_regions,
                        products=[lightener_comp],
                        developer=dev_comp_1,
                        mixing_ratio_text="1:1.5",
                        development_time_minutes=25,
                        development_time_range="20–30 min (visual control)",
                        heat_permitted=False,
                        application_instructions=(
                            f"Apply freshly mixed bowl to {_placement(remaining_regions)} only once darker lengths "
                            "have lifted close to target warmth. Process under visual inspection and rinse thoroughly."
                        ),
                        rules_applied=lightening_rules + ["HOT-ROOTS-PREVENTION"],
                        source_document_references=[lightening_doc],
                    )
                    stages.append(stage_1b)
                    stage_counter += 1
            else:
                stage_1_instr = (
                    f"Apply to {_placement(lightening_regions)} only. Process under visual inspection. "
                    "Rinse thoroughly, do not shampoo aggressively."
                )
                if len(lightening_zone_objs) >= 2:
                    lvl_spread = max(int(r.observed_level) for r in lightening_zone_objs) - min(
                        int(r.observed_level) for r in lightening_zone_objs
                    )
                    if lvl_spread >= 2:
                        stage_1_instr = (
                            f"Apply to {_placement(lightening_regions)} only — start on the darkest regions first, "
                            "then feather onto lighter/virgin regions last to keep lift even and prevent hot roots. "
                            "Process under visual inspection. Rinse thoroughly, do not shampoo aggressively."
                        )
                stage_1 = FormulationStage(
                    stage_number=stage_counter,
                    service_type=ServiceClassificationEnum.LIGHTENING,
                    stage_description=f"Stage {stage_counter}: Pre-lightening / Cleansing to expose target depth level.",
                    target_regions=lightening_regions,
                    products=[lightener_comp],
                    developer=dev_comp_1,
                    mixing_ratio_text="1:1.5",
                    development_time_minutes=40,
                    development_time_range="Up to 50 min (visual control)",
                    heat_permitted=False,
                    application_instructions=stage_1_instr,
                    rules_applied=lightening_rules,
                    source_document_references=[lightening_doc],
                )
                stages.append(stage_1)
                stage_counter += 1
                source_refs.append(lightening_doc_detail)

            # Check if any non-lightened zone needs >= 4 levels repigmentation (e.g. MZ-02 paradox)
            darken_repig_regions = (
                []
                if is_root_touch_up
                else [
                    r
                    for r in (roots, mid, ends)
                    if r.region not in lightening_regions
                    and (target_lvl - int(r.observed_level)) <= -4
                ]
            )
            # Keep high-grey non-lightened zones (e.g. >=50% resistant grey roots) out of 6V pastel toning
            high_grey_non_lightened_zones = (
                []
                if is_root_touch_up
                else [
                    r
                    for r in active_zones
                    if r.region not in lightening_regions
                    and r not in darken_repig_regions
                    and float(r.grey_percentage) >= 50.0
                ]
            )
            toning_regions = (
                [HairRegionEnum.ROOTS]
                if is_root_touch_up
                else (
                    [
                        r.region
                        for r in (roots, mid, ends)
                        if r not in darken_repig_regions and r not in high_grey_non_lightened_zones
                    ]
                    or lightening_regions
                )
            )

            # Stage 2: Toning & Depositing on pre-lightened / non-repigmented zones
            is_demi_stage2 = cls._is_demi_shade(target_shade)
            dev_toning = (
                cls._resolve_developer(developers, Decimal("1.9"), prefer_demi=is_demi_stage2)
                or cls._resolve_developer(developers, Decimal("3.0"), prefer_demi=is_demi_stage2)
                or cls._resolve_developer(developers, Decimal("4.0"), prefer_demi=is_demi_stage2)
            )
            dev_pct_2 = dev_toning.concentration_percent if dev_toning else Decimal("1.9")
            dev_vol_2 = (
                6 if dev_pct_2 < Decimal("2.5") else (10 if dev_pct_2 <= Decimal("3.5") else 13)
            )
            dev_name_2 = (
                dev_toning.product_name
                if dev_toning
                else (
                    "Welloxon Perfect 1.9% (6 Vol)"
                    if is_wella
                    else f"{manufacturer.name} {dev_pct_2:g}% ({dev_vol_2} Vol) Pastel Toning Activator"
                )
            )
            dev_comp_2 = DeveloperComponentFormula(
                developer_id=dev_toning.id if dev_toning else None,
                developer_name=dev_name_2,
                concentration_percent=dev_pct_2,
                volume_in_vol=dev_vol_2,
                parts=Decimal("2.0"),
                weight_grams=Decimal("60.0"),
            )

            if cls._should_use_booster_intermix(
                target=target,
                target_shade=target_shade,
                pure_natural_shade=pure_natural_shade,
                special_mix_shade=special_mix_shade,
                is_closest_target_match=is_closest_target_match,
            ):
                assert pure_natural_shade is not None and special_mix_shade is not None
                stage_2_products = cls._build_booster_intermix_products(
                    pure_natural_shade=pure_natural_shade,
                    booster_shade=special_mix_shade,
                    target=target,
                    base_grams=Decimal("30.0"),
                )
            else:
                shade_comp_2 = cls._make_target_shade_component(
                    target_shade=target_shade,
                    target_lvl=target_lvl,
                    parts=Decimal("1.0"),
                    weight_grams=Decimal("30.0"),
                    is_closest_match=is_closest_target_match,
                    closest_note=closest_note,
                    fallback_name="Target Fashion Shade",
                )
                stage_2_products = [shade_comp_2]
                sec_mod_2 = cls._find_secondary_modifier(shades, target, target_shade)
                cls._append_secondary_modifier(stage_2_products, sec_mod_2, target, Decimal("30.0"))
            stage_2_special_mix_notes = None
            if (
                is_wella
                and special_mix_shade is not None
                and target.primary_tone in (ToneFamilyEnum.ASH, ToneFamilyEnum.VIOLET, ToneFamilyEnum.PEARL)
            ):
                ribbon_cm = Decimal(12 - target_lvl)
                if ribbon_cm > 0:
                    weight_g = ribbon_cm * Decimal("0.5")
                    stage_2_special_mix_notes = (
                        f"Wella Rule of 12 Post-Bleach Neutralization: Add {ribbon_cm} cm ({weight_g}g) of Special Mix {special_mix_shade.shade_code} "
                        "to counteract raw underlying yellow/orange exposed during pre-lightening."
                    )
                    stage_2_products.append(
                        ProductComponentFormula(
                            product_type="SPECIAL_MIX",
                            product_id=special_mix_shade.product_id,
                            product_name=special_mix_shade.shade_name,
                            shade_id=special_mix_shade.id,
                            shade_code=special_mix_shade.shade_code,
                            shade_name=special_mix_shade.shade_name,
                            parts=Decimal("0.05"),
                            weight_grams=weight_g,
                            length_cm=ribbon_cm,
                            notes=f"Rule of 12 counter-neutralizing booster: {ribbon_cm} cm.",
                        )
                    )

            toning_instructions = (
                f"Apply evenly to {_placement(toning_regions)} only on towel-dried hair. "
                "Process for 15–20 minutes without heat until desired tone refinement is achieved. Emulsify and rinse."
            )
            if target.primary_tone in (ToneFamilyEnum.GOLD, ToneFamilyEnum.COPPER) and any(
                r.existing_artificial_colour for r in active_zones
            ):
                cool_example = "7/1 or 7/13" if is_wella else f"a cool ash nuance at Level {target_lvl}"
                toning_instructions = (
                    f"Apply evenly to {_placement(toning_regions)} only on towel-dried hair. "
                    "Note: Underlying raw warmth was exposed during pre-lightening. If residual orange exceeds "
                    f"Level {target_lvl}, blend with 10–15% ash/cool nuance ({cool_example}) to achieve honey caramel rather than brassy orange. "
                    "Process for 15–20 minutes without heat under visual control. Emulsify and rinse."
                )
            if stage_2_special_mix_notes:
                toning_instructions = f"{toning_instructions} {stage_2_special_mix_notes}"

            toning_rules = (
                ["WELLA-KP-PASTEL-TONING"]
                if is_wella
                else [f"{brand_rule_prefix}-PASTEL-TONING"]
            )
            toning_doc = (
                "Koleston Perfect Usage Guidelines Page 3"
                if is_wella
                else f"{manufacturer.name} Pastel Toning Guidelines"
            )
            if high_grey_non_lightened_zones:
                hg_regions = [r.region for r in high_grey_non_lightened_zones]
                hg_max_grey = max(float(r.grey_percentage) for r in high_grey_non_lightened_zones)
                hg_dev = cls._resolve_developer(developers, Decimal("6.0"))
                hg_ratio_parts = Decimal("1.0") if is_one_to_one_brand else Decimal("1.5")
                hg_ratio_text = "1:1" if is_one_to_one_brand else "1:1.5"
                hg_products: list[ProductComponentFormula] = []
                if pure_natural_shade is not None and (
                    target_shade is None or pure_natural_shade.id != target_shade.id
                ):
                    hg_products.append(
                        ProductComponentFormula(
                            product_type="PURE_NATURAL",
                            product_id=pure_natural_shade.product_id,
                            product_name=pure_natural_shade.shade_name,
                            shade_id=pure_natural_shade.id,
                            shade_code=pure_natural_shade.shade_code,
                            shade_name=pure_natural_shade.shade_name,
                            parts=Decimal("0.5"),
                            weight_grams=Decimal("30.0"),
                            is_pure_natural=True,
                            notes="Pure Natural base for opaque >=50% resistant grey coverage.",
                        )
                    )
                    hg_products.append(
                        cls._make_target_shade_component(
                            target_shade=target_shade,
                            target_lvl=target_lvl,
                            parts=Decimal("0.5"),
                            weight_grams=Decimal("30.0"),
                            is_closest_match=is_closest_target_match,
                            closest_note=closest_note,
                            fallback_name="Fashion Shade",
                            default_notes="Target reflect component paired with Pure Natural base.",
                        )
                    )
                elif pure_natural_shade is not None:
                    hg_products.append(
                        ProductComponentFormula(
                            product_type="PURE_NATURAL",
                            product_id=pure_natural_shade.product_id,
                            product_name=pure_natural_shade.shade_name,
                            shade_id=pure_natural_shade.id,
                            shade_code=pure_natural_shade.shade_code,
                            shade_name=pure_natural_shade.shade_name,
                            parts=Decimal("1.0"),
                            weight_grams=Decimal("60.0"),
                            is_pure_natural=True,
                            notes="Pure Natural base for opaque >=50% resistant grey coverage.",
                        )
                    )
                else:
                    hg_products.append(
                        cls._make_target_shade_component(
                            target_shade=target_shade,
                            target_lvl=target_lvl,
                            parts=Decimal("1.0"),
                            weight_grams=Decimal("60.0"),
                            is_closest_match=is_closest_target_match,
                            closest_note=closest_note,
                            fallback_name="Target Shade",
                        )
                    )
                hg_sec_mod = cls._find_secondary_modifier(shades, target, target_shade)
                cls._append_secondary_modifier(hg_products, hg_sec_mod, target, Decimal("60.0"))
                hg_total_color_g = sum(
                    (p.weight_grams or Decimal("0")) for p in hg_products
                ) or Decimal("60.0")
                hg_dev_formula = DeveloperComponentFormula(
                    developer_id=hg_dev.id if hg_dev else None,
                    developer_name=(
                        hg_dev.product_name
                        if hg_dev
                        else f"{manufacturer.name} 6% (20 Vol) Permanent Cream Developer"
                    ),
                    concentration_percent=Decimal("6.0"),
                    volume_in_vol=20,
                    parts=hg_ratio_parts,
                    weight_grams=(hg_total_color_g * hg_ratio_parts).quantize(Decimal("0.1")),
                )
                hg_service = (
                    ServiceClassificationEnum.LIFTING
                    if any(target_lvl > int(r.observed_level) for r in high_grey_non_lightened_zones)
                    else ServiceClassificationEnum.DEPOSIT
                )
                stages.append(
                    FormulationStage(
                        stage_number=stage_counter,
                        service_type=hg_service,
                        stage_description=(
                            f"Stage {stage_counter}: Permanent Resistant Grey Coverage "
                            f"({hg_max_grey:.0f}% grey — 20 Vol dedicated bowl)."
                        ),
                        target_regions=hg_regions,
                        products=hg_products,
                        developer=hg_dev_formula,
                        mixing_ratio_text=hg_ratio_text,
                        development_time_minutes=35,
                        development_time_range="35–45 min without heat (full grey oxidation)",
                        heat_permitted=False,
                        application_instructions=(
                            f"Apply freshly mixed 20 Vol permanent grey-coverage bowl strictly to "
                            f"{_placement(hg_regions)} only (do NOT substitute pastel 6 Vol toning on "
                            f"{hg_max_grey:.0f}% grey). Saturate densely in fine 0.5 cm sections and process 35–45 minutes."
                        ),
                        rules_applied=["GREY-COVERAGE-20V-STANDARD", f"{brand_rule_prefix}-GREY-COVERAGE"],
                        source_document_references=[f"{manufacturer.name} Resistant Grey Coverage Guidelines"],
                    )
                )
                stage_counter += 1
                source_refs.append(f"{manufacturer.name} Resistant Grey Coverage Guidelines")

            stage_2 = FormulationStage(
                stage_number=stage_counter,
                service_type=ServiceClassificationEnum.TONING,
                stage_description=f"Stage {stage_counter}: Tonal Glazing & Neutralisation on pre-lightened hair.",
                target_regions=toning_regions,
                products=stage_2_products,
                developer=dev_comp_2,
                mixing_ratio_text="1:2",
                development_time_minutes=20,
                development_time_range="15–20 min without heat",
                heat_permitted=False,
                application_instructions=toning_instructions,
                rules_applied=toning_rules,
                source_document_references=[toning_doc],
            )
            stages.append(stage_2)
            stage_counter += 1
            source_refs.append(
                "Koleston Perfect Usage Guidelines Page 3 - Pastel Toning"
                if is_wella
                else f"{manufacturer.name} Pastel Toning Guidelines"
            )

            repig_mixed_note: str | None = None
            if darken_repig_regions:
                darkening_start_lvl = max(int(r.observed_level) for r in darken_repig_regions)
                repig_strat = calculate_repigmentation_strategy(
                    darkening_start_lvl, target_lvl, is_porous=True
                )
                repig_mixed_note = repig_strat["rationale"]
                filler_shade = find_filler_shade(
                    shades, target_lvl, repig_strat["filler_tone"], manufacturer.name
                )
                s_fill, s_dep = build_two_step_repigmentation_stages(
                    start_level=darkening_start_lvl,
                    target_level=target_lvl,
                    target_shade=target_shade,
                    filler_shade=filler_shade,
                    pure_natural_shade=pure_natural_shade,
                    developers=developers,
                    first_stage_number=stage_counter,
                    target_regions=[r.region for r in darken_repig_regions],
                    manufacturer=manufacturer,
                    is_porous=any(
                        r.porosity in (PorosityEnum.HIGH, PorosityEnum.EXTREME)
                        for r in darken_repig_regions
                    ),
                )
                stages.extend([s_fill, s_dep])
                source_refs.append("Professional Colour Tint-Back & Filler Guidelines")

            # Region plans
            repig_region_set = {r.region for r in darken_repig_regions}
            hg_region_set = {r.region for r in high_grey_non_lightened_zones}
            for reg in (roots, mid, ends):
                reg_stages = [s for s in stages if reg.region in s.target_regions]
                region_plans.append(
                    RegionFormulationPlan(
                        region=reg.region,
                        initial_level=int(reg.observed_level),
                        target_level=target_lvl,
                        level_delta=target_lvl - int(reg.observed_level),
                        service_classification=region_classes[reg.region],
                        stages=reg_stages,
                        grey_coverage_notes=(
                            f"Dedicated 20 Vol (6%) permanent bowl prescribed for {float(reg.grey_percentage):.0f}% resistant grey coverage."
                            if reg.region in hg_region_set
                            else None
                        ),
                        special_mix_notes="Pre-pigmentation filler + depth lock deposit."
                        if reg.region in repig_region_set
                        else ("Glaze tone applied across pre-lightened base." if reg_stages else None),
                        repigmentation_notes=repig_mixed_note
                        if reg.region in repig_region_set
                        else None,
                    )
                )

            return stages, region_plans, False

        # -------------------------------------------------------------------
        # Multi-Stage Repigmentation (Darkening by >= 4 levels)
        # -------------------------------------------------------------------
        active_darkening_delta = min(target_lvl - int(r.observed_level) for r in active_zones)
        if (
            active_darkening_delta <= -4
            and technique not in ("BALAYAGE", "BALAYAGE_FOIL", "GLOSS_TONING")
        ):
            lift_zones = [
                r
                for r in active_zones
                if (target_lvl - int(r.observed_level)) > 0
                or (r.existing_artificial_colour and target_lvl > int(r.observed_level))
            ]
            darken_zones = [r for r in active_zones if r not in lift_zones]
            is_mixed_lift_darken = len(lift_zones) > 0 and len(darken_zones) > 0

            repig_zones = (
                [HairRegionEnum.ROOTS]
                if is_root_touch_up
                else (
                    [
                        r.region
                        for r in darken_zones
                        if (target_lvl - int(r.observed_level)) <= -3
                    ]
                    or [r.region for r in darken_zones]
                    if is_mixed_lift_darken
                    else [
                        HairRegionEnum.ROOTS,
                        HairRegionEnum.MID_LENGTHS,
                        HairRegionEnum.ENDS,
                    ]
                )
            )
            deposit_lock_regions = (
                [HairRegionEnum.ROOTS]
                if is_root_touch_up
                else (
                    [r.region for r in darken_zones]
                    if is_mixed_lift_darken
                    else [
                        HairRegionEnum.ROOTS,
                        HairRegionEnum.MID_LENGTHS,
                        HairRegionEnum.ENDS,
                    ]
                )
            )
            darkening_source_zones = (
                darken_zones if (is_mixed_lift_darken or is_root_touch_up) else [roots, mid, ends]
            )
            darkening_start_lvl = max(int(r.observed_level) for r in darkening_source_zones)
            repig_strat = calculate_repigmentation_strategy(
                darkening_start_lvl, target_lvl, is_porous=True
            )
            filler_shade = find_filler_shade(
                shades, target_lvl, repig_strat["filler_tone"], manufacturer.name
            )
            is_porous_overall = any(
                r.porosity in (PorosityEnum.HIGH, PorosityEnum.EXTREME)
                for r in darkening_source_zones
            )

            # If another zone simultaneously needs lift (e.g. MZ-01: dark virgin roots + bleached ends),
            # formulate an independent lifting bowl ONLY for lift_zones first!
            if is_mixed_lift_darken:
                max_zone_lift = max(target_lvl - int(r.observed_level) for r in lift_zones)
                lift_grey_pct = max(float(r.grey_percentage) for r in lift_zones)
                if lift_grey_pct >= 50.0 or max_zone_lift <= 1:
                    l_dev_pct, l_dev_vol = Decimal("6.0"), 20
                elif max_zone_lift in (2, 3):
                    l_dev_pct, l_dev_vol = Decimal("9.0"), 30
                else:
                    l_dev_pct, l_dev_vol = Decimal("12.0"), 40

                if HairRegionEnum.ROOTS in [r.region for r in lift_zones]:
                    is_fine_l = getattr(assessment.history, "hair_texture", "MEDIUM").upper() in (
                        "FINE",
                        "THIN",
                    )
                    if (
                        roots.is_on_scalp
                        and (is_fine_l or roots.porosity in (PorosityEnum.HIGH, PorosityEnum.EXTREME))
                        and l_dev_vol > 20
                    ):
                        l_dev_pct, l_dev_vol = Decimal("6.0"), 20
                    elif roots.is_on_scalp and l_dev_vol > 30:
                        l_dev_pct, l_dev_vol = Decimal("9.0"), 30

                l_dev = cls._resolve_developer(developers, l_dev_pct)
                l_ratio = Decimal("1.0") if is_one_to_one_brand else Decimal("1.5")
                l_prod_list = cls._build_zone_deposit_products(
                    zone=lift_zones[0],
                    target=target,
                    target_lvl=target_lvl,
                    target_shade=target_shade,
                    pure_natural_shade=pure_natural_shade,
                    shades=shades,
                    manufacturer_name=manufacturer.name,
                    base_grams=Decimal("60.0"),
                    is_wella=is_wella,
                    role_note="Zonal lifting formula for regrowth / virgin darker sections.",
                    is_closest_match=is_closest_target_match,
                    closest_note=closest_note,
                )
                l_rule = (
                    "WELLA-KP-MIX-STANDARD"
                    if is_wella
                    else (
                        "LOREAL-MAJIREL-MIX"
                        if is_loreal
                        else f"{brand_rule_prefix}-MIX-STANDARD"
                    )
                )
                l_doc = (
                    "Koleston Perfect Usage Guidelines"
                    if is_wella
                    else (
                        "Majirel Technical Manual"
                        if is_loreal
                        else f"{manufacturer.name} Colour Technical Manual"
                    )
                )
                lift_stage = FormulationStage(
                    stage_number=stage_counter,
                    service_type=ServiceClassificationEnum.LIFTING,
                    stage_description=f"Stage {stage_counter} — Bowl 1 (Lifting Zone): Virgin depth lift & tone deposit.",
                    target_regions=[r.region for r in lift_zones],
                    products=l_prod_list,
                    developer=DeveloperComponentFormula(
                        developer_id=l_dev.id if l_dev else None,
                        developer_name=(
                            l_dev.product_name
                            if l_dev
                            else f"{manufacturer.name} {l_dev_pct:g}% ({l_dev_vol} Vol) Developer"
                        ),
                        concentration_percent=l_dev_pct,
                        volume_in_vol=l_dev_vol,
                        parts=l_ratio,
                        weight_grams=Decimal("60.0") * l_ratio,
                    ),
                    mixing_ratio_text=f"1:{l_ratio:g}",
                    development_time_minutes=35,
                    development_time_range="35–40 min without heat",
                    heat_permitted=False,
                    application_instructions=(
                        "Isolate lifting sections from bleached lengths/ends. Apply lift bowl evenly to virgin darker zone only."
                    ),
                    rules_applied=[l_rule, "ZONAL-MIXED-LIFT-BOWL"],
                    source_document_references=[l_doc],
                )
                stages.append(lift_stage)
                stage_counter += 1
                source_refs.append(l_doc)

            s1, s2 = build_two_step_repigmentation_stages(
                start_level=darkening_start_lvl,
                target_level=target_lvl,
                target_shade=target_shade,
                filler_shade=filler_shade,
                pure_natural_shade=pure_natural_shade,
                developers=developers,
                first_stage_number=stage_counter,
                deposit_regions=deposit_lock_regions,
                target_regions=repig_zones,
                manufacturer=manufacturer,
                is_porous=is_porous_overall,
            )
            stages.extend([s1, s2])
            source_refs.append("Professional Colour Tint-Back & Filler Guidelines")

            repig_note = repig_strat["rationale"]
            porosity_comp = None
            if is_porous_overall:
                porosity_comp = (
                    "High porosity detected. Developer limited to 1.9%/3% for the selected regions. "
                    "Apply porosity equalising spray before filler application."
                )

            darken_set = {r.region for r in darken_zones}
            for reg in (roots, mid, ends):
                reg_stages = (
                    [s for s in stages if reg.region in s.target_regions]
                    if (is_mixed_lift_darken or is_root_touch_up)
                    else stages
                )
                region_plans.append(
                    RegionFormulationPlan(
                        region=reg.region,
                        initial_level=int(reg.observed_level),
                        target_level=target_lvl,
                        level_delta=target_lvl - int(reg.observed_level),
                        service_classification=region_classes[reg.region],
                        stages=reg_stages,
                        grey_coverage_notes=None,
                        special_mix_notes=None,
                        repigmentation_notes=repig_note
                        if (
                            (not is_mixed_lift_darken and not is_root_touch_up)
                            or reg.region in darken_set
                        )
                        else None,
                        porosity_compensation_notes=porosity_comp
                        if (not is_root_touch_up or reg.region in darken_set)
                        else None,
                    )
                )

            return stages, region_plans, conditions_uniform

        # -------------------------------------------------------------------
        # Single-Stage / Standard Oxidative Colouring (incl. Lift & Mild Darkening)
        # -------------------------------------------------------------------
        # Calculate developer strength based on roots lift
        req_dev_pct = Decimal("6.0")
        dev_vol = 20
        rule_code = (
            "WELLA-KP-DEV-LIFT-STANDARD"
            if is_wella
            else ("LOREAL-MAJIREL-DEV-LIFT" if is_loreal else f"{brand_rule_prefix}-DEV-LIFT-STANDARD")
        )

        # Developer selection
        grey_pct = float(roots.grey_percentage)
        is_severely_damaged_roots = roots.condition == HairConditionEnum.SEVERELY_DAMAGED
        is_bleached_zone = bool(
            getattr(roots, "is_bleached", False)
            or (roots.existing_artificial_colour and int(roots.observed_level) >= 8)
        )
        if roots_delta <= 0:
            if is_severely_damaged_roots:
                req_dev_pct = Decimal("1.9")
                dev_vol = 6
                rule_code = "SEVERELY-DAMAGED-6V-DEPOSIT"
            elif (
                roots.porosity == PorosityEnum.EXTREME
                or (is_bleached_zone and roots_delta == 0)
            ) and grey_pct < 30.0:
                req_dev_pct = Decimal("1.9")
                dev_vol = 6
                rule_code = "HIGH-POROSITY-PASTEL-DEPOSIT"
            elif (
                roots.porosity in (PorosityEnum.HIGH, PorosityEnum.EXTREME)
                and grey_pct < 30.0
            ):
                req_dev_pct = Decimal("3.0")
                dev_vol = 10
                rule_code = "HIGH-POROSITY-10V-DEPOSIT"
            else:
                req_dev_pct = Decimal("6.0")
                dev_vol = 20
        elif roots_delta == 1:
            req_dev_pct = Decimal("6.0")
            dev_vol = 20
        elif roots_delta == 2:
            req_dev_pct = Decimal("9.0")
            dev_vol = 30
        elif roots_delta == 3:
            req_dev_pct = Decimal("12.0")
            dev_vol = 40
        elif 4 <= roots_delta <= 5:
            # Special Blonde
            req_dev_pct = Decimal("12.0")
            dev_vol = 40
            rule_code = (
                "WELLA-KP-DEV-LIFT-SPECIAL-BLONDE"
                if is_wella
                else f"{brand_rule_prefix}-DEV-LIFT-SPECIAL-BLONDE"
            )

        # Grey hair & on-scalp developer safety capping
        if is_severely_damaged_roots and roots_delta <= 0:
            # Severely damaged hair must remain on lowest gentle deposit developer (<= 10 Vol)
            pass
        elif grey_pct >= 50.0:
            # Unpigmented grey hair has no melanin to lift; 20V (6%) is standard to ensure proper dye oxidation & prevent hot roots / scalp burns
            req_dev_pct = Decimal("6.0")
            dev_vol = 20
            rule_code = "GREY-COVERAGE-20V-STANDARD"
        elif grey_pct >= 30.0 and dev_vol > 30:
            # 30-50% grey: cap at 30 Vol to prevent hot roots on unpigmented hair
            req_dev_pct = Decimal("9.0")
            dev_vol = 30
            rule_code = "GREY-COVERAGE-30V-CAP"
        elif roots.is_on_scalp and dev_vol > 30 and "SPECIAL-BLONDE" not in rule_code and "SPECIAL_BLONDE" not in rule_code:
            # Standard on-scalp tint should never exceed 30V to prevent chemical scalp irritation
            req_dev_pct = Decimal("9.0")
            dev_vol = 30
            rule_code = "ON-SCALP-30V-CAP"

        # Sensitive scalp hard cap: never exceed 20 Vol (6%) on-scalp
        scalp_norm = (getattr(assessment.history, "scalp_condition", "normal") or "normal").strip().lower()
        if scalp_norm == "sensitive" and roots.is_on_scalp and dev_vol > 20:
            orig_vol = dev_vol
            req_dev_pct = Decimal("6.0")
            dev_vol = 20
            rule_code = "SENSITIVE-SCALP-20V-CAP"
            warnings.append(
                f"Sensitive Scalp Safety Cap: Reduced on-scalp developer from {orig_vol} Vol to 20 Vol (6%). "
                "Use off-scalp foils/balayage or staged lifting if additional lift is required."
            )

        # Fine hair texture / high porosity safety calibration
        is_fine_texture = (
            getattr(assessment.history, "hair_texture", "MEDIUM").upper() in ("FINE", "THIN")
        )
        is_high_porosity_roots = roots.porosity in (PorosityEnum.HIGH, PorosityEnum.EXTREME)
        if roots.is_on_scalp and (is_high_porosity_roots or is_fine_texture):
            if ("SPECIAL-BLONDE" in rule_code or "SPECIAL_BLONDE" in rule_code) and dev_vol > 30:
                if is_high_porosity_roots:
                    req_dev_pct = Decimal("6.0") if is_fine_texture else Decimal("9.0")
                    dev_vol = 20 if is_fine_texture else 30
                    rule_code = "FRAGILE-HIGHLIFT-CAP"
                    warnings.append(
                        f"Fragile/High-Porosity On-Scalp Safety Cap: Reduced high-lift developer to "
                        f"{dev_vol} Vol ({req_dev_pct:g}%) on scalp to prevent cuticle rupture."
                    )
            elif dev_vol > 20 and "SPECIAL-BLONDE" not in rule_code and "SPECIAL_BLONDE" not in rule_code:
                orig_vol = dev_vol
                req_dev_pct = Decimal("6.0")
                dev_vol = 20
                rule_code = "FINE-FRAGILE-20V-CAP"
                if roots_delta >= 2:
                    warnings.append(
                        f"Fine/Fragile Hair Developer Cap: Reduced developer from {orig_vol} Vol to 20 Vol (6%) "
                        f"on scalp (expect ~1–2 levels lift rather than {roots_delta} levels). "
                        "Apply to mid-lengths/ends first and roots last (15–20 min) to prevent hot roots."
                    )

        is_target_demi = cls._is_demi_shade(target_shade)
        resolved_dev = cls._resolve_developer(developers, req_dev_pct, prefer_demi=is_target_demi)
        if resolved_dev is None and req_dev_pct <= Decimal("2.5"):
            resolved_dev = cls._resolve_developer(developers, Decimal("3.0"), prefer_demi=is_target_demi)
        if resolved_dev is not None and req_dev_pct <= Decimal("3.5"):
            req_dev_pct = resolved_dev.concentration_percent
            dev_vol = 6 if req_dev_pct < Decimal("2.5") else 10

        is_highlift_shade = (
            "SPECIAL-BLONDE" in rule_code
            or "SPECIAL_BLONDE" in rule_code
            or (
                target_shade
                and any(
                    target_shade.shade_code.startswith(pre)
                    for pre in ("12/", "11.", "12-", "10-", "11-", "13.", "1000", "1038", "1511", "1517", "2000", "3000", "11N", "11A", "11V", "12B", "UL-")
                )
            )
            or (target_shade and any(p in (target_shade.shade_name or "").lower() for p in ("highlift", "superlift", "platinum", "special blonde", "ultimate blonde", "ultra-lift")))
        )
        is_pastel_toning = req_dev_pct <= Decimal("2.2") and roots_delta == 0
        if is_highlift_shade or is_pastel_toning:
            ratio_parts = Decimal("2.0")
        elif is_one_to_one_brand:
            ratio_parts = Decimal("1.0")
        else:
            ratio_parts = Decimal("1.5")

        dev_formula = DeveloperComponentFormula(
            developer_id=resolved_dev.id if resolved_dev else None,
            developer_name=resolved_dev.product_name
            if resolved_dev
            else f"{manufacturer.name} {req_dev_pct:g}% ({dev_vol} Vol) Developer",
            concentration_percent=req_dev_pct,
            volume_in_vol=dev_vol,
            parts=ratio_parts,
            weight_grams=Decimal("60.0") * ratio_parts,
        )

        # Build product components
        products: list[ProductComponentFormula] = []
        grey_pct = float(roots.grey_percentage)
        grey_notes: str | None = None
        repig_notes_single: str | None = None

        # Bowl 1 darkening delta: use roots_delta when zonal, max_darkening_delta when uniform
        bowl_1_darkening_delta = (
            max_darkening_delta if conditions_uniform else roots_delta
        )

        # Check Repigmentation for -2 or -3 levels darkening (Bowl 1)
        if bowl_1_darkening_delta == -3:
            # Delta = -3 levels: 1/3 Copper/Gold priming filler
            copper_filler = find_filler_shade(
                shades, target_lvl, ToneFamilyEnum.COPPER, manufacturer.name
            )
            filler_code = copper_filler.shade_code if copper_filler else None
            filler_name = (
                copper_filler.shade_name
                if copper_filler
                else f"Level {target_lvl+1} Copper Priming Filler (out of stock — select substitute)"
            )
            if copper_filler is None:
                warnings.append(
                    f"No in-stock copper priming filler found in {manufacturer.name} for 3-level darkening — restore filler stock or switch brand."
                )

            repig_notes_single = (
                f"Darkening by 3 levels (Level {roots_lvl} to Level {target_lvl}): Added 1/3 Copper priming filler "
                f"({filler_code}) to formula to reconstruct lost warm pheomelanin foundation."
            )
            products.append(
                ProductComponentFormula(
                    product_type="FILLER",
                    product_id=copper_filler.product_id if copper_filler else None,
                    product_name=filler_name,
                    shade_id=copper_filler.id if copper_filler else None,
                    shade_code=filler_code,
                    shade_name=filler_name,
                    parts=Decimal("0.25") if (grey_pct >= 50.0 and pure_natural_shade is not None) else Decimal("0.33"),
                    weight_grams=Decimal("15.0") if (grey_pct >= 50.0 and pure_natural_shade is not None) else Decimal("20.0"),
                    notes="Copper priming filler to replenish missing underlying warmth.",
                )
            )
            if (
                grey_pct >= 50.0
                and pure_natural_shade is not None
                and target.primary_tone != ToneFamilyEnum.NATURAL
            ):
                products.append(
                    ProductComponentFormula(
                        product_type="PURE_NATURAL",
                        product_id=pure_natural_shade.product_id,
                        product_name=pure_natural_shade.shade_name,
                        shade_id=pure_natural_shade.id,
                        shade_code=pure_natural_shade.shade_code,
                        shade_name=pure_natural_shade.shade_name,
                        parts=Decimal("0.38"),
                        weight_grams=Decimal("22.5"),
                        is_pure_natural=True,
                        notes=f"Pure Naturals ({pure_natural_shade.shade_code}) for {grey_pct:.0f}% grey coverage.",
                    )
                )
                products.append(
                    cls._make_target_shade_component(
                        target_shade=target_shade,
                        target_lvl=target_lvl,
                        parts=Decimal("0.37"),
                        weight_grams=Decimal("22.5"),
                        is_closest_match=is_closest_target_match,
                        closest_note=closest_note,
                        default_notes="Target fashion reflect.",
                    )
                )
            else:
                products.append(
                    cls._make_target_shade_component(
                        target_shade=target_shade,
                        target_lvl=target_lvl,
                        parts=Decimal("0.67"),
                        weight_grams=Decimal("40.0"),
                        is_closest_match=is_closest_target_match,
                        closest_note=closest_note,
                        default_notes="Target fashion reflect.",
                    )
                )
            source_refs.append("Professional Colour Tint-Back & Filler Guidelines")

        elif bowl_1_darkening_delta == -2:
            # Delta = -2 levels: 25% Gold warm base addition
            gold_filler = find_filler_shade(
                shades, target_lvl, ToneFamilyEnum.GOLD, manufacturer.name
            )
            filler_code = gold_filler.shade_code if gold_filler else None
            filler_name = (
                gold_filler.shade_name
                if gold_filler
                else f"Level {target_lvl} Warm Gold Priming Base (out of stock — select substitute)"
            )
            if gold_filler is None:
                warnings.append(
                    f"No in-stock warm gold priming filler found in {manufacturer.name} for 2-level darkening — restore filler stock or switch brand."
                )

            repig_notes_single = (
                f"Darkening by 2 levels (Level {roots_lvl} to Level {target_lvl}): Added 25% Gold warm tone "
                f"({filler_code}) to formula to replace missing underlying warmth and avoid hollow/khaki cast."
            )
            products.append(
                ProductComponentFormula(
                    product_type="FILLER",
                    product_id=gold_filler.product_id if gold_filler else None,
                    product_name=filler_name,
                    shade_id=gold_filler.id if gold_filler else None,
                    shade_code=filler_code,
                    shade_name=filler_name,
                    parts=Decimal("0.25"),
                    weight_grams=Decimal("15.0"),
                    notes="Warm Gold priming base to prevent hollow tone.",
                )
            )
            if (
                grey_pct >= 50.0
                and pure_natural_shade is not None
                and target.primary_tone != ToneFamilyEnum.NATURAL
            ):
                products.append(
                    ProductComponentFormula(
                        product_type="PURE_NATURAL",
                        product_id=pure_natural_shade.product_id,
                        product_name=pure_natural_shade.shade_name,
                        shade_id=pure_natural_shade.id,
                        shade_code=pure_natural_shade.shade_code,
                        shade_name=pure_natural_shade.shade_name,
                        parts=Decimal("0.38"),
                        weight_grams=Decimal("22.5"),
                        is_pure_natural=True,
                        notes=f"Pure Naturals ({pure_natural_shade.shade_code}) for {grey_pct:.0f}% grey coverage.",
                    )
                )
                products.append(
                    cls._make_target_shade_component(
                        target_shade=target_shade,
                        target_lvl=target_lvl,
                        parts=Decimal("0.37"),
                        weight_grams=Decimal("22.5"),
                        is_closest_match=is_closest_target_match,
                        closest_note=closest_note,
                        default_notes="Target fashion reflect.",
                    )
                )
            else:
                products.append(
                    cls._make_target_shade_component(
                        target_shade=target_shade,
                        target_lvl=target_lvl,
                        parts=Decimal("0.75"),
                        weight_grams=Decimal("45.0"),
                        is_closest_match=is_closest_target_match,
                        closest_note=closest_note,
                        default_notes="Target fashion reflect.",
                    )
                )
            source_refs.append("Professional Colour Tint-Back & Filler Guidelines")

        # Standard grey coverage check
        elif grey_pct >= 50.0 and pure_natural_shade is not None:
            # L'Oreal Majirel official >50% warm-grey rule: mix 1/2 Gold (.3) base when available
            grey_base_shade = pure_natural_shade
            grey_base_label = f"Pure Naturals ({pure_natural_shade.shade_code})"
            if is_loreal and target.primary_tone in (
                ToneFamilyEnum.GOLD,
                ToneFamilyEnum.COPPER,
                ToneFamilyEnum.RED,
                ToneFamilyEnum.MAHOGANY,
            ):
                gold_base = next(
                    (
                        s
                        for s in shades
                        if not cls._is_additive_or_lightener(s)
                        and s.shade_mappings
                        and s.shade_mappings[0].uhcr_level == target_lvl
                        and s.shade_mappings[0].primary_tone == ToneFamilyEnum.GOLD.value
                        and s.shade_mappings[0].secondary_tone is None
                    ),
                    None,
                )
                if gold_base is not None:
                    grey_base_shade = gold_base
                    grey_base_label = f"Majirel Gold Base ({gold_base.shade_code})"

            same_as_target = target_shade is not None and (
                grey_base_shade.id == target_shade.id
                or (
                    grey_base_shade.shade_code
                    and grey_base_shade.shade_code == target_shade.shade_code
                )
            )
            if same_as_target:
                grey_notes = (
                    f"White hair percentage is {grey_pct:.0f}%. Using 100% {grey_base_label} "
                    "for opaque grey coverage."
                )
                products.append(
                    ProductComponentFormula(
                        product_type="PURE_NATURAL",
                        product_id=grey_base_shade.product_id,
                        product_name=grey_base_shade.shade_name,
                        shade_id=grey_base_shade.id,
                        shade_code=grey_base_shade.shade_code,
                        shade_name=grey_base_shade.shade_name,
                        parts=Decimal("1.0"),
                        weight_grams=Decimal("60.0"),
                        is_pure_natural=True,
                        notes="Grey coverage base shade for opaque white hair coverage.",
                    )
                )
            else:
                # 50-100% white hair: 1:1 Grey Base : Fashion Shade
                grey_notes = (
                    f"White hair percentage is {grey_pct:.0f}%. Added 1/2 {grey_base_label} "
                    "to ensure complete 100% opaque grey coverage."
                )
                products.append(
                    ProductComponentFormula(
                        product_type="PURE_NATURAL",
                        product_id=grey_base_shade.product_id,
                        product_name=grey_base_shade.shade_name,
                        shade_id=grey_base_shade.id,
                        shade_code=grey_base_shade.shade_code,
                        shade_name=grey_base_shade.shade_name,
                        parts=Decimal("0.5"),
                        weight_grams=Decimal("30.0"),
                        is_pure_natural=True,
                        notes=f"{grey_base_label} for grey coverage.",
                    )
                )
                products.append(
                    cls._make_target_shade_component(
                        target_shade=target_shade,
                        target_lvl=target_lvl,
                        parts=Decimal("0.5"),
                        weight_grams=Decimal("30.0"),
                        is_closest_match=is_closest_target_match,
                        closest_note=closest_note,
                        fallback_name="Fashion Shade",
                        default_notes="Fashion reflect component.",
                    )
                )
            source_refs.append("Koleston Perfect Usage Guidelines Page 2 - Coloring grey hair")
        elif grey_pct >= 30.0 and pure_natural_shade is not None:
            same_as_target = target_shade is not None and (
                pure_natural_shade.id == target_shade.id
                or (
                    pure_natural_shade.shade_code
                    and pure_natural_shade.shade_code == target_shade.shade_code
                )
            )
            if same_as_target:
                grey_notes = (
                    f"White hair percentage is {grey_pct:.0f}%. Using 100% Pure Naturals "
                    f"({pure_natural_shade.shade_code}) for reliable grey blending."
                )
                products.append(
                    ProductComponentFormula(
                        product_type="PURE_NATURAL",
                        product_id=pure_natural_shade.product_id,
                        product_name=pure_natural_shade.shade_name,
                        shade_id=pure_natural_shade.id,
                        shade_code=pure_natural_shade.shade_code,
                        shade_name=pure_natural_shade.shade_name,
                        parts=Decimal("1.0"),
                        weight_grams=Decimal("60.0"),
                        is_pure_natural=True,
                        notes="Pure Natural base for grey blending.",
                    )
                )
            else:
                # 30-50% white hair: 1/3 Pure Natural : 2/3 Fashion Shade
                grey_notes = (
                    f"White hair percentage is {grey_pct:.0f}%. Added 1/3 Pure Naturals ({pure_natural_shade.shade_code}) "
                    "for reliable grey blending."
                )
                products.append(
                    ProductComponentFormula(
                        product_type="PURE_NATURAL",
                        product_id=pure_natural_shade.product_id,
                        product_name=pure_natural_shade.shade_name,
                        shade_id=pure_natural_shade.id,
                        shade_code=pure_natural_shade.shade_code,
                        shade_name=pure_natural_shade.shade_name,
                        parts=Decimal("0.33"),
                        weight_grams=Decimal("20.0"),
                        is_pure_natural=True,
                        notes="Pure Natural component for grey blending.",
                    )
                )
                products.append(
                    cls._make_target_shade_component(
                        target_shade=target_shade,
                        target_lvl=target_lvl,
                        parts=Decimal("0.67"),
                        weight_grams=Decimal("40.0"),
                        is_closest_match=is_closest_target_match,
                        closest_note=closest_note,
                        fallback_name="Fashion Shade",
                        default_notes="Fashion reflect component.",
                    )
                )
            source_refs.append("Koleston Perfect Usage Guidelines Page 2 - Coloring grey hair")
        else:
            # <30% grey and no repigmentation: Full fashion shade or 5:1 custom intermix if missing
            if cls._should_use_booster_intermix(
                target=target,
                target_shade=target_shade,
                pure_natural_shade=pure_natural_shade,
                special_mix_shade=special_mix_shade,
                is_closest_target_match=is_closest_target_match,
            ):
                assert pure_natural_shade is not None and special_mix_shade is not None
                products.extend(
                    cls._build_booster_intermix_products(
                        pure_natural_shade=pure_natural_shade,
                        booster_shade=special_mix_shade,
                        target=target,
                        base_grams=Decimal("60.0"),
                    )
                )
            else:
                products.append(
                    cls._make_target_shade_component(
                        target_shade=target_shade,
                        target_lvl=target_lvl,
                        parts=Decimal("1.0"),
                        weight_grams=Decimal("60.0"),
                        is_closest_match=is_closest_target_match,
                        closest_note=closest_note,
                    )
                )

        # Check Special Mix (Rule of 12) & missing secondary reflect booster
        sec_mod_single = cls._find_secondary_modifier(shades, target, target_shade)
        cls._append_secondary_modifier(products, sec_mod_single, target, Decimal("60.0"))
        special_mix_notes: str | None = (
            f"Secondary Tone Compensation: Added 15% Special Mix {sec_mod_single.shade_code} "
            f"to deliver missing {target.secondary_tone.value} reflect."
            if (sec_mod_single is not None and target.secondary_tone is not None)
            else None
        )

        # Green cast neutralization: add warm red/copper counter-tone instead of plain neutral/brown alone
        has_green_single = any(
            r.observed_undertone == ToneFamilyEnum.GREEN for r in active_zones
        )
        if has_green_single:
            red_mod = next(
                (
                    s
                    for s in shades
                    if cls._is_additive_or_lightener(s)
                    and s.shade_mappings
                    and s.shade_mappings[0].colour_family in ("CORRECTOR", "SPECIAL_MIX")
                    and s.shade_mappings[0].primary_tone in ("RED", "COPPER", "MAHOGANY")
                ),
                None,
            )
            if red_mod is not None and not any(p.shade_id == red_mod.id for p in products):
                products.append(
                    ProductComponentFormula(
                        product_type="SPECIAL_MIX",
                        product_id=red_mod.product_id,
                        product_name=red_mod.shade_name,
                        shade_id=red_mod.id,
                        shade_code=red_mod.shade_code,
                        shade_name=red_mod.shade_name,
                        parts=Decimal("0.05"),
                        weight_grams=Decimal("2.0"),
                        notes="Warm red/copper counter-tone to neutralize green chlorine/ash cast.",
                    )
                )
                special_mix_notes = (
                    f"Green Cast Neutralization: Added 2g {red_mod.shade_code} ({red_mod.shade_name}) "
                    "to counteract green chlorine/copper or ash cast. Never apply ash/blue alone over green hair."
                )

        # Pre-lightened yellow L8-10 + ASH target: avoid blue-ash 0/11 (turns green); swap to violet corrector/toner
        effective_special_mix = special_mix_shade
        yellow_bleached_toning = (
            is_bleached_zone
            and roots_delta <= 0
            and target_lvl >= 8
            and roots.observed_undertone == ToneFamilyEnum.YELLOW
            and target.primary_tone == ToneFamilyEnum.ASH
        )
        if yellow_bleached_toning:
            violet_mod = next(
                (
                    s
                    for s in shades
                    if cls._is_additive_or_lightener(s)
                    and s.shade_mappings
                    and s.shade_mappings[0].colour_family in ("CORRECTOR", "SPECIAL_MIX")
                    and s.shade_mappings[0].primary_tone == ToneFamilyEnum.VIOLET.value
                ),
                None,
            )
            effective_special_mix = violet_mod
            if violet_mod is not None:
                va_shade = next(
                    (
                        s
                        for s in shades
                        if not cls._is_additive_or_lightener(s)
                        and s.shade_mappings
                        and s.shade_mappings[0].uhcr_level == target_lvl
                        and s.shade_mappings[0].primary_tone == ToneFamilyEnum.ASH.value
                        and s.shade_mappings[0].secondary_tone == ToneFamilyEnum.VIOLET.value
                    ),
                    None,
                )
                if va_shade is not None:
                    for idx, p in enumerate(products):
                        if p.product_type == "SHADE":
                            products[idx] = cls._make_target_shade_component(
                                target_shade=va_shade,
                                target_lvl=target_lvl,
                                parts=p.parts,
                                weight_grams=p.weight_grams or Decimal("60.0"),
                                default_notes="Violet-ash toner chosen to neutralize yellow cast without turning green.",
                            )
                            break

        if (
            is_wella
            and effective_special_mix is not None
            and not has_green_single
            and target.primary_tone
            in (
                ToneFamilyEnum.ASH,
                ToneFamilyEnum.VIOLET,
                ToneFamilyEnum.COPPER,
                ToneFamilyEnum.RED,
            )
        ):
            # Rule of 12: (12 - Level) cm per 30g base
            ribbon_cm = Decimal(12 - target_lvl)
            if ribbon_cm > 0:
                weight_g = ribbon_cm * Decimal("0.5")  # 2cm = 1g
                special_mix_notes = (
                    f"Wella Rule of 12: Add {ribbon_cm} cm ({weight_g}g) of Special Mix {effective_special_mix.shade_code} "
                    f"to intensify or control tonal reflect."
                )
                products.append(
                    ProductComponentFormula(
                        product_type="SPECIAL_MIX",
                        product_id=effective_special_mix.product_id,
                        product_name=effective_special_mix.shade_name,
                        shade_id=effective_special_mix.id,
                        shade_code=effective_special_mix.shade_code,
                        shade_name=effective_special_mix.shade_name,
                        parts=Decimal("0.05"),
                        weight_grams=weight_g,
                        length_cm=ribbon_cm,
                        notes=f"Rule of 12 tonal booster: {ribbon_cm} cm.",
                    )
                )
                source_refs.append("Koleston Perfect Usage Guidelines Page 3 - Special Mix")

        # Mixing ratio and dev time
        if is_highlift_shade:
            mix_ratio = "1:2"
            dev_time = 55 if is_alfaparf else (45 if (is_keune or is_goldwell or is_matrix) else 50)
            dev_time_range = f"{dev_time} min without heat"
        elif is_pastel_toning:
            mix_ratio = "1:2"
            dev_time = 15
            dev_time_range = "15–20 min visual timing without heat"
        elif is_target_demi:
            mix_ratio = "1:2"
            dev_time = 20
            dev_time_range = "20 min without heat, 15 min with Climazon"
        elif is_one_to_one_brand:
            mix_ratio = "1:1"
            dev_time = 40 if is_proads else (30 if is_goldwell else 35)
            dev_time_range = f"{dev_time - 5}–{dev_time} min without heat"
        else:
            mix_ratio = "1:1.5"
            dev_time = 35
            dev_time_range = "35 min without heat"

        # Check if verified product rules specify baseline development time or mixing ratio
        # (Run before Indian coarse phenotype extension so rules do not overwrite the +10 min dwell adjustment!)
        target_prod_id = target_shade.product_id if target_shade is not None else None
        sorted_rules = sorted(
            rules,
            key=lambda r: (
                1 if target_prod_id is not None and getattr(r, "product_id", None) == target_prod_id else 0,
                int(getattr(r, "priority", 0) or 0),
            ),
        )
        if not is_pastel_toning:
            for r in sorted_rules:
                actions = r.actions if hasattr(r, "actions") and isinstance(r.actions, dict) else {}
                conditions = r.conditions if hasattr(r, "conditions") and isinstance(r.conditions, dict) else {}
                is_rule_highlift = (
                    conditions.get("product_family") == "Special Blonde"
                    or conditions.get("shade_series") in ("12/", "Platinum", "Superlift", "Highlift", "12-", "10-", "11.", "13.")
                )
                rule_svc = (getattr(r, "service_type", None) or conditions.get("service_type") or "").upper()
                if rule_svc == "TONER" or conditions.get("shade_series") in ("Harmonizer", "Harmonizers", "Toner", "Toners", "Pastel", "Pastels"):
                    continue
                if rule_svc == "DEMI_PERMANENT_COLOUR" and not is_target_demi:
                    continue
                if rule_svc == "PERMANENT_COLOUR" and is_target_demi:
                    continue
                if not is_highlift_shade and is_rule_highlift:
                    continue
                if is_highlift_shade and not is_rule_highlift:
                    continue

                if "development_time_minutes" in actions:
                    dev_time = int(actions["development_time_minutes"])
                    dev_time_range = f"{dev_time} min without heat"

                if "mixing_ratio" in actions:
                    mr = actions["mixing_ratio"]
                    if isinstance(mr, str):
                        if ":" in mr:
                            try:
                                parts = mr.split(":", 1)
                                c_part = Decimal(parts[0].strip())
                                d_part = Decimal(parts[1].strip())
                                if c_part <= 0 or d_part < 0:
                                    raise ValueError("Mixing ratio parts must be positive.")
                                ratio_parts = d_part / c_part
                                mix_ratio = mr
                            except (InvalidOperation, ZeroDivisionError, ValueError, IndexError) as exc:
                                logger.warning("Ignoring malformed mixing_ratio %r: %s", mr, exc)
                        else:
                            mix_ratio = mr
                    elif isinstance(mr, dict):
                        c_parts = Decimal(str(mr.get("colour_parts", 1.0)))
                        d_parts = Decimal(str(mr.get("developer_parts", 1.0)))
                        ratio_parts = d_parts / c_parts
                        mix_ratio = f"1:{ratio_parts:g}"

        # Sync developer formula parts & weight with any product-rule mixing ratio override
        total_bowl_color_g = sum(
            (p.weight_grams or Decimal("0")) for p in products
        ) or Decimal("60.0")
        expected_dev_weight = (total_bowl_color_g * ratio_parts).quantize(Decimal("0.01"))
        if dev_formula.parts != ratio_parts or dev_formula.weight_grams != expected_dev_weight:
            dev_formula = dev_formula.model_copy(
                update={
                    "parts": ratio_parts,
                    "weight_grams": expected_dev_weight,
                }
            )

        # Indian Hair Phenotype Model & Coarse Texture Adjustment (+10 min after baseline product rules)
        is_coarse = (
            getattr(assessment.history, "hair_texture", "MEDIUM").upper()
            in ("COARSE", "RESISTANT", "COARSE_RESISTANT")
        )
        is_indian_deep = (
            assessment.market.upper() == "IN" and any(int(r.observed_level) <= 3 for r in active_zones)
        )
        if (is_coarse or is_indian_deep) and roots_delta > 0:
            dev_time = min(50, dev_time + 10)
            dev_time_range = f"{dev_time - 5}–{dev_time} min without heat (extended for Indian coarse eumelanin density)"
            warnings.append(
                "Indian Hair Phenotype / Coarse Texture: Natural Level 1–3 contains dense eumelanin granules. "
                "Extended processing time (+10 min) applied to break through the Level 4–5 red-orange wall."
            )
        elif is_coarse and grey_pct >= 70.0 and roots_delta <= 0:
            dev_time = max(dev_time, 45)
            dev_time_range = f"{dev_time - 5}–{dev_time} min without heat (extended for coarse resistant white hair)"
            resistant_note = (
                "Coarse/Resistant High Grey: Extended dwell time to 45 min. "
                "Consider pre-softening (mordanting) glassy white cuticles before full application for opaque coverage."
            )
            grey_notes = f"{grey_notes} {resistant_note}".strip() if grey_notes else resistant_note
            warnings.append(resistant_note)

        # Porosity & Condition Modifiers
        has_high_porosity = any(
            r.porosity in (PorosityEnum.HIGH, PorosityEnum.EXTREME) for r in active_zones
        )
        porosity_comp_text: str | None = None
        if has_high_porosity:
            pre_treat_example = (
                "Wella Service Pre-Color Treatment"
                if is_wella
                else (
                    "L'Oréal Metal Detox"
                    if is_loreal
                    else f"{manufacturer.name} porosity-equalising pre-treatment"
                )
            )
            porosity_comp_text = "High porosity recorded at the roots." if is_root_touch_up else (
                f"High cuticle porosity detected in lengths/ends. Apply a porosity equalising protein spray "
                f"(e.g., {pre_treat_example}) prior to chemical application. "
                "For high porosity ends, reduce dwell time or emulsify during final 10–15 minutes to avoid over-pigmentation."
            )

        if technique in ("SHADOW_ROOT", "COLOR_MELT"):
            # Dual-Bowl Master Color Melt
            shadow_level = max(1, min(int(roots.observed_level), target_lvl - 1))
            shadow_shade = next(
                (
                    s
                    for s in shades
                    if s.shade_mappings
                    and int(s.shade_mappings[0].uhcr_level) == shadow_level
                    and s.shade_mappings[0].primary_tone == ToneFamilyEnum.NATURAL.value
                    and s.shade_mappings[0].secondary_tone is None
                ),
                pure_natural_shade or target_shade,
            )
            shadow_code = shadow_shade.shade_code if shadow_shade else None
            shadow_name = (
                shadow_shade.shade_name
                if shadow_shade
                else f"Level {shadow_level} Natural Depth Anchor (out of stock)"
            )
            shadow_ratio_parts = Decimal("1.0") if is_one_to_one_brand else Decimal("1.5")
            shadow_dev_obj = cls._resolve_developer(developers, Decimal("6.0")) or resolved_dev

            dev_shadow_formula = DeveloperComponentFormula(
                developer_id=shadow_dev_obj.id if shadow_dev_obj else None,
                developer_name=shadow_dev_obj.product_name if shadow_dev_obj else "20 Vol (6%) Developer (Roots Anchor)",
                concentration_percent=Decimal("6.0"),
                volume_in_vol=20,
                parts=shadow_ratio_parts,
                weight_grams=Decimal("30.0") * shadow_ratio_parts,
            )

            stage_bowl_1 = FormulationStage(
                stage_number=stage_counter,
                service_type=ServiceClassificationEnum.DEPOSIT,
                stage_description="Bowl 1 (Root Shadow / Depth Anchor): Depth anchor applied to regrowth zone.",
                target_regions=[HairRegionEnum.ROOTS],
                products=[
                    ProductComponentFormula(
                        product_type="SHADOW_BASE",
                        product_id=shadow_shade.product_id if shadow_shade else None,
                        product_name=shadow_name,
                        shade_id=shadow_shade.id if shadow_shade else None,
                        shade_code=shadow_code,
                        shade_name=shadow_name,
                        parts=Decimal("1.0"),
                        weight_grams=Decimal("30.0"),
                        notes="Root shadow permanent hair colour cream to create seamless depth.",
                    )
                ],
                developer=dev_shadow_formula,
                mixing_ratio_text=f"1:{shadow_ratio_parts:g}",
                development_time_minutes=35,
                development_time_range="35 min without heat",
                heat_permitted=False,
                application_instructions=(
                    "Apply Bowl 1 with a fine tint brush to roots / regrowth only (approx. 1 to 1.5 inches from scalp). "
                    "Anchor base depth."
                ),
                rules_applied=[rule_code, "TECHNIQUE-SHADOW-ROOT-BOWL-1"],
                source_document_references=["Salon Creative Color Melt & Shadow Root Guide"],
            )
            stage_counter += 1

            # Bowl 2: Mid-Lengths & Ends Melt
            melt_dev_vol = 10 if has_high_porosity else 20
            melt_dev_pct = Decimal("3.0") if has_high_porosity else Decimal("6.0")
            melt_dev_obj = cls._resolve_developer(developers, melt_dev_pct) or resolved_dev
            melt_ratio_parts = Decimal("1.0") if is_one_to_one_brand else Decimal("1.5")
            dev_melt_formula = DeveloperComponentFormula(
                developer_id=melt_dev_obj.id if melt_dev_obj else None,
                developer_name=melt_dev_obj.product_name if melt_dev_obj else f"{melt_dev_vol} Vol Developer (Melt Glaze)",
                concentration_percent=melt_dev_pct,
                volume_in_vol=melt_dev_vol,
                parts=melt_ratio_parts,
                weight_grams=Decimal("45.0") * melt_ratio_parts,
            )

            melt_grey_pct = max(float(mid.grey_percentage), float(ends.grey_percentage))
            melt_needs_grey_base = (
                melt_grey_pct >= 50.0
                and pure_natural_shade is not None
                and target.primary_tone != ToneFamilyEnum.NATURAL
            )
            melt_products: list[ProductComponentFormula] = []
            if melt_needs_grey_base and pure_natural_shade is not None:
                melt_products.append(
                    ProductComponentFormula(
                        product_type="PURE_NATURAL",
                        product_id=pure_natural_shade.product_id,
                        product_name=pure_natural_shade.shade_name,
                        shade_id=pure_natural_shade.id,
                        shade_code=pure_natural_shade.shade_code,
                        shade_name=pure_natural_shade.shade_name,
                        parts=Decimal("0.5"),
                        weight_grams=Decimal("22.5"),
                        is_pure_natural=True,
                        notes=f"Pure Naturals ({pure_natural_shade.shade_code}) for {melt_grey_pct:.0f}% grey coverage.",
                    )
                )
                melt_products.append(
                    cls._make_target_shade_component(
                        target_shade=target_shade,
                        target_lvl=target_lvl,
                        parts=Decimal("0.5"),
                        weight_grams=Decimal("22.5"),
                        is_closest_match=is_closest_target_match,
                        closest_note=closest_note,
                        product_type="MELT_GLAZE",
                        fallback_name="Target Glaze",
                        default_notes="Target tonal reflect melt.",
                    )
                )
            else:
                melt_products.append(
                    cls._make_target_shade_component(
                        target_shade=target_shade,
                        target_lvl=target_lvl,
                        parts=Decimal("1.0"),
                        weight_grams=Decimal("45.0"),
                        is_closest_match=is_closest_target_match,
                        closest_note=closest_note,
                        product_type="MELT_GLAZE",
                        fallback_name="Target Glaze",
                        default_notes="Target tonal reflect melt.",
                    )
                )

            stage_bowl_2 = FormulationStage(
                stage_number=stage_counter,
                service_type=overall_classification,
                stage_description="Bowl 2 (Luminous Color Melt): Vibrant fashion glaze feathered through lengths.",
                target_regions=[HairRegionEnum.MID_LENGTHS, HairRegionEnum.ENDS],
                products=melt_products,
                developer=dev_melt_formula,
                mixing_ratio_text=f"1:{melt_ratio_parts:g}",
                development_time_minutes=30,
                development_time_range="30 min concurrent with Bowl 1",
                heat_permitted=False,
                application_instructions=(
                    "Immediately following Bowl 1, apply Bowl 2 through mid-lengths and ends. Use a wide-tooth comb "
                    "or gloved fingers to smudge and blur the boundary line between Bowl 1 and Bowl 2 for an ultra-seamless melted gradient."
                ),
                rules_applied=[rule_code, "TECHNIQUE-COLOR-MELT-BOWL-2"],
                source_document_references=["Salon Creative Color Melt & Shadow Root Guide"],
            )
            stages.extend([stage_bowl_1, stage_bowl_2])
            source_refs.append("Salon Creative Color Melt & Shadow Root Guide")
        elif technique == "GLOSS_TONING":
            # Deposit-only toning gloss honoring the selected demi-permanent line's rules
            if is_target_demi:
                dev_gloss_rec = (
                    cls._resolve_developer(developers, Decimal("1.9"), prefer_demi=True)
                    or cls._resolve_developer(developers, Decimal("2.7"), prefer_demi=True)
                    or cls._resolve_developer(developers, Decimal("4.0"), prefer_demi=True)
                    or cls._resolve_developer(developers, Decimal("3.0"), prefer_demi=True)
                )
            else:
                dev_gloss_rec = cls._resolve_developer(developers, Decimal("3.0")) or cls._resolve_developer(
                    developers, Decimal("1.9")
                )
            gloss_pct = dev_gloss_rec.concentration_percent if dev_gloss_rec else (Decimal("1.9") if is_target_demi else Decimal("3.0"))
            gloss_vol = 6 if gloss_pct < Decimal("2.5") else (9 if gloss_pct < Decimal("3.2") else (13 if gloss_pct >= Decimal("3.8") else 10))
            if roots_delta > 0 or any(target_lvl > int(r.observed_level) for r in (roots, mid, ends)):
                warnings.append(
                    f"Gloss / Toning uses deposit-only developer ({gloss_vol} Vol / {gloss_pct:g}%) and cannot lift Level {roots_lvl} "
                    f"hair to Level {target_lvl}. Pre-lighten first or select Full Head (ALL_OVER) for lift."
                )
            gloss_ratio_parts = Decimal("2.0") if (is_target_demi and is_wella) else (Decimal("1.5") if (is_target_demi and is_loreal) else Decimal("1.0"))
            if is_target_demi:
                target_pid = target_shade.product_id if target_shade is not None else None
                for r in rules:
                    r_svc = (getattr(r, "service_type", None) or "").upper()
                    if r_svc == "DEMI_PERMANENT_COLOUR" and (target_pid is None or getattr(r, "product_id", None) == target_pid):
                        mr = (r.actions or {}).get("mixing_ratio") if isinstance(r.actions, dict) else None
                        if isinstance(mr, dict) and mr.get("colour_parts") and mr.get("developer_parts") is not None:
                            gloss_ratio_parts = Decimal(str(mr["developer_parts"])) / Decimal(str(mr["colour_parts"]))
                            break
            gloss_color_total = sum((p.weight_grams or Decimal("0")) for p in products) or Decimal("60.0")
            dev_gloss = DeveloperComponentFormula(
                developer_id=dev_gloss_rec.id if dev_gloss_rec else None,
                developer_name=(
                    dev_gloss_rec.product_name
                    if dev_gloss_rec
                    else f"{manufacturer.name} {gloss_vol} Vol ({gloss_pct:g}%) Deposit-Only Gloss Activator"
                ),
                concentration_percent=gloss_pct,
                volume_in_vol=gloss_vol,
                parts=gloss_ratio_parts,
                weight_grams=(gloss_color_total * gloss_ratio_parts).quantize(Decimal("0.01")),
            )
            gloss_line_label = (
                "Color Touch" if is_wella else ("Dia Light" if is_loreal else manufacturer.name)
            )
            gloss_instructions = (
                f"Apply {gloss_line_label} demi-permanent gloss evenly to shampooed, towel-dried hair. "
                "Process 20 min without heat (or 15 min with Climazon) with visual inspection."
                if (is_target_demi and is_wella)
                else (
                    f"Apply {gloss_line_label} demi-permanent gloss evenly to towel-dried hair. "
                    "Process up to 20 min without heat with visual inspection."
                    if is_target_demi
                    else (
                        "Apply toning gloss to damp or dry hair at the shampoo basin or station. "
                        "Massage thoroughly to saturate fibers. Dwell 15–20 min with visual inspection."
                    )
                )
            )
            if green_neutralizer_note:
                gloss_instructions = f"{gloss_instructions} {green_neutralizer_note}"
            gloss_rules = (
                ["WELLA-CT-MIX", "WELLA-CT-TIME", "TECHNIQUE-GLOSS-TONING"]
                if is_target_demi and is_wella
                else (
                    ["LOREAL-DIALIGHT-MIX", "LOREAL-DIALIGHT-TIME", "TECHNIQUE-GLOSS-TONING"]
                    if is_target_demi and is_loreal
                    else [rule_code, "TECHNIQUE-GLOSS-TONING"]
                )
            )
            gloss_doc = (
                "Wella Color Touch Usage Guidelines (2023)"
                if is_target_demi and is_wella
                else (
                    "L'Oréal Dia Light Official Shade Chart (LPFEBDL01)"
                    if is_target_demi and is_loreal
                    else "Salon Demi-Permanent Toning & Glossing Protocol"
                )
            )
            stage_gloss = FormulationStage(
                stage_number=stage_counter,
                service_type=ServiceClassificationEnum.TONING,
                stage_description=f"Stage {stage_counter}: Deposit-Only Toning Glaze (No Base Lift).",
                target_regions=[HairRegionEnum.ROOTS, HairRegionEnum.MID_LENGTHS, HairRegionEnum.ENDS],
                products=products,
                developer=dev_gloss,
                mixing_ratio_text=f"1:{gloss_ratio_parts:g}",
                development_time_minutes=20,
                development_time_range="20 min without heat, 15 min with Climazon" if (is_target_demi and is_wella) else ("2–20 min without heat" if is_target_demi and is_loreal else "15–20 min visual timing"),
                heat_permitted=is_target_demi and is_wella,
                application_instructions=gloss_instructions,
                rules_applied=gloss_rules,
                source_document_references=[gloss_doc],
            )
            stages.append(stage_gloss)
            source_refs.append(gloss_doc)
        elif technique in ("ROOT_TOUCH_UP", "REGROWTH_ONLY"):
            stage_roots = FormulationStage(
                stage_number=stage_counter,
                service_type=region_classes[HairRegionEnum.ROOTS],
                stage_description=f"Stage {stage_counter}: Regrowth Touch-Up (Roots Only).",
                target_regions=[HairRegionEnum.ROOTS],
                products=products,
                developer=dev_formula,
                mixing_ratio_text=mix_ratio,
                development_time_minutes=dev_time,
                development_time_range=dev_time_range,
                heat_permitted=False,
                application_instructions=(
                    "Apply strictly to virgin regrowth roots (1–2 cm from scalp) in fine 0.5 cm sections. "
                    f"Process roots only for {dev_time} minutes."
                ),
                rules_applied=[rule_code, "TECHNIQUE-ROOT-TOUCH-UP"],
                source_document_references=["Salon Regrowth Maintenance Protocol"],
            )
            stages.append(stage_roots)
            source_refs.append("Salon Regrowth Maintenance Protocol")
        elif technique in ("BALAYAGE", "BALAYAGE_FOIL"):
            max_lengths_lift = max(target_lvl - int(mid.observed_level), target_lvl - int(ends.observed_level))
            balayage_on_scalp = mid.is_on_scalp or ends.is_on_scalp
            bal_req_pct = (
                Decimal("6.0")
                if balayage_on_scalp
                else (Decimal("9.0") if max_lengths_lift >= 4 else Decimal("6.0"))
            )
            bal_vol = 20 if balayage_on_scalp else (30 if max_lengths_lift >= 4 else 20)
            dev_bal = cls._resolve_developer(
                developers, bal_req_pct, is_freelights=is_wella
            ) or cls._resolve_developer(developers, Decimal("6.0"))
            bal_dev_pct = dev_bal.concentration_percent if dev_bal else bal_req_pct
            if balayage_on_scalp and bal_dev_pct > Decimal("6.0"):
                dev_bal = cls._resolve_developer(developers, Decimal("6.0"))
                bal_dev_pct = dev_bal.concentration_percent if dev_bal else Decimal("6.0")
            bal_dev_formula = DeveloperComponentFormula(
                developer_id=dev_bal.id if dev_bal else None,
                developer_name=(
                    dev_bal.product_name
                    if dev_bal
                    else f"{manufacturer.name} {bal_vol} Vol ({bal_req_pct:g}%) Open-Air Balayage Developer"
                ),
                concentration_percent=bal_dev_pct,
                volume_in_vol=30 if bal_dev_pct >= Decimal("8.5") else 20,
                parts=Decimal("1.5"),
                weight_grams=Decimal("45.0"),
            )
            bal_lightener_name = (
                lightener_prod.shade_name
                if lightener_prod
                else f"{manufacturer.name} Freehand / Clay Lightener"
            )
            bal_lightener_code = (
                lightener_prod.shade_code
                if lightener_prod
                else f"{brand_rule_prefix}-LIGHTENER-BAL"
            )
            bal_rule_lift = (
                "WELLA-BLONDOR-POWDER-MIX" if is_wella else f"{brand_rule_prefix}-LIGHTENER-MIX"
            )
            stage_balayage = FormulationStage(
                stage_number=stage_counter,
                service_type=ServiceClassificationEnum.LIGHTENING,
                stage_description=f"Stage {stage_counter} — Balayage Ribbons: Open-air hand-painted mid-lengths & ends lift.",
                target_regions=[HairRegionEnum.MID_LENGTHS, HairRegionEnum.ENDS],
                products=[
                    ProductComponentFormula(
                        product_type="LIGHTENER",
                        product_id=lightener_prod.product_id if lightener_prod else None,
                        product_name=bal_lightener_name,
                        shade_code=bal_lightener_code,
                        shade_name=bal_lightener_name,
                        parts=Decimal("1.0"),
                        weight_grams=Decimal("30.0"),
                        notes="Hand-painted ribbons blended upward seamlessly away from roots.",
                    )
                ],
                developer=bal_dev_formula,
                mixing_ratio_text="1:1.5",
                development_time_minutes=35,
                development_time_range="30–40 min visual lift check",
                heat_permitted=False,
                application_instructions=(
                    "Paint V/W-shaped diagonal ribbons onto mid-lengths and saturate ends cleanly without harsh horizontal lines. "
                    "Rinse and towel-dry once lifted to clean pale undertone before applying gloss."
                ),
                rules_applied=[bal_rule_lift, "TECHNIQUE-BALAYAGE-LIFT"],
                source_document_references=[f"{manufacturer.name} Open-Air Balayage & Ribbon Guide"],
            )
            dev_gloss_bal = cls._resolve_developer(developers, Decimal("1.9")) or cls._resolve_developer(developers, Decimal("3.0"))
            bal_gloss_pct = dev_gloss_bal.concentration_percent if dev_gloss_bal else Decimal("1.9")
            bal_gloss_vol = 6 if bal_gloss_pct < Decimal("2.5") else 10
            bal_gloss_color_g = sum(
                (p.weight_grams or Decimal("0")) for p in products
            ) or Decimal("30.0")
            stage_bal_tone = FormulationStage(
                stage_number=stage_counter + 1,
                service_type=ServiceClassificationEnum.TONING,
                stage_description=f"Stage {stage_counter + 1} — Balayage Gloss: Neutralize & glaze lifted ribbons.",
                target_regions=[HairRegionEnum.MID_LENGTHS, HairRegionEnum.ENDS],
                products=products,
                developer=DeveloperComponentFormula(
                    developer_id=dev_gloss_bal.id if dev_gloss_bal else None,
                    developer_name=(
                        dev_gloss_bal.product_name
                        if dev_gloss_bal
                        else f"{manufacturer.name} {bal_gloss_pct:g}% ({bal_gloss_vol} Vol) Glaze Developer"
                    ),
                    concentration_percent=bal_gloss_pct,
                    volume_in_vol=bal_gloss_vol,
                    parts=Decimal("2.0"),
                    weight_grams=(bal_gloss_color_g * Decimal("2.0")).quantize(Decimal("0.1")),
                ),
                mixing_ratio_text="1:2",
                development_time_minutes=20,
                development_time_range="15–20 min visual toning check",
                heat_permitted=False,
                application_instructions=(
                    "Apply tonal glaze across damp pre-lightened ribbons and ends at the basin. "
                    "Emulsify evenly and monitor visually until target tone develops."
                ),
                rules_applied=[f"{brand_rule_prefix}-PASTEL-TONING", "TECHNIQUE-BALAYAGE-GLOSS"],
                source_document_references=[f"{manufacturer.name} Open-Air Balayage & Ribbon Guide"],
            )
            stages.extend([stage_balayage, stage_bal_tone])
            source_refs.append(f"{manufacturer.name} Open-Air Balayage & Ribbon Guide")
        elif not conditions_uniform:
            # Multi-Bowl Zonal Formulation (Anatomical Tri-Bowl Architecture)
            # Differentiates formulation across non-uniform regrowth, mid-lengths, and porous ends
            is_roots_mid_same = (
                roots.observed_level == mid.observed_level
                and roots.existing_artificial_colour == mid.existing_artificial_colour
                and roots.grey_percentage == mid.grey_percentage
                and roots.condition == mid.condition
                and roots.porosity == mid.porosity
            )
            is_mid_ends_same = (
                mid.observed_level == ends.observed_level
                and mid.existing_artificial_colour == ends.existing_artificial_colour
                and mid.grey_percentage == ends.grey_percentage
                and mid.condition == ends.condition
                and mid.porosity == ends.porosity
            )

            if not is_roots_mid_same and not is_mid_ends_same:
                # 3 Independent Bowls: Roots, Mid-Lengths, Ends
                stage_bowl_1 = _zonal_stage(
                    stage_number=stage_counter,
                    service_type=region_classes[HairRegionEnum.ROOTS],
                    stage_description=f"Stage {stage_counter} — Bowl 1 (Roots / Regrowth): Depth & Grey Coverage.",
                    target_regions=[HairRegionEnum.ROOTS],
                    products=products,
                    developer=dev_formula,
                    mixing_ratio_text=mix_ratio,
                    development_time_minutes=dev_time,
                    development_time_range=dev_time_range,
                    heat_permitted=False,
                    rules_applied=[rule_code, "ZONAL-MULTI-BOWL-ROOTS"],
                    source_document_references=["Salon Zonal Color Formulation Manual"],
                )
                stage_counter += 1

                dev_mid_formula, mid_ratio = cls._resolve_zone_developer_formula(
                    zone=mid,
                    target_lvl=target_lvl,
                    developers=developers,
                    manufacturer_name=manufacturer.name,
                    is_one_to_one_brand=is_one_to_one_brand,
                    is_fine_texture=is_fine_texture,
                    base_grams=Decimal("45.0"),
                )
                stage_bowl_2 = _zonal_stage(
                    stage_number=stage_counter,
                    service_type=region_classes[HairRegionEnum.MID_LENGTHS],
                    stage_description=f"Stage {stage_counter} — Bowl 2 (Mid-Lengths Balancing): Mid-strand tone alignment.",
                    target_regions=[HairRegionEnum.MID_LENGTHS],
                    products=cls._build_zone_deposit_products(
                        zone=mid,
                        target=target,
                        target_lvl=target_lvl,
                        target_shade=target_shade,
                        pure_natural_shade=pure_natural_shade,
                        shades=shades,
                        manufacturer_name=manufacturer.name,
                        base_grams=Decimal("45.0"),
                        is_wella=is_wella,
                        role_note="Mid-lengths tonal balancing formula.",
                        is_closest_match=is_closest_target_match,
                        closest_note=closest_note,
                    ),
                    developer=dev_mid_formula,
                    mixing_ratio_text=f"1:{mid_ratio:g}",
                    development_time_minutes=25,
                    development_time_range="25 min",
                    heat_permitted=False,
                    rules_applied=[rule_code, "ZONAL-MULTI-BOWL-MIDS"],
                    source_document_references=["Salon Zonal Color Formulation Manual"],
                )
                stage_counter += 1

                dev_ends_formula, ends_ratio = cls._resolve_zone_developer_formula(
                    zone=ends,
                    target_lvl=target_lvl,
                    developers=developers,
                    manufacturer_name=manufacturer.name,
                    is_one_to_one_brand=is_one_to_one_brand,
                    is_fine_texture=is_fine_texture,
                    base_grams=Decimal("30.0"),
                )
                ends_products = cls._build_zone_deposit_products(
                    zone=ends,
                    target=target,
                    target_lvl=target_lvl,
                    target_shade=target_shade,
                    pure_natural_shade=pure_natural_shade,
                    shades=shades,
                    manufacturer_name=manufacturer.name,
                    base_grams=Decimal("30.0"),
                    is_wella=is_wella,
                    role_note="Restorative deposit for porous/compromised ends.",
                    is_closest_match=is_closest_target_match,
                    closest_note=closest_note,
                )
                stage_bowl_3 = _zonal_stage(
                    stage_number=stage_counter,
                    service_type=ServiceClassificationEnum.TONING if ends.condition == HairConditionEnum.SEVERELY_DAMAGED else region_classes[HairRegionEnum.ENDS],
                    stage_description=f"Stage {stage_counter} — Bowl 3 (Ends Restorative Glaze): Low-volume conditioning deposit.",
                    target_regions=[HairRegionEnum.ENDS],
                    products=ends_products,
                    developer=dev_ends_formula,
                    mixing_ratio_text=f"1:{ends_ratio:g}",
                    development_time_minutes=15,
                    development_time_range="10–15 min visual timing",
                    heat_permitted=False,
                    rules_applied=[rule_code, "ZONAL-MULTI-BOWL-ENDS"],
                    source_document_references=["Salon Zonal Color Formulation Manual"],
                )
                stages.extend([stage_bowl_1, stage_bowl_2, stage_bowl_3])
                source_refs.append("Salon Zonal Color Formulation Manual — Tri-Bowl Technique")
            elif is_mid_ends_same:
                # 2 Bowls: Roots vs Lengths/Ends
                stage_bowl_1 = _zonal_stage(
                    stage_number=stage_counter,
                    service_type=region_classes[HairRegionEnum.ROOTS],
                    stage_description=f"Stage {stage_counter} — Bowl 1 (Roots / Regrowth): Regrowth formula.",
                    target_regions=[HairRegionEnum.ROOTS],
                    products=products,
                    developer=dev_formula,
                    mixing_ratio_text=mix_ratio,
                    development_time_minutes=dev_time,
                    development_time_range=dev_time_range,
                    heat_permitted=False,
                    rules_applied=[rule_code, "ZONAL-TWO-BOWL-ROOTS"],
                    source_document_references=["Salon Zonal Color Formulation Manual"],
                )
                stage_counter += 1

                lengths_delta = target_lvl - int(mid.observed_level)
                lengths_damaged = ends.condition == HairConditionEnum.SEVERELY_DAMAGED or mid.condition == HairConditionEnum.SEVERELY_DAMAGED
                lengths_high_porosity = (
                    mid.porosity in (PorosityEnum.HIGH, PorosityEnum.EXTREME)
                    or ends.porosity in (PorosityEnum.HIGH, PorosityEnum.EXTREME)
                    or getattr(mid, "is_bleached", False)
                    or getattr(ends, "is_bleached", False)
                )
                if lengths_damaged:
                    req_len_pct = Decimal("1.9")
                    fallback_len_vol = 6
                elif lengths_delta <= 0 or lengths_high_porosity:
                    req_len_pct = Decimal("3.0")
                    fallback_len_vol = 10
                else:
                    req_len_pct = Decimal("6.0")
                    fallback_len_vol = 20

                dev_lengths = cls._resolve_developer(developers, req_len_pct) or (
                    cls._resolve_developer(developers, Decimal("3.0")) if req_len_pct < Decimal("3.0") else None
                )
                lengths_dev_pct = dev_lengths.concentration_percent if dev_lengths else req_len_pct
                lengths_dev_vol = (
                    6
                    if lengths_dev_pct < Decimal("2.5")
                    else (10 if lengths_dev_pct <= Decimal("3.5") else 20)
                ) if dev_lengths else fallback_len_vol
                lengths_ratio = Decimal("1.0") if is_one_to_one_brand else Decimal("1.5")
                dev_lengths_formula = DeveloperComponentFormula(
                    developer_id=dev_lengths.id if dev_lengths else (dev_formula.developer_id if dev_formula else None),
                    developer_name=dev_lengths.product_name if dev_lengths else (dev_formula.developer_name if dev_formula else f"{lengths_dev_pct}% ({lengths_dev_vol} Vol) Developer"),
                    concentration_percent=lengths_dev_pct,
                    volume_in_vol=lengths_dev_vol,
                    parts=lengths_ratio,
                    weight_grams=Decimal("60.0") * lengths_ratio,
                )
                stage_bowl_2 = _zonal_stage(
                    stage_number=stage_counter,
                    service_type=region_classes[HairRegionEnum.MID_LENGTHS],
                    stage_description=f"Stage {stage_counter} — Bowl 2 (Mid-Lengths & Ends): Color refresh glaze.",
                    target_regions=[HairRegionEnum.MID_LENGTHS, HairRegionEnum.ENDS],
                    products=cls._build_zone_deposit_products(
                        zone=mid,
                        target=target,
                        target_lvl=target_lvl,
                        target_shade=target_shade,
                        pure_natural_shade=pure_natural_shade,
                        shades=shades,
                        manufacturer_name=manufacturer.name,
                        base_grams=Decimal("60.0"),
                        is_wella=is_wella,
                        role_note="Mid-lengths & ends refresh formula.",
                        is_closest_match=is_closest_target_match,
                        closest_note=closest_note,
                    ),
                    developer=dev_lengths_formula,
                    mixing_ratio_text=f"1:{lengths_ratio:g}",
                    development_time_minutes=20,
                    development_time_range="15–20 min",
                    heat_permitted=False,
                    rules_applied=[rule_code, "ZONAL-TWO-BOWL-LENGTHS"],
                    source_document_references=["Salon Zonal Color Formulation Manual"],
                )
                stages.extend([stage_bowl_1, stage_bowl_2])
                source_refs.append("Salon Zonal Color Formulation Manual — Dual-Bowl Technique")
            else:
                # 2 Bowls: Roots/Mids vs Ends
                stage_bowl_1 = _zonal_stage(
                    stage_number=stage_counter,
                    service_type=region_classes[HairRegionEnum.ROOTS],
                    stage_description=f"Stage {stage_counter} — Bowl 1 (Roots & Mid-Lengths): Foundation lift and deposit.",
                    target_regions=[HairRegionEnum.ROOTS, HairRegionEnum.MID_LENGTHS],
                    products=products,
                    developer=dev_formula,
                    mixing_ratio_text=mix_ratio,
                    development_time_minutes=dev_time,
                    development_time_range=dev_time_range,
                    heat_permitted=False,
                    rules_applied=[rule_code, "ZONAL-TWO-BOWL-ROOTS-MIDS"],
                    source_document_references=["Salon Zonal Color Formulation Manual"],
                )
                stage_counter += 1

                dev_ends_formula, ends_ratio = cls._resolve_zone_developer_formula(
                    zone=ends,
                    target_lvl=target_lvl,
                    developers=developers,
                    manufacturer_name=manufacturer.name,
                    is_one_to_one_brand=is_one_to_one_brand,
                    is_fine_texture=is_fine_texture,
                    base_grams=Decimal("30.0"),
                )
                ends_delta = target_lvl - int(ends.observed_level)
                stage_bowl_2 = _zonal_stage(
                    stage_number=stage_counter,
                    service_type=ServiceClassificationEnum.TONING if ends.condition == HairConditionEnum.SEVERELY_DAMAGED else region_classes[HairRegionEnum.ENDS],
                    stage_description=(
                        f"Stage {stage_counter} — Bowl 2 (Ends Lift & Tone): Virgin ends lift."
                        if ends_delta > 0 and ends.condition != HairConditionEnum.SEVERELY_DAMAGED
                        else f"Stage {stage_counter} — Bowl 2 (Porous Ends Restorative Glaze): Gentle deposit."
                    ),
                    target_regions=[HairRegionEnum.ENDS],
                    products=cls._build_zone_deposit_products(
                        zone=ends,
                        target=target,
                        target_lvl=target_lvl,
                        target_shade=target_shade,
                        pure_natural_shade=pure_natural_shade,
                        shades=shades,
                        manufacturer_name=manufacturer.name,
                        base_grams=Decimal("30.0"),
                        is_wella=is_wella,
                        role_note="Ends lift formula." if ends_delta > 0 else "Porous ends restorative formula.",
                        is_closest_match=is_closest_target_match,
                        closest_note=closest_note,
                    ),
                    developer=dev_ends_formula,
                    mixing_ratio_text=f"1:{ends_ratio:g}",
                    development_time_minutes=15,
                    development_time_range="10–15 min visual timing",
                    heat_permitted=False,
                    rules_applied=[rule_code, "ZONAL-TWO-BOWL-ENDS-GLAZE"],
                    source_document_references=["Salon Zonal Color Formulation Manual"],
                )
                stages.extend([stage_bowl_1, stage_bowl_2])
                source_refs.append("Salon Zonal Color Formulation Manual — Dual-Bowl Porous Ends Technique")
        else:
            bowl_mix_summary = (
                " + ".join(
                    f"{p.weight_grams}g of {p.shade_code or p.product_name}"
                    for p in products
                )
                if products
                else f"{Decimal('60.0')}g of {target_shade.shade_code if target_shade else 'colour'}"
            )
            dev_weight_text = (
                f"{dev_formula.weight_grams:g}g"
                if dev_formula.weight_grams is not None
                else f"{total_bowl_color_g * ratio_parts:g}g"
            )
            standard_app_instructions = (
                "Step 1 • PREPARATION: Dry, unwashed hair. Section into 4 equal quadrants with sectioning clips. Apply skin barrier cream around hairline and ears.\n"
                f"Step 2 • DIGITAL SCALE MIXING: Place bowl on digital scale, tare to 0.0g. Weigh {bowl_mix_summary} and {dev_weight_text} of {resolved_dev.product_name if resolved_dev else 'developer'} ({mix_ratio} ratio). Whisk with colour whisk until completely homogeneous.\n"
                "Step 3 • APPLICATION: Using a professional tint brush, apply in fine 0.5 cm slices starting from roots / regrowth. If refreshing lengths, pull through with wide-tooth comb during the final 10–15 minutes.\n"
                f"Step 4 • PROCESSING: Dwell for {dev_time} minutes at room temperature. Do NOT apply artificial heat.\n"
                "Step 5 • EMULSIFY & RINSE: Add a small splash of lukewarm water, massage hairline for 2 minutes to lift stains, then rinse until water runs completely clear. Follow with post-colour pH-neutralizing shampoo and conditioner."
            )
            if any(r.condition == HairConditionEnum.SEVERELY_DAMAGED for r in active_zones):
                standard_app_instructions = (
                    "Professional review required before application. Deposit only. "
                    "Follow the listed bowl weights and developer for this stage. "
                    f"Processing time for the listed regions is {dev_time} minutes without heat. "
                    "Emulsify gently and rinse thoroughly."
                )

            mix_rule = (
                "WELLA-KP-MIX-STANDARD"
                if is_wella
                else ("LOREAL-MAJIREL-MIX" if is_loreal else f"{brand_rule_prefix}-MIX-STANDARD")
            )
            manual_ref = (
                "Koleston Perfect Usage Guidelines"
                if is_wella
                else (
                    "Majirel Technical Manual"
                    if is_loreal
                    else f"{manufacturer.name} Colour Technical Manual"
                )
            )
            dossier_ref = (
                "Koleston Perfect Usage Guidelines Page 2"
                if is_wella
                else (
                    "Majirel Technical Dossier"
                    if is_loreal
                    else f"{manufacturer.name} Colour Technical Dossier"
                )
            )
            stage_single = FormulationStage(
                stage_number=stage_counter,
                service_type=overall_classification,
                stage_description=f"Stage {stage_counter}: {overall_classification.value} application.",
                target_regions=[HairRegionEnum.ROOTS, HairRegionEnum.MID_LENGTHS, HairRegionEnum.ENDS],
                products=products,
                developer=dev_formula,
                mixing_ratio_text=mix_ratio,
                development_time_minutes=dev_time,
                development_time_range=dev_time_range,
                heat_permitted=False,
                application_instructions=standard_app_instructions,
                rules_applied=[rule_code, mix_rule],
                source_document_references=[manual_ref],
            )
            stages.append(stage_single)
            source_refs.append(dossier_ref)

        # Build region plans (only attach single-bowl filler/special-mix notes where actually used)
        uses_dual_technique = technique in ("SHADOW_ROOT", "COLOR_MELT", "GLOSS_TONING", "BALAYAGE", "BALAYAGE_FOIL")
        for reg in (roots, mid, ends):
            reg_delta = target_lvl - int(reg.observed_level)
            reg_uses_single_repig = (
                not uses_dual_technique
                and reg_delta <= -2
                and any(p.product_type == "FILLER" for st in stages if reg.region in st.target_regions for p in st.products)
            )
            reg_uses_special_mix = any(
                p.product_type == "SPECIAL_MIX" for st in stages if reg.region in st.target_regions for p in st.products
            )
            region_plans.append(
                RegionFormulationPlan(
                    region=reg.region,
                    initial_level=int(reg.observed_level),
                    target_level=target_lvl,
                    level_delta=reg_delta,
                    service_classification=region_classes[reg.region],
                    stages=[stage for stage in stages if reg.region in stage.target_regions],
                    grey_coverage_notes=grey_notes if reg.region == HairRegionEnum.ROOTS else None,
                    special_mix_notes=special_mix_notes if reg_uses_special_mix else None,
                    repigmentation_notes=repig_notes_single if reg_uses_single_repig else None,
                    porosity_compensation_notes=porosity_comp_text
                    if reg.porosity in (PorosityEnum.HIGH, PorosityEnum.EXTREME)
                    else None,
                )
            )

        return stages, region_plans, conditions_uniform

    @classmethod
    def _resolve_zone_developer_formula(
        cls,
        zone: HairRegionInput,
        target_lvl: int,
        developers: list[Developer],
        manufacturer_name: str,
        is_one_to_one_brand: bool,
        is_fine_texture: bool,
        base_grams: Decimal,
    ) -> tuple[DeveloperComponentFormula, Decimal]:
        """Selects safe zonal developer strength and ratio for non-uniform mid-lengths/ends."""
        zone_delta = target_lvl - int(zone.observed_level)
        is_damaged = zone.condition == HairConditionEnum.SEVERELY_DAMAGED
        is_high_porosity = zone.porosity in (PorosityEnum.HIGH, PorosityEnum.EXTREME) or getattr(
            zone, "is_bleached", False
        )
        grey_pct = float(zone.grey_percentage)

        if is_damaged:
            req_pct, req_vol = Decimal("1.9"), 6
        elif zone_delta <= 0:
            if zone.porosity == PorosityEnum.EXTREME or (is_high_porosity and zone_delta == 0):
                req_pct, req_vol = Decimal("1.9"), 6
            else:
                req_pct, req_vol = Decimal("3.0"), 10
        elif is_high_porosity and grey_pct < 30.0:
            req_pct, req_vol = Decimal("3.0"), 10
        else:
            if zone_delta == 1:
                req_pct, req_vol = Decimal("6.0"), 20
            elif zone_delta == 2:
                req_pct, req_vol = Decimal("9.0"), 30
            else:
                req_pct, req_vol = Decimal("12.0"), 40

            if grey_pct >= 50.0 or (zone.is_on_scalp and is_fine_texture):
                req_pct, req_vol = Decimal("6.0"), 20
            elif (grey_pct >= 30.0 or zone.is_on_scalp) and req_vol > 30:
                req_pct, req_vol = Decimal("9.0"), 30

        resolved = cls._resolve_developer(developers, req_pct)
        if resolved is None and req_pct < Decimal("3.0"):
            resolved = cls._resolve_developer(developers, Decimal("3.0"))

        actual_pct = resolved.concentration_percent if resolved else req_pct
        actual_vol = (
            6
            if actual_pct < Decimal("2.5")
            else (
                10
                if actual_pct <= Decimal("3.5")
                else (20 if actual_pct <= Decimal("7.0") else (30 if actual_pct <= Decimal("10.0") else 40))
            )
        )
        ratio = (
            Decimal("1.5")
            if actual_pct < Decimal("3.5") and zone.region == HairRegionEnum.ENDS and zone_delta <= 0
            else (Decimal("1.0") if is_one_to_one_brand else Decimal("1.5"))
        )
        formula = DeveloperComponentFormula(
            developer_id=resolved.id if resolved else None,
            developer_name=resolved.product_name
            if resolved
            else f"{manufacturer_name} {actual_pct:g}% ({actual_vol} Vol) Developer",
            concentration_percent=actual_pct,
            volume_in_vol=actual_vol,
            parts=ratio,
            weight_grams=(base_grams * ratio).quantize(Decimal("0.1")),
        )
        return formula, ratio

    # -----------------------------------------------------------------------
    # Helper: Zone Deposit Products (Consistent Grey Coverage & Fillers)
    # -----------------------------------------------------------------------

    @classmethod
    def _build_zone_deposit_products(
        cls,
        zone: HairRegionInput,
        target: TargetColourInput,
        target_lvl: int,
        target_shade: ManufacturerShade | None,
        pure_natural_shade: ManufacturerShade | None,
        shades: list[ManufacturerShade],
        manufacturer_name: str,
        base_grams: Decimal,
        is_wella: bool,
        role_note: str,
        is_closest_match: bool = False,
        closest_note: str | None = None,
    ) -> list[ProductComponentFormula]:
        """Builds product list for a single non-uniform region bowl with grey coverage and repigmentation."""
        zone_delta = target_lvl - int(zone.observed_level)
        zone_grey = float(zone.grey_percentage)

        if zone_delta == -3:
            filler = find_filler_shade(shades, target_lvl, ToneFamilyEnum.COPPER, manufacturer_name)
            f_code = filler.shade_code if filler else None
            f_name = (
                filler.shade_name
                if filler
                else f"Level {target_lvl + 1} Copper Priming Filler (out of stock)"
            )
            return [
                ProductComponentFormula(
                    product_type="FILLER",
                    product_id=filler.product_id if filler else None,
                    product_name=f_name,
                    shade_id=filler.id if filler else None,
                    shade_code=f_code,
                    shade_name=f_name,
                    parts=Decimal("0.33"),
                    weight_grams=(base_grams * Decimal("0.33")).quantize(Decimal("0.1")),
                    notes="Copper priming filler to replenish lost warmth on darkened zone.",
                ),
                cls._make_target_shade_component(
                    target_shade=target_shade,
                    target_lvl=target_lvl,
                    parts=Decimal("0.67"),
                    weight_grams=(base_grams * Decimal("0.67")).quantize(Decimal("0.1")),
                    is_closest_match=is_closest_match,
                    closest_note=closest_note,
                    default_notes=role_note,
                ),
            ]

        if zone_delta == -2:
            filler = find_filler_shade(shades, target_lvl, ToneFamilyEnum.GOLD, manufacturer_name)
            f_code = filler.shade_code if filler else None
            f_name = (
                filler.shade_name
                if filler
                else f"Level {target_lvl} Warm Gold Priming Base (out of stock)"
            )
            return [
                ProductComponentFormula(
                    product_type="FILLER",
                    product_id=filler.product_id if filler else None,
                    product_name=f_name,
                    shade_id=filler.id if filler else None,
                    shade_code=f_code,
                    shade_name=f_name,
                    parts=Decimal("0.25"),
                    weight_grams=(base_grams * Decimal("0.25")).quantize(Decimal("0.1")),
                    notes="Warm gold priming base to prevent hollow tone on darkened zone.",
                ),
                cls._make_target_shade_component(
                    target_shade=target_shade,
                    target_lvl=target_lvl,
                    parts=Decimal("0.75"),
                    weight_grams=(base_grams * Decimal("0.75")).quantize(Decimal("0.1")),
                    is_closest_match=is_closest_match,
                    closest_note=closest_note,
                    default_notes=role_note,
                ),
            ]

        same_zone_natural = (
            pure_natural_shade is not None
            and target_shade is not None
            and (
                pure_natural_shade.id == target_shade.id
                or (
                    pure_natural_shade.shade_code
                    and pure_natural_shade.shade_code == target_shade.shade_code
                )
            )
        )
        if zone_grey >= 30.0 and pure_natural_shade is not None and same_zone_natural:
            zone_products = [
                ProductComponentFormula(
                    product_type="PURE_NATURAL",
                    product_id=pure_natural_shade.product_id,
                    product_name=pure_natural_shade.shade_name,
                    shade_id=pure_natural_shade.id,
                    shade_code=pure_natural_shade.shade_code,
                    shade_name=pure_natural_shade.shade_name,
                    parts=Decimal("1.0"),
                    weight_grams=base_grams,
                    is_pure_natural=True,
                    notes=f"Pure Natural base for {zone_grey:.0f}% regional grey coverage.",
                )
            ]
            cls._append_secondary_modifier(
                zone_products, cls._find_secondary_modifier(shades, target, target_shade), target, base_grams
            )
            return zone_products

        if zone_grey >= 50.0 and pure_natural_shade is not None:
            half_g = (base_grams * Decimal("0.5")).quantize(Decimal("0.1"))
            zone_products = [
                ProductComponentFormula(
                    product_type="PURE_NATURAL",
                    product_id=pure_natural_shade.product_id,
                    product_name=pure_natural_shade.shade_name,
                    shade_id=pure_natural_shade.id,
                    shade_code=pure_natural_shade.shade_code,
                    shade_name=pure_natural_shade.shade_name,
                    parts=Decimal("0.5"),
                    weight_grams=half_g,
                    is_pure_natural=True,
                    notes=f"Pure Natural base for {zone_grey:.0f}% regional grey coverage.",
                ),
                cls._make_target_shade_component(
                    target_shade=target_shade,
                    target_lvl=target_lvl,
                    parts=Decimal("0.5"),
                    weight_grams=half_g,
                    is_closest_match=is_closest_match,
                    closest_note=closest_note,
                    fallback_name="Fashion Shade",
                    default_notes=role_note,
                ),
            ]
            cls._append_secondary_modifier(
                zone_products, cls._find_secondary_modifier(shades, target, target_shade), target, base_grams
            )
            return zone_products

        if zone_grey >= 30.0 and pure_natural_shade is not None:
            zone_products = [
                ProductComponentFormula(
                    product_type="PURE_NATURAL",
                    product_id=pure_natural_shade.product_id,
                    product_name=pure_natural_shade.shade_name,
                    shade_id=pure_natural_shade.id,
                    shade_code=pure_natural_shade.shade_code,
                    shade_name=pure_natural_shade.shade_name,
                    parts=Decimal("0.33"),
                    weight_grams=(base_grams * Decimal("0.33")).quantize(Decimal("0.1")),
                    is_pure_natural=True,
                    notes=f"Pure Natural blend for {zone_grey:.0f}% regional grey blending.",
                ),
                cls._make_target_shade_component(
                    target_shade=target_shade,
                    target_lvl=target_lvl,
                    parts=Decimal("0.67"),
                    weight_grams=(base_grams * Decimal("0.67")).quantize(Decimal("0.1")),
                    is_closest_match=is_closest_match,
                    closest_note=closest_note,
                    fallback_name="Fashion Shade",
                    default_notes=role_note,
                ),
            ]
            cls._append_secondary_modifier(
                zone_products, cls._find_secondary_modifier(shades, target, target_shade), target, base_grams
            )
            return zone_products

        zone_products = [
            cls._make_target_shade_component(
                target_shade=target_shade,
                target_lvl=target_lvl,
                parts=Decimal("1.0"),
                weight_grams=base_grams,
                is_closest_match=is_closest_match,
                closest_note=closest_note,
                default_notes=role_note,
            )
        ]
        cls._append_secondary_modifier(
            zone_products, cls._find_secondary_modifier(shades, target, target_shade), target, base_grams
        )
        return zone_products

    @staticmethod
    def _rewrite_stage_weigh_instruction(
        instructions: str,
        products: list[ProductComponentFormula],
    ) -> str:
        """Keep mixing prose synchronized with the actual stage products (including TONING stages)."""
        if not instructions or not products:
            return instructions
        new_summary = " + ".join(
            f"{p.weight_grams}g of {p.shade_code or p.product_name}"
            for p in products
            if p.product_type not in ("CHELATING_TREATMENT",)
        )
        if not new_summary:
            return instructions
        if "Weigh " in instructions:
            return re.sub(
                r"(Weigh\s+)(.+?)(\s+and\s+)",
                lambda m: f"{m.group(1)}{new_summary}{m.group(3)}",
                instructions,
                count=1,
            )
        mix_prefix = f"Mix {new_summary} with matched developer.\n"
        cleaned = re.sub(r"^Mix .+ with matched developer\.\n", "", instructions)
        return f"{mix_prefix}{cleaned}"

    # -----------------------------------------------------------------------
    # Helper: Kubelka-Munk Spectral Prediction
    # -----------------------------------------------------------------------

    @classmethod
    def _enrich_stages_metadata(
        cls,
        stages: list[FormulationStage],
        shades: list[ManufacturerShade],
        manufacturer: Any,
        target: TargetColourInput,
    ) -> list[FormulationStage]:
        """Stamps bowl manufacturer provenance and real per-tube swatch metadata on every component."""
        shades_by_id = {s.id: s for s in shades if s.id is not None}
        shades_by_code = {
            (s.shade_code or "").strip().upper(): s for s in shades if s.shade_code
        }
        out_stages: list[FormulationStage] = []
        for stg in stages:
            enriched_prods: list[ProductComponentFormula] = []
            for prod in stg.products:
                if prod.product_type == "LIGHTENER":
                    enriched_prods.append(
                        prod.model_copy(
                            update={
                                "component_role": "LIGHTENER",
                                "swatch_hex": prod.swatch_hex or "#f3e5ab",
                            }
                        )
                    )
                    continue
                if prod.product_type == "CHELATING_TREATMENT":
                    enriched_prods.append(
                        prod.model_copy(
                            update={
                                "component_role": "CHELATING",
                                "swatch_hex": prod.swatch_hex or "#38bdf8",
                            }
                        )
                    )
                    continue

                matched = (
                    shades_by_id.get(prod.shade_id)
                    if prod.shade_id is not None
                    else shades_by_code.get((prod.shade_code or "").strip().upper())
                )
                p_code_up = (prod.shade_code or "").strip().upper()
                is_clear = p_code_up in ("0/00", "0-00", "0.00", "000SSS", "0SP", "PASTELFIER", "CLEAR") or (
                    matched is not None and _is_clear_diluent(matched)
                ) or (
                    prod.product_type == "SPECIAL_MIX" and "clear" in (prod.shade_name or "").lower()
                )
                is_corr = (not is_clear) and (
                    prod.product_type == "SPECIAL_MIX"
                    or (matched is not None and _is_corrector_tube(matched))
                )
                if is_clear:
                    enriched_prods.append(
                        prod.model_copy(
                            update={
                                "component_role": "CLEAR",
                                "uhcr_level": int(target.universal_level),
                                "swatch_hex": "#f8fafc",
                                "is_lab_calibrated": False,
                            }
                        )
                    )
                    continue

                if prod.product_type == "FILLER":
                    f_tone = (
                        ToneFamilyEnum.GOLD.value
                        if ("/3" in p_code_up or ".3" in p_code_up or target.primary_tone == ToneFamilyEnum.NATURAL)
                        else ToneFamilyEnum.COPPER.value
                    )
                    f_lvl = int(target.universal_level)
                    flab = estimate_shade_cielab(f_lvl, f_tone, None, "STANDARD", "D65")
                    enriched_prods.append(
                        prod.model_copy(
                            update={
                                "component_role": "FILLER",
                                "uhcr_level": f_lvl,
                                "primary_tone": f_tone,
                                "secondary_tone": None,
                                "tone_intensity": "STANDARD",
                                "swatch_hex": lab_d65_to_srgb_hex(*flab),
                                "is_lab_calibrated": False,
                            }
                        )
                    )
                    continue

                role: Literal["BASE", "TONE", "CORRECTOR", "CLEAR", "FILLER", "LIGHTENER", "CHELATING"] = (
                    "CORRECTOR"
                    if is_corr
                    else ("BASE" if (prod.is_pure_natural or prod.product_type == "PURE_NATURAL") else "TONE")
                )
                comp_lvl = int(target.universal_level)
                comp_p = target.primary_tone.value
                comp_s = target.secondary_tone.value if target.secondary_tone else None
                comp_i = "EXTRA_INTENSE" if is_corr else target.tone_intensity.value
                is_cal = False
                phys_lab: tuple[float, float, float] | None = None

                if matched is not None and matched.shade_mappings:
                    mp = matched.shade_mappings[0]
                    comp_lvl = int(target.universal_level) if is_corr else int(mp.uhcr_level)
                    comp_p = str(mp.primary_tone).upper()
                    comp_s = str(mp.secondary_tone).upper() if mp.secondary_tone else None
                    comp_i = "EXTRA_INTENSE" if is_corr else str(mp.tone_intensity or "STANDARD").upper()
                    if not is_corr:
                        phys_lab = lookup_physical_swatch_lab(
                            manufacturer_name=manufacturer.name,
                            shade_code=matched.shade_code,
                            product_line=_line_name(matched),
                        )
                        is_cal = phys_lab is not None
                elif role == "BASE":
                    comp_p = ToneFamilyEnum.NATURAL.value
                    comp_s = None

                disp_lab = phys_lab or estimate_shade_cielab(
                    level=comp_lvl,
                    primary_tone=comp_p,
                    secondary_tone=comp_s,
                    tone_intensity=comp_i,
                    illuminant="D65",
                )
                enriched_prods.append(
                    prod.model_copy(
                        update={
                            "uhcr_level": comp_lvl,
                            "primary_tone": comp_p,
                            "secondary_tone": comp_s,
                            "tone_intensity": comp_i,
                            "component_role": role,
                            "swatch_hex": lab_d65_to_srgb_hex(*disp_lab),
                            "is_lab_calibrated": is_cal,
                        }
                    )
                )
            out_stages.append(
                stg.model_copy(
                    update={
                        "manufacturer_id": stg.manufacturer_id or manufacturer.id,
                        "manufacturer_name": stg.manufacturer_name or manufacturer.name,
                        "products": enriched_prods,
                    }
                )
            )
        return out_stages

    @classmethod
    def _compute_spectral_prediction(
        cls,
        assessment: HairAssessmentInput,
        target: TargetColourInput,
        stages: list[FormulationStage],
        shades: list[ManufacturerShade],
        target_shade: ManufacturerShade | None,
        warnings: list[str],
        manufacturer_name: str = "",
    ) -> PredictedResult:
        """
        Runs 38-band Kubelka-Munk spectral simulation over the generated stages
        using the EXACT same poured weights and dye model as the simplex solver.
        """
        shades_by_id = {s.id: s for s in shades if s.id is not None}
        dye_stages = [
            s
            for s in stages
            if s.service_type != ServiceClassificationEnum.LIGHTENING
            and any(p.product_type not in ("LIGHTENER", "CHELATING_TREATMENT") for p in s.products)
        ]
        non_anchor_dye_stages = [
            s
            for s in dye_stages
            if not all(p.product_type in ("FILLER", "SHADOW_BASE") for p in s.products)
            and "root shadow" not in (s.stage_description or "").lower()
            and "depth anchor" not in (s.stage_description or "").lower()
        ]
        candidate_stages = non_anchor_dye_stages or dye_stages
        eval_stage = next(
            (
                s
                for s in candidate_stages
                if HairRegionEnum.ROOTS in s.target_regions
                and not all(p.product_type == "FILLER" for p in s.products)
            ),
            candidate_stages[-1] if candidate_stages else (stages[-1] if stages else None),
        )
        if eval_stage is not None and HairRegionEnum.ROOTS not in eval_stage.target_regions:
            eval_zone = (
                assessment.ends
                if HairRegionEnum.ENDS in eval_stage.target_regions
                else assessment.mid_lengths
            )
        else:
            eval_zone = assessment.roots

        has_pre_lightening = any(
            s.service_type == ServiceClassificationEnum.LIGHTENING
            and eval_zone.region in s.target_regions
            for s in stages
        )
        dye_components: list[tuple[str, str | None, float]] = []
        dye_component_meta: list[tuple[int | None, str | None]] = []
        mfg_probe = manufacturer_name or (eval_stage.manufacturer_name or "" if eval_stage else "")
        calibrated_weight = 0.0
        pigmented_weight = 0.0

        if eval_stage is not None:
            raw_prods = [
                p
                for p in eval_stage.products
                if p.product_type not in ("LIGHTENER", "CHELATING_TREATMENT")
            ]
            use_grams = all(p.weight_grams is not None and p.weight_grams >= Decimal("0.0") for p in raw_prods) and sum(
                float(p.weight_grams or Decimal("0.0")) for p in raw_prods
            ) > 0.0
            total_w = (
                sum(float(p.weight_grams or Decimal("0.0")) for p in raw_prods)
                if use_grams
                else sum(float(p.parts) for p in raw_prods)
            ) or 1.0
            for prod in raw_prods:
                # Use actual poured weight ratio (fixes old 5:1 0.80/0.20 inversion bug!)
                raw_val = float(prod.weight_grams or Decimal("0.0")) if use_grams else float(prod.parts)
                frac = raw_val / total_w
                if frac <= 0.0:
                    continue
                p_code_upper = (prod.shade_code or "").strip().upper()
                matched_sh = shades_by_id.get(prod.shade_id) if prod.shade_id is not None else None
                if (
                    p_code_upper in ("0/00", "0-00", "0.00", "000SSS", "0SP", "PASTELFIER", "CLEAR")
                    or (prod.product_type == "SPECIAL_MIX" and "clear" in (prod.shade_name or "").lower())
                    or (matched_sh is not None and _is_clear_diluent(matched_sh))
                ):
                    # Unpigmented clear diluent contributes 0 dye K/S while staying in total_w.
                    continue
                is_corr_prod = prod.product_type == "SPECIAL_MIX" or (
                    matched_sh is not None and _is_corrector_tube(matched_sh)
                )
                p_tone = target.primary_tone.value
                s_tone = target.secondary_tone.value if target.secondary_tone else None
                comp_lvl: int | None = int(target.universal_level)
                comp_int: str | None = (
                    "EXTRA_INTENSE" if is_corr_prod else target.tone_intensity.value
                )
                if prod.is_pure_natural or prod.product_type == "PURE_NATURAL":
                    p_tone = ToneFamilyEnum.NATURAL.value
                    s_tone = None
                    if matched_sh is not None and matched_sh.shade_mappings:
                        comp_lvl = int(matched_sh.shade_mappings[0].uhcr_level)
                        comp_int = str(matched_sh.shade_mappings[0].tone_intensity or target.tone_intensity.value)
                elif prod.product_type == "FILLER":
                    code_str = prod.shade_code or ""
                    if target.primary_tone == ToneFamilyEnum.NATURAL:
                        p_tone = ToneFamilyEnum.NATURAL.value
                        s_tone = ToneFamilyEnum.GOLD.value if int(target.universal_level) >= 6 else None
                    else:
                        p_tone = (
                            ToneFamilyEnum.GOLD.value
                            if ("/3" in code_str or ".3" in code_str)
                            else ToneFamilyEnum.COPPER.value
                        )
                        s_tone = None
                elif matched_sh is not None and matched_sh.shade_mappings:
                    m = matched_sh.shade_mappings[0]
                    p_tone = m.primary_tone
                    s_tone = m.secondary_tone
                    if not is_corr_prod and prod.product_type in ("SHADE", "SHADOW_BASE", "MELT_GLAZE"):
                        comp_lvl = int(m.uhcr_level)
                        comp_int = str(m.tone_intensity or target.tone_intensity.value)
                dye_components.append((p_tone, s_tone, frac))
                dye_component_meta.append((comp_lvl, comp_int))

                pigmented_weight += frac
                if (
                    not is_corr_prod
                    and prod.product_type != "FILLER"
                    and matched_sh is not None
                    and mfg_probe
                    and lookup_physical_swatch_lab(
                        mfg_probe,
                        matched_sh.shade_code,
                        product_line=_line_name(matched_sh),
                    )
                    is not None
                ):
                    calibrated_weight += frac

        if not dye_components:
            dye_components = [
                (
                    target.primary_tone.value,
                    target.secondary_tone.value if target.secondary_tone else None,
                    1.0,
                )
            ]
            dye_component_meta = [(int(target.universal_level), target.tone_intensity.value)]

        cal_coverage = round(calibrated_weight / pigmented_weight, 2) if pigmented_weight > 0.0 else 0.0
        fully_calibrated = pigmented_weight > 0.0 and calibrated_weight >= pigmented_weight - 1e-6

        dev_pct = (
            float(eval_stage.developer.concentration_percent)
            if (eval_stage and eval_stage.developer)
            else 6.0
        )
        spec = predict_formulation_spectral_outcome(
            start_level=int(eval_zone.observed_level),
            target_level=int(target.universal_level),
            target_primary_tone=target.primary_tone.value,
            target_secondary_tone=target.secondary_tone.value if target.secondary_tone else None,
            target_intensity=target.tone_intensity.value,
            dye_components=dye_components,
            developer_pct=dev_pct,
            grey_percentage=float(eval_zone.grey_percentage),
            porosity=eval_zone.porosity.value,
            has_artificial_colour=eval_zone.existing_artificial_colour,
            is_bleached=bool(getattr(eval_zone, "is_bleached", False) or has_pre_lightening),
            dye_component_meta=dye_component_meta,
        )

        pred_lab = spec["predicted_lab"]
        pred_lab_a = spec["predicted_lab_a"]
        pred_lab_led = spec["predicted_lab_led"]
        delta_e = float(spec["delta_e00_from_target"])
        meta_a = float(spec["metamerism_d65_to_a"])
        meta_led = float(spec["metamerism_d65_to_led"])
        meta_risk: Literal["LOW", "MODERATE", "HIGH"] = (
            "HIGH" if meta_a >= 4.0 else ("MODERATE" if meta_a >= 2.2 else "LOW")
        )

        if meta_a >= 4.5:
            warnings.append(
                f"Metamerism Advisory: Spectral simulation predicts ΔE00 = {meta_a:.1f} shift between "
                "D65 daylight and 2856K warm salon lighting. Evaluate finished strand under both light sources."
            )

        confidence: Literal["HIGH", "MEDIUM", "LOW", "INSUFFICIENT"] = (
            "HIGH"
            if (target_shade is not None and delta_e <= 3.5)
            else ("MEDIUM" if delta_e <= 7.0 else "LOW")
        )

        return PredictedResult(
            universal_colour=UHCRRecord(
                level=target.universal_level,
                primary_tone=target.primary_tone,
                secondary_tone=target.secondary_tone,
                tone_intensity=target.tone_intensity,
                colour_family=ColourFamilyEnum.NATURAL
                if target.primary_tone == ToneFamilyEnum.NATURAL
                else ColourFamilyEnum.FASHION,
                classification_status="PREDICTED",
                mapping_confidence=Decimal("0.90"),
            ),
            lab_measurement=CIELABMeasurement(
                l_star=Decimal(str(pred_lab[0])),
                a_star=Decimal(str(pred_lab[1])),
                b_star=Decimal(str(pred_lab[2])),
                status=MeasurementStatusEnum.PROVISIONAL,
            ),
            illuminant_labs={
                "D65": CIELABMeasurement(
                    l_star=Decimal(str(pred_lab[0])),
                    a_star=Decimal(str(pred_lab[1])),
                    b_star=Decimal(str(pred_lab[2])),
                    status=MeasurementStatusEnum.PROVISIONAL,
                ),
                "A": CIELABMeasurement(
                    l_star=Decimal(str(pred_lab_a[0])),
                    a_star=Decimal(str(pred_lab_a[1])),
                    b_star=Decimal(str(pred_lab_a[2])),
                    status=MeasurementStatusEnum.PROVISIONAL,
                ),
                "SALON_LED": CIELABMeasurement(
                    l_star=Decimal(str(pred_lab_led[0])),
                    a_star=Decimal(str(pred_lab_led[1])),
                    b_star=Decimal(str(pred_lab_led[2])),
                    status=MeasurementStatusEnum.PROVISIONAL,
                ),
            },
            predicted_delta_e00=delta_e,
            match_percentage=spec.get("match_percentage"),
            delta_l_star=spec.get("delta_l_star"),
            delta_c_star=spec.get("delta_c_star"),
            delta_h_star=spec.get("delta_h_star"),
            predicted_swatch_hex=spec.get("predicted_swatch_hex"),
            illuminant_display_hexes=spec.get("illuminant_display_hexes"),
            metamerism_d65_to_a=meta_a,
            metamerism_d65_to_led=meta_led,
            metamerism_risk=meta_risk,
            confidence=confidence,
            swatch_lab_calibrated=fully_calibrated,
            calibration_coverage=cal_coverage,
        )
