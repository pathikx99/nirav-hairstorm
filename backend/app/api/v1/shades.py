"""
Shade endpoints for querying manufacturer shades and their UHCR mappings.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status

from backend.app.catalogue.store import JsonCatalogueStore, get_json_store
from backend.app.manufacturers.schemas import (
    ManufacturerShadeRead,
    ShadeMappingRead,
)

router = APIRouter(prefix="/shades", tags=["shades"])


@router.get("", response_model=list[ManufacturerShadeRead])
async def list_shades(
    product_id: UUID | None = Query(None, description="Filter by product UUID"),
    market: str | None = Query(None, description="Filter by market (e.g. IN)"),
    shade_code: str | None = Query(None, description="Exact shade code (e.g. 7/1)"),
    limit: int = Query(100, ge=1, le=500, description="Max number of shades to return"),
    offset: int = Query(0, ge=0, description="Number of shades to skip"),
    store: JsonCatalogueStore = Depends(get_json_store),
) -> list[Any]:
    """List manufacturer shades, preserving exact shade notation."""
    return store.list_shades(
        product_id=product_id,
        market=market,
        shade_code=shade_code,
        limit=limit,
        offset=offset,
    )


@router.get("/{shade_id}", response_model=ManufacturerShadeRead)
async def get_shade(
    shade_id: UUID,
    store: JsonCatalogueStore = Depends(get_json_store),
) -> Any:
    """Retrieve a single manufacturer shade by UUID."""
    shade = store.get_shade(shade_id)
    if not shade:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Shade '{shade_id}' not found.",
        )
    return shade


@router.get("/{shade_id}/mapping", response_model=ShadeMappingRead)
async def get_shade_mapping(
    shade_id: UUID,
    store: JsonCatalogueStore = Depends(get_json_store),
) -> Any:
    """Retrieve the UHCR universal mapping for a specific shade."""
    mapping = store.get_shade_mapping(shade_id)
    if not mapping:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"UHCR mapping for shade '{shade_id}' not found.",
        )
    return mapping
