"""
Shade Mapping API endpoints.

Implements Section 4.8 of the Technical Specification:
- POST /api/v1/shade-mapping/resolve
"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.app.catalogue.store import JsonCatalogueStore, ManufacturerShadeRecord
from backend.app.database.session import get_db
from backend.app.models.manufacturers import (
    ManufacturerProduct,
    ManufacturerShade,
    ProductLine,
)
from backend.app.shade_mapping.schemas import (
    CrossBrandCompareRequest,
    CrossBrandCompareResponse,
)
from backend.app.shade_mapping.service import ShadeMappingEngine

router = APIRouter(prefix="/shade-mapping", tags=["shade-mapping"])


class ShadeResolveRequest(BaseModel):
    manufacturer_id: UUID | None = None
    product_id: UUID | None = None
    market: str = Field(..., min_length=2, max_length=16, description="Market code, e.g. 'IN'")
    shade_code: str = Field(
        ...,
        min_length=1,
        max_length=64,
        description="Original manufacturer shade code, e.g. '7/1' or '7.16'",
    )


class ShadeMappingDetails(BaseModel):
    level: int
    primary_tone: str
    secondary_tone: str | None = None
    tone_intensity: str = "UNKNOWN"
    colour_family: str | None = None


class ShadeResolveResponse(BaseModel):
    manufacturer_shade_id: UUID
    original_shade_code: str
    mapping: ShadeMappingDetails
    verification_status: str


@router.post("/resolve", response_model=ShadeResolveResponse)
async def resolve_shade_mapping(
    payload: ShadeResolveRequest,
    db: JsonCatalogueStore | AsyncSession = Depends(get_db),
) -> ShadeResolveResponse:
    """
    Resolve a manufacturer shade to its UHCR universal colour classification.
    Preserves original shade notation and looks up verified mapping.
    """
    shade: ManufacturerShadeRecord | ManufacturerShade | None
    if isinstance(db, JsonCatalogueStore):
        matches = []
        for s in db.shades.values():
            if s.shade_code != payload.shade_code or s.market != payload.market:
                continue
            if payload.product_id is not None and s.product_id != payload.product_id:
                continue
            if payload.manufacturer_id is not None:
                pl = s.product.product_line if s.product else None
                if pl is None or pl.manufacturer_id != payload.manufacturer_id:
                    continue
            matches.append(s)
        shade = matches[0] if matches else None
    else:
        stmt = (
            select(ManufacturerShade)
            .options(selectinload(ManufacturerShade.shade_mappings))
            .where(
                ManufacturerShade.shade_code == payload.shade_code,
                ManufacturerShade.market == payload.market,
            )
        )
        if payload.product_id:
            stmt = stmt.where(ManufacturerShade.product_id == payload.product_id)
        if payload.manufacturer_id:
            stmt = (
                stmt.join(ManufacturerProduct, ManufacturerShade.product_id == ManufacturerProduct.id)
                .join(ProductLine, ManufacturerProduct.product_line_id == ProductLine.id)
                .where(ProductLine.manufacturer_id == payload.manufacturer_id)
            )

        res = await db.execute(stmt)
        shade = res.scalars().first()

    if not shade:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Manufacturer shade '{payload.shade_code}' not found in market '{payload.market}'.",
        )

    if not shade.shade_mappings:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"No UHCR mapping available for shade '{payload.shade_code}'.",
        )

    mapping = shade.shade_mappings[0]

    return ShadeResolveResponse(
        manufacturer_shade_id=shade.id,
        original_shade_code=shade.shade_code,
        mapping=ShadeMappingDetails(
            level=mapping.uhcr_level,
            primary_tone=mapping.primary_tone,
            secondary_tone=mapping.secondary_tone,
            tone_intensity=mapping.tone_intensity,
            colour_family=mapping.colour_family,
        ),
        verification_status=mapping.verification_status,
    )


@router.post("/compare", response_model=CrossBrandCompareResponse)
async def compare_shades_cross_brand(
    payload: CrossBrandCompareRequest,
    db: JsonCatalogueStore | AsyncSession = Depends(get_db),
) -> CrossBrandCompareResponse:
    """
    Search and rank candidate shades across manufacturers matching a target universal colour.
    Section 4.8 specification compliant.
    """
    return await ShadeMappingEngine.compare_shades(session=db, request=payload)
