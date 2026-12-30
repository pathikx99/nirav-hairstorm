"""Unit tests for the Kubelka-Munk Radiative Transfer Theory module."""

import pytest

from backend.app.universal_colour.kubelka_munk import (
    DYE_UNIT_KS,
    calculate_spectrum_ks,
    calculate_spectrum_reflectance,
    evaluate_metameric_shift,
    ks_to_reflectance,
    lookup_physical_swatch_lab,
    predict_formulation_spectral_outcome,
    predict_mixture_cielab,
    predict_mixture_reflectance,
    reflectance_to_ks,
    saunderson_correct_reflectance,
    spectral_to_xyz,
    xyz_to_cielab,
)


def test_reflectance_to_ks_and_inverse():
    """Verify reciprocal relation: ks_to_reflectance(reflectance_to_ks(r)) == r."""
    test_reflectances = [0.05, 0.15, 0.35, 0.50, 0.70, 0.90]
    for r in test_reflectances:
        ks = reflectance_to_ks(r)
        assert ks > 0.0
        r_rec = ks_to_reflectance(ks)
        assert r_rec == pytest.approx(r, rel=1e-4)


def test_reflectance_boundary_conditions():
    """Verify theoretical limits: R=1 -> K/S=0, K/S=0 -> R=1."""
    assert ks_to_reflectance(0.0) == 1.0
    ks_high = reflectance_to_ks(0.01)
    assert ks_high > 45.0  # (0.99)^2 / 0.02 = 49.005


def test_spectrum_ks_conversion():
    test_spectrum = [0.2, 0.4, 0.6, 0.8]
    ks_list = calculate_spectrum_ks(test_spectrum)
    assert len(ks_list) == len(test_spectrum)
    r_list = calculate_spectrum_reflectance(ks_list)
    for orig, rec in zip(test_spectrum, r_list, strict=False):
        assert rec == pytest.approx(orig, rel=1e-4)


def test_predict_mixture_darker_than_substrate():
    """Adding dye concentration to substrate must increase absorption (lower reflectance)."""
    r_sub = predict_mixture_reflectance(substrate_level=8, dye_fractions={})
    r_dyed = predict_mixture_reflectance(
        substrate_level=8,
        dye_fractions={"ASH": 0.5, "NATURAL": 0.5},
    )
    assert len(r_dyed) == 38
    # Dyed hair must have lower reflectance across wavelengths where dye absorbs
    for sub, dyed in zip(r_sub, r_dyed, strict=False):
        assert dyed <= sub + 1e-6


def test_spectral_to_xyz_and_cielab():
    """Standard white reflectance must yield L* close to 100 under D65."""
    white_refl = [1.0] * 38
    x, y, z = spectral_to_xyz(white_refl, illuminant="D65")
    assert y == pytest.approx(100.0, rel=1e-2)
    l, a, b = xyz_to_cielab(x, y, z, illuminant="D65")
    assert l == pytest.approx(100.0, abs=0.5)
    assert a == pytest.approx(0.0, abs=0.5)
    assert b == pytest.approx(0.0, abs=0.5)


def test_predict_mixture_cielab():
    """Predicting CIELAB on Level 7 with Gold dye should produce higher b* (yellow/warmth)."""
    l_nat, a_nat, b_nat = predict_mixture_cielab(
        substrate_level=7,
        dye_fractions={"NATURAL": 0.5},
        illuminant="D65",
    )
    l_gold, a_gold, b_gold = predict_mixture_cielab(
        substrate_level=7,
        dye_fractions={"GOLD": 0.8},
        illuminant="D65",
    )
    assert b_gold > b_nat, "Gold dye must increase yellowness (b*)"


def test_evaluate_metameric_shift():
    """Verify illuminant color shift calculation between D65 and Illuminant A."""
    refl = predict_mixture_reflectance(
        substrate_level=6,
        dye_fractions={"COPPER": 0.6, "GOLD": 0.4},
    )
    shift = evaluate_metameric_shift(refl, primary_illuminant="D65", secondary_illuminant="A")
    assert "delta_e00_metamerism" in shift
    assert shift["delta_e00_metamerism"] >= 0.0


def test_expanded_dye_curves_and_saunderson_kinetics():
    """Verify 14 dye tone curves, Saunderson surface correction, and formulation outcome."""
    for expected_tone in ("NATURAL", "ASH", "PEARL", "BLUE", "GREEN", "GOLD", "COPPER", "MAHOGANY", "RED", "VIOLET", "BEIGE", "YELLOW", "ORANGE", "PINK"):
        assert expected_tone in DYE_UNIT_KS
        assert len(DYE_UNIT_KS[expected_tone]) == 38

    r_internal = 0.25
    r_saunderson = saunderson_correct_reflectance(r_internal, k1=0.04, k2=0.45)
    assert 0.0 <= r_saunderson <= 1.0
    assert r_saunderson > 0.04  # surface specular offset present

    phys_lab = lookup_physical_swatch_lab("Wella Professionals", "7/1")
    assert phys_lab is not None
    assert 35.0 <= phys_lab[0] <= 65.0

    outcome = predict_formulation_spectral_outcome(
        start_level=5,
        target_level=7,
        target_primary_tone="ASH",
        target_secondary_tone=None,
        target_intensity="STANDARD",
        dye_components=[("ASH", None, 1.0)],
        developer_pct=9.0,
        grey_percentage=0.0,
        porosity="NORMAL",
    )
    pred_l, _, pred_b = outcome["predicted_lab"]
    assert 35.0 <= pred_l <= 65.0
    assert pred_b < 22.0  # Ash counteracts excessive yellow flare
    assert outcome["delta_e00_from_target"] >= 0.0
    assert outcome["metamerism_d65_to_a"] >= 0.0
    assert outcome["metamerism_d65_to_led"] >= 0.0


def test_calibrated_curves_and_grey_coverage_match_within_tolerance():
    """Verify calibrated dye/substrate physics on Level 7 tones and 100% canities coverage."""
    # Level 7 Gold vs Physical Swatch (Wella/L'Oreal 7.3)
    gold_outcome = predict_formulation_spectral_outcome(
        start_level=7,
        target_level=7,
        target_primary_tone="GOLD",
        target_secondary_tone=None,
        target_intensity="STANDARD",
        dye_components=[("GOLD", None, 1.0)],
        developer_pct=6.0,
        grey_percentage=0.0,
        porosity="NORMAL",
    )
    assert gold_outcome["delta_e00_from_target"] < 1.0
    assert gold_outcome["predicted_lab"][1] > 4.0  # warm golden a* > 0, never greenish

    # 100% Grey coverage (Case 2: 50% 7/0 + 50% 7/3 with 20V on L4 roots -> L7 Gold)
    grey_outcome = predict_formulation_spectral_outcome(
        start_level=4,
        target_level=7,
        target_primary_tone="GOLD",
        target_secondary_tone=None,
        target_intensity="STANDARD",
        dye_components=[("NATURAL", None, 0.5), ("GOLD", None, 0.5)],
        developer_pct=6.0,
        grey_percentage=100.0,
        porosity="LOW",
    )
    assert grey_outcome["delta_e00_from_target"] < 2.5
    assert 48.0 <= grey_outcome["predicted_lab"][0] <= 58.0


def test_grey_coverage_calibration_no_two_tone_inversions():
    """Exact two-tone formulas must never lose to incomplete single-tone formulas on grey hair."""
    pairs = [
        ("COPPER", "GOLD"),
        ("GOLD", "COPPER"),
        ("COPPER", "RED"),
        ("ASH", "GOLD"),
        ("ASH", "VIOLET"),
        ("VIOLET", "RED"),
        ("GOLD", "BEIGE"),
        ("PEARL", "VIOLET"),
        ("RED", "MAHOGANY"),
    ]
    for p, s in pairs:
        exact = predict_formulation_spectral_outcome(
            start_level=7,
            target_level=7,
            target_primary_tone=p,
            target_secondary_tone=s,
            target_intensity="STANDARD",
            dye_components=[("NATURAL", None, 0.5), (p, s, 0.5)],
            developer_pct=6.0,
            grey_percentage=60.0,
        )
        missing_sec = predict_formulation_spectral_outcome(
            start_level=7,
            target_level=7,
            target_primary_tone=p,
            target_secondary_tone=s,
            target_intensity="STANDARD",
            dye_components=[("NATURAL", None, 0.5), (p, None, 0.5)],
            developer_pct=6.0,
            grey_percentage=60.0,
        )
        assert exact["delta_e00_from_target"] <= missing_sec["delta_e00_from_target"], (
            f"Inverted 60% grey ΔE00 for L7 {p}/{s}: "
            f"exact={exact['delta_e00_from_target']} vs missing={missing_sec['delta_e00_from_target']}"
        )

    for grey in (0, 30, 50, 60, 80, 100):
        frac_nat = 0.0 if grey < 30 else (1.0 / 3.0 if grey < 50 else 0.5)
        ex_comps = ([("NATURAL", None, frac_nat)] if frac_nat else []) + [
            ("COPPER", "GOLD", 1.0 - frac_nat)
        ]
        ms_comps = ([("NATURAL", None, frac_nat)] if frac_nat else []) + [
            ("COPPER", None, 1.0 - frac_nat)
        ]
        ex = predict_formulation_spectral_outcome(
            7, 7, "COPPER", "GOLD", "STANDARD", ex_comps, 6.0, float(grey)
        )
        ms = predict_formulation_spectral_outcome(
            7, 7, "COPPER", "GOLD", "STANDARD", ms_comps, 6.0, float(grey)
        )
        assert ex["delta_e00_from_target"] <= ms["delta_e00_from_target"], (
            f"Inverted {grey}% grey ΔE00 for L7 COPPER/GOLD: "
            f"exact={ex['delta_e00_from_target']} vs missing={ms['delta_e00_from_target']}"
        )


def test_multi_illuminant_labs_and_product_line_swatch_keying():
    """Spectral predictions expose D65/A/SALON_LED CIELAB and swatch lookup scopes by product_line."""
    from backend.app.universal_colour.kubelka_munk import lookup_physical_swatch_lab

    outcome = predict_formulation_spectral_outcome(
        start_level=5,
        target_level=7,
        target_primary_tone="COPPER",
        target_secondary_tone="GOLD",
        target_intensity="STANDARD",
        dye_components=[("COPPER", "GOLD", 1.0)],
        developer_pct=9.0,
    )
    for key in ("predicted_lab", "predicted_lab_a", "predicted_lab_led"):
        lab = outcome[key]
        assert len(lab) == 3
        assert 0.0 <= lab[0] <= 100.0
    assert outcome["predicted_lab"] != outcome["predicted_lab_a"]

    assert lookup_physical_swatch_lab("Wella Professionals", "7/1", product_line="Koleston Perfect ME+") is not None
    assert lookup_physical_swatch_lab("Wella Professionals", "7/1", product_line="Color Touch") is None
    assert lookup_physical_swatch_lab("Wella Professionals", "7/1") is not None


def test_cie_1964_10deg_white_points_and_display_hexes():
    """Verify official ISO/CIE 11664-1 10-deg observer white points and display hexes."""
    from backend.app.universal_colour.kubelka_munk import get_white_point

    xd, yd, zd = get_white_point("D65")
    assert xd == pytest.approx(94.811, abs=0.1)
    assert yd == pytest.approx(100.000, abs=1e-4)
    assert zd == pytest.approx(107.304, abs=0.1)

    xa, ya, za = get_white_point("A")
    assert xa == pytest.approx(111.144, abs=0.1)
    assert ya == pytest.approx(100.000, abs=1e-4)
    assert za == pytest.approx(35.200, abs=0.1)

    outcome = predict_formulation_spectral_outcome(
        start_level=7,
        target_level=7,
        target_primary_tone="NATURAL",
        target_secondary_tone=None,
        target_intensity="STANDARD",
        dye_components=[("NATURAL", None, 1.0)],
        developer_pct=6.0,
    )
    dhex = outcome["illuminant_display_hexes"]
    assert set(dhex.keys()) == {"D65", "A", "SALON_LED"}
    assert dhex["D65"] == outcome["predicted_swatch_hex"]
    assert dhex["A"] != dhex["D65"]
    assert dhex["SALON_LED"] != dhex["D65"]
