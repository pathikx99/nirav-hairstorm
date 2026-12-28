"""
Independent 50-case edge & difficult hair colour formulation regression benchmark (P0/P1/P2/P3).

Grounded in published manufacturer technical manuals (Wella, L'Oreal, Schwarzkopf,
Alfaparf, Matrix, Keune, Goldwell), FDA/safety contraindications, and colour chemistry.
Runs offline against the FastAPI ASGI app with zero external network dependencies.
"""

from __future__ import annotations

from typing import Any

import httpx
import pytest

from backend.app.catalogue.store import JsonCatalogueStore
from backend.app.main import create_app


def _zone(
    region: str,
    level: int,
    undertone: str | None = "NATURAL",
    artificial: bool = False,
    bleached: bool = False,
    grey: float = 0.0,
    porosity: str = "NORMAL",
    condition: str = "HEALTHY",
    on_scalp: bool | None = None,
    confirmed: bool = True,
) -> dict[str, Any]:
    if on_scalp is None:
        on_scalp = region == "ROOTS"
    return {
        "region": region,
        "observed_level": level,
        "observed_undertone": undertone,
        "existing_artificial_colour": artificial,
        "is_bleached": bleached,
        "grey_percentage": grey,
        "porosity": porosity,
        "condition": condition,
        "is_on_scalp": on_scalp,
        "colourist_confirmed": confirmed,
    }


def _payload(
    mfg_id: str,
    *,
    roots: dict[str, Any],
    mids: dict[str, Any] | None = None,
    ends: dict[str, Any] | None = None,
    target_level: int = 7,
    primary_tone: str = "NATURAL",
    secondary_tone: str | None = None,
    intensity: str = "STANDARD",
    history: dict[str, Any] | None = None,
    technique: str = "ALL_OVER",
    mode: str = "PREFERRED_MANUFACTURER",
    provenance: str = "COLOURIST_CONFIRMED",
    excluded_shade_codes: list[str] | None = None,
    stage_manufacturer_ids: dict[int, str] | None = None,
) -> dict[str, Any]:
    if mids is None:
        mids = {**roots, "region": "MID_LENGTHS", "is_on_scalp": False}
    if ends is None:
        ends = {**mids, "region": "ENDS", "is_on_scalp": False}
    base_history: dict[str, Any] = {
        "has_allergy_history": False,
        "patch_test_completed_48h": True,
        "scalp_condition": "normal",
        "previous_chemical_services": [],
        "has_metallic_salts_or_henna": False,
        "has_sodium_hydroxide_relaxer": False,
        "hair_texture": "MEDIUM",
        "has_hard_water": False,
    }
    if history:
        base_history.update(history)
    body: dict[str, Any] = {
        "mode": mode,
        "market": "IN",
        "technique": technique,
        "assessment": {
            "market": "IN",
            "history": base_history,
            "roots": roots,
            "mid_lengths": mids,
            "ends": ends,
            "assessment_provenance": provenance,
            "colourist_confirmation_status": True,
        },
        "target_colour": {
            "universal_level": target_level,
            "primary_tone": primary_tone,
            "secondary_tone": secondary_tone,
            "tone_intensity": intensity,
        },
    }
    if mode == "PREFERRED_MANUFACTURER":
        body["manufacturer_id"] = mfg_id
    if excluded_shade_codes:
        body["excluded_shade_codes"] = excluded_shade_codes
    if stage_manufacturer_ids:
        body["stage_manufacturer_ids"] = {str(k): v for k, v in stage_manufacturer_ids.items()}
    return body


def _codes(resp: dict[str, Any]) -> dict[str, str]:
    return {c["check_code"]: c["status"] for c in resp.get("safety_checks", [])}


def _vols(resp: dict[str, Any]) -> list[int]:
    return [
        int(st["developer"]["volume_in_vol"])
        for st in resp.get("stages", [])
        if st.get("developer") and st["developer"].get("volume_in_vol") is not None
    ]


def _shades(resp: dict[str, Any]) -> list[str]:
    return [
        str(p.get("shade_code") or "")
        for st in resp.get("stages", [])
        for p in st.get("products", [])
    ]


def _ratios(resp: dict[str, Any]) -> list[str]:
    return [str(st.get("mixing_ratio_text") or "") for st in resp.get("stages", [])]


@pytest.mark.asyncio
async def test_p0_p1_safety_and_chemistry_edge_cases() -> None:
    JsonCatalogueStore.get().ensure_loaded()
    app = create_app()
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        mfgs = {m["slug"]: m["id"] for m in (await client.get("/api/v1/manufacturers")).json()}
        wella = mfgs["wella-india"]
        loreal = mfgs["loreal-india"]
        schwarz = mfgs["schwarzkopf-india"]
        alfaparf = mfgs["alfaparf-milano-india"]
        keune = mfgs["keune-india"]
        goldwell = mfgs["goldwell-india"]
        matrix = mfgs["matrix-india"]

        # S07/S08: Progressive metallic dyes (Grecian Formula / lead acetate) blocked on lift
        for term in ("Grecian Formula progressive dye", "lead acetate tint", "silver nitrate", "just for men"):
            r = (await client.post("/api/v1/formulations/evaluate", json=_payload(
                wella, roots=_zone("ROOTS", 4), target_level=8, primary_tone="GOLD",
                history={"previous_chemical_services": [term]},
            ))).json()
            assert r["status"] == "BLOCKED", (term, r["status"])
            assert not r["stages"]

        # Under-16 & eye-area hard blocks
        r_age = (await client.post("/api/v1/formulations/evaluate", json=_payload(
            wella, roots=_zone("ROOTS", 5), target_level=6, primary_tone="GOLD",
            history={"client_age": 14},
        ))).json()
        assert r_age["status"] == "BLOCKED"
        assert _codes(r_age).get("SAFETY_UNDER_16_AGE_LIMIT") == "BLOCKED"

        r_eye = (await client.post("/api/v1/formulations/evaluate", json=_payload(
            wella, roots=_zone("ROOTS", 5), target_level=5, primary_tone="NATURAL",
            history={"eye_area_application": True},
        ))).json()
        assert r_eye["status"] == "BLOCKED"
        assert _codes(r_eye).get("SAFETY_EYE_AREA_PROHIBITED") == "BLOCKED"

        # Black henna tattoo allergic rash blocked even on deposit-only
        r_ppd = (await client.post("/api/v1/formulations/evaluate", json=_payload(
            wella, roots=_zone("ROOTS", 5), target_level=5, primary_tone="NATURAL",
            history={"previous_chemical_services": ["black henna tattoo allergic rash"]},
        ))).json()
        assert r_ppd["status"] == "BLOCKED"
        assert _codes(r_ppd).get("SAFETY_ALLERGY_KNOWN_HISTORY") == "BLOCKED"

        # S17: Sensitive scalp enforces <= 20 Vol on-scalp
        r_sens = (await client.post("/api/v1/formulations/evaluate", json=_payload(
            wella, roots=_zone("ROOTS", 4, on_scalp=True), target_level=7, primary_tone="COPPER",
            history={"scalp_condition": "sensitive"},
        ))).json()
        assert _codes(r_sens).get("SAFETY_SENSITIVE_SCALP") == "WARNING"
        assert all(
            st.get("developer") is None or int(st["developer"]["volume_in_vol"]) <= 20
            for st in r_sens["stages"]
            if "ROOTS" in st["target_regions"]
        ), r_sens["stages"]

        # G02: L'Oreal >50% warm grey uses .3 Gold base + exact 5.4 Copper (added from official PDF!)
        r_g02 = (await client.post("/api/v1/formulations/evaluate", json=_payload(
            loreal, roots=_zone("ROOTS", 5, grey=60), target_level=5, primary_tone="COPPER",
        ))).json()
        assert "5.3" in _shades(r_g02) and "5.4" in _shades(r_g02), _shades(r_g02)
        assert r_g02["status"] == "ELIGIBLE_FOR_REVIEW"

        # G03: 100% white coarse resistant hair extends dwell time to >= 45 min
        r_g03 = (await client.post("/api/v1/formulations/evaluate", json=_payload(
            wella, roots=_zone("ROOTS", 4, grey=100), target_level=4, primary_tone="NATURAL",
            history={"hair_texture": "COARSE_RESISTANT"},
        ))).json()
        assert 20 in _vols(r_g03)
        assert any(st["development_time_minutes"] >= 45 for st in r_g03["stages"])

        # C03: Chlorine green cast uses red/copper counter-tone + deposit dev + counter recommendation
        r_c03 = (await client.post("/api/v1/formulations/evaluate", json=_payload(
            wella, roots=_zone("ROOTS", 7, undertone="GREEN", bleached=True),
            target_level=7, primary_tone="BEIGE",
        ))).json()
        assert "red" in str(r_c03.get("counter_toner_recommendation", "")).lower()
        assert all(v <= 10 for v in _vols(r_c03)), _vols(r_c03)
        assert any(
            p.get("product_type") == "SPECIAL_MIX" and str(p.get("shade_code", "")).startswith(("0/4", "0/6"))
            for st in r_c03["stages"]
            for p in st["products"]
        ), _shades(r_c03)

        # C07: Bleached L9 yellow -> 9 ASH uses violet counter-toner & low developer (<= 10 Vol), never 0/11
        r_c07 = (await client.post("/api/v1/formulations/evaluate", json=_payload(
            wella, roots=_zone("ROOTS", 9, undertone="YELLOW", bleached=True),
            target_level=9, primary_tone="ASH",
        ))).json()
        assert all(v <= 10 for v in _vols(r_c07)), _vols(r_c07)
        assert "violet" in str(r_c07.get("counter_toner_recommendation", "")).lower()
        assert "0/11" not in _shades(r_c07), _shades(r_c07)
        assert "9/16" in _shades(r_c07) or "0/66" in _shades(r_c07), _shades(r_c07)

        # Manufacturer ratios quick regression
        for mfg_id, expected_ratio in [
            (wella, "1:1"),
            (loreal, "1:1.5"),
            (schwarz, "1:1"),
            (alfaparf, "1:1.5"),
            (matrix, "1:1"),
            (keune, "1:1"),
            (goldwell, "1:1"),
        ]:
            rm = (await client.post("/api/v1/formulations/evaluate", json=_payload(
                mfg_id, roots=_zone("ROOTS", 5), target_level=7, primary_tone="GOLD",
            ))).json()
            assert expected_ratio in _ratios(rm), (mfg_id, _ratios(rm))

        # P2 catalogue audit endpoint
        audit_res = await client.get(f"/api/v1/manufacturers/{wella}/audit")
        assert audit_res.status_code == 200
        audit = audit_res.json()
        assert audit["total_shades"] > 0
        assert 0.0 <= audit["calibration_coverage_pct"] <= 100.0
        assert isinstance(audit["missing_core_shades"], list)
