"""Validation test suite for empirical formulation outcomes against physical laboratory tress trials."""

from __future__ import annotations

import json
from pathlib import Path

from backend.app.universal_colour.colour_science import ciede2000

TRIALS_PATH = Path("data/validation/formulation_outcomes.json")


def test_formulation_outcomes_metadata_and_thresholds():
    """Verify trial metadata conforms to laboratory SOP standards."""
    assert TRIALS_PATH.exists()
    with open(TRIALS_PATH, encoding="utf-8") as f:
        data = json.load(f)

    meta = data["dataset_metadata"]
    assert meta["version"] == "1.0"
    assert meta["acceptance_threshold"] == 3.5
    assert len(data["trials"]) >= 5


def test_formulation_empirical_trials_delta_e00_within_tolerance():
    """
    Verify all recorded empirical tress trials achieve CIEDE2000 Delta E00 <= 3.5
    from target specification, passing release criteria.
    """
    with open(TRIALS_PATH, encoding="utf-8") as f:
        data = json.load(f)

    threshold = data["dataset_metadata"]["acceptance_threshold"]

    for trial in data["trials"]:
        trial_id = trial["trial_id"]
        target_lab = trial["target_colour"]["target_cielab"]
        measured_lab = trial["empirical_result"]["measured_cielab"]

        calculated_delta_e = ciede2000(
            target_lab["l_star"], target_lab["a_star"], target_lab["b_star"],
            measured_lab["l_star"], measured_lab["a_star"], measured_lab["b_star"],
        )

        recorded_delta_e = trial["empirical_result"]["delta_e00_from_target"]

        # Delta E00 must be within 0.1 of recorded value
        assert abs(calculated_delta_e - recorded_delta_e) <= 0.1, (
            f"Trial {trial_id}: Delta E00 mismatch. Calculated {calculated_delta_e:.3f} vs recorded {recorded_delta_e:.3f}"
        )

        # Must meet the professional salon acceptance gate of Delta E00 <= 3.5
        assert calculated_delta_e <= threshold, (
            f"Trial {trial_id} exceeded acceptance threshold {threshold}: Delta E00 = {calculated_delta_e:.3f}"
        )
        assert trial["empirical_result"]["outcome_status"] == "PASSED_VALIDATION"


def test_formulation_outcomes_service_chemical_validity():
    """Verify that lifting and grey coverage trials obey manufacturer chemical principles."""
    with open(TRIALS_PATH, encoding="utf-8") as f:
        data = json.load(f)

    trials_by_id = {t["trial_id"]: t for t in data["trials"]}

    # 1. 2-level lift (Trial 001) uses 9% (30 Vol) developer
    trial_1 = trials_by_id["TRIAL-KP-LIFT-2L-001"]
    assert trial_1["predicted_formulation"]["developer"]["percentage"] == 9.0

    # 2. 3-level lift (Trial 002) uses 12% (40 Vol) developer
    trial_2 = trials_by_id["TRIAL-KP-LIFT-3L-002"]
    assert trial_2["predicted_formulation"]["developer"]["percentage"] == 12.0

    # 3. 50% Grey Coverage (Trial 003) incorporates Pure Natural 1:1 ratio
    trial_3 = trials_by_id["TRIAL-KP-GREY-50PCT-003"]
    shades = trial_3["predicted_formulation"]["shades"]
    shade_codes = [s["shade_code"] for s in shades]
    assert "7/0" in shade_codes, "Grey coverage trial must incorporate Pure Natural root shade at target level"
    assert len(shades) == 2, "Fashion shade + Natural shade mix required for 50% grey"


def test_repigmentation_filler_outcomes_chemical_validity():
    """Verify that repigmentation and tint-back benchmark trials obey filler rules."""
    with open(TRIALS_PATH, encoding="utf-8") as f:
        data = json.load(f)

    trials_by_id = {t["trial_id"]: t for t in data["trials"]}

    # 1. Delta = -2 (Trial 006): 25% Gold primer base addition
    trial_6 = trials_by_id["TRIAL-REPIG-2L-006"]
    shades_6 = trial_6["predicted_formulation"]["shades"]
    roles_6 = {s["role"]: s for s in shades_6}
    assert "WARM_GOLD_PRIMER" in roles_6
    assert roles_6["WARM_GOLD_PRIMER"]["parts"] == 0.25
    assert roles_6["TARGET_BASE"]["parts"] == 0.75

    # 2. Delta = -3 (Trial 007): 33% Copper filler addition
    trial_7 = trials_by_id["TRIAL-REPIG-3L-007"]
    shades_7 = trial_7["predicted_formulation"]["shades"]
    roles_7 = {s["role"]: s for s in shades_7}
    assert "COPPER_FILLER" in roles_7
    assert roles_7["COPPER_FILLER"]["parts"] == 0.33
    assert roles_7["TARGET_BASE"]["parts"] == 0.67

    # 3. Delta = -4 (Trial 008): Two-Step Pre-pigmentation mandatory
    trial_8 = trials_by_id["TRIAL-REPIG-4L-TWO-STEP-008"]
    assert trial_8["predicted_formulation"]["process_type"] == "MULTI_STAGE_PROCESS"
    stages_8 = trial_8["predicted_formulation"]["stages"]
    assert len(stages_8) == 2
    assert stages_8[0]["stage_number"] == 1
    assert stages_8[0]["service_type"] == "DEPOSIT"
    assert "Filler" in stages_8[0]["product"]
    assert stages_8[1]["stage_number"] == 2
    assert stages_8[1]["service_type"] == "DARKENING"

    # 4. Delta = -5 (Trial 009): Two-Step Red/Copper Pre-pigmentation
    trial_9 = trials_by_id["TRIAL-REPIG-5L-TWO-STEP-009"]
    assert trial_9["predicted_formulation"]["process_type"] == "MULTI_STAGE_PROCESS"
    stages_9 = trial_9["predicted_formulation"]["stages"]
    assert len(stages_9) == 2
    assert stages_9[0]["stage_number"] == 1
    assert "Filler" in stages_9[0]["product"]


def test_porosity_and_indian_hair_trials_validity():
    """Verify that porosity differential and Indian hair phenotype trials enforce chemical kinetics."""
    with open(TRIALS_PATH, encoding="utf-8") as f:
        data = json.load(f)

    trials_by_id = {t["trial_id"]: t for t in data["trials"]}

    # 1. Porosity differential (Trial 010): Zonal developer compensation
    trial_10 = trials_by_id["TRIAL-POROSITY-DIFFERENTIAL-010"]
    dev_name_10 = trial_10["predicted_formulation"]["developer"]["name"]
    assert "6% roots" in dev_name_10 and "1.9% ends" in dev_name_10

    # 2. High porosity ends toning (Trial 011): 1.9% developer for porous hair
    trial_11 = trials_by_id["TRIAL-HIGH-POROSITY-ENDS-TONING-011"]
    assert trial_11["predicted_formulation"]["developer"]["percentage"] == 1.9

    # 3. Coarse Indian hair lift (Trial 012): 45 min extended processing
    trial_12 = trials_by_id["TRIAL-INDIAN-COARSE-LIFT-012"]
    assert trial_12["predicted_formulation"]["development_time_minutes"] == 45
    assert trial_12["starting_hair"]["hair_texture"] == "COARSE_RESISTANT"

    # 4. Indian Level 3 lift with Special Mix ash neutralisation (Trial 013)
    trial_13 = trials_by_id["TRIAL-INDIAN-RED-ORANGE-WALL-013"]
    stages_13 = trial_13["predicted_formulation"]["stages"]
    assert len(stages_13) == 2
    assert "0/11" in stages_13[1]["product"], "Must include Special Mix cool neutraliser"


def test_hard_water_chelation_pre_treatment_validity():
    """Verify that hard water client trials prepend metal chelation pre-treatment stage."""
    with open(TRIALS_PATH, encoding="utf-8") as f:
        data = json.load(f)

    trials_by_id = {t["trial_id"]: t for t in data["trials"]}
    trial_14 = trials_by_id["TRIAL-HARD-WATER-CHELATION-014"]

    assert trial_14["starting_hair"]["has_hard_water"] is True
    stages_14 = trial_14["predicted_formulation"]["stages"]
    assert len(stages_14) == 2
    assert stages_14[0]["stage_number"] == 1
    assert "Chelating Treatment" in stages_14[0]["product"]


def test_live_engine_execution_matches_empirical_trials() -> None:
    """Execute the live formulation API on all 15 empirical trials and verify chemical parity."""
    from fastapi.testclient import TestClient

    from backend.app.catalogue.store import JsonCatalogueStore
    from backend.app.main import create_app

    store = JsonCatalogueStore.get()
    store.ensure_loaded()
    by_name = {m.name: str(m.id) for m in store.manufacturers.values()}

    with open(TRIALS_PATH, encoding="utf-8") as f:
        trials = json.load(f)["trials"]

    cond_map = {
        "VIRGIN": "HEALTHY",
        "HEALTHY": "HEALTHY",
        "MODERATELY_DAMAGED": "MODERATELY_DAMAGED",
        "SEVERELY_DAMAGED": "SEVERELY_DAMAGED",
    }
    por_map = {"LOW": "LOW", "NORMAL": "NORMAL", "HIGH": "HIGH", "EXTREME": "HIGH"}

    live_results: dict[str, dict] = {}
    with TestClient(create_app()) as client:
        for t in trials:
            sh = t["starting_hair"]
            tc = t["target_colour"]
            pf = t["predicted_formulation"]
            lvl = sh["natural_level"]
            art = sh.get("artificial_colour_present", False)
            cond = cond_map.get(sh.get("condition", "HEALTHY"), "HEALTHY")
            por = por_map.get(sh.get("porosity", "NORMAL"), "NORMAL")

            def _reg(name: str, scalp: bool, _lvl=lvl, _art=art, _sh=sh, _por=por, _cond=cond) -> dict:
                return {
                    "region": name,
                    "observed_level": _lvl,
                    "observed_undertone": "NATURAL",
                    "existing_artificial_colour": _art,
                    "is_bleached": _art and _lvl >= 8,
                    "grey_percentage": _sh.get("grey_percentage", 0.0),
                    "porosity": _por,
                    "condition": _cond,
                    "is_on_scalp": scalp,
                    "colourist_confirmed": True,
                }

            resp = client.post(
                "/api/v1/formulations/evaluate",
                json={
                    "mode": "PREFERRED_MANUFACTURER",
                    "manufacturer_id": by_name[pf["manufacturer"]],
                    "market": "IN",
                    "assessment": {
                        "market": "IN",
                        "history": {
                            "has_allergy_history": False,
                            "patch_test_completed_48h": True,
                            "scalp_condition": "normal",
                            "previous_chemical_services": ["bleach"] if art else [],
                            "has_hard_water": bool(sh.get("has_hard_water", False)),
                        },
                        "roots": _reg("ROOTS", True),
                        "mid_lengths": _reg("MID_LENGTHS", False),
                        "ends": _reg("ENDS", False),
                    },
                    "target_colour": {
                        "universal_level": tc["universal_level"],
                        "primary_tone": tc["primary_tone"],
                        "secondary_tone": tc.get("secondary_tone"),
                        "tone_intensity": "STANDARD",
                    },
                },
            )
            assert resp.status_code == 200, f"{t['trial_id']} HTTP {resp.status_code}"
            data = resp.json()
            assert data["status"] in ("ELIGIBLE_FOR_REVIEW", "REQUIRES_PROFESSIONAL_REVIEW"), t["trial_id"]
            assert len(data["stages"]) >= 1, f"{t['trial_id']} returned no stages"
            live_results[t["trial_id"]] = data

    # Verify live chemical alignment with key empirical trial protocols
    t1_codes = [p["shade_code"] for p in live_results["TRIAL-KP-LIFT-2L-001"]["stages"][0]["products"]]
    assert "7/43" in t1_codes
    assert float(live_results["TRIAL-KP-LIFT-2L-001"]["stages"][0]["developer"]["concentration_percent"]) == 9.0

    t3_codes = [p["shade_code"] for p in live_results["TRIAL-KP-GREY-50PCT-003"]["stages"][0]["products"]]
    assert "7/0" in t3_codes
    assert live_results["TRIAL-KP-GREY-50PCT-003"]["predicted_result"]["predicted_delta_e00"] <= 2.5
    assert ("7/43" in t3_codes) or any(
        "TIER1_SAME_BRAND_BLEND" in st.get("rules_applied", [])
        for st in live_results["TRIAL-KP-GREY-50PCT-003"]["stages"]
    )

    assert live_results["TRIAL-LOREAL-MAJIREL-2L-004"]["stages"][0]["products"][0]["shade_code"] == "7.1"
    assert len(live_results["TRIAL-MULTI-STAGE-ARTIFICIAL-005"]["stages"]) == 2
    assert len(live_results["TRIAL-REPIG-4L-TWO-STEP-008"]["stages"]) == 2
    assert len(live_results["TRIAL-REPIG-5L-TWO-STEP-009"]["stages"]) == 2
    assert live_results["TRIAL-HARD-WATER-CHELATION-014"]["stages"][0]["products"][0]["shade_code"] == "CHELATING-PREP"

