"""
Product Rules API endpoints.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from backend.app.catalogue.store import JsonCatalogueStore, get_json_store
from backend.app.manufacturers.schemas import ProductRuleRead

router = APIRouter(prefix="/product-rules", tags=["rules"])


@router.get("", response_model=list[ProductRuleRead])
async def list_product_rules(
    product_id: UUID | None = Query(None, description="Filter by product UUID"),
    rule_type: str | None = Query(None, description="Filter by rule type"),
    market: str | None = Query(None, description="Filter by market (e.g. IN)"),
    store: JsonCatalogueStore = Depends(get_json_store),
) -> list[Any]:
    """List executable technical rules."""
    return store.list_product_rules(product_id=product_id, rule_type=rule_type, market=market)
