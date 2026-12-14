"""Live multi-brand validation across all 8 manufacturers in JsonCatalogueStore."""

from __future__ import annotations

from uuid import UUID

from fastapi.testclient import TestClient

from backend.app.catalogue.store import JsonCatalogueStore
from backend.app.main import create_app


def _standard_assessment(
    *,
    roots_level: int = 4,
    grey_pct: float = 0.0,
    allergy: bool = False,
) -> dict:
    return {
        "market": "IN",
        "history": {
            "has_allergy_history": allergy,
            "patch_test_completed_48h": not allergy,
            "scalp_condition": "normal",
            "previous_chemical_services": [],
            "has_metallic_salts_or_henna": False,
            "has_sodium_hydroxide_relaxer": False,
        },
        "roots": {
            "region": "ROOTS",
            "observed_level": roots_level,
            "observed_undertone": "NATURAL",
            "existing_artificial_colour": False,
            "grey_percentage": grey_pct,
            "porosity": "NORMAL",
            "condition": "HEALTHY",
            "is_on_scalp": True,
            "colourist_confirmed": True,
        },
        "mid_lengths": {
            "region": "MID_LENGTHS",
            "observed_level": roots_level,
            "observed_undertone": "NATURAL",
            "existing_artificial_colour": False,
            "grey_percentage": 0.0,
            "porosity": "NORMAL",
            "condition": "HEALTHY",
            "is_on_scalp": False,
            "colourist_confirmed": True,
        },
        "ends": {
            "region": "ENDS",
            "observed_level": roots_level,
            "observed_undertone": "NATURAL",
            "existing_artificial_colour": False,
            "grey_percentage": 0.0,
            "porosity": "NORMAL",
            "condition": "HEALTHY",
            "is_on_scalp": False,
            "colourist_confirmed": True,
        },
    }


def test_shade_resolve_honors_manufacturer_id() -> None:
    """Shared shade codes (e.g., 7.1) must resolve to the requested manufacturer."""
    store = JsonCatalogueStore.get()
    store.ensure_loaded()

    alfaparf_id = str(store.manufacturers_by_slug["alfaparf-milano-india"].id)
    keune_id = str(store.manufacturers_by_slug["keune-india"].id)

    with TestClient(create_app()) as client:
        r_alfa = client.post(
            "/api/v1/shade-mapping/resolve",
            json={"market": "IN", "shade_code": "7.1", "manufacturer_id": alfaparf_id},
        )
        r_keune = client.post(
            "/api/v1/shade-mapping/resolve",
            json={"market": "IN", "shade_code": "7.1", "manufacturer_id": keune_id},
        )

    assert r_alfa.status_code == 200
    assert r_keune.status_code == 200
    alfa_shade = store.get_shade(UUID(r_alfa.json()["manufacturer_shade_id"]))
    keune_shade = store.get_shade(UUID(r_keune.json()["manufacturer_shade_id"]))
    assert alfa_shade is not None and alfa_shade.product is not None
    assert keune_shade is not None and keune_shade.product is not None
    assert str(alfa_shade.product.product_line.manufacturer_id) == alfaparf_id
    assert str(keune_shade.product.product_line.manufacturer_id) == keune_id


def test_cross_brand_formulation_returns_ranked_alternatives_for_all_8_brands() -> None:
    """CROSS_BRAND_COMPARISON must evaluate all 8 active brands and return structured alternatives."""
    with TestClient(create_app()) as client:
        resp = client.post(
            "/api/v1/formulations/evaluate",
            json={
                "mode": "CROSS_BRAND_COMPARISON",
                "market": "IN",
                "assessment": _standard_assessment(roots_level=4, grey_pct=50.0),
                "target_colour": {
                    "universal_level": 7,
                    "primary_tone": "GOLD",
                    "secondary_tone": None,
                    "tone_intensity": "STANDARD",
                },
            },
        )

    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] in ("ELIGIBLE_FOR_REVIEW", "REQUIRES_PROFESSIONAL_REVIEW")
    alts = data["cross_brand_alternatives"]
    assert len(alts) == 8
    assert {a["manufacturer_name"] for a in alts} >= {
        "Wella Professionals",
        "L'Oréal Professionnel",
        "Schwarzkopf Professional",
        "Alfaparf Milano Professional",
        "Proads Professional",
        "Keune Haircosmetics",
        "Goldwell Professional",
        "Matrix Professional",
    }
    assert all(a["stages_count"] >= 1 for a in alts)


def test_all_8_brands_individually_formulate_and_block_safety() -> None:
    """Every active brand must succeed on standard lift/grey tasks and block allergy cases."""
    store = JsonCatalogueStore.get()
    store.ensure_loaded()
    assert len(store.manufacturers) == 8

    with TestClient(create_app()) as client:
        for slug, mfg in store.manufacturers_by_slug.items():
            # 1. Virgin 2-level lift
            r_lift = client.post(
                "/api/v1/formulations/evaluate",
                json={
                    "mode": "PREFERRED_MANUFACTURER",
                    "manufacturer_id": str(mfg.id),
                    "market": "IN",
                    "assessment": _standard_assessment(roots_level=5),
                    "target_colour": {
                        "universal_level": 7,
                        "primary_tone": "ASH",
                        "secondary_tone": None,
                        "tone_intensity": "STANDARD",
                    },
                },
            )
            assert r_lift.status_code == 200, f"{slug} lift HTTP {r_lift.status_code}"
            d_lift = r_lift.json()
            assert d_lift["manufacturer_id"] == str(mfg.id)
            assert d_lift["status"] in ("ELIGIBLE_FOR_REVIEW", "REQUIRES_PROFESSIONAL_REVIEW"), slug
            assert len(d_lift["stages"]) >= 1, f"{slug} produced no stages"

            # 2. Allergy safety gate
            r_block = client.post(
                "/api/v1/formulations/evaluate",
                json={
                    "mode": "PREFERRED_MANUFACTURER",
                    "manufacturer_id": str(mfg.id),
                    "market": "IN",
                    "assessment": _standard_assessment(roots_level=5, allergy=True),
                    "target_colour": {
                        "universal_level": 7,
                        "primary_tone": "ASH",
                        "secondary_tone": None,
                        "tone_intensity": "STANDARD",
                    },
                },
            )
            assert r_block.status_code == 200
            d_block = r_block.json()
            assert d_block["status"] == "BLOCKED", f"{slug} failed to block allergy case"
            assert d_block["stages"] == []


def test_cross_brand_shade_compare_ranks_across_all_8_brands() -> None:
    """POST /api/v1/shade-mapping/compare must return monotonic distances across all 8 brands."""
    with TestClient(create_app()) as client:
        resp = client.post(
            "/api/v1/shade-mapping/compare",
            json={
                "market": "IN",
                "target": {
                    "level": 7,
                    "primary_tone": "ASH",
                    "secondary_tone": None,
                    "tone_intensity": "STANDARD",
                },
                "limit": 50,
            },
        )

    assert resp.status_code == 200
    data = resp.json()
    results = data["results"]
    assert data["total"] >= 8
    assert len({r["manufacturer"] for r in results}) == 8
    distances = [r["composite_distance"] for r in results]
    assert distances == sorted(distances)


def test_unseen_safety_and_brand_isolation_edge_cases() -> None:
    """Verify lye-relaxer high lift blocks, unconfirmed colourist warns, and non-Wella brands avoid Blondor codes."""
    store = JsonCatalogueStore.get()
    store.ensure_loaded()
    loreal_id = str(store.manufacturers_by_slug["loreal-india"].id)
    keune_id = str(store.manufacturers_by_slug["keune-india"].id)

    with TestClient(create_app()) as client:
        # 1. Lye relaxer + 4-level high lift must BLOCK even when classified as LIFTING
        r_lye = client.post(
            "/api/v1/formulations/evaluate",
            json={
                "mode": "PREFERRED_MANUFACTURER",
                "manufacturer_id": loreal_id,
                "market": "IN",
                "assessment": {
                    **_standard_assessment(roots_level=4),
                    "history": {
                        "has_allergy_history": False,
                        "patch_test_completed_48h": True,
                        "scalp_condition": "normal",
                        "previous_chemical_services": [],
                        "has_metallic_salts_or_henna": False,
                        "has_sodium_hydroxide_relaxer": True,
                    },
                },
                "target_colour": {
                    "universal_level": 8,
                    "primary_tone": "GOLD",
                    "secondary_tone": None,
                    "tone_intensity": "STANDARD",
                },
            },
        )
        assert r_lye.status_code == 200
        assert r_lye.json()["status"] == "BLOCKED"
        assert any(
            c["check_code"] == "SAFETY_SODIUM_HYDROXIDE_BLEACH" and c["status"] == "BLOCKED"
            for c in r_lye.json()["safety_checks"]
        )

        # 2. Unconfirmed colourist observation must require professional review
        unconfirmed = _standard_assessment(roots_level=5)
        unconfirmed["ends"]["colourist_confirmed"] = False
        r_unconf = client.post(
            "/api/v1/formulations/evaluate",
            json={
                "mode": "PREFERRED_MANUFACTURER",
                "manufacturer_id": loreal_id,
                "market": "IN",
                "assessment": unconfirmed,
                "target_colour": {
                    "universal_level": 6,
                    "primary_tone": "GOLD",
                    "secondary_tone": None,
                    "tone_intensity": "STANDARD",
                },
            },
        )
        assert r_unconf.status_code == 200
        assert r_unconf.json()["status"] == "REQUIRES_PROFESSIONAL_REVIEW"
        assert any(
            c["check_code"] == "SAFETY_UNCONFIRMED_COLOURIST_OBSERVATION"
            for c in r_unconf.json()["safety_checks"]
        )

        # 3. Non-Wella multi-stage lightening must not emit Wella's BLONDOR-MBP code
        keune_banded = _standard_assessment(roots_level=6)
        keune_banded["mid_lengths"]["observed_level"] = 4
        keune_banded["mid_lengths"]["existing_artificial_colour"] = True
        r_keune = client.post(
            "/api/v1/formulations/evaluate",
            json={
                "mode": "PREFERRED_MANUFACTURER",
                "manufacturer_id": keune_id,
                "market": "IN",
                "assessment": keune_banded,
                "target_colour": {
                    "universal_level": 7,
                    "primary_tone": "ASH",
                    "secondary_tone": None,
                    "tone_intensity": "STANDARD",
                },
            },
        )
        assert r_keune.status_code == 200
        all_codes = [
            p["shade_code"]
            for st in r_keune.json()["stages"]
            for p in st["products"]
        ]
        assert "BLONDOR-MBP" not in all_codes


