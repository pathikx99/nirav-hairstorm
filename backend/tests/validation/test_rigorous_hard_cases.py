"""Permanent Regression Suite for Hard Multi-Brand, Multi-Zone, Safety & KM Cases."""

from __future__ import annotations

import json
import sqlite3
from dataclasses import replace
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient

from backend.app.catalogue.store import CatalogueVersionRecord, JsonCatalogueStore
from backend.app.formulation.engine import FormulationEngine
from backend.app.formulation.enums import FormulationResultStatusEnum
from backend.app.formulation.schemas import (
    HairAssessmentInput,
    HairRegionInput,
    TargetColourInput,
)
from backend.app.main import create_app
from backend.app.manufacturers.enums import CatalogueStatusEnum
from backend.app.universal_colour.colour_science import ciede2000
from backend.app.universal_colour.enums import (
    HairRegionEnum,
    ToneFamilyEnum,
    UniversalLevel,
)
from backend.app.universal_colour.kubelka_munk import (
    WAVELENGTHS,
    estimate_shade_cielab,
    predict_mixture_reflectance,
)

ALL_8_SLUGS = (
    "wella-india",
    "loreal-india",
    "schwarzkopf-india",
    "alfaparf-milano-india",
    "proads-professional-india",
    "keune-india",
    "goldwell-india",
    "matrix-india",
)


def _region(
    region: str,
    level: int,
    *,
    artificial: bool = False,
    bleached: bool = False,
    grey: float = 0.0,
    porosity: str = "NORMAL",
    condition: str = "HEALTHY",
    on_scalp: bool | None = None,
    confirmed: bool = True,
) -> dict[str, Any]:
    return {
        "region": region,
        "observed_level": level,
        "observed_undertone": "NATURAL",
        "existing_artificial_colour": artificial,
        "is_bleached": bleached,
        "grey_percentage": grey,
        "porosity": porosity,
        "condition": condition,
        "is_on_scalp": (region == "ROOTS") if on_scalp is None else on_scalp,
        "colourist_confirmed": confirmed,
    }


def _eval_payload(
    mfg_id: str | None,
    *,
    mode: str = "PREFERRED_MANUFACTURER",
    market: str = "IN",
    technique: str | None = "ALL_OVER",
    history: dict[str, Any] | None = None,
    roots: dict[str, Any] | None = None,
    mid: dict[str, Any] | None = None,
    ends: dict[str, Any] | None = None,
    target_level: int = 7,
    primary_tone: str = "ASH",
    secondary_tone: str | None = None,
    confirmation: bool = True,
) -> dict[str, Any]:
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

    payload: dict[str, Any] = {
        "mode": mode,
        "market": market,
        "assessment": {
            "market": market,
            "history": base_history,
            "roots": roots or _region("ROOTS", 5),
            "mid_lengths": mid or _region("MID_LENGTHS", 5),
            "ends": ends or _region("ENDS", 5),
            "colourist_confirmation_status": confirmation,
        },
        "target_colour": {
            "universal_level": target_level,
            "primary_tone": primary_tone,
            "secondary_tone": secondary_tone,
            "tone_intensity": "STANDARD",
        },
    }
    if mfg_id is not None:
        payload["manufacturer_id"] = mfg_id
    if technique is not None:
        payload["technique"] = technique
    return payload


def test_strict_brand_isolation_across_all_eight_manufacturers() -> None:
    """Ensure non-Wella/L'Oreal formulations never leak foreign developers, lighteners, rules, or manuals."""
    store = JsonCatalogueStore.get()
    store.ensure_loaded()
    slug_to_id = {m.slug: str(m.id) for m in store.manufacturers.values()}

    with TestClient(create_app()) as client:
        for slug in ALL_8_SLUGS:
            resp = client.post(
                "/api/v1/formulations/evaluate",
                json=_eval_payload(
                    slug_to_id[slug],
                    roots=_region("ROOTS", 2),
                    mid=_region("MID_LENGTHS", 2),
                    ends=_region("ENDS", 2),
                    target_level=10,
                    primary_tone="PEARL",
                    secondary_tone="VIOLET",
                ),
            )
            assert resp.status_code == 200
            data = resp.json()
            assert len(data["stages"]) >= 2
            for st in data["stages"]:
                dev_name = ((st.get("developer") or {}).get("developer_name") or "").lower()
                refs = " ".join(st.get("source_document_references", [])).lower()
                rules_app = " ".join(st.get("rules_applied", [])).lower()
                if "wella" not in slug:
                    assert "welloxon" not in dev_name
                    assert "blondor" not in refs and "koleston" not in refs
                    assert "wella" not in rules_app
                for pr in st["products"]:
                    assert "/xx" not in (pr.get("shade_code") or "")
                    if "wella" not in slug:
                        pn = (pr.get("product_name") or "").lower()
                        assert "blondor" not in pn and "wella" not in pn

            # Hard water chelation + grey coverage brand isolation
            hw_resp = client.post(
                "/api/v1/formulations/evaluate",
                json=_eval_payload(
                    slug_to_id[slug],
                    history={"has_hard_water": True, "hair_texture": "COARSE_RESISTANT"},
                    roots=_region("ROOTS", 4, grey=70.0),
                    mid=_region("MID_LENGTHS", 4, grey=70.0),
                    ends=_region("ENDS", 4, grey=70.0),
                    target_level=7,
                    primary_tone="COPPER",
                    secondary_tone="GOLD",
                ),
            )
            assert hw_resp.status_code == 200
            hw = hw_resp.json()
            assert hw["status"] == "REQUIRES_PROFESSIONAL_REVIEW"
            assert len(hw["stages"]) >= 2
            for st in hw["stages"]:
                refs = " ".join(st.get("source_document_references", [])).lower()
                rules_app = " ".join(st.get("rules_applied", [])).lower()
                if "wella" not in slug and "loreal" not in slug:
                    assert "majirel" not in refs and "loreal" not in rules_app
                for pr in st["products"]:
                    if "wella" not in slug:
                        assert "wella" not in (pr.get("product_name") or "").lower()


def test_multizone_paradoxes_and_technique_overrides() -> None:
    """Verify simultaneous lift/darken zones, highlift fragile caps, balayage, gloss, and dwell time."""
    store = JsonCatalogueStore.get()
    store.ensure_loaded()
    wella_id = str(store.manufacturers_by_slug["wella-india"].id)
    loreal_id = str(store.manufacturers_by_slug["loreal-india"].id)

    with TestClient(create_app()) as client:
        # MZ-01: Roots +3 lift + Ends -4 repigmentation
        r1 = client.post(
            "/api/v1/formulations/evaluate",
            json=_eval_payload(
                wella_id,
                roots=_region("ROOTS", 2),
                mid=_region("MID_LENGTHS", 6, artificial=True, porosity="HIGH"),
                ends=_region("ENDS", 9, artificial=True, bleached=True, porosity="HIGH"),
                target_level=5,
                primary_tone="NATURAL",
            ),
        ).json()
        roots_vols = [
            (s.get("developer") or {}).get("volume_in_vol") or 0
            for s in r1["stages"]
            if "ROOTS" in s["target_regions"]
        ]
        assert max(roots_vols) >= 20
        assert any(
            p["product_type"] == "FILLER" for s in r1["stages"] for p in s["products"]
        )

        # MZ-02: Roots -4 darkening + Ends +2 artificial lift must include repigmentation filler
        r2 = client.post(
            "/api/v1/formulations/evaluate",
            json=_eval_payload(
                wella_id,
                roots=_region("ROOTS", 8),
                mid=_region("MID_LENGTHS", 4, artificial=True),
                ends=_region("ENDS", 2, artificial=True),
                target_level=4,
                primary_tone="GOLD",
            ),
        ).json()
        assert any(
            p["product_type"] == "FILLER" for s in r2["stages"] for p in s["products"]
        )

        # MZ-04: FINE + HIGH porosity on-scalp 4-level lift must not use 40V (12%)
        r4 = client.post(
            "/api/v1/formulations/evaluate",
            json=_eval_payload(
                wella_id,
                history={"hair_texture": "FINE"},
                roots=_region("ROOTS", 5, porosity="HIGH", on_scalp=True),
                mid=_region("MID_LENGTHS", 5, porosity="HIGH"),
                ends=_region("ENDS", 5, porosity="HIGH"),
                target_level=9,
                primary_tone="BEIGE",
            ),
        ).json()
        for st in r4["stages"]:
            if "ROOTS" in st["target_regions"]:
                assert (st["developer"]["volume_in_vol"] or 0) < 40

        # MZ-05: Missing exact tube in sparse catalogue never emits /xx placeholders
        r5 = client.post(
            "/api/v1/formulations/evaluate",
            json=_eval_payload(
                loreal_id,
                roots=_region("ROOTS", 2),
                mid=_region("MID_LENGTHS", 2),
                ends=_region("ENDS", 2),
                target_level=2,
                primary_tone="YELLOW",
            ),
        ).json()
        for st in r5["stages"]:
            for pr in st["products"]:
                assert "/xx" not in (pr["shade_code"] or "")
                assert pr["product_name"] != "Target Shade"

        # MZ-06: BALAYAGE L2->L9 never puts persulfate lightener on ROOTS
        r6 = client.post(
            "/api/v1/formulations/evaluate",
            json=_eval_payload(
                wella_id,
                technique="BALAYAGE",
                roots=_region("ROOTS", 2),
                mid=_region("MID_LENGTHS", 2),
                ends=_region("ENDS", 2),
                target_level=9,
                primary_tone="BEIGE",
            ),
        ).json()
        light_stages = [s for s in r6["stages"] if s["service_type"] == "LIGHTENING"]
        assert light_stages and "ROOTS" not in light_stages[0]["target_regions"]

        # MZ-07: GLOSS_TONING on L3->L9 warns and stays <= 10V deposit-only
        r7 = client.post(
            "/api/v1/formulations/evaluate",
            json=_eval_payload(
                wella_id,
                technique="GLOSS_TONING",
                roots=_region("ROOTS", 3),
                mid=_region("MID_LENGTHS", 3),
                ends=_region("ENDS", 3),
                target_level=9,
                primary_tone="PEARL",
            ),
        ).json()
        assert any("cannot lift" in w.lower() for w in r7["warnings"])
        assert all((s.get("developer") or {}).get("volume_in_vol", 0) <= 10 for s in r7["stages"])

        # MZ-08: Indian coarse +10 min extended dwell time is preserved past product rules
        r8 = client.post(
            "/api/v1/formulations/evaluate",
            json=_eval_payload(
                wella_id,
                market="IN",
                history={"hair_texture": "COARSE_RESISTANT"},
                roots=_region("ROOTS", 2),
                mid=_region("MID_LENGTHS", 2),
                ends=_region("ENDS", 2),
                target_level=5,
                primary_tone="NATURAL",
            ),
        ).json()
        assert r8["stages"][0]["development_time_minutes"] >= 45

        # MZ-09: Unsupported market "US" is strictly blocked
        r9 = client.post(
            "/api/v1/formulations/evaluate",
            json=_eval_payload(wella_id, market="US"),
        ).json()
        assert r9["status"] == "BLOCKED"
        assert r9["stages"] == []


def test_adversarial_safety_and_principle6_gates() -> None:
    """Verify henna/mehendi aliases, perm/lye/severely-damaged balayage blocks, and UNVERIFIED shade gates."""
    store = JsonCatalogueStore.get()
    store.ensure_loaded()
    wella_m = store.manufacturers_by_slug["wella-india"]
    wella_id = str(wella_m.id)

    blocked_payloads = [
        _eval_payload(
            wella_id,
            history={"previous_chemical_services": ["black henna"]},
            roots=_region("ROOTS", 2),
            mid=_region("MID_LENGTHS", 2),
            ends=_region("ENDS", 2),
            target_level=9,
            primary_tone="ASH",
        ),
        _eval_payload(
            wella_id,
            history={"previous_chemical_services": ["mehendi"]},
            roots=_region("ROOTS", 4),
            mid=_region("MID_LENGTHS", 4),
            ends=_region("ENDS", 4),
            target_level=6,
            primary_tone="GOLD",
        ),
        _eval_payload(
            wella_id,
            technique="BALAYAGE",
            history={"has_metallic_salts_or_henna": True},
            roots=_region("ROOTS", 6),
            mid=_region("MID_LENGTHS", 6),
            ends=_region("ENDS", 6),
            target_level=6,
            primary_tone="GOLD",
        ),
        _eval_payload(
            wella_id,
            history={"previous_chemical_services": ["perm"]},
            roots=_region("ROOTS", 4, artificial=True),
            mid=_region("MID_LENGTHS", 4, artificial=True),
            ends=_region("ENDS", 4, artificial=True),
            target_level=6,
            primary_tone="GOLD",
        ),
        _eval_payload(
            wella_id,
            technique="BALAYAGE",
            history={"has_sodium_hydroxide_relaxer": True},
            roots=_region("ROOTS", 6),
            mid=_region("MID_LENGTHS", 6),
            ends=_region("ENDS", 6),
            target_level=6,
            primary_tone="BEIGE",
        ),
        _eval_payload(
            wella_id,
            history={"has_sodium_hydroxide_relaxer": True},
            roots=_region("ROOTS", 4),
            mid=_region("MID_LENGTHS", 4),
            ends=_region("ENDS", 4),
            target_level=6,
            primary_tone="NATURAL",
        ),
        _eval_payload(
            wella_id,
            technique="BALAYAGE",
            roots=_region("ROOTS", 4),
            mid=_region("MID_LENGTHS", 6),
            ends=_region("ENDS", 6, condition="SEVERELY_DAMAGED"),
            target_level=6,
            primary_tone="BEIGE",
        ),
    ]

    with TestClient(create_app()) as client:
        for pay in blocked_payloads:
            res = client.post("/api/v1/formulations/evaluate", json=pay).json()
            assert res["status"] == "BLOCKED"
            assert res["stages"] == []

        # Permed + gentle 1L virgin lift remains permitted
        ok_perm = client.post(
            "/api/v1/formulations/evaluate",
            json=_eval_payload(
                wella_id,
                history={"previous_chemical_services": ["perm"]},
                roots=_region("ROOTS", 6),
                mid=_region("MID_LENGTHS", 6),
                ends=_region("ENDS", 6),
                target_level=7,
                primary_tone="GOLD",
            ),
        ).json()
        assert ok_perm["status"] == "ELIGIBLE_FOR_REVIEW"

    # Direct Principle 6 gate: UNVERIFIED shade '7/1' excluded
    wella_shades = [
        replace(s, verification_status="UNVERIFIED") if s.shade_code == "7/1" else s
        for s in store.get_manufacturer_shades(wella_m.id, "IN")
    ]
    res_unv = FormulationEngine.evaluate(
        assessment=HairAssessmentInput(
            roots=HairRegionInput(region=HairRegionEnum.ROOTS, observed_level=UniversalLevel(6)),
            mid_lengths=HairRegionInput(region=HairRegionEnum.MID_LENGTHS, observed_level=UniversalLevel(6)),
            ends=HairRegionInput(region=HairRegionEnum.ENDS, observed_level=UniversalLevel(6)),
        ),
        target=TargetColourInput(universal_level=UniversalLevel(7), primary_tone=ToneFamilyEnum.ASH),
        manufacturer=wella_m,
        product_lines=store.list_product_lines(wella_m.id, "IN"),
        shades=wella_shades,
        developers=store.list_developers(wella_m.id, "IN"),
        rules=store.get_manufacturer_rules(wella_m.id, "IN"),
        catalogue_version=store.get_catalogue_version(wella_m.id, "IN"),
    )
    assert all(p.shade_code != "7/1" for st in res_unv.stages for p in st.products)

    # DRAFT catalogue strictly blocked
    draft_cv = CatalogueVersionRecord(
        id=uuid4(),
        manufacturer_id=wella_m.id,
        market="IN",
        version="0.9-draft",
        status=CatalogueStatusEnum.DRAFT.value,
    )
    res_draft = FormulationEngine.evaluate(
        assessment=HairAssessmentInput(
            roots=HairRegionInput(region=HairRegionEnum.ROOTS, observed_level=UniversalLevel(5)),
            mid_lengths=HairRegionInput(region=HairRegionEnum.MID_LENGTHS, observed_level=UniversalLevel(5)),
            ends=HairRegionInput(region=HairRegionEnum.ENDS, observed_level=UniversalLevel(5)),
        ),
        target=TargetColourInput(universal_level=UniversalLevel(7), primary_tone=ToneFamilyEnum.ASH),
        manufacturer=wella_m,
        product_lines=store.list_product_lines(wella_m.id, "IN"),
        shades=store.get_manufacturer_shades(wella_m.id, "IN"),
        developers=store.list_developers(wella_m.id, "IN"),
        rules=store.get_manufacturer_rules(wella_m.id, "IN"),
        catalogue_version=draft_cv,
    )
    assert res_draft.status == FormulationResultStatusEnum.BLOCKED


def test_shade_mapping_security_headers_db_parity_and_km_trials() -> None:
    """Verify UHCR mapping validation, empty manufacturer_ids diversity, security headers, DB parity & 15 KM trials."""
    store = JsonCatalogueStore.get()
    store.ensure_loaded()

    with TestClient(create_app()) as client:
        # SM-01: UNKNOWN tone + STANDARD intensity rejected 422
        r_unk = client.post(
            "/api/v1/shade-mapping/compare",
            json={"market": "IN", "target": {"level": 7, "primary_tone": "UNKNOWN", "tone_intensity": "STANDARD"}},
        )
        assert r_unk.status_code == 422

        # SM-09: Empty manufacturer_ids=[] still balances across all 8 brands
        r_div = client.post(
            "/api/v1/shade-mapping/compare",
            json={"market": "IN", "manufacturer_ids": [], "target": {"level": 7, "primary_tone": "ASH", "tone_intensity": "STANDARD"}, "limit": 8},
        )
        assert r_div.status_code == 200
        assert len({r["manufacturer"] for r in r_div.json()["results"]}) == 8

        for result in r_div.json()["results"]:
            assert {"substitution_recipe", "recommended_developer", "mixing_ratio",
                    "processing_time_minutes"}.isdisjoint(result)
            assert "Custom Intermix" not in result["shade_name"]
            assert result["chemical_equivalence"] == "NOT_ESTABLISHED"

        # Security headers & strict CORS rejection
        r_health = client.get("/health")
        hdrs = {k.lower(): v for k, v in r_health.headers.items()}
        for h in ("x-content-type-options", "x-frame-options", "referrer-policy", "permissions-policy", "content-security-policy"):
            assert h in hdrs
        r_cors = client.options(
            "/api/v1/formulations/evaluate",
            headers={"Origin": "https://evil-attacker.example", "Access-Control-Request-Method": "POST"},
        )
        assert r_cors.headers.get("access-control-allow-origin") not in ("*", "https://evil-attacker.example")

        # KM bounds & 15 empirical tress trials (<= 5.0 ΔE00)
        for lvl in range(1, 11):
            for tn in ("NATURAL", "ASH", "PEARL", "COPPER", "GOLD", "RED", "VIOLET"):
                spec = predict_mixture_reflectance(lvl, {tn: 1.0})
                assert len(spec) == len(WAVELENGTHS) and all(0.0 < v <= 1.0 for v in spec)
        pearl_lab = estimate_shade_cielab(9, "PEARL", "ASH")
        assert abs(pearl_lab[1]) < 3.0

        trials = json.loads(Path("data/validation/formulation_outcomes.json").read_text(encoding="utf-8"))["trials"]
        by_name = {m.name: str(m.id) for m in store.manufacturers.values()}
        cond_map = {"VIRGIN": "HEALTHY", "HEALTHY": "HEALTHY", "MODERATELY_DAMAGED": "MODERATELY_DAMAGED", "SEVERELY_DAMAGED": "SEVERELY_DAMAGED"}
        por_map = {"LOW": "LOW", "NORMAL": "NORMAL", "HIGH": "HIGH", "EXTREME": "HIGH"}

        for t in trials:
            sh = t["starting_hair"]
            tc = t["target_colour"]
            pf = t["predicted_formulation"]
            lvl = sh["natural_level"]
            art = sh.get("artificial_colour_present", False)
            por = por_map.get(sh.get("porosity", "NORMAL"), "NORMAL")
            cond = cond_map.get(sh.get("condition", "HEALTHY"), "HEALTHY")
            resp = client.post(
                "/api/v1/formulations/evaluate",
                json=_eval_payload(
                    by_name[pf["manufacturer"]],
                    history={"has_hard_water": bool(sh.get("has_hard_water", False)), "previous_chemical_services": ["bleach"] if art else [], "hair_texture": sh.get("hair_texture", "MEDIUM")},
                    roots=_region("ROOTS", lvl, artificial=art, bleached=art and lvl >= 8, grey=sh.get("grey_percentage", 0.0), porosity=por, condition=cond),
                    mid=_region("MID_LENGTHS", lvl, artificial=art, bleached=art and lvl >= 8, grey=sh.get("grey_percentage", 0.0), porosity=por, condition=cond),
                    ends=_region("ENDS", lvl, artificial=art, bleached=art and lvl >= 8, grey=sh.get("grey_percentage", 0.0), porosity=por, condition=cond),
                    target_level=tc["universal_level"],
                    primary_tone=tc["primary_tone"],
                    secondary_tone=tc.get("secondary_tone"),
                ),
            )
            assert resp.status_code == 200
            pred_lab = resp.json()["predicted_result"]["lab_measurement"]
            meas = t["empirical_result"]["measured_cielab"]
            de = ciede2000(float(pred_lab["l_star"]), float(pred_lab["a_star"]), float(pred_lab["b_star"]), float(meas["l_star"]), float(meas["a_star"]), float(meas["b_star"]))
            assert de <= 5.0, f"{t['trial_id']} ΔE00={de:.2f}"

    # SQLite parity check when data/hairstorm.db exists
    db_path = Path("data/hairstorm.db")
    if db_path.exists():
        conn = sqlite3.connect(db_path)
        try:
            mfg_cnt = conn.execute("SELECT COUNT(*) FROM manufacturers").fetchone()[0]
            shade_cnt = conn.execute("SELECT COUNT(*) FROM manufacturer_shades").fetchone()[0]
        finally:
            conn.close()
        assert mfg_cnt == len(store.manufacturers) == 8
        assert shade_cnt == len(store.shades)


def test_security_hardening_and_zonal_paradox_regressions() -> None:
    """Verify fixes for NaN 422s, region slot validation, synonym blocks, on-scalp balayage, and zonal lift."""
    store = JsonCatalogueStore.get()
    store.ensure_loaded()
    wella_id = str(store.manufacturers_by_slug["wella-india"].id)
    loreal_id = str(store.manufacturers_by_slug["loreal-india"].id)

    with TestClient(create_app()) as client:
        # 1. NaN JSON float returns 422 cleanly instead of 500
        r_nan = client.post(
            "/api/v1/formulations/evaluate",
            content=(
                '{"mode":"PREFERRED_MANUFACTURER","manufacturer_id":"'
                + wella_id
                + '","market":"IN","assessment":{"roots":{"region":"ROOTS","observed_level":5,"grey_percentage":NaN},'
                '"mid_lengths":{"region":"MID_LENGTHS","observed_level":5},'
                '"ends":{"region":"ENDS","observed_level":5}},'
                '"target_colour":{"universal_level":7,"primary_tone":"ASH"}}'
            ),
            headers={"Content-Type": "application/json"},
        )
        assert r_nan.status_code == 422

        # 2. Swapped region labels & invalid hair_texture & oversized product_categories return 422
        assert (
            client.post(
                "/api/v1/formulations/evaluate",
                json=_eval_payload(wella_id, roots=_region("ENDS", 4)),
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/v1/formulations/evaluate",
                json=_eval_payload(wella_id, history={"hair_texture": "<script>alert(1)</script>"}),
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/v1/shade-mapping/compare",
                json={
                    "market": "IN",
                    "target": {"level": 7, "primary_tone": "ASH"},
                    "product_categories": ["PERMANENT_COLOUR"] * 25,
                },
            ).status_code
            == 422
        )

        # 3. Payload > 1 MiB rejected with 413
        r_big = client.post(
            "/api/v1/formulations/evaluate",
            content=b"{" + b" " * 1_050_000 + b"}",
            headers={"Content-Type": "application/json"},
        )
        assert r_big.status_code == 413

        # 4. Chemical contraindication synonym variants block safely
        for svc in ("permanent wave", "sodium_hydroxide", "thio straightening", "lawsonia herbal dye"):
            r_syn = client.post(
                "/api/v1/formulations/evaluate",
                json=_eval_payload(
                    wella_id,
                    history={"previous_chemical_services": [svc]},
                    roots=_region("ROOTS", 3),
                    mid=_region("MID_LENGTHS", 3),
                    ends=_region("ENDS", 3),
                    target_level=8,
                    primary_tone="ASH",
                ),
            ).json()
            assert r_syn["status"] == "BLOCKED", f"Expected BLOCKED for {svc}"
            assert r_syn["stages"] == []

        # 5. Reverse banding: light roots L8 + virgin dark mid/ends L2 -> L9 triggers LIGHTENING
        r_rev = client.post(
            "/api/v1/formulations/evaluate",
            json=_eval_payload(
                loreal_id,
                roots=_region("ROOTS", 8),
                mid=_region("MID_LENGTHS", 2),
                ends=_region("ENDS", 2),
                target_level=9,
                primary_tone="PEARL",
            ),
        ).json()
        assert any(s["service_type"] == "LIGHTENING" for s in r_rev["stages"])

        # 6. Dark virgin ends L3 -> L6 receive >= 30V developer (not 6V)
        r_ends = client.post(
            "/api/v1/formulations/evaluate",
            json=_eval_payload(
                wella_id,
                roots=_region("ROOTS", 5),
                mid=_region("MID_LENGTHS", 5),
                ends=_region("ENDS", 3),
                target_level=6,
                primary_tone="GOLD",
            ),
        ).json()
        ends_vols = [
            (s.get("developer") or {}).get("volume_in_vol") or 0
            for s in r_ends["stages"]
            if "ENDS" in s["target_regions"]
        ]
        assert max(ends_vols) >= 30

        # 7. On-scalp mid/ends Balayage caps lightener at <= 6% (20V) & evaluates prediction on lengths
        r_bal = client.post(
            "/api/v1/formulations/evaluate",
            json=_eval_payload(
                wella_id,
                technique="BALAYAGE",
                roots=_region("ROOTS", 2, on_scalp=True),
                mid=_region("MID_LENGTHS", 2, on_scalp=True),
                ends=_region("ENDS", 2, on_scalp=True),
                target_level=9,
                primary_tone="GOLD",
            ),
        ).json()
        assert r_bal["status"] != "BLOCKED"
        for st in r_bal["stages"]:
            if st["service_type"] == "LIGHTENING":
                assert float(st["developer"]["concentration_percent"]) <= 6.0
        assert r_bal["predicted_result"]["predicted_delta_e00"] <= 6.5

        # 8. ROOT_TOUCH_UP L3 -> L9 scopes all stages strictly to ROOTS
        r_rtu = client.post(
            "/api/v1/formulations/evaluate",
            json=_eval_payload(
                wella_id,
                technique="ROOT_TOUCH_UP",
                roots=_region("ROOTS", 3),
                mid=_region("MID_LENGTHS", 9, bleached=True),
                ends=_region("ENDS", 9, bleached=True),
                target_level=9,
                primary_tone="PEARL",
            ),
        ).json()
        for st in r_rtu["stages"]:
            assert st["target_regions"] == ["ROOTS"]

        # 9. Rare-tone 5:1 Custom Intermix uses verified CORRECTOR/SPECIAL_MIX booster when standalone missing
        alfaparf_id = str(store.manufacturers_by_slug["alfaparf-milano-india"].id)
        r_blue = client.post(
            "/api/v1/formulations/evaluate",
            json=_eval_payload(
                alfaparf_id,
                roots=_region("ROOTS", 3),
                mid=_region("MID_LENGTHS", 3),
                ends=_region("ENDS", 3),
                target_level=9,
                primary_tone="BLUE",
            ),
        ).json()
        blue_codes = [p["shade_code"] for s in r_blue["stages"] for p in s["products"]]
        assert "7000" in blue_codes
        assert r_blue["predicted_result"]["predicted_delta_e00"] <= 6.5

        # 10. Unicode zero-width, fullwidth, and combining accent safety bypasses must still block
        for obf in ("h\u200benna", "\uff48\uff45\uff4e\uff4e\uff41", "me\u0301hndi"):
            r_uni = client.post(
                "/api/v1/formulations/evaluate",
                json=_eval_payload(
                    wella_id,
                    history={"previous_chemical_services": [obf]},
                    roots=_region("ROOTS", 2),
                    mid=_region("MID_LENGTHS", 2),
                    ends=_region("ENDS", 2),
                    target_level=9,
                    primary_tone="ASH",
                ),
            ).json()
            assert r_uni["status"] == "BLOCKED", f"Unicode bypass for {obf!r}"
            assert r_uni["stages"] == []

        # 11. OpenAPI schema disabled when DEBUG=False
        assert client.get("/openapi.json").status_code == 404

        # 12. Uniform SEVERELY_DAMAGED same-level deposit caps developer at <= 10 Vol (1.9% / 6 Vol)
        r_sev = client.post(
            "/api/v1/formulations/evaluate",
            json=_eval_payload(
                wella_id,
                roots=_region("ROOTS", 7, artificial=True, porosity="NORMAL", condition="SEVERELY_DAMAGED"),
                mid=_region("MID_LENGTHS", 7, artificial=True, porosity="NORMAL", condition="SEVERELY_DAMAGED"),
                ends=_region("ENDS", 7, artificial=True, porosity="NORMAL", condition="SEVERELY_DAMAGED"),
                target_level=7,
                primary_tone="ASH",
            ),
        ).json()
        assert r_sev["status"] == "REQUIRES_PROFESSIONAL_REVIEW"
        assert len(r_sev["stages"]) >= 1
        for st in r_sev["stages"]:
            instructions = st["application_instructions"].lower()
            assert f"{st['development_time_minutes']} minutes" in instructions
            assert "roots only" not in instructions
            assert "for 0 minutes" not in instructions
            dev = st.get("developer")
            if dev is not None:
                assert dev["volume_in_vol"] <= 10
                assert float(dev["concentration_percent"]) <= 3.0

        # 13. ROOT_TOUCH_UP multi-stage repigmentation (<= -4 levels) scopes all stages strictly to ROOTS
        r_rtu_repig = client.post(
            "/api/v1/formulations/evaluate",
            json=_eval_payload(
                wella_id,
                technique="ROOT_TOUCH_UP",
                roots=_region("ROOTS", 9, artificial=True, bleached=True, porosity="HIGH"),
                mid=_region("MID_LENGTHS", 5, artificial=True, porosity="NORMAL"),
                ends=_region("ENDS", 5, artificial=True, porosity="NORMAL"),
                target_level=5,
                primary_tone="NATURAL",
            ),
        ).json()
        assert r_rtu_repig["status"] in ("ELIGIBLE_FOR_REVIEW", "REQUIRES_PROFESSIONAL_REVIEW")
        assert len(r_rtu_repig["stages"]) >= 2
        for region in r_rtu_repig["regions"]:
            if region["region"] != "ROOTS":
                assert not region["stages"]
        for st in r_rtu_repig["stages"]:
            assert "roots only" in st["application_instructions"].lower()
            assert st["target_regions"] == ["ROOTS"]

        # And ROOT_TOUCH_UP must not enter repigmentation because of bleached ends when roots need 0 lift/darken
        r_rtu_ends_ignored = client.post(
            "/api/v1/formulations/evaluate",
            json=_eval_payload(
                wella_id,
                technique="ROOT_TOUCH_UP",
                roots=_region("ROOTS", 5, artificial=False, porosity="NORMAL"),
                mid=_region("MID_LENGTHS", 9, artificial=True, bleached=True, porosity="HIGH"),
                ends=_region("ENDS", 9, artificial=True, bleached=True, porosity="HIGH"),
                target_level=5,
                primary_tone="NATURAL",
            ),
        ).json()
        assert r_rtu_ends_ignored["status"] in ("ELIGIBLE_FOR_REVIEW", "REQUIRES_PROFESSIONAL_REVIEW")
        assert len(r_rtu_ends_ignored["stages"]) == 1


def test_proxy_aware_rate_limiting(monkeypatch: Any) -> None:
    """Verify reverse-proxy IP resolution, spoofing resistance, and sliding-window 429 limits."""
    from backend.app.config import get_settings

    monkeypatch.setenv("RATE_LIMIT_ENABLED", "true")
    monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "2")
    monkeypatch.setenv("TRUSTED_PROXY_IPS", '["127.0.0.1"]')
    get_settings.cache_clear()
    try:
        # 1. Untrusted peer cannot spoof X-Forwarded-For to bypass rate limits
        with TestClient(create_app()) as client:
            assert client.get("/health").status_code == 200
            assert client.get("/api/v1/ping").status_code == 200

            r1 = client.get("/api/v1/manufacturers", headers={"X-Forwarded-For": "203.0.113.10"})
            r2 = client.get("/api/v1/manufacturers", headers={"X-Forwarded-For": "203.0.113.11"})
            r3 = client.get("/api/v1/manufacturers", headers={"X-Forwarded-For": "203.0.113.12"})
            assert r1.status_code == 200
            assert r1.headers.get("X-RateLimit-Limit") == "2"
            assert r1.headers.get("X-RateLimit-Remaining") == "1"
            assert r2.status_code == 200
            assert r3.status_code == 429
            assert "Retry-After" in r3.headers

        # 2. Trusted proxy walks X-Forwarded-For right-to-left skipping trusted proxy hops
        monkeypatch.setenv("TRUSTED_PROXY_IPS", '["testclient", "10.0.0.0/8"]')
        get_settings.cache_clear()
        with TestClient(create_app()) as proxy_client:
            # Spoofed left-most IP is ignored; real client 198.51.100.5 before proxy 10.0.0.2 is tracked
            for _ in range(2):
                ok_resp = proxy_client.get(
                    "/api/v1/manufacturers",
                    headers={"X-Forwarded-For": "198.51.100.99, 198.51.100.5, 10.0.0.2"},
                )
                assert ok_resp.status_code == 200

            blocked_resp = proxy_client.get(
                "/api/v1/manufacturers",
                headers={
                    "Origin": "http://localhost:3000",
                    "X-Forwarded-For": "198.51.100.77, 198.51.100.5, 10.0.0.2",
                },
            )
            assert blocked_resp.status_code == 429
            assert blocked_resp.headers.get("access-control-allow-origin") == "http://localhost:3000"

            # Different real client behind the same trusted proxy still has its own quota
            other_client = proxy_client.get(
                "/api/v1/manufacturers",
                headers={"X-Forwarded-For": "198.51.100.8, 10.0.0.2"},
            )
            assert other_client.status_code == 200
    finally:
        monkeypatch.delenv("RATE_LIMIT_ENABLED", raising=False)
        monkeypatch.delenv("RATE_LIMIT_PER_MINUTE", raising=False)
        monkeypatch.delenv("TRUSTED_PROXY_IPS", raising=False)
        get_settings.cache_clear()


def test_salon_placement_timing_and_numbering() -> None:
    store = JsonCatalogueStore.get()
    store.ensure_loaded()
    wella = str(next(m.id for m in store.manufacturers.values() if m.slug == "wella-india"))
    with TestClient(create_app()) as client:
        def evaluate(**kwargs: Any) -> dict[str, Any]:
            response = client.post("/api/v1/formulations/evaluate", json=_eval_payload(wella, **kwargs))
            assert response.status_code == 200
            return response.json()

        fragile = dict(
            technique="ROOT_TOUCH_UP",
            roots=_region("ROOTS", 6, grey=75),
            mid=_region("MID_LENGTHS", 2, artificial=True, condition="SEVERELY_DAMAGED"),
            ends=_region("ENDS", 2, artificial=True, condition="SEVERELY_DAMAGED"),
            target_level=6,
            primary_tone="NATURAL",
        )
        result = evaluate(**fragile)
        assert result["status"] == "REQUIRES_PROFESSIONAL_REVIEW"
        assert any(c["check_code"] == "SAFETY_EXCLUDED_DAMAGED_REGIONS" for c in result["safety_checks"])
        assert [s["target_regions"] for s in result["stages"]] == [["ROOTS"]]
        assert all(not r["stages"] for r in result["regions"] if r["region"] != "ROOTS")
        for history in ({"has_allergy_history": True}, {"scalp_condition": "broken"}):
            blocked = evaluate(**fragile, history=history)
            assert blocked["status"] == "BLOCKED" and not blocked["stages"]
        fragile["roots"] = _region("ROOTS", 3, condition="SEVERELY_DAMAGED")
        assert evaluate(**fragile)["status"] == "BLOCKED"

        lift = evaluate(
            technique="ROOT_TOUCH_UP", roots=_region("ROOTS", 3),
            mid=_region("MID_LENGTHS", 9, bleached=True),
            ends=_region("ENDS", 9, bleached=True), target_level=9,
        )
        assert len(lift["stages"]) == 2
        for stage in lift["stages"]:
            assert stage["target_regions"] == ["ROOTS"]
            assert "roots only" in stage["application_instructions"].lower()
        band_stages = evaluate(
            roots=_region("ROOTS", 5), mid=_region("MID_LENGTHS", 3, artificial=True),
            ends=_region("ENDS", 8, bleached=True, artificial=True), target_level=7,
        )["stages"]
        # Staggered anti-hot-roots lift: dark artificial mid-lengths first, virgin roots second; bleached ends excluded from lift
        assert band_stages[0]["target_regions"] == ["MID_LENGTHS"]
        assert "mid-lengths first" in band_stages[0]["application_instructions"].lower()
        assert "ends" not in band_stages[0]["application_instructions"].lower()
        assert band_stages[1]["target_regions"] == ["ROOTS"]
        assert "roots only" in band_stages[1]["application_instructions"].lower()
        assert "ends" not in band_stages[1]["application_instructions"].lower()

        for hard_water in (True, False):
            stages = evaluate(
                technique="ROOT_TOUCH_UP", roots=_region("ROOTS", 9, bleached=True, porosity="HIGH"),
                history={"has_hard_water": hard_water}, target_level=5, primary_tone="NATURAL",
            )["stages"]
            assert len(stages) == 2 + int(hard_water)
            filler, deposit = stages[-2:]
            assert f"Stage {deposit['stage_number']} target deposit" in filler["application_instructions"]
            for index, stage in enumerate(stages, 1):
                assert stage["stage_number"] == index
                assert stage["stage_description"].startswith(f"Stage {index}:")

        for severe in (True, False):
            condition = "SEVERELY_DAMAGED" if severe else "HEALTHY"
            stages = evaluate(
                roots=_region("ROOTS", 7, grey=80, artificial=True, condition=condition),
                mid=_region("MID_LENGTHS", 7, artificial=True, condition=condition),
                ends=_region("ENDS", 7, artificial=True, condition="SEVERELY_DAMAGED"),
            )["stages"]
            assert len(stages) == (2 if severe else 3)
            for stage in stages:
                assert f"Process for {stage['development_time_minutes']} minutes" in stage["application_instructions"]
                assert "before applying" not in stage["application_instructions"]
