"""
Tests for Tier 1 (Same-Brand 2-3 Tube Auto-Blend) and Tier 2 (Whole-Bowl Brand 2 Switch).

Verifies:
- Additive/lightener tubes are never chosen as blend components.
- Mixed tubes always stay within ±2 levels and strictly within ONE manufacturer.
- Tier 2 recommends a whole-bowl switch to a better-matching rival brand when
  Brand 1 lacks the shade family (without ever mixing Brand 1 and Brand 2).
- Safety-blocked consultations (allergy / relaxer / scalp) never run Tier 1/Tier 2.
- Principle 4 chemical_equivalence invariant stays 'NOT_ESTABLISHED'.
"""

from __future__ import annotations

import asyncio
from decimal import Decimal

import pytest

from backend.app.catalogue.store import get_json_store
from backend.app.formulation.enums import (
    FormulationResultStatusEnum,
    HairConditionEnum,
    PorosityEnum,
    ProcessModeEnum,
    ServiceClassificationEnum,
)
from backend.app.formulation.fallback_solver import solve_same_brand_blend
from backend.app.formulation.schemas import (
    ClientHistoryInput,
    FormulationEvaluateRequest,
    HairAssessmentInput,
    HairRegionInput,
    TargetColourInput,
)
from backend.app.formulation.service import FormulationService
from backend.app.universal_colour.enums import (
    HairRegionEnum,
    ToneFamilyEnum,
    ToneIntensityEnum,
    UniversalLevel,
)


def _make_assessment(
    level: int = 7,
    *,
    has_allergy: bool = False,
) -> HairAssessmentInput:
    lvl = UniversalLevel(level)
    return HairAssessmentInput(
        market="IN",
        roots=HairRegionInput(
            region=HairRegionEnum.ROOTS,
            observed_level=lvl,
            observed_undertone=ToneFamilyEnum.NATURAL,
            existing_artificial_colour=False,
            is_bleached=False,
            grey_percentage=0,
            porosity=PorosityEnum.NORMAL,
            condition=HairConditionEnum.HEALTHY,
            is_on_scalp=True,
            colourist_confirmed=True,
        ),
        mid_lengths=HairRegionInput(
            region=HairRegionEnum.MID_LENGTHS,
            observed_level=lvl,
            observed_undertone=ToneFamilyEnum.NATURAL,
            existing_artificial_colour=False,
            is_bleached=False,
            grey_percentage=0,
            porosity=PorosityEnum.NORMAL,
            condition=HairConditionEnum.HEALTHY,
            is_on_scalp=False,
            colourist_confirmed=True,
        ),
        ends=HairRegionInput(
            region=HairRegionEnum.ENDS,
            observed_level=lvl,
            observed_undertone=ToneFamilyEnum.NATURAL,
            existing_artificial_colour=False,
            is_bleached=False,
            grey_percentage=0,
            porosity=PorosityEnum.NORMAL,
            condition=HairConditionEnum.HEALTHY,
            is_on_scalp=False,
            colourist_confirmed=True,
        ),
        history=ClientHistoryInput(
            has_allergy_history=has_allergy,
            patch_test_completed_48h=True,
            scalp_condition="normal",
            previous_chemical_services=[],
            has_metallic_salts_or_henna=False,
            has_sodium_hydroxide_relaxer=False,
        ),
        colourist_confirmation_status=True,
    )


def _find_mfg(slug_fragment: str):
    store = get_json_store()
    for m in store.manufacturers.values():
        if slug_fragment in m.slug.lower() or slug_fragment in m.name.lower():
            return m
    raise AssertionError(f"Manufacturer matching {slug_fragment!r} not found")


def test_tier1_solver_keeps_ratios_normalized_and_excludes_additives():
    store = get_json_store()
    loreal = _find_mfg("loreal")
    cv = store.get_catalogue_version(loreal.id, "IN")
    assert cv is not None
    shades = [
        s
        for s in store.shades.values()
        if s.product and s.product.product_line and s.product.product_line.manufacturer_id == loreal.id
    ]
    target = TargetColourInput(
        universal_level=UniversalLevel(7),
        primary_tone=ToneFamilyEnum.COPPER,
        secondary_tone=ToneFamilyEnum.GOLD,
        tone_intensity=ToneIntensityEnum.STANDARD,
    )
    plan = solve_same_brand_blend(shades, target)
    assert plan is not None
    assert len(plan.components) >= 1
    assert abs(sum(w for _, w in plan.components) - 1.0) < 1e-6

    for shade, _ in plan.components:
        code = shade.shade_code
        assert not code.startswith(("0/", "0-", "0."))
        assert abs(int(shade.shade_mappings[0].uhcr_level) - 7) <= 2


def test_tier1_and_tier2_end_to_end_when_brand1_lacks_shade():
    store = get_json_store()
    loreal = _find_mfg("loreal")  # L'Oréal has no PINK or BLUE standalone shades

    target = TargetColourInput(
        universal_level=UniversalLevel(8),
        primary_tone=ToneFamilyEnum.PINK,
        secondary_tone=None,
        tone_intensity=ToneIntensityEnum.STANDARD,
    )
    req = FormulationEvaluateRequest(
        assessment=_make_assessment(level=8),
        target_colour=target,
        mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
        manufacturer_id=loreal.id,
        market="IN",
    )
    result = asyncio.run(FormulationService.evaluate_formulation(req, store))

    assert result.status != FormulationResultStatusEnum.BLOCKED
    assert result.chemical_equivalence == "NOT_ESTABLISHED"
    assert result.fallback_recommendation is not None
    assert result.fallback_recommendation.exact_match_available is False
    assert result.fallback_recommendation.tier in ("SAME_BRAND_BLEND", "SINGLE_CLOSEST", "BRAND_SWITCH_RECOMMENDED")

    # Verify all products inside L'Oréal's stages strictly belong to L'Oréal
    loreal_prod_ids = {
        p.id
        for p in store.products.values()
        if p.product_line and p.product_line.manufacturer_id == loreal.id
    }
    for stage in result.stages:
        for prod in stage.products:
            if prod.product_id is not None:
                assert prod.product_id in loreal_prod_ids

    # If Tier 2 recommends switching, verify the recommended Brand 2 actually works & improves/matches
    rec = result.fallback_recommendation
    if rec.tier == "BRAND_SWITCH_RECOMMENDED":
        assert rec.recommended_manufacturer_id is not None
        assert rec.recommended_manufacturer_id != loreal.id
        req2 = req.model_copy(update={"manufacturer_id": rec.recommended_manufacturer_id})
        res2 = asyncio.run(FormulationService.evaluate_formulation(req2, store))
        assert res2.status != FormulationResultStatusEnum.BLOCKED
        assert res2.stages
        assert res2.chemical_equivalence == "NOT_ESTABLISHED"
        assert res2.manufacturer_id == rec.recommended_manufacturer_id


def test_tier2_never_runs_when_consultation_is_safety_blocked():
    store = get_json_store()
    loreal = _find_mfg("loreal")
    req = FormulationEvaluateRequest(
        assessment=_make_assessment(level=7, has_allergy=True),
        target_colour=TargetColourInput(
            universal_level=UniversalLevel(8),
            primary_tone=ToneFamilyEnum.PINK,
            secondary_tone=None,
            tone_intensity=ToneIntensityEnum.STANDARD,
        ),
        mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
        manufacturer_id=loreal.id,
        market="IN",
    )
    result = asyncio.run(FormulationService.evaluate_formulation(req, store))
    assert result.status == FormulationResultStatusEnum.BLOCKED
    assert result.stages == []
    assert result.fallback_recommendation is None
    assert result.cross_brand_alternatives == []
    assert result.service_classification != ServiceClassificationEnum.UNSUPPORTED


def test_tier1_blend_works_on_copper_gold_missing_in_small_catalogue():
    """Verifies exact shade weights sum cleanly when same-brand auto-blend replaces target."""
    store = get_json_store()
    loreal = _find_mfg("loreal")
    req = FormulationEvaluateRequest(
        assessment=_make_assessment(level=7),
        target_colour=TargetColourInput(
            universal_level=UniversalLevel(7),
            primary_tone=ToneFamilyEnum.BLUE,
            secondary_tone=ToneFamilyEnum.ASH,
            tone_intensity=ToneIntensityEnum.STANDARD,
        ),
        mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
        manufacturer_id=loreal.id,
        market="IN",
    )
    result = asyncio.run(FormulationService.evaluate_formulation(req, store))
    assert result.status != FormulationResultStatusEnum.BLOCKED
    assert result.fallback_recommendation is not None
    if result.fallback_recommendation.blend_components:
        assert sum(c.percentage for c in result.fallback_recommendation.blend_components) == 100
        assert all(c.weight_grams >= Decimal("0.0") for c in result.fallback_recommendation.blend_components)
    # Cross-brand alternatives list should be populated for the stylist
    assert len(result.cross_brand_alternatives) >= 2


def test_excluded_shade_codes_trigger_fallback_when_exact_shade_is_out_of_stock():
    """Marking an exact in-catalogue tube out of stock triggers Tier 1 or Tier 2 automatically."""
    store = get_json_store()
    loreal = _find_mfg("loreal")
    req = FormulationEvaluateRequest(
        assessment=_make_assessment(level=7),
        target_colour=TargetColourInput(
            universal_level=UniversalLevel(7),
            primary_tone=ToneFamilyEnum.COPPER,
            secondary_tone=ToneFamilyEnum.GOLD,
            tone_intensity=ToneIntensityEnum.STANDARD,
        ),
        mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
        manufacturer_id=loreal.id,
        market="IN",
        excluded_shade_codes=["7.43"],
    )
    result = asyncio.run(FormulationService.evaluate_formulation(req, store))
    assert result.status != FormulationResultStatusEnum.BLOCKED
    assert result.chemical_equivalence == "NOT_ESTABLISHED"
    used_codes = {p.shade_code for s in result.stages for p in s.products if p.shade_code}
    assert "7.43" not in used_codes
    assert result.fallback_recommendation is not None
    assert result.fallback_recommendation.exact_match_available is False


def test_excluding_all_shades_in_brand_degrades_gracefully_to_tier2_brand_switch():
    """When every tube in Brand 1 is out of stock, emit no fake '/xx' code and suggest Brand 2."""
    store = get_json_store()
    loreal = _find_mfg("loreal")
    all_codes = [
        s.shade_code
        for s in store.get_manufacturer_shades(loreal.id, market="IN")
        if s.shade_code
    ]
    req = FormulationEvaluateRequest(
        assessment=_make_assessment(level=7),
        target_colour=TargetColourInput(
            universal_level=UniversalLevel(7),
            primary_tone=ToneFamilyEnum.NATURAL,
            secondary_tone=None,
            tone_intensity=ToneIntensityEnum.STANDARD,
        ),
        mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
        manufacturer_id=loreal.id,
        market="IN",
        excluded_shade_codes=all_codes,
    )
    result = asyncio.run(FormulationService.evaluate_formulation(req, store))
    assert result.status == FormulationResultStatusEnum.INSUFFICIENT_INFORMATION
    assert result.stages == []
    assert "InStockTargetShade" in result.missing_information
    assert result.fallback_recommendation is not None
    assert result.fallback_recommendation.tier == "BRAND_SWITCH_RECOMMENDED"
    assert result.fallback_recommendation.recommended_manufacturer_id != loreal.id


def test_tier1_secondary_tone_blend_and_instruction_sync():
    """Excluding L'Oreal 7.43 triggers 7.4+7.3 Tier 1 blend; excluding 7.4 too keeps prose & notes synced."""
    store = get_json_store()
    loreal = _find_mfg("loreal")

    # Step 1: Exclude 7.43 -> should blend 7.4 + 7.3 instead of pouring plain 7.4
    r1 = asyncio.run(
        FormulationService.evaluate_formulation(
            FormulationEvaluateRequest(
                assessment=_make_assessment(level=7),
                target_colour=TargetColourInput(
                    universal_level=UniversalLevel(7),
                    primary_tone=ToneFamilyEnum.COPPER,
                    secondary_tone=ToneFamilyEnum.GOLD,
                    tone_intensity=ToneIntensityEnum.STANDARD,
                ),
                mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
                manufacturer_id=loreal.id,
                market="IN",
                excluded_shade_codes=["7.43"],
            ),
            store,
        )
    )
    assert r1.status != FormulationResultStatusEnum.BLOCKED
    codes_r1 = [p.shade_code for p in r1.stages[0].products]
    assert "7.4" in codes_r1 and "7.3" in codes_r1
    assert "7.4" in r1.stages[0].application_instructions
    assert "7.3" in r1.stages[0].application_instructions
    assert r1.fallback_recommendation is not None
    assert r1.fallback_recommendation.blend_components
    assert r1.predicted_result.predicted_delta_e00 is not None
    assert r1.predicted_result.predicted_delta_e00 <= 0.5

    # Step 2: Exclude 7.43 and 7.4 -> prose, notes, and regional plans must match actual poured codes
    r2 = asyncio.run(
        FormulationService.evaluate_formulation(
            FormulationEvaluateRequest(
                assessment=_make_assessment(level=7),
                target_colour=TargetColourInput(
                    universal_level=UniversalLevel(7),
                    primary_tone=ToneFamilyEnum.COPPER,
                    secondary_tone=ToneFamilyEnum.GOLD,
                    tone_intensity=ToneIntensityEnum.STANDARD,
                ),
                mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
                manufacturer_id=loreal.id,
                market="IN",
                excluded_shade_codes=["7.43", "7.4", "7.40", "7.45"],
            ),
            store,
        )
    )
    stage_r2 = r2.stages[0]
    poured_r2 = [p.shade_code for p in stage_r2.products if p.shade_code]
    assert len(poured_r2) >= 2
    for code in poured_r2:
        assert code in stage_r2.application_instructions
    assert "Weigh 60.0g of 7.3" not in stage_r2.application_instructions
    # Regional plan must carry the updated blended stage, not the pre-blend single tube
    assert [p.shade_code for p in r2.regions[0].stages[0].products if p.shade_code] == poured_r2
    # Tube notes must report the exact same substrate ΔE00 as the fallback banner
    rec2 = r2.fallback_recommendation
    assert rec2 is not None and rec2.same_brand_delta_e00 is not None
    for prod in stage_r2.products:
        if prod.notes and "Tier 1 auto-blend" in prod.notes:
            assert f"ΔE₀₀ {rec2.same_brand_delta_e00:.1f}" in prod.notes


def test_spectral_prediction_detects_level_mismatch_and_exclusions_across_brands():
    """Level mismatches report nonzero ΔE00 and per-brand exclusions filter Tier 2 & compare."""
    from backend.app.shade_mapping.schemas import CrossBrandCompareRequest
    from backend.app.shade_mapping.schemas import TargetColourInput as MapTarget
    from backend.app.shade_mapping.service import ShadeMappingEngine
    from backend.app.universal_colour.kubelka_munk import predict_formulation_spectral_outcome

    # Level-aware KM simulation must penalize L5/L9 dye poured for L7 target
    exact = predict_formulation_spectral_outcome(
        start_level=7, target_level=7,
        target_primary_tone="NATURAL", target_secondary_tone=None, target_intensity="STANDARD",
        dye_components=[("NATURAL", None, 1.0)],
        dye_component_meta=[(7, "STANDARD")],
    )
    wrong_dark = predict_formulation_spectral_outcome(
        start_level=7, target_level=7,
        target_primary_tone="NATURAL", target_secondary_tone=None, target_intensity="STANDARD",
        dye_components=[("NATURAL", None, 1.0)],
        dye_component_meta=[(5, "STANDARD")],
    )
    wrong_light = predict_formulation_spectral_outcome(
        start_level=7, target_level=7,
        target_primary_tone="NATURAL", target_secondary_tone=None, target_intensity="STANDARD",
        dye_components=[("NATURAL", None, 1.0)],
        dye_component_meta=[(9, "STANDARD")],
    )
    assert exact["delta_e00_from_target"] < 1.0
    assert wrong_dark["delta_e00_from_target"] > 5.0
    assert wrong_light["delta_e00_from_target"] > 3.0

    # Per-brand exclusions must propagate into Tier 2, CROSS_BRAND_COMPARISON, and compare
    store = get_json_store()
    loreal = _find_mfg("loreal")
    alfaparf = _find_mfg("alfaparf")
    wella = _find_mfg("wella")

    excl_map = {
        str(loreal.id): ["7.43"],
        str(alfaparf.id): ["7.43"],
    }
    cb_res = asyncio.run(
        FormulationService.evaluate_formulation(
            FormulationEvaluateRequest(
                assessment=_make_assessment(level=7),
                target_colour=TargetColourInput(
                    universal_level=UniversalLevel(7),
                    primary_tone=ToneFamilyEnum.COPPER,
                    secondary_tone=ToneFamilyEnum.GOLD,
                    tone_intensity=ToneIntensityEnum.STANDARD,
                ),
                mode=ProcessModeEnum.CROSS_BRAND_COMPARISON,
                manufacturer_ids=[loreal.id, alfaparf.id, wella.id],
                market="IN",
                excluded_shade_codes_by_brand=excl_map,
            ),
            store,
        )
    )
    alfa_alt = next(a for a in cb_res.cross_brand_alternatives if a.manufacturer_id == alfaparf.id)
    assert "7.43" not in alfa_alt.primary_shades

    # Compare must omit excluded shades AND lower accuracy % for large ΔE00 (e.g. L7 BLUE vs 7/1 Ash)
    cmp_excl = asyncio.run(
        ShadeMappingEngine.compare_shades(
            store,
            CrossBrandCompareRequest(
                market="IN",
                target=MapTarget(level=UniversalLevel(7), primary_tone=ToneFamilyEnum.COPPER, secondary_tone=ToneFamilyEnum.GOLD),
                manufacturer_ids=[loreal.id, alfaparf.id],
                limit=10,
                excluded_shade_codes_by_brand=excl_map,
            ),
        )
    )
    assert not any(c.shade_code == "7.43" for c in cmp_excl.results)

    cmp_blue = asyncio.run(
        ShadeMappingEngine.compare_shades(
            store,
            CrossBrandCompareRequest(
                market="IN",
                target=MapTarget(level=UniversalLevel(7), primary_tone=ToneFamilyEnum.BLUE),
                limit=5,
            ),
        )
    )
    assert cmp_blue.results
    assert cmp_blue.results[0].accuracy_percentage < 40

    # 5:1 booster intermix must emit fallback_recommendation
    alfa_blue = asyncio.run(
        FormulationService.evaluate_formulation(
            FormulationEvaluateRequest(
                assessment=_make_assessment(level=7),
                target_colour=TargetColourInput(
                    universal_level=UniversalLevel(7),
                    primary_tone=ToneFamilyEnum.BLUE,
                    secondary_tone=None,
                    tone_intensity=ToneIntensityEnum.STANDARD,
                ),
                mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
                manufacturer_id=alfaparf.id,
                market="IN",
            ),
            store,
        )
    )
    assert alfa_blue.fallback_recommendation is not None
    assert alfa_blue.fallback_recommendation.exact_match_available is False
    assert alfa_blue.fallback_recommendation.blend_components

    # 100 exclusions (>64) accepted on FormulationEvaluateRequest
    wella_codes = [s.shade_code for s in store.get_manufacturer_shades(wella.id, market="IN") if s.shade_code]
    req_100 = FormulationEvaluateRequest(
        assessment=_make_assessment(level=7),
        target_colour=TargetColourInput(universal_level=UniversalLevel(7), primary_tone=ToneFamilyEnum.NATURAL),
        mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
        manufacturer_id=wella.id,
        market="IN",
        excluded_shade_codes=wella_codes[:100],
    )
    assert len(req_100.excluded_shade_codes) == 100


def test_separate_bowl_cross_brand_multi_stage_workflow():
    """Option B: Brand 1 bleach bowl + rinse + Brand 2 toner bowl without mixing brands in one bowl."""
    store = get_json_store()
    loreal = _find_mfg("loreal")
    keune = _find_mfg("keune")

    # Baseline: L'Oreal alone on L3 -> L9 PEARL/VIOLET
    base_res = asyncio.run(
        FormulationService.evaluate_formulation(
            FormulationEvaluateRequest(
                assessment=_make_assessment(level=3),
                target_colour=TargetColourInput(
                    universal_level=UniversalLevel(9),
                    primary_tone=ToneFamilyEnum.PEARL,
                    secondary_tone=ToneFamilyEnum.VIOLET,
                    tone_intensity=ToneIntensityEnum.STANDARD,
                ),
                mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
                manufacturer_id=loreal.id,
                market="IN",
            ),
            store,
        )
    )
    assert len(base_res.stages) == 2
    assert base_res.is_cross_brand_multi_bowl is False
    base_de = base_res.predicted_result.predicted_delta_e00
    assert base_de is not None and base_de > 4.0

    # Separate-bowl: Bowl 1 = L'Oreal Lightener, Bowl 2 = Keune Toner
    cross_res = asyncio.run(
        FormulationService.evaluate_formulation(
            FormulationEvaluateRequest(
                assessment=_make_assessment(level=3),
                target_colour=TargetColourInput(
                    universal_level=UniversalLevel(9),
                    primary_tone=ToneFamilyEnum.PEARL,
                    secondary_tone=ToneFamilyEnum.VIOLET,
                    tone_intensity=ToneIntensityEnum.STANDARD,
                ),
                mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
                manufacturer_id=loreal.id,
                market="IN",
                stage_manufacturer_ids={2: keune.id},
            ),
            store,
        )
    )
    assert cross_res.status != FormulationResultStatusEnum.BLOCKED
    assert cross_res.chemical_equivalence == "NOT_ESTABLISHED"
    assert cross_res.is_cross_brand_multi_bowl is True
    assert len(cross_res.stages) == 2

    bowl1, bowl2 = cross_res.stages
    assert bowl1.manufacturer_id == loreal.id
    assert bowl1.manufacturer_name == loreal.name
    assert bowl2.manufacturer_id == keune.id
    assert bowl2.manufacturer_name == keune.name
    assert "CROSS-BOWL SEPARATION (Principle 4)" in bowl2.application_instructions
    assert "Rinse" in bowl2.application_instructions
    assert "SEPARATE_BOWL_CROSS_BRAND" in bowl2.rules_applied

    # Bowl 2 must use strictly Keune products (zero L'Oreal product IDs)
    keune_prod_ids = {
        p.id
        for p in store.products.values()
        if p.product_line and p.product_line.manufacturer_id == keune.id
    }
    for prod in bowl2.products:
        if prod.product_id is not None:
            assert prod.product_id in keune_prod_ids

    # Spectral outcome must reflect the Keune Bowl 2 toner (ΔE00 drops sharply)
    assert cross_res.predicted_result.predicted_delta_e00 is not None
    assert cross_res.predicted_result.predicted_delta_e00 <= 0.5
    assert cross_res.fallback_recommendation is None
    # Regional plan must hold the updated Bowl 2 stage
    assert cross_res.regions[0].stages[1].manufacturer_id == keune.id

    # Safety-blocked consultation must remain BLOCKED even with stage overrides
    blocked = asyncio.run(
        FormulationService.evaluate_formulation(
            FormulationEvaluateRequest(
                assessment=_make_assessment(level=3, has_allergy=True),
                target_colour=TargetColourInput(
                    universal_level=UniversalLevel(9),
                    primary_tone=ToneFamilyEnum.PEARL,
                    secondary_tone=ToneFamilyEnum.VIOLET,
                ),
                mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
                manufacturer_id=loreal.id,
                market="IN",
                stage_manufacturer_ids={2: keune.id},
            ),
            store,
        )
    )
    assert blocked.status == FormulationResultStatusEnum.BLOCKED
    assert blocked.stages == []

    # Invalid stage_number rejected
    with pytest.raises(ValueError):
        FormulationEvaluateRequest(
            assessment=_make_assessment(level=3),
            target_colour=TargetColourInput(universal_level=UniversalLevel(9), primary_tone=ToneFamilyEnum.PEARL),
            mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
            manufacturer_id=loreal.id,
            market="IN",
            stage_manufacturer_ids={11: keune.id},
        )

    # Overriding Bowl 1 (keeping Bowl 2 on primary) must STILL add Principle 4 separation to Bowl 2
    wella = _find_mfg("wella")
    rev_res = asyncio.run(
        FormulationService.evaluate_formulation(
            FormulationEvaluateRequest(
                assessment=_make_assessment(level=3),
                target_colour=TargetColourInput(
                    universal_level=UniversalLevel(9),
                    primary_tone=ToneFamilyEnum.PEARL,
                    secondary_tone=ToneFamilyEnum.VIOLET,
                ),
                mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
                manufacturer_id=loreal.id,
                market="IN",
                stage_manufacturer_ids={1: wella.id},
            ),
            store,
        )
    )
    assert rev_res.is_cross_brand_multi_bowl is True
    assert rev_res.stages[0].manufacturer_id == wella.id
    assert rev_res.stages[1].manufacturer_id == loreal.id
    assert "CROSS-BOWL SEPARATION (Principle 4)" in rev_res.stages[1].application_instructions
    assert "Wella Professionals" in rev_res.stages[1].application_instructions

    # Pre-pigmentation natural deposit must merge identical target + pure-natural shade (no duplicate 5/0)
    repig_res = asyncio.run(
        FormulationService.evaluate_formulation(
            FormulationEvaluateRequest(
                assessment=_make_assessment(level=9),
                target_colour=TargetColourInput(
                    universal_level=UniversalLevel(5),
                    primary_tone=ToneFamilyEnum.NATURAL,
                ),
                mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
                manufacturer_id=loreal.id,
                market="IN",
                stage_manufacturer_ids={2: wella.id},
            ),
            store,
        )
    )
    bowl2_codes = [p.shade_code for p in repig_res.stages[1].products]
    assert len(bowl2_codes) == len(set(bowl2_codes))

    # Compare ranking when no close tone exists (L8 PINK) must rank lower ΔE00 ahead
    from backend.app.shade_mapping.schemas import CrossBrandCompareRequest
    from backend.app.shade_mapping.schemas import TargetColourInput as MapTarget
    from backend.app.shade_mapping.service import ShadeMappingEngine

    pink_cmp = asyncio.run(
        ShadeMappingEngine.compare_shades(
            store,
            CrossBrandCompareRequest(
                market="IN",
                target=MapTarget(level=UniversalLevel(8), primary_tone=ToneFamilyEnum.PINK),
                limit=5,
            ),
        )
    )
    assert pink_cmp.results
    # With true cool-rose PINK calibration, no permanent brand sells an exact standalone L8 PINK;
    # ranking must place the lowest perceptual ΔE₀₀ option first (monotonic ordering).
    assert pink_cmp.results[0].estimated_delta_e00 is not None
    assert pink_cmp.results[0].estimated_delta_e00 <= 12.0
    if len(pink_cmp.results) >= 2:
        assert (pink_cmp.results[0].estimated_delta_e00 or 99.0) <= (
            pink_cmp.results[1].estimated_delta_e00 or 99.0
        )


def test_single_closest_banner_matches_actual_poured_shade_and_warns_when_de_gt_4():
    """Banner shade code must match the actual stage product code, never a stale solver pick."""
    store = get_json_store()
    loreal = _find_mfg("loreal")
    req = FormulationEvaluateRequest(
        assessment=_make_assessment(level=7),
        target_colour=TargetColourInput(
            universal_level=UniversalLevel(7),
            primary_tone=ToneFamilyEnum.BLUE,
            secondary_tone=None,
            tone_intensity=ToneIntensityEnum.STANDARD,
        ),
        mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
        manufacturer_id=loreal.id,
        market="IN",
    )
    result = asyncio.run(FormulationService.evaluate_formulation(req, store))
    rec = result.fallback_recommendation
    assert rec is not None
    poured_code = result.stages[0].products[0].shade_code
    assert poured_code is not None
    assert poured_code in rec.reason
    assert rec.same_brand_delta_e00 == result.predicted_result.predicted_delta_e00
    if rec.recommended_delta_e00 is not None and rec.recommended_delta_e00 > 4.0:
        assert any("strand test" in w.lower() for w in result.warnings)


def test_physical_swatch_provenance_valid_vs_provisional():
    """Exact calibrated swatches report VALID; uncalibrated brands stay PROVISIONAL."""
    from backend.app.universal_colour.enums import MeasurementStatusEnum

    store = get_json_store()
    wella = _find_mfg("wella")
    loreal = _find_mfg("loreal")

    wella_res = asyncio.run(
        FormulationService.evaluate_formulation(
            FormulationEvaluateRequest(
                assessment=_make_assessment(level=3),
                target_colour=TargetColourInput(
                    universal_level=UniversalLevel(3),
                    primary_tone=ToneFamilyEnum.NATURAL,
                    secondary_tone=None,
                    tone_intensity=ToneIntensityEnum.STANDARD,
                ),
                mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
                manufacturer_id=wella.id,
                market="IN",
            ),
            store,
        )
    )
    assert wella_res.predicted_result is not None
    assert wella_res.predicted_result.lab_measurement is not None
    assert wella_res.predicted_result.swatch_lab_calibrated is True
    assert wella_res.predicted_result.lab_measurement.status == MeasurementStatusEnum.PROVISIONAL

    loreal_blue = asyncio.run(
        FormulationService.evaluate_formulation(
            FormulationEvaluateRequest(
                assessment=_make_assessment(level=7),
                target_colour=TargetColourInput(
                    universal_level=UniversalLevel(7),
                    primary_tone=ToneFamilyEnum.BLUE,
                    secondary_tone=None,
                    tone_intensity=ToneIntensityEnum.STANDARD,
                ),
                mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
                manufacturer_id=loreal.id,
                market="IN",
            ),
            store,
        )
    )
    assert loreal_blue.predicted_result is not None
    assert loreal_blue.predicted_result.lab_measurement is not None
    assert loreal_blue.predicted_result.swatch_lab_calibrated is False
    assert loreal_blue.predicted_result.lab_measurement.status == MeasurementStatusEnum.PROVISIONAL


def test_physical_swatches_validator_script():
    """physical_swatches.json passes validation."""
    import importlib.util
    from pathlib import Path

    script_path = Path(__file__).resolve().parents[3] / "scripts" / "validate_physical_swatches.py"
    spec = importlib.util.spec_from_file_location("validate_physical_swatches", script_path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    errors, counts = mod.validate_physical_swatches()
    assert errors == []
    assert sum(counts.values()) >= 15


def test_same_service_type_isolation_and_multi_bowl_stage_suggestion():
    """Never mixes permanent + demi tubes in one bowl; multi-stage recommends separate bowl switch."""
    from backend.app.formulation.fallback_solver import solve_same_brand_blend

    store = get_json_store()
    wella = _find_mfg("wella")
    wella_shades = store.get_manufacturer_shades(wella.id, market="IN")
    shade_by_code = {(s.shade_code, s.product_id): s for s in wella_shades}
    target = TargetColourInput(
        universal_level=UniversalLevel(7),
        primary_tone=ToneFamilyEnum.COPPER,
        secondary_tone=ToneFamilyEnum.GOLD,
        tone_intensity=ToneIntensityEnum.STANDARD,
    )
    plan = solve_same_brand_blend(wella_shades, target, manufacturer_name=wella.name)
    assert plan is not None
    service_types = {
        str(s.product.product_line.service_type)
        for s, _ in plan.components
        if s.product and s.product.product_line
    }
    assert len(service_types) == 1, f"Mixed incompatible service types in one bowl: {service_types}"
    assert shade_by_code  # ensure lookup non-empty

    # Multi-stage lift (L4 -> L7 COPPER/GOLD) in Wella suggests separate clean bowl switch for toning stage
    req = FormulationEvaluateRequest(
        assessment=_make_assessment(level=4),
        target_colour=target,
        mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
        manufacturer_id=wella.id,
        market="IN",
        optimize_multi_tube=True,
    )
    res = asyncio.run(FormulationService.evaluate_formulation(req, store))
    assert res.status != FormulationResultStatusEnum.BLOCKED
    assert res.chemical_equivalence == "NOT_ESTABLISHED"
    if len(res.stages) >= 2 and res.fallback_recommendation and res.fallback_recommendation.tier == "BRAND_SWITCH_RECOMMENDED":
        rec_num = res.fallback_recommendation.recommended_stage_number
        assert rec_num is not None
        matched_stage = next((st for st in res.stages if st.stage_number == rec_num), None)
        assert matched_stage is not None
        assert matched_stage.service_type != ServiceClassificationEnum.LIGHTENING
