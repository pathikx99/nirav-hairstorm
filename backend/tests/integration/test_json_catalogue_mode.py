"""Integration tests for zero-SQLite in-memory JSON catalogue mode & 8-brand support."""

from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient

from backend.app.catalogue.store import JsonCatalogueStore
from backend.app.main import create_app


@pytest.mark.asyncio
async def test_json_only_catalogue_loads_all_8_brands_and_evaluates():
    """Verify runtime JSON store loads 8 active brands with zero SQLite dependency."""
    JsonCatalogueStore.reset()
    app = create_app()

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        mfg_res = await client.get("/api/v1/manufacturers?market=IN")
        assert mfg_res.status_code == 200
        mfgs = mfg_res.json()
        slugs = {m["slug"] for m in mfgs}
        expected = {
            "wella-india",
            "loreal-india",
            "schwarzkopf-india",
            "alfaparf-milano-india",
            "proads-professional-india",
            "keune-india",
            "goldwell-india",
            "matrix-india",
        }
        assert expected.issubset(slugs), f"Missing brands: {expected - slugs}"

        # Test direct formulation on Keune, Goldwell, Matrix
        by_slug = {m["slug"]: m["id"] for m in mfgs}
        base_assessment = {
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
                "observed_undertone": "NATURAL",
                "existing_artificial_colour": False,
                "grey_percentage": 0.0,
                "porosity": "NORMAL",
                "condition": "HEALTHY",
                "is_on_scalp": True,
            },
            "mid_lengths": {
                "region": "MID_LENGTHS",
                "observed_level": 5,
                "observed_undertone": "NATURAL",
                "existing_artificial_colour": False,
                "grey_percentage": 0.0,
                "porosity": "NORMAL",
                "condition": "HEALTHY",
                "is_on_scalp": False,
            },
            "ends": {
                "region": "ENDS",
                "observed_level": 5,
                "observed_undertone": "NATURAL",
                "existing_artificial_colour": False,
                "grey_percentage": 0.0,
                "porosity": "NORMAL",
                "condition": "HEALTHY",
                "is_on_scalp": False,
            },
        }
        target = {
            "universal_level": 7,
            "primary_tone": "COPPER",
            "secondary_tone": "GOLD",
            "tone_intensity": "STANDARD",
        }

        for slug, expected_code in [
            ("keune-india", "7.43"),
            ("goldwell-india", "7KG"),
            ("matrix-india", "7CG"),
        ]:
            eval_res = await client.post(
                "/api/v1/formulations/evaluate",
                json={
                    "mode": "PREFERRED_MANUFACTURER",
                    "manufacturer_id": by_slug[slug],
                    "market": "IN",
                    "assessment": base_assessment,
                    "target_colour": target,
                    "technique": "ALL_OVER",
                },
            )
            assert eval_res.status_code == 200
            data = eval_res.json()
            assert data["status"] == "ELIGIBLE_FOR_REVIEW"
            assert data["stages"][0]["mixing_ratio_text"] == "1:1"
            codes = [p["shade_code"] for p in data["stages"][0]["products"]]
            assert expected_code in codes, f"Expected {expected_code} for {slug}, got {codes}"

        # Cross-brand compare across all 8 brands
        cmp_res = await client.post(
            "/api/v1/shade-mapping/compare",
            json={
                "market": "IN",
                "target": {
                    "level": 7,
                    "primary_tone": "COPPER",
                    "secondary_tone": "GOLD",
                    "tone_intensity": "STANDARD",
                    "colour_family": "FASHION",
                },
                "product_categories": ["PERMANENT_COLOUR"],
                "require_verified_mapping": True,
                "max_level_difference": 1,
                "limit": 10,
            },
        )
        assert cmp_res.status_code == 200
        cmp_data = cmp_res.json()
        found_brands = {c["manufacturer"] for c in cmp_data["results"]}
        assert len(found_brands) == 8, f"Expected all 8 brands in Top 10, got: {found_brands}"
