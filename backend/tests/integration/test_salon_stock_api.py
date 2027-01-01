"""Integration tests for /api/v1/salon-stock endpoints."""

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
