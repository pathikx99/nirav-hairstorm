"""Shared salon out-of-stock shade exclusions API (dual-mode: file or DB)."""

from __future__ import annotations

import hmac
import json
import os
import re
import tempfile
import threading
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.config import get_settings
from backend.app.database.session import get_db
from backend.app.models.inventory import SalonStockExclusion

router = APIRouter(prefix="/inventory", tags=["inventory"])

_SALON_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_MAX_BRANDS = 64
_MAX_CODES_PER_BRAND = 64
_MAX_CODE_LEN = 32
_STORE_LOCK = threading.Lock()
_DEFAULT_STORE_PATH = (
    Path(__file__).resolve().parents[4] / "data" / "runtime" / "stock_exclusions.json"
)


def _get_store_path() -> Path:
    custom = os.environ.get("NH_STOCK_EXCLUSIONS_PATH", "").strip()
    return Path(custom) if custom else _DEFAULT_STORE_PATH


def _validate_salon_id(salon_id: str) -> str:
    clean = (salon_id or "default").strip()
    if not _SALON_ID_RE.match(clean):
        raise HTTPException(
            status_code=422,
            detail="Invalid salon_id (allowed: letters, digits, '-' and '_', max 64 chars).",
        )
    return clean


def _verify_inventory_api_key(x_inventory_key: str | None) -> None:
    expected = (get_settings().INVENTORY_API_KEY or "").strip()
    if not expected:
        return
    provided = (x_inventory_key or "").strip()
    if not provided or not hmac.compare_digest(provided, expected):
        raise HTTPException(
            status_code=401,
            detail="Missing or invalid X-Inventory-Key header.",
        )


def _sanitize_exclusions(raw: dict[str, list[str]]) -> dict[str, list[str]]:
    if len(raw) > _MAX_BRANDS:
        raise HTTPException(status_code=422, detail=f"Too many manufacturers (max {_MAX_BRANDS}).")
    cleaned: dict[str, list[str]] = {}
    for mfg_id, codes in raw.items():
        key = (mfg_id or "").strip()
        if not key or len(key) > 64:
            continue
        if len(codes) > _MAX_CODES_PER_BRAND:
            raise HTTPException(
                status_code=422,
                detail=f"Too many excluded shade codes for {key} (max {_MAX_CODES_PER_BRAND}).",
            )
        dedup: list[str] = []
        seen: set[str] = set()
        for code in codes:
            c = (code or "").strip()
            if not c or len(c) > _MAX_CODE_LEN:
                continue
            cu = c.upper()
            if cu not in seen:
                seen.add(cu)
                dedup.append(c)
        if dedup:
            cleaned[key] = dedup
    return cleaned


def _read_all_unlocked(path: Path) -> dict[str, dict[str, list[str]]]:
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _write_all_unlocked(path: Path, data: dict[str, dict[str, list[str]]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".stock_", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as tmp_file:
            json.dump(data, tmp_file, indent=2, sort_keys=True)
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


class StockExclusionsPayload(BaseModel):
    salon_id: str = Field(default="default", min_length=1, max_length=64)
    exclusions: dict[str, list[str]] = Field(default_factory=dict)


class StockExclusionsResponse(BaseModel):
    salon_id: str
    exclusions: dict[str, list[str]]
    storage_mode: str = "file"


@router.get("/exclusions", response_model=StockExclusionsResponse)
async def get_stock_exclusions(
    salon_id: str = Query(default="default", max_length=64),
    db: Any = Depends(get_db),
) -> StockExclusionsResponse:
    """Return shared out-of-stock shade exclusions for the given salon."""
    clean_id = _validate_salon_id(salon_id)

    if isinstance(db, AsyncSession):
        stmt = (
            select(SalonStockExclusion)
            .where(SalonStockExclusion.salon_id == clean_id)
            .order_by(SalonStockExclusion.manufacturer_id, SalonStockExclusion.shade_code)
        )
        res = await db.execute(stmt)
        grouped: dict[str, list[str]] = {}
        for row in res.scalars().all():
            grouped.setdefault(row.manufacturer_id, []).append(row.shade_code)
        return StockExclusionsResponse(
            salon_id=clean_id,
            exclusions=grouped,
            storage_mode="database",
        )

    path = _get_store_path()
    with _STORE_LOCK:
        all_data = _read_all_unlocked(path)
        salon_map = all_data.get(clean_id, {})
        if not isinstance(salon_map, dict):
            salon_map = {}
    return StockExclusionsResponse(salon_id=clean_id, exclusions=salon_map, storage_mode="file")


@router.put("/exclusions", response_model=StockExclusionsResponse)
async def put_stock_exclusions(
    payload: StockExclusionsPayload,
    db: Any = Depends(get_db),
    x_inventory_key: str | None = Header(default=None, alias="X-Inventory-Key"),
) -> StockExclusionsResponse:
    """Persist shared out-of-stock shade exclusions atomically for the given salon."""
    _verify_inventory_api_key(x_inventory_key)
    clean_id = _validate_salon_id(payload.salon_id)
    cleaned_map = _sanitize_exclusions(payload.exclusions)

    if isinstance(db, AsyncSession):
        await db.execute(
            delete(SalonStockExclusion).where(SalonStockExclusion.salon_id == clean_id)
        )
        for mfg_id, codes in cleaned_map.items():
            for code in codes:
                db.add(
                    SalonStockExclusion(
                        salon_id=clean_id,
                        manufacturer_id=mfg_id,
                        shade_code=code,
                    )
                )
        await db.flush()
        return StockExclusionsResponse(
            salon_id=clean_id,
            exclusions=cleaned_map,
            storage_mode="database",
        )

    path = _get_store_path()
    with _STORE_LOCK:
        all_data = _read_all_unlocked(path)
        all_data[clean_id] = cleaned_map
        _write_all_unlocked(path, all_data)
    return StockExclusionsResponse(salon_id=clean_id, exclusions=cleaned_map, storage_mode="file")
