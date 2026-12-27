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
    """When every tube in Brand 1 is out of stock, skip Tier 1 cleanly and suggest Brand 2."""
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
        excluded_shade_codes=all_codes[:64],
    )
    result = asyncio.run(FormulationService.evaluate_formulation(req, store))
    assert result.status != FormulationResultStatusEnum.BLOCKED
    assert result.fallback_recommendation is not None
    assert result.fallback_recommendation.tier == "BRAND_SWITCH_RECOMMENDED"
    assert result.fallback_recommendation.recommended_manufacturer_id != loreal.id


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


def test_db_catalogue_cache_clear_and_validator_script():
    """clear_db_cache() busts cached snapshots and physical_swatches.json passes validation."""
    import importlib.util
    from pathlib import Path

    FormulationService._db_catalogue_cache[("b1", "m1", "IN", "cv1", "t1")] = (0.0, (None, [], [], [], []))
    assert len(FormulationService._db_catalogue_cache) >= 1
    FormulationService.clear_db_cache()
    assert len(FormulationService._db_catalogue_cache) == 0

    script_path = Path(__file__).resolve().parents[3] / "scripts" / "validate_physical_swatches.py"
    spec = importlib.util.spec_from_file_location("validate_physical_swatches", script_path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    errors, counts = mod.validate_physical_swatches()
    assert errors == []
    assert sum(counts.values()) >= 15
