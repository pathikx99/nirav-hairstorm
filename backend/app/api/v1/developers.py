"""
Developer API endpoints.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from backend.app.catalogue.store import JsonCatalogueStore, get_json_store
from backend.app.manufacturers.schemas import DeveloperRead

router = APIRouter(prefix="/developers", tags=["developers"])


@router.get("", response_model=list[DeveloperRead])
async def list_developers(
    manufacturer_id: UUID | None = Query(None, description="Filter by manufacturer UUID"),
    market: str | None = Query(None, description="Filter by market (e.g. IN)"),
    store: JsonCatalogueStore = Depends(get_json_store),
) -> list[Any]:
    """List developers/oxidants registered in the platform."""
    return store.list_developers(manufacturer_id=manufacturer_id, market=market)
