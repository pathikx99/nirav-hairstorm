"""Regression tests for real-life difficult salon case fixes.

Covers:
1. High-grey virgin roots (>=50%) kept out of 6V pastel toning in MULTI_STAGE_PROCESS.
2. Extreme black box-dye lift (>=6 levels) split into staggered lengths-first stages + warning.
3. Chlorine/GREEN cast triggers complementary warm red/copper counter-neutralizer warning.
4. Sensitive scalp raises SAFETY_SENSITIVE_SCALP WARNING; Balayage Stage 2 ratio matches weights.
5. Fine-hair 20V cap emits under-lift/hot-roots warning; booster intermix suppresses stale fallback note.
6. Beige fallback prefers BEIGE/NATURAL+GOLD shades (e.g., Goldwell 7BG); warm filler rejects cool ash (5/41).
"""

from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

from backend.app.catalogue.store import JsonCatalogueStore
from backend.app.main import create_app


def _region(
    name: str,
    level: int,
    *,
    undertone: str | None = None,
    artificial: bool = False,
    bleached: bool = False,
    grey: float = 0.0,
    porosity: str = "NORMAL",
    condition: str = "HEALTHY",
    on_scalp: bool = False,
) -> dict[str, Any]:
    return {
        "region": name,
        "observed_level": level,
        "observed_undertone": undertone,
        "existing_artificial_colour": artificial,
        "is_bleached": bleached,
        "grey_percentage": grey,
        "porosity": porosity,
        "condition": condition,
        "is_on_scalp": on_scalp,
        "colourist_confirmed": True,
    }


def _history(**overrides: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "has_allergy_history": False,
        "patch_test_completed_48h": True,
        "scalp_condition": "normal",
        "previous_chemical_services": [],
        "has_metallic_salts_or_henna": False,
        "has_sodium_hydroxide_relaxer": False,
        "hair_texture": "MEDIUM",
        "has_hard_water": False,
    }
    base.update(overrides)
    return base


def _payload(
    mfg_id: str,
    roots: dict[str, Any],
    mid: dict[str, Any],
    ends: dict[str, Any],
    target_level: int,
    primary_tone: str,
    *,
    secondary_tone: str | None = None,
    tone_intensity: str = "STANDARD",
    technique: str = "ALL_OVER",
    history: dict[str, Any] | None = None,
) -> dict[str, Any]:
    return {
        "mode": "PREFERRED_MANUFACTURER",
        "manufacturer_id": mfg_id,
        "market": "IN",
        "technique": technique,
        "assessment": {
            "market": "IN",
            "history": history or _history(),
            "roots": roots,
            "mid_lengths": mid,
            "ends": ends,
        },
        "target_colour": {
            "universal_level": target_level,
            "primary_tone": primary_tone,
            "secondary_tone": secondary_tone,
            "tone_intensity": tone_intensity,
        },
    }


def test_six_real_life_clinical_fixes() -> None:
    store = JsonCatalogueStore.get()
    store.ensure_loaded()
    ids = {m.slug: str(m.id) for m in store.manufacturers.values()}

    with TestClient(create_app()) as client:
        # 1. Resistant 85% grey roots stay on 20V dedicated bowl (never 6V pastel toning)
        r1 = client.post(
            "/api/v1/formulations/evaluate",
            json=_payload(
                ids["loreal-india"],
                _region("ROOTS", 3, undertone="NATURAL", grey=85, condition="VIRGIN", on_scalp=True),
                _region("MID_LENGTHS", 5, undertone="GOLD", artificial=True, grey=60),
                _region("ENDS", 7, undertone="YELLOW", artificial=True, bleached=True, porosity="HIGH", condition="MODERATELY_DAMAGED"),
                6,
                "GOLD",
                secondary_tone="ASH",
                technique="DUAL_APPLICATION",
                history=_history(hair_texture="COARSE_RESISTANT", previous_chemical_services=["permanent_colour", "highlights"]),
            ),
        )
        assert r1.status_code == 200
        d1 = r1.json()
        assert len(d1["stages"]) == 3
        assert [s["stage_number"] for s in d1["stages"]] == [1, 2, 3]
        root_grey_stage = next(s for s in d1["stages"] if s["target_regions"] == ["ROOTS"])
        assert root_grey_stage["developer"]["volume_in_vol"] == 20
        assert any(p["product_type"] == "PURE_NATURAL" for p in root_grey_stage["products"])
        toning_stage = next(s for s in d1["stages"] if s["service_type"] == "TONING")
        assert "ROOTS" not in toning_stage["target_regions"]

        # 2. Extreme Level 1 black box dye -> Level 8 splits dark lengths first + warns
        r2 = client.post(
            "/api/v1/formulations/evaluate",
            json=_payload(
                ids["wella-india"],
                _region("ROOTS", 4, undertone="RED", condition="VIRGIN", on_scalp=True),
                _region("MID_LENGTHS", 1, undertone="RED", artificial=True, porosity="LOW"),
                _region("ENDS", 1, undertone="RED", artificial=True, porosity="HIGH"),
                8,
                "ASH",
                history=_history(hair_texture="COARSE_RESISTANT", previous_chemical_services=["permanent_colour", "box_dye"]),
            ),
        )
        assert r2.status_code == 200
        d2 = r2.json()
        assert len(d2["stages"]) == 3
        assert d2["stages"][0]["target_regions"] == ["MID_LENGTHS", "ENDS"]
        assert d2["stages"][1]["target_regions"] == ["ROOTS"]
        assert any("colour remover" in w.lower() for w in d2["warnings"])

        # 3. Chlorine GREEN cast triggers warm red/copper neutralizer advisory
        r3 = client.post(
            "/api/v1/formulations/evaluate",
            json=_payload(
                ids["wella-india"],
                _region("ROOTS", 9, undertone="GREEN", bleached=True, porosity="HIGH", on_scalp=True),
                _region("MID_LENGTHS", 9, undertone="GREEN", bleached=True, porosity="HIGH"),
                _region("ENDS", 9, undertone="GREEN", bleached=True, porosity="EXTREME", condition="MODERATELY_DAMAGED"),
                9,
                "BEIGE",
                technique="GLOSS_TONING",
                history=_history(previous_chemical_services=["bleach"], has_hard_water=True),
            ),
        )
        assert r3.status_code == 200
        d3 = r3.json()
        assert any("green cast" in w.lower() and "red/copper" in w.lower() for w in d3["warnings"])
        assert "green cast" in d3["stages"][-1]["application_instructions"].lower()

        # 4. Sensitive scalp WARNING + Balayage Stage 2 exact 1:2 weight ratio
        r4 = client.post(
            "/api/v1/formulations/evaluate",
            json=_payload(
                ids["wella-india"],
                _region("ROOTS", 4, undertone="RED", condition="VIRGIN", on_scalp=False),
                _region("MID_LENGTHS", 4, undertone="RED", condition="VIRGIN", on_scalp=False),
                _region("ENDS", 4, undertone="RED", condition="VIRGIN", on_scalp=False),
                8,
                "GOLD",
                technique="BALAYAGE",
                history=_history(scalp_condition="sensitive"),
            ),
        )
        assert r4.status_code == 200
        d4 = r4.json()
        assert d4["status"] == "REQUIRES_PROFESSIONAL_REVIEW"
        assert any(
            c["check_code"] == "SAFETY_SENSITIVE_SCALP" and c["status"] == "WARNING"
            for c in d4["safety_checks"]
        )
        bal_gloss = d4["stages"][-1]
        color_g = sum(float(p["weight_grams"]) for p in bal_gloss["products"])
        dev_g = float(bal_gloss["developer"]["weight_grams"])
        assert bal_gloss["mixing_ratio_text"] == "1:2"
        assert abs(dev_g - color_g * 2.0) < 0.2

        # 5. Fine-hair 20V cap emits hot-roots warning + suppresses unused 7-77 fallback warning
        r5 = client.post(
            "/api/v1/formulations/evaluate",
            json=_payload(
                ids["schwarzkopf-india"],
                _region("ROOTS", 4, undertone="RED", condition="VIRGIN", on_scalp=True),
                _region("MID_LENGTHS", 4, undertone="RED", condition="VIRGIN"),
                _region("ENDS", 4, undertone="RED", condition="VIRGIN"),
                7,
                "RED",
                tone_intensity="INTENSE",
                history=_history(hair_texture="FINE"),
            ),
        )
        assert r5.status_code == 200
        d5 = r5.json()
        assert d5["stages"][0]["developer"]["volume_in_vol"] == 20
        assert any("hot roots" in w.lower() and "20 vol" in w.lower() for w in d5["warnings"])
        assert not any("7-77" in w for w in d5["warnings"])

        # 6a. Goldwell BEIGE selects exact 7B (now included from official SKP/Topchic PDF; previously 7BG)
        r6 = client.post(
            "/api/v1/formulations/evaluate",
            json=_payload(
                ids["goldwell-india"],
                _region("ROOTS", 5, undertone="ORANGE", condition="VIRGIN", on_scalp=True),
                _region("MID_LENGTHS", 5, undertone="ORANGE", condition="VIRGIN"),
                _region("ENDS", 5, undertone="ORANGE", condition="VIRGIN"),
                7,
                "BEIGE",
            ),
        )
        assert r6.status_code == 200
        assert r6.json()["stages"][0]["products"][0]["shade_code"] in ("7B", "7BG")

        # 6b. Wella repigmentation filler avoids cool ash-contaminated 5/41
        r7 = client.post(
            "/api/v1/formulations/evaluate",
            json=_payload(
                ids["wella-india"],
                _region("ROOTS", 9, undertone="YELLOW", bleached=True, porosity="HIGH", on_scalp=True),
                _region("MID_LENGTHS", 9, undertone="YELLOW", bleached=True, porosity="HIGH"),
                _region("ENDS", 9, undertone="YELLOW", bleached=True, porosity="HIGH"),
                5,
                "ASH",
                history=_history(previous_chemical_services=["bleach"]),
            ),
        )
        assert r7.status_code == 200
        filler_code = r7.json()["stages"][0]["products"][0]["shade_code"]
        assert filler_code != "5/41"
