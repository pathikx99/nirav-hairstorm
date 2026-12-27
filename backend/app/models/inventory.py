"""SQLAlchemy ORM model for shared multi-replica salon out-of-stock shade exclusions."""

from __future__ import annotations

from sqlalchemy import Index, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.database.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class SalonStockExclusion(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Out-of-stock shade code persisted per salon and manufacturer."""

    __tablename__ = "salon_stock_exclusions"
    __table_args__ = (
        UniqueConstraint(
            "salon_id",
            "manufacturer_id",
            "shade_code",
            name="uq_salon_stock_exclusion",
        ),
        Index("ix_salon_stock_exclusions_salon_id", "salon_id"),
    )

    salon_id: Mapped[str] = mapped_column(String(64), nullable=False, default="default")
    manufacturer_id: Mapped[str] = mapped_column(String(64), nullable=False)
    shade_code: Mapped[str] = mapped_column(String(32), nullable=False)
