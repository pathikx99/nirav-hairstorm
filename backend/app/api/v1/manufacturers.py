"""
Manufacturer and Product Line API endpoints.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status

from backend.app.catalogue.store import JsonCatalogueStore, get_json_store
from backend.app.manufacturers.schemas import (
    ManufacturerProductRead,
    ManufacturerRead,
    ProductLineRead,
)

router = APIRouter(prefix="/manufacturers", tags=["manufacturers"])


@router.get("", response_model=list[ManufacturerRead])
async def list_manufacturers(
    market: str | None = Query(None, description="Filter by supported market code (e.g. IN)"),
    store: JsonCatalogueStore = Depends(get_json_store),
) -> list[Any]:
    """List all manufacturers, optionally filtering by market."""
    return store.list_manufacturers(market=market)


@router.get("/{manufacturer_id}", response_model=ManufacturerRead)
async def get_manufacturer(
    manufacturer_id: UUID,
    store: JsonCatalogueStore = Depends(get_json_store),
) -> Any:
    """Retrieve a single manufacturer by UUID."""
    m = store.get_manufacturer(manufacturer_id)
    if not m:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Manufacturer '{manufacturer_id}' not found.",
        )
    return m


@router.get("/{manufacturer_id}/product-lines", response_model=list[ProductLineRead])
async def list_manufacturer_product_lines(
    manufacturer_id: UUID,
    market: str | None = None,
    store: JsonCatalogueStore = Depends(get_json_store),
) -> list[Any]:
    """List product lines for a given manufacturer."""
    return store.list_product_lines(manufacturer_id, market=market)


@router.get("/{manufacturer_id}/products", response_model=list[ManufacturerProductRead])
async def list_manufacturer_products(
    manufacturer_id: UUID,
    store: JsonCatalogueStore = Depends(get_json_store),
) -> list[Any]:
    """List products belonging to product lines under a manufacturer."""
    return store.list_manufacturer_products(manufacturer_id)


@router.get("/{manufacturer_id}/audit")
async def audit_manufacturer_catalogue(
    manufacturer_id: UUID,
    store: JsonCatalogueStore = Depends(get_json_store),
) -> dict[str, Any]:
    """Return catalogue completeness, missing core tones (L1–L10), and real spectrophotometer calibration coverage."""
    from backend.app.universal_colour.kubelka_munk import lookup_physical_swatch_lab

    mfg = store.get_manufacturer(manufacturer_id)
    if not mfg:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Manufacturer '{manufacturer_id}' not found.",
        )

    lines = store.list_product_lines(manufacturer_id)
    products = store.list_manufacturer_products(manufacturer_id)
    developers = store.list_developers(manufacturer_id=manufacturer_id)
    product_ids = {p.id for p in products}
    prod_line_by_pid = {
        p.id: (p.product_line.name if p.product_line is not None else None)
        for p in products
    }
    shades = [s for s in store.shades.values() if s.product_id in product_ids]

    calibrated_count = 0
    present_core: set[tuple[int, str]] = set()
    for s in shades:
        if lookup_physical_swatch_lab(
            mfg.name,
            s.shade_code,
            product_line=prod_line_by_pid.get(s.product_id),
        ) is not None:
            calibrated_count += 1
        if s.shade_mappings:
            m = s.shade_mappings[0]
            if m.colour_family not in ("CORRECTOR", "SPECIAL_MIX", "LIGHTENER"):
                present_core.add((int(m.uhcr_level), str(m.primary_tone).upper()))

    core_tones = ("NATURAL", "ASH", "GOLD", "COPPER", "RED")
    missing_core_shades = [
        {"level": lvl, "primary_tone": tone}
        for lvl in range(1, 11)
        for tone in core_tones
        if (lvl, tone) not in present_core
    ]
    total_shades = len(shades)
    calibration_pct = round((calibrated_count / total_shades) * 100.0, 1) if total_shades else 0.0

    return {
        "manufacturer_id": str(mfg.id),
        "manufacturer_name": mfg.name,
        "product_lines_count": len(lines),
        "products_count": len(products),
        "developers_count": len(developers),
        "total_shades": total_shades,
        "calibrated_shades": calibrated_count,
        "calibration_coverage_pct": calibration_pct,
        "missing_core_count": len(missing_core_shades),
        "missing_core_shades": missing_core_shades,
    }
