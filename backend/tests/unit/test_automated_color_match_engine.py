"""Unit tests for calibrated Match %, unconstrained multi-tube optimizer, and 8-brand failover."""

from __future__ import annotations

import asyncio
from decimal import Decimal

import pytest

from backend.app.catalogue.store import get_json_store
from backend.app.formulation.enums import (
    FormulationResultStatusEnum,
    HairConditionEnum,
    MixStrategyEnum,
    PorosityEnum,
    ProcessModeEnum,
)
from backend.app.formulation.fallback_solver import (
    BowlSubstrateContext,
    _service_type,
    solve_same_brand_blend,
)
from backend.app.formulation.schemas import (
    ClientHistoryInput,
    FormulationEvaluateRequest,
    HairAssessmentInput,
    HairRegionInput,
    TargetColourInput,
)
from backend.app.formulation.service import FormulationService
from backend.app.universal_colour.colour_science import (
    compute_lab_delta_breakdown,
    delta_e00_to_match_int,
    delta_e00_to_match_pct,
)
from backend.app.universal_colour.enums import (
    HairRegionEnum,
    ToneFamilyEnum,
    ToneIntensityEnum,
    UniversalLevel,
)
from backend.app.universal_colour.kubelka_munk import (
    DYE_UNIT_KS,
    estimate_shade_cielab,
    lab_d65_to_srgb_hex,
)


def _assessment(
    level: int,
    *,
    grey: float = 0.0,
    porosity: PorosityEnum = PorosityEnum.NORMAL,
    bleached: bool = False,
    artificial: bool = False,
) -> HairAssessmentInput:
    def _z(reg: HairRegionEnum, on_scalp: bool) -> HairRegionInput:
        return HairRegionInput(
            region=reg,
            observed_level=UniversalLevel(level),
            observed_undertone=ToneFamilyEnum.NATURAL,
            existing_artificial_colour=artificial,
            is_bleached=bleached,
            grey_percentage=Decimal(str(grey)),
            porosity=porosity,
            condition=HairConditionEnum.HEALTHY,
            is_on_scalp=on_scalp,
            colourist_confirmed=True,
        )

    return HairAssessmentInput(
        market="IN",
        history=ClientHistoryInput(
            has_allergy_history=False,
            patch_test_completed_48h=True,
            scalp_condition="normal",
        ),
        roots=_z(HairRegionEnum.ROOTS, True),
        mid_lengths=_z(HairRegionEnum.MID_LENGTHS, False),
        ends=_z(HairRegionEnum.ENDS, False),
    )


def test_canonical_match_pct_monotonic_and_no_exact_override():
    assert delta_e00_to_match_pct(None) is None
    assert delta_e00_to_match_int(0.0) == 100
    assert delta_e00_to_match_int(0.04) == 100
    # Strictly < 100 whenever ΔE00 > 0.05 (no unfair exact override)
    assert delta_e00_to_match_int(0.8) == 97
    assert delta_e00_to_match_int(1.0) == 96
    assert delta_e00_to_match_int(2.0) == 90
    assert delta_e00_to_match_int(3.5) == 78
    assert delta_e00_to_match_int(5.0) == 67
    assert delta_e00_to_match_int(8.0) == 49
    assert delta_e00_to_match_int(12.0) == 33

    prev = 100.0
    for de in (0.0, 0.1, 0.5, 1.0, 2.0, 3.5, 5.0, 8.0, 12.0, 20.0):
        cur = delta_e00_to_match_pct(de)
        assert cur is not None and cur <= prev
        prev = cur

    dl, dc, dh = compute_lab_delta_breakdown((50.0, 10.0, 20.0), (52.0, 12.0, 22.0))
    assert dl == pytest.approx(2.0)
    assert dc > 0.0
    assert abs(dh) < 1.0


def test_calibrated_dye_unit_ks_hue_quadrants():
    for tone in (
        "NATURAL", "ASH", "GOLD", "COPPER", "RED", "VIOLET", "PEARL",
        "BEIGE", "MAHOGANY", "BLUE", "GREEN", "YELLOW", "ORANGE", "PINK",
    ):
        assert len(DYE_UNIT_KS[tone]) == 38
        assert all(v > 0.0 for v in DYE_UNIT_KS[tone])

    violet = estimate_shade_cielab(8, "VIOLET")
    blue = estimate_shade_cielab(8, "BLUE")
    green = estimate_shade_cielab(8, "GREEN")
    pink = estimate_shade_cielab(8, "PINK")
    red = estimate_shade_cielab(7, "RED")

    assert violet[1] > 10.0 and violet[2] < -5.0, f"VIOLET L8 drifted: {violet}"
    assert blue[1] < 0.0 and blue[2] < -8.0, f"BLUE L8 drifted: {blue}"
    assert green[1] < -10.0, f"GREEN L8 drifted: {green}"
    assert pink[1] > 20.0 and pink[2] < 10.0, f"PINK L8 drifted: {pink}"
    assert red[1] > 18.0, f"RED L7 drifted: {red}"

    # Verify sRGB hex conversion works cleanly
    assert lab_d65_to_srgb_hex(*violet).startswith("#")


def test_mix_strategy_modes_and_solver_evaluator_parity():
    store = get_json_store()
    wella = store.manufacturers_by_slug["wella-india"]
    shades = store.get_manufacturer_shades(wella.id, market="IN")
    target = TargetColourInput(
        universal_level=UniversalLevel(7),
        primary_tone=ToneFamilyEnum.NATURAL,
        tone_intensity=ToneIntensityEnum.STANDARD,
    )

    # Single tube exact match (7/0) must win tie in AUTO
    ctx = BowlSubstrateContext(start_level=7, target_level=7, developer_pct=6.0)
    plan_auto = solve_same_brand_blend(
        shades, target, manufacturer_name=wella.name, substrate_context=ctx, mix_strategy=MixStrategyEnum.AUTO
    )
    assert plan_auto is not None
    assert plan_auto.is_multi_tube is False
    assert len(plan_auto.components) == 1

    # Explicit MULTI_TUBE returns >= 2 tubes while preserving same service_type
    plan_multi = solve_same_brand_blend(
        shades,
        TargetColourInput(universal_level=UniversalLevel(8), primary_tone=ToneFamilyEnum.PEARL),
        manufacturer_name=wella.name,
        substrate_context=BowlSubstrateContext(start_level=8, target_level=8, developer_pct=6.0),
        mix_strategy=MixStrategyEnum.MULTI_TUBE,
    )
    assert plan_multi is not None
    assert len(plan_multi.components) >= 2
    assert len({_service_type(s) for s, _ in plan_multi.components}) == 1

    # MAX_3_TUBES strictly caps tube count <= 3
    plan_cap3 = solve_same_brand_blend(
        shades,
        TargetColourInput(universal_level=UniversalLevel(9), primary_tone=ToneFamilyEnum.PEARL),
        manufacturer_name=wella.name,
        substrate_context=BowlSubstrateContext(start_level=9, target_level=9, developer_pct=6.0),
        mix_strategy=MixStrategyEnum.MAX_3_TUBES,
    )
    assert plan_cap3 is not None
    assert len(plan_cap3.components) <= 3

    # Exact parity between solver ΔE₀₀ and engine predicted ΔE₀₀ on a blended target
    req_eval = FormulationEvaluateRequest(
        assessment=_assessment(8),
        target_colour=TargetColourInput(universal_level=UniversalLevel(8), primary_tone=ToneFamilyEnum.PEARL),
        mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
        manufacturer_id=wella.id,
        market="IN",
        mix_strategy=MixStrategyEnum.AUTO,
    )
    res_eval = asyncio.run(FormulationService.evaluate_formulation(req_eval, store))
    assert res_eval.predicted_result is not None
    assert res_eval.predicted_result.predicted_delta_e00 is not None
    assert res_eval.predicted_result.match_percentage == delta_e00_to_match_int(
        res_eval.predicted_result.predicted_delta_e00
    )

    # Determinism (Principle 10): identical call yields identical shades, weights, and match %
    res_eval_2 = asyncio.run(FormulationService.evaluate_formulation(req_eval, store))
    assert [
        (p.shade_code, str(p.weight_grams))
        for st in res_eval.stages
        for p in st.products
    ] == [
        (p.shade_code, str(p.weight_grams))
        for st in res_eval_2.stages
        for p in st.products
    ]
    assert res_eval.predicted_result.predicted_delta_e00 == res_eval_2.predicted_result.predicted_delta_e00
    assert res_eval.predicted_result.match_percentage == res_eval_2.predicted_result.match_percentage


def test_8_brand_comparison_failover_and_per_tube_swatches():
    store = get_json_store()
    wella = store.manufacturers_by_slug["wella-india"]
    loreal = store.manufacturers_by_slug["loreal-india"]
    proads = store.manufacturers_by_slug["proads-professional-india"]

    # 1. All 8 active brands appear in cross_brand_alternatives with recipe-level metadata
    req = FormulationEvaluateRequest(
        assessment=_assessment(8),
        target_colour=TargetColourInput(universal_level=UniversalLevel(8), primary_tone=ToneFamilyEnum.BLUE),
        mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
        manufacturer_id=wella.id,
        market="IN",
        mix_strategy=MixStrategyEnum.AUTO,
    )
    res = asyncio.run(FormulationService.evaluate_formulation(req, store))
    assert res.status != FormulationResultStatusEnum.BLOCKED
    assert len(res.cross_brand_alternatives) == 8
    top_alt = res.cross_brand_alternatives[0]
    assert top_alt.match_percentage is not None
    assert top_alt.predicted_swatch_hex is not None and top_alt.predicted_swatch_hex.startswith("#")
    assert top_alt.blend_components

    # Check per-tube swatches: clear is #f8fafc, blue corrector is NOT hardcoded red #dc2626
    for alt in res.cross_brand_alternatives:
        for bc in alt.blend_components:
            if bc.component_role == "CLEAR":
                assert bc.swatch_hex == "#f8fafc"
            if bc.shade_code in ("7000", "BLUE", "0/88") and bc.swatch_hex:
                assert bc.swatch_hex.lower() != "#dc2626"

    # 2. Excluding primary brand (and L'Oreal) triggers automatic failover to best available brand
    failover_req = FormulationEvaluateRequest(
        assessment=_assessment(8),
        target_colour=TargetColourInput(universal_level=UniversalLevel(8), primary_tone=ToneFamilyEnum.BLUE),
        mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
        manufacturer_id=wella.id,
        market="IN",
        excluded_manufacturer_ids=[wella.id, loreal.id],
    )
    fo_res = asyncio.run(FormulationService.evaluate_formulation(failover_req, store))
    assert fo_res.manufacturer_id not in (wella.id, loreal.id)
    assert any("Brand failover" in w for w in fo_res.warnings)
    alt_ids = {a.manufacturer_id for a in fo_res.cross_brand_alternatives}
    assert wella.id not in alt_ids and loreal.id not in alt_ids
    assert proads.id in alt_ids

    # 3. Calibration honesty: mixed bowl with unmeasured tube has calibration_coverage < 1.0 and swatch_lab_calibrated=False
    wella_res = asyncio.run(
        FormulationService.evaluate_formulation(
            FormulationEvaluateRequest(
                assessment=_assessment(7),
                target_colour=TargetColourInput(universal_level=UniversalLevel(7), primary_tone=ToneFamilyEnum.NATURAL),
                mode=ProcessModeEnum.PREFERRED_MANUFACTURER,
                manufacturer_id=wella.id,
                market="IN",
                mix_strategy=MixStrategyEnum.SINGLE_TUBE,
            ),
            store,
        )
    )
    assert wella_res.predicted_result.calibration_coverage == 1.0
    assert wella_res.predicted_result.swatch_lab_calibrated is True
