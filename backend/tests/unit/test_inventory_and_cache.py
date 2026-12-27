"""Unit tests for shared salon stock API, bounded cache eviction, and swatch CSV importer."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

from backend.app.formulation.service import FormulationService
from backend.app.main import app


@pytest.mark.asyncio
async def test_inventory_exclusions_roundtrip_and_validation(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    store_file = tmp_path / "stock_exclusions.json"
    monkeypatch.setenv("NH_STOCK_EXCLUSIONS_PATH", str(store_file))

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Initially empty
        res = await client.get("/api/v1/inventory/exclusions", params={"salon_id": "main"})
        assert res.status_code == 200
        assert res.json()["exclusions"] == {}

        # Invalid salon_id rejected
        bad_id = await client.get("/api/v1/inventory/exclusions", params={"salon_id": "../evil"})
        assert bad_id.status_code == 422

        # Too many codes (>64) rejected
        too_many = await client.put(
            "/api/v1/inventory/exclusions",
            json={"salon_id": "main", "exclusions": {"brand-1": [f"{i}.0" for i in range(65)]}},
        )
        assert too_many.status_code == 422

        # Valid PUT trims & deduplicates case-insensitively and persists atomically
        put_res = await client.put(
            "/api/v1/inventory/exclusions",
            json={
                "salon_id": "main",
                "exclusions": {
                    "loreal-uuid": [" 7.1 ", "7.1", "", "7.13"],
                    "empty-brand": ["  "],
                },
            },
        )
        assert put_res.status_code == 200
        assert put_res.json()["exclusions"] == {"loreal-uuid": ["7.1", "7.13"]}

        # Subsequent GET reflects persisted state across requests
        get_res = await client.get("/api/v1/inventory/exclusions", params={"salon_id": "main"})
        assert get_res.status_code == 200
        assert get_res.json()["exclusions"] == {"loreal-uuid": ["7.1", "7.13"]}

        # Separate salon remains isolated
        other_res = await client.get("/api/v1/inventory/exclusions", params={"salon_id": "branch2"})
        assert other_res.status_code == 200
        assert other_res.json()["exclusions"] == {}

        # CORS preflight must allow PUT from frontend origin
        preflight = await client.options(
            "/api/v1/inventory/exclusions",
            headers={
                "Origin": "http://localhost:3000",
                "Access-Control-Request-Method": "PUT",
                "Access-Control-Request-Headers": "content-type",
            },
        )
        assert preflight.status_code == 200
        assert "PUT" in preflight.headers.get("access-control-allow-methods", "")

        assert json.loads(store_file.read_text(encoding="utf-8"))["main"] == {
            "loreal-uuid": ["7.1", "7.13"]
        }


def test_db_catalogue_cache_is_bounded():
    FormulationService.clear_db_cache()
    max_entries = FormulationService._DB_CACHE_MAX_ENTRIES
    for idx in range(max_entries + 15):
        key = ("b1", f"m{idx}", "IN", f"cv{idx}", "t1")
        FormulationService._cache_set(key, 100.0 + idx * 0.1, (None, [], [], [], []))
    assert len(FormulationService._db_catalogue_cache) == max_entries
    # Oldest entry evicted
    assert ("b1", "m0", "IN", "cv0", "t1") not in FormulationService._db_catalogue_cache
    FormulationService.clear_db_cache()


def test_import_physical_swatches_csv_validation(tmp_path: Path):
    script_path = Path(__file__).resolve().parents[3] / "scripts" / "import_physical_swatches.py"
    spec = importlib.util.spec_from_file_location("import_physical_swatches", script_path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    prod_swatches = Path(__file__).resolve().parents[3] / "data" / "validation" / "physical_swatches.json"
    swatch_copy = tmp_path / "swatches.json"
    swatch_copy.write_text(prod_swatches.read_text(encoding="utf-8"), encoding="utf-8")

    # Valid CSV dry-run succeeds
    valid_csv = tmp_path / "valid.csv"
    valid_csv.write_text(
        "manufacturer,product_line,shade_code,shade_name,uhcr_level,primary_tone,secondary_tone,l_star,a_star,b_star\n"
        "Matrix Professional,SoColor,7N,Medium Blonde,7,NATURAL,,51.2,4.1,16.5\n",
        encoding="utf-8",
    )
    assert mod.import_csv(valid_csv, swatch_path=swatch_copy, dry_run=True) == 0

    # Invalid L* (>100) rejected without modifying file
    bad_csv = tmp_path / "bad.csv"
    bad_csv.write_text(
        "manufacturer,product_line,shade_code,shade_name,uhcr_level,primary_tone,secondary_tone,l_star,a_star,b_star\n"
        "Matrix Professional,SoColor,7N,Medium Blonde,7,NATURAL,,140.0,4.1,16.5\n",
        encoding="utf-8",
    )
    assert mod.import_csv(bad_csv, swatch_path=swatch_copy, dry_run=False) == 1
    assert len(json.loads(swatch_copy.read_text(encoding="utf-8"))["swatches"]) == 15


@pytest.mark.asyncio
async def test_inventory_api_key_guard(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    from backend.app.config import get_settings

    monkeypatch.setenv("NH_STOCK_EXCLUSIONS_PATH", str(tmp_path / "stock.json"))
    monkeypatch.setenv("INVENTORY_API_KEY", "secret-salon-key")
    get_settings.cache_clear()
    try:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            missing = await client.put(
                "/api/v1/inventory/exclusions",
                json={"salon_id": "main", "exclusions": {"b1": ["7.1"]}},
            )
            assert missing.status_code == 401

            wrong = await client.put(
                "/api/v1/inventory/exclusions",
                headers={"X-Inventory-Key": "wrong-key"},
                json={"salon_id": "main", "exclusions": {"b1": ["7.1"]}},
            )
            assert wrong.status_code == 401

            ok = await client.put(
                "/api/v1/inventory/exclusions",
                headers={"X-Inventory-Key": "secret-salon-key"},
                json={"salon_id": "main", "exclusions": {"b1": ["7.1"]}},
            )
            assert ok.status_code == 200
            assert ok.json()["exclusions"] == {"b1": ["7.1"]}

            preflight = await client.options(
                "/api/v1/inventory/exclusions",
                headers={
                    "Origin": "http://localhost:3000",
                    "Access-Control-Request-Method": "PUT",
                    "Access-Control-Request-Headers": "content-type,x-inventory-key",
                },
            )
            assert preflight.status_code == 200
            assert "x-inventory-key" in preflight.headers.get("access-control-allow-headers", "").lower()
    finally:
        monkeypatch.delenv("INVENTORY_API_KEY", raising=False)
        get_settings.cache_clear()


@pytest.mark.asyncio
async def test_inventory_database_mode_roundtrip():
    from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

    from backend.app.database.base import Base
    from backend.app.database.session import get_db
    from backend.app.models.inventory import SalonStockExclusion

    test_engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with test_engine.begin() as conn:
        await conn.run_sync(lambda sync_conn: Base.metadata.create_all(sync_conn, tables=[SalonStockExclusion.__table__]))

    session_maker = async_sessionmaker(test_engine, class_=AsyncSession, expire_on_commit=False)

    async def _override_get_db():
        async with session_maker() as session:
            yield session
            await session.commit()

    app.dependency_overrides[get_db] = _override_get_db
    try:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            put_res = await client.put(
                "/api/v1/inventory/exclusions",
                json={"salon_id": "studio-a", "exclusions": {"wella": ["7/1", "7/43"], "loreal": ["7.1"]}},
            )
            assert put_res.status_code == 200
            assert put_res.json()["storage_mode"] == "database"
            assert put_res.json()["exclusions"] == {"wella": ["7/1", "7/43"], "loreal": ["7.1"]}

            get_res = await client.get("/api/v1/inventory/exclusions", params={"salon_id": "studio-a"})
            assert get_res.status_code == 200
            assert get_res.json()["storage_mode"] == "database"
            assert get_res.json()["exclusions"] == {"loreal": ["7.1"], "wella": ["7/1", "7/43"]}

            # Isolated salon stays empty
            other = await client.get("/api/v1/inventory/exclusions", params={"salon_id": "studio-b"})
            assert other.status_code == 200
            assert other.json()["exclusions"] == {}

            # Reset clears salon rows cleanly
            rst = await client.put(
                "/api/v1/inventory/exclusions",
                json={"salon_id": "studio-a", "exclusions": {}},
            )
            assert rst.status_code == 200
            assert rst.json()["exclusions"] == {}
    finally:
        app.dependency_overrides.pop(get_db, None)
        await test_engine.dispose()
