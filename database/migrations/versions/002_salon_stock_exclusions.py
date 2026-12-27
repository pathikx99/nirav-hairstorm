"""Add salon_stock_exclusions table for shared multi-replica stock tracking.

Revision ID: 002_salon_stock_exclusions
Revises: 001_initial_schema
Create Date: 2026-12-27

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "002_salon_stock_exclusions"
down_revision: str | None = "001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "salon_stock_exclusions",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("salon_id", sa.String(length=64), server_default="default", nullable=False),
        sa.Column("manufacturer_id", sa.String(length=64), nullable=False),
        sa.Column("shade_code", sa.String(length=32), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "salon_id",
            "manufacturer_id",
            "shade_code",
            name="uq_salon_stock_exclusion",
        ),
    )
    op.create_index(
        "ix_salon_stock_exclusions_salon_id",
        "salon_stock_exclusions",
        ["salon_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_salon_stock_exclusions_salon_id", table_name="salon_stock_exclusions")
    op.drop_table("salon_stock_exclusions")
