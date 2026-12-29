"""Integration tests for /api/v1/salon-stock and /api/v1/calibration endpoints."""

from __future__ import annotations

from pathlib import Path
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient

from backend.app.catalogue.store import get_json_store
from backend.app.main import create_app


@pytest.mark.asyncio
async def test_salon_stock_roundtrip_and_validation(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    stock_file = tmp_path / "salon_stock.json"
    monkeypatch.setenv("SALON_STOCK_PATH", str(stock_file))

    store = get_json_store()
    store.ensure_loaded()
    wella_id = str(next(m.id for m in store.manufacturers.values() if "Wella" in m.name))

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # Initially empty
        res_init = await client.get("/api/v1/salon-stock")
        assert res_init.status_code == 200
        assert res_init.json()["excluded_manufacturer_ids"] == []
        assert res_init.json()["excluded_shade_codes_by_brand"] == {}

        # Reject unknown manufacturer UUID
        res_bad = await client.put(
            "/api/v1/salon-stock",
            json={"excluded_manufacturer_ids": [str(uuid4())], "excluded_shade_codes_by_brand": {}},
        )
        assert res_bad.status_code == 422

        # Save valid exclusions and verify deduping + persistence
        res_put = await client.put(
            "/api/v1/salon-stock",
            json={
                "excluded_manufacturer_ids": [wella_id, wella_id],
                "excluded_shade_codes_by_brand": {wella_id: ["8/97", " 8/97 ", "9/8"]},
            },
        )
        assert res_put.status_code == 200
        body = res_put.json()
        assert body["excluded_manufacturer_ids"] == [wella_id]
        assert body["excluded_shade_codes_by_brand"][wella_id] == ["8/97", "9/8"]
        assert body["updated_at"] is not None

        res_get = await client.get("/api/v1/salon-stock")
        assert res_get.status_code == 200
        assert res_get.json()["excluded_manufacturer_ids"] == [wella_id]
        assert res_get.json()["excluded_shade_codes_by_brand"][wella_id] == ["8/97", "9/8"]


@pytest.mark.asyncio
async def test_calibration_status_and_strand_test_logging(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    log_file = tmp_path / "strand_test_log.jsonl"
    monkeypatch.setenv("STRAND_TEST_LOG_PATH", str(log_file))

    store = get_json_store()
    store.ensure_loaded()
    wella_id = str(next(m.id for m in store.manufacturers.values() if "Wella" in m.name))

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        res_status = await client.get("/api/v1/calibration/status")
        assert res_status.status_code == 200
        s_body = res_status.json()
        assert s_body["total_swatches"] == 15
        assert s_body["total_logged_tests"] == 0
        assert len(s_body["brands"]) == 8

        # Reject invalid L* > 100
        res_invalid = await client.post(
            "/api/v1/calibration/strand-tests",
            json={
                "manufacturer_id": wella_id,
                "shade_code": "7/0",
                "uhcr_level": 7,
                "primary_tone": "NATURAL",
                "measured_l_star": 110.0,
                "measured_a_star": 3.0,
                "measured_b_star": 18.0,
            },
        )
        assert res_invalid.status_code == 422
        assert not log_file.exists()

        # Log valid strand test to tmp JSONL
        res_post = await client.post(
            "/api/v1/calibration/strand-tests",
            json={
                "manufacturer_id": wella_id,
                "product_line": "Koleston Perfect",
                "shade_code": "7/0",
                "uhcr_level": 7,
                "primary_tone": "NATURAL",
                "start_level": 5,
                "developer_pct": 6.0,
                "grey_percentage": 0.0,
                "measured_l_star": 49.0,
                "measured_a_star": 3.0,
                "measured_b_star": 19.0,
                "notes": "integration test",
            },
        )
        assert res_post.status_code == 201
        entry = res_post.json()
        assert entry["manufacturer"] == "Wella Professionals"
        assert entry["measured_lab"] == [49.0, 3.0, 19.0]
        assert entry["delta_e00"] >= 0.0

        # Confirm status picks up logged count
        res_status2 = await client.get("/api/v1/calibration/status")
        assert res_status2.status_code == 200
        assert res_status2.json()["total_logged_tests"] == 1
        wella_row = next(b for b in res_status2.json()["brands"] if b["manufacturer_id"] == wella_id)
        assert wella_row["logged_test_count"] == 1
