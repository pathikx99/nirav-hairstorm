"""
Shared Salon Stock Persistence API.

Persists excluded manufacturer IDs and per-brand out-of-stock shade codes to a
JSON file under ``data/runtime/salon_stock.json`` (overrideable via
``SALON_STOCK_PATH``) so multiple salon chairs/browsers share one live inventory.
"""

from __future__ import annotations

import datetime as dt
import json
import os
import threading
from pathlib import Path
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from backend.app.catalogue.store import JsonCatalogueStore, get_json_store

ROOT = Path(__file__).resolve().parents[4]
_LOCK = threading.Lock()
_MAX_SHADES_PER_BRAND = 500
_MAX_CODE_LEN = 40

router = APIRouter(prefix="/salon-stock", tags=["Salon Stock"])


def _stock_path() -> Path:
    override = os.getenv("SALON_STOCK_PATH")
    if override:
        return Path(override)
    return ROOT / "data" / "runtime" / "salon_stock.json"


class SalonStockPayload(BaseModel):
    excluded_manufacturer_ids: list[UUID] = Field(default_factory=list, max_length=100)
    excluded_shade_codes_by_brand: dict[UUID, list[str]] = Field(default_factory=dict)


class SalonStockResponse(BaseModel):
    excluded_manufacturer_ids: list[str]
    excluded_shade_codes_by_brand: dict[str, list[str]]
    updated_at: str | None = None


def _read_stock_file(path: Path) -> SalonStockResponse:
    if not path.exists():
        return SalonStockResponse(
            excluded_manufacturer_ids=[],
            excluded_shade_codes_by_brand={},
            updated_at=None,
        )
    try:
        raw: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return SalonStockResponse(
            excluded_manufacturer_ids=[],
            excluded_shade_codes_by_brand={},
            updated_at=None,
        )
    excl_mfgs = raw.get("excluded_manufacturer_ids")
    excl_shades = raw.get("excluded_shade_codes_by_brand")
    clean_mfgs = [str(x) for x in excl_mfgs] if isinstance(excl_mfgs, list) else []
    clean_shades: dict[str, list[str]] = {}
    if isinstance(excl_shades, dict):
        for k, v in excl_shades.items():
            if isinstance(v, list):
                items = [str(c).strip() for c in v if isinstance(c, str) and c.strip()]
                if items:
                    clean_shades[str(k)] = list(dict.fromkeys(items))
    return SalonStockResponse(
        excluded_manufacturer_ids=list(dict.fromkeys(clean_mfgs)),
        excluded_shade_codes_by_brand=clean_shades,
        updated_at=str(raw["updated_at"]) if raw.get("updated_at") else None,
    )


def _atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(".tmp")
    tmp_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    tmp_path.replace(path)


@router.get("", response_model=SalonStockResponse)
async def get_salon_stock(
    store: JsonCatalogueStore = Depends(get_json_store),
) -> SalonStockResponse:
    """Return the shared salon stock exclusions (filtered to active known manufacturers)."""
    with _LOCK:
        state = _read_stock_file(_stock_path())
    valid_ids = {str(m_id) for m_id in store.manufacturers}
    return SalonStockResponse(
        excluded_manufacturer_ids=[m for m in state.excluded_manufacturer_ids if m in valid_ids],
        excluded_shade_codes_by_brand={
            k: v for k, v in state.excluded_shade_codes_by_brand.items() if k in valid_ids
        },
        updated_at=state.updated_at,
    )


@router.put("", response_model=SalonStockResponse)
async def update_salon_stock(
    payload: SalonStockPayload,
    store: JsonCatalogueStore = Depends(get_json_store),
) -> SalonStockResponse:
    """Validate and atomically persist shared salon stock exclusions."""
    known = set(store.manufacturers.keys())
    unknown_mfgs = [str(m_id) for m_id in payload.excluded_manufacturer_ids if m_id not in known]
    unknown_keys = [str(m_id) for m_id in payload.excluded_shade_codes_by_brand if m_id not in known]
    if unknown_mfgs or unknown_keys:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Unknown manufacturer_id(s): {sorted(set(unknown_mfgs + unknown_keys))}",
        )

    clean_mfgs = list(dict.fromkeys(str(m_id) for m_id in payload.excluded_manufacturer_ids))
    clean_shades: dict[str, list[str]] = {}
    for m_id, codes in payload.excluded_shade_codes_by_brand.items():
        if len(codes) > _MAX_SHADES_PER_BRAND:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"Too many excluded shades for manufacturer '{m_id}' (max {_MAX_SHADES_PER_BRAND}).",
            )
        deduped: list[str] = []
        for raw_code in codes:
            code = raw_code.strip()
            if not code:
                continue
            if len(code) > _MAX_CODE_LEN:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=f"Shade code exceeds {_MAX_CODE_LEN} characters.",
                )
            if code not in deduped:
                deduped.append(code)
        if deduped:
            clean_shades[str(m_id)] = deduped

    updated_at = dt.datetime.now(dt.UTC).isoformat()
    doc = {
        "excluded_manufacturer_ids": clean_mfgs,
        "excluded_shade_codes_by_brand": clean_shades,
        "updated_at": updated_at,
    }
    with _LOCK:
        _atomic_write_json(_stock_path(), doc)

    return SalonStockResponse(
        excluded_manufacturer_ids=clean_mfgs,
        excluded_shade_codes_by_brand=clean_shades,
        updated_at=updated_at,
    )
