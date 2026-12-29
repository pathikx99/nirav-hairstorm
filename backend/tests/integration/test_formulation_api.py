"""
Integration tests for Milestone 4: Formulation Engine API.

Verifies end-to-end:
- Feasibility classification (Lifting, Multi-Stage, Darkening)
- Deterministic developer strength calculation based on lift delta
- Grey coverage formulation adjustment (adding Pure Naturals)
- Critical safety contraindication blocking (documented allergy blocks execution)
- Pre-coloured hair multi-stage process (lightening + toning)
- Preferred-manufacturer and Cross-brand comparison modes
- Conformance to Technical Specification §5.12 and §5.13 contracts
"""

import pytest
from httpx import AsyncClient

from backend.app.catalogue.store import JsonCatalogueStore


@pytest.mark.asyncio
async def test_formulation_api_virgin_hair_lifting(
    client: AsyncClient,
    catalogue_store: JsonCatalogueStore,
):
    wella = catalogue_store.manufacturers_by_slug["wella-india"]

    # 2. Evaluate request: Virgin level 5 wanting level 7 Copper Gold (7/43) -> 2 levels lift
    payload = {
        "mode": "PREFERRED_MANUFACTURER",
        "manufacturer_id": str(wella.id),
        "market": "IN",
        "assessment": {
            "market": "IN",
            "history": {
                "has_allergy_history": False,
                "patch_test_completed_48h": True,
                "scalp_condition": "normal",
                "previous_chemical_services": [],
            },
            "roots": {
                "region": "ROOTS",
                "observed_level": 5,
                "existing_artificial_colour": False,
                "grey_percentage": 0.0,
                "porosity": "NORMAL",
                "condition": "HEALTHY",
                "is_on_scalp": True,
            },
            "mid_lengths": {
                "region": "MID_LENGTHS",
                "observed_level": 5,
                "existing_artificial_colour": False,
                "grey_percentage": 0.0,
                "porosity": "NORMAL",
                "condition": "HEALTHY",
                "is_on_scalp": False,
            },
            "ends": {
                "region": "ENDS",
                "observed_level": 5,
                "existing_artificial_colour": False,
                "grey_percentage": 0.0,
                "porosity": "NORMAL",
                "condition": "HEALTHY",
                "is_on_scalp": False,
            },
        },
        "target_colour": {
            "universal_level": 7,
            "primary_tone": "RED",
            "secondary_tone": "GOLD",
            "tone_intensity": "STANDARD",
        },
    }

    res = await client.post("/api/v1/formulations/evaluate", json=payload)
    assert res.status_code == 200
    data = res.json()

    assert data["engine_version"] == "1.0"
    assert data["status"] in ("ELIGIBLE_FOR_REVIEW", "REQUIRES_PROFESSIONAL_REVIEW")
    assert data["service_classification"] == "LIFTING"
    assert data["chemical_equivalence"] == "NOT_ESTABLISHED"
    assert len(data["stages"]) == 1

    stage1 = data["stages"][0]
    assert stage1["mixing_ratio_text"] == "1:1"
    # 2 levels lift on Wella requires 9% (30 Vol) developer
    assert float(stage1["developer"]["concentration_percent"]) == 9.0
    assert stage1["developer"]["volume_in_vol"] == 30

    # Verify target shade
    prod_codes = [p["shade_code"] for p in stage1["products"]]
    assert "7/43" in prod_codes


@pytest.mark.asyncio
async def test_formulation_api_grey_coverage(
    client: AsyncClient,
    catalogue_store: JsonCatalogueStore,
):
    wella = catalogue_store.manufacturers_by_slug["wella-india"]

    # Roots have 50% white hair -> requires Pure Naturals addition
    payload = {
        "mode": "PREFERRED_MANUFACTURER",
        "manufacturer_id": str(wella.id),
        "market": "IN",
        "assessment": {
            "market": "IN",
            "history": {
                "has_allergy_history": False,
                "patch_test_completed_48h": True,
            },
            "roots": {
                "region": "ROOTS",
                "observed_level": 6,
                "existing_artificial_colour": False,
                "grey_percentage": 50.0,  # 50% white hair
                "porosity": "NORMAL",
                "condition": "HEALTHY",
                "is_on_scalp": True,
            },
            "mid_lengths": {
                "region": "MID_LENGTHS",
                "observed_level": 6,
                "existing_artificial_colour": False,
                "grey_percentage": 0.0,
                "porosity": "NORMAL",
                "condition": "HEALTHY",
                "is_on_scalp": False,
            },
            "ends": {
                "region": "ENDS",
                "observed_level": 6,
                "existing_artificial_colour": False,
                "grey_percentage": 0.0,
                "porosity": "NORMAL",
                "condition": "HEALTHY",
                "is_on_scalp": False,
            },
        },
        "target_colour": {
            "universal_level": 7,
            "primary_tone": "RED",
            "secondary_tone": "GOLD",
            "tone_intensity": "STANDARD",
        },
    }

    res = await client.post("/api/v1/formulations/evaluate", json=payload)
    assert res.status_code == 200
    data = res.json()

    stage1 = data["stages"][0]
    prod_codes = {p["shade_code"] for p in stage1["products"]}
    # Must include Pure Naturals (7/0) for 50% grey coverage and hit high match %
    assert "7/0" in prod_codes
    assert data["predicted_result"]["match_percentage"] is not None
    assert data["predicted_result"]["predicted_delta_e00"] <= 2.5

    # Explicit SINGLE_TUBE strategy returns exact standalone 7/43 alongside 7/0
    single_payload = {**payload, "mix_strategy": "SINGLE_TUBE"}
    res_single = await client.post("/api/v1/formulations/evaluate", json=single_payload)
    assert res_single.status_code == 200
    single_data = res_single.json()
    single_codes = {p["shade_code"] for p in single_data["stages"][0]["products"]}
    assert "7/0" in single_codes
    assert "7/43" in single_codes
    assert data["predicted_result"]["predicted_delta_e00"] <= single_data["predicted_result"]["predicted_delta_e00"]


@pytest.mark.asyncio
async def test_formulation_api_blocked_safety_case(
    client: AsyncClient,
    catalogue_store: JsonCatalogueStore,
):
    wella = catalogue_store.manufacturers_by_slug["wella-india"]

    # Client with allergy history -> MUST BLOCK executable formula
    payload = {
        "mode": "PREFERRED_MANUFACTURER",
        "manufacturer_id": str(wella.id),
        "market": "IN",
        "assessment": {
            "market": "IN",
            "history": {
                "has_allergy_history": True,  # ALLERGY
                "allergy_details": "Prior severe swelling with PPD dye",
            },
            "roots": {"region": "ROOTS", "observed_level": 5},
            "mid_lengths": {"region": "MID_LENGTHS", "observed_level": 5},
            "ends": {"region": "ENDS", "observed_level": 5},
        },
        "target_colour": {
            "universal_level": 7,
            "primary_tone": "ASH",
        },
    }

    res = await client.post("/api/v1/formulations/evaluate", json=payload)
    assert res.status_code == 200
    data = res.json()

    assert data["status"] == "BLOCKED"
    assert len(data["stages"]) == 0  # No executable stages permitted!
    assert any(
        c["check_code"] == "SAFETY_ALLERGY_KNOWN_HISTORY" and c["status"] == "BLOCKED"
        for c in data["safety_checks"]
    )


@pytest.mark.asyncio
async def test_formulation_api_precoloured_hair_multi_stage(
    client: AsyncClient,
    catalogue_store: JsonCatalogueStore,
):
    wella = catalogue_store.manufacturers_by_slug["wella-india"]

    # Existing artificial colour on hair wanting 2 levels of lift
    # "Color does not lift color" -> Multi-stage process required
    payload = {
        "mode": "PREFERRED_MANUFACTURER",
        "manufacturer_id": str(wella.id),
        "market": "IN",
        "assessment": {
            "market": "IN",
            "history": {"patch_test_completed_48h": True},
            "roots": {"region": "ROOTS", "observed_level": 5, "existing_artificial_colour": True},
            "mid_lengths": {
                "region": "MID_LENGTHS",
                "observed_level": 5,
                "existing_artificial_colour": True,
            },
            "ends": {"region": "ENDS", "observed_level": 5, "existing_artificial_colour": True},
        },
        "target_colour": {
            "universal_level": 7,
            "primary_tone": "COPPER",
            "secondary_tone": "GOLD",
        },
    }

    res = await client.post("/api/v1/formulations/evaluate", json=payload)
    assert res.status_code == 200
    data = res.json()

    assert data["service_classification"] == "MULTI_STAGE_PROCESS"
    assert len(data["stages"]) == 2
    assert data["stages"][0]["service_type"] == "LIGHTENING"
    assert data["stages"][1]["service_type"] == "TONING"


@pytest.mark.asyncio
async def test_formulation_api_cross_brand_comparison(
    client: AsyncClient,
):

    payload = {
        "mode": "CROSS_BRAND_COMPARISON",
        "market": "IN",
        "assessment": {
            "market": "IN",
            "history": {"patch_test_completed_48h": True},
            "roots": {"region": "ROOTS", "observed_level": 5},
            "mid_lengths": {"region": "MID_LENGTHS", "observed_level": 5},
            "ends": {"region": "ENDS", "observed_level": 5},
        },
        "target_colour": {
            "universal_level": 7,
            "primary_tone": "ASH",
        },
    }

    res = await client.post("/api/v1/formulations/evaluate", json=payload)
    assert res.status_code == 200
    data = res.json()

    assert data["status"] in ("ELIGIBLE_FOR_REVIEW", "REQUIRES_PROFESSIONAL_REVIEW")
    assert any("Cross-brand evaluation performed across" in w for w in data["warnings"])


@pytest.mark.asyncio
async def test_formulation_api_security_and_safety_hardening(
    client: AsyncClient,
    catalogue_store: JsonCatalogueStore,
):
    wella = catalogue_store.manufacturers_by_slug["wella-india"]

    # 1. Unauthenticated POST /manufacturers must not be allowed
    res_create = await client.post(
        "/api/v1/manufacturers",
        json={"name": "Rogue", "slug": "rogue", "supported_markets": {"IN": True}},
    )
    assert res_create.status_code == 405

    # 2. Unknown manufacturer_id returns 404 (no silent fallback)
    res_404 = await client.post(
        "/api/v1/formulations/evaluate",
        json={
            "mode": "PREFERRED_MANUFACTURER",
            "manufacturer_id": "00000000-0000-0000-0000-000000000999",
            "market": "IN",
            "assessment": {
                "market": "IN",
                "roots": {"region": "ROOTS", "observed_level": 5},
                "mid_lengths": {"region": "MID_LENGTHS", "observed_level": 5},
                "ends": {"region": "ENDS", "observed_level": 5},
            },
            "target_colour": {"universal_level": 7, "primary_tone": "ASH"},
        },
    )
    assert res_404.status_code == 404

    # 3. Arbitrary technique and oversized notes rejected with 422
    res_422 = await client.post(
        "/api/v1/formulations/evaluate",
        json={
            "mode": "PREFERRED_MANUFACTURER",
            "manufacturer_id": str(wella.id),
            "market": "IN",
            "technique": "<script>alert(1)</script>",
            "assessment": {
                "market": "IN",
                "roots": {"region": "ROOTS", "observed_level": 5},
                "mid_lengths": {"region": "MID_LENGTHS", "observed_level": 5},
                "ends": {"region": "ENDS", "observed_level": 5},
            },
            "target_colour": {"universal_level": 7, "primary_tone": "ASH", "notes": "A" * 2500},
        },
    )
    assert res_422.status_code == 422

    # 4. Unrecognized scalp_condition fails closed (BLOCKED)
    res_scalp = await client.post(
        "/api/v1/formulations/evaluate",
        json={
            "mode": "PREFERRED_MANUFACTURER",
            "manufacturer_id": str(wella.id),
            "market": "IN",
            "assessment": {
                "market": "IN",
                "history": {"patch_test_completed_48h": True, "scalp_condition": "open_wound_typo"},
                "roots": {"region": "ROOTS", "observed_level": 5},
                "mid_lengths": {"region": "MID_LENGTHS", "observed_level": 5},
                "ends": {"region": "ENDS", "observed_level": 5},
            },
            "target_colour": {"universal_level": 7, "primary_tone": "ASH"},
        },
    )
    assert res_scalp.status_code == 200
    assert res_scalp.json()["status"] == "BLOCKED"
    assert res_scalp.json()["stages"] == []

    # 5. GLOSS_TONING on +3 lift emits deposit-only warning
    res_gloss = await client.post(
        "/api/v1/formulations/evaluate",
        json={
            "mode": "PREFERRED_MANUFACTURER",
            "manufacturer_id": str(wella.id),
            "market": "IN",
            "technique": "GLOSS_TONING",
            "assessment": {
                "market": "IN",
                "history": {"patch_test_completed_48h": True},
                "roots": {"region": "ROOTS", "observed_level": 4},
                "mid_lengths": {"region": "MID_LENGTHS", "observed_level": 4},
                "ends": {"region": "ENDS", "observed_level": 4},
            },
            "target_colour": {"universal_level": 7, "primary_tone": "GOLD"},
        },
    )
    assert res_gloss.status_code == 200
    assert any("cannot lift level 4" in w.lower() for w in res_gloss.json()["warnings"])
    assert res_gloss.headers.get("x-content-type-options") == "nosniff"
