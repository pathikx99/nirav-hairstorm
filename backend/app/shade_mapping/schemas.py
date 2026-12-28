"""
Shade Mapping Engine v1.0 — Pydantic Schemas.

Defines request/response contracts for cross-brand shade candidate search,
theoretical matching, and physical colour comparison.
"""

from __future__ import annotations

from typing import Annotated, Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from backend.app.shade_mapping.enums import (
    ChemicalEquivalenceEnum,
    ConfidenceTierEnum,
    MatchClassificationEnum,
)
from backend.app.universal_colour.enums import (
    ColourFamilyEnum,
    ToneFamilyEnum,
    ToneIntensityEnum,
    UniversalLevel,
)
from backend.app.universal_colour.schemas import CIELABMeasurement


class TargetColourInput(BaseModel):
    """Universal target colour definition."""

    model_config = ConfigDict(frozen=True)

    level: UniversalLevel = Field(..., description="Target ICC depth level 1-10")
    primary_tone: ToneFamilyEnum = Field(..., description="Target primary chromatic tone")
    secondary_tone: ToneFamilyEnum | None = Field(
        None, description="Target secondary tone reflect"
    )
    tone_intensity: ToneIntensityEnum = Field(
        default=ToneIntensityEnum.UNKNOWN,
        description="Target reflect intensity",
    )
    colour_family: ColourFamilyEnum | None = Field(
        default=None,
        description="Target functional colour family",
    )
    measurement: CIELABMeasurement | None = Field(
        default=None,
        description="Optional measured CIELAB colour coordinate of target swatch",
    )

    @model_validator(mode="after")
    def _validate_unknown_tone_invariants(self) -> TargetColourInput:
        if self.primary_tone == ToneFamilyEnum.UNKNOWN and (
            self.tone_intensity != ToneIntensityEnum.UNKNOWN
            or self.secondary_tone is not None
        ):
            raise ValueError(
                "Tone intensity must be UNKNOWN and secondary_tone must be None when primary_tone is UNKNOWN."
            )
        return self


class CrossBrandCompareRequest(BaseModel):
    """Request payload for finding cross-brand candidate shades."""

    market: str = Field(default="IN", min_length=2, max_length=16, description="Market code (e.g. IN)")
    target: TargetColourInput = Field(..., description="Desired universal target colour")
    manufacturer_ids: list[UUID] | None = Field(
        default=None,
        max_length=32,
        description="Optional subset of manufacturer UUIDs to search within",
    )
    product_categories: list[Annotated[str, Field(max_length=64)]] | None = Field(
        default=["PERMANENT_COLOUR"],
        max_length=20,
        description="List of product service categories (e.g. PERMANENT_COLOUR, DEMI_PERMANENT_COLOUR)",
    )
    require_verified_mapping: bool = Field(
        default=True,
        description="Whether to restrict candidates to verified UHCR mappings",
    )
    include_physical_measurements: bool = Field(
        default=True,
        description="Whether to calculate CIEDE2000 distance when measurements exist",
    )
    max_level_difference: int = Field(
        default=1,
        ge=0,
        le=3,
        description="Maximum depth level difference allowed (|L_target - L_cand|)",
    )
    limit: int = Field(default=20, ge=1, le=100, description="Max candidates to return")
    excluded_shade_codes_by_brand: dict[str, list[str]] = Field(
        default_factory=dict,
        description="Optional per-manufacturer out-of-stock shade codes keyed by manufacturer UUID string.",
    )

    @field_validator("excluded_shade_codes_by_brand")
    @classmethod
    def _validate_excluded_by_brand(
        cls, value: dict[str, list[str]]
    ) -> dict[str, list[str]]:
        if len(value) > 64:
            raise ValueError("Too many manufacturers in excluded_shade_codes_by_brand (max 64).")
        cleaned: dict[str, list[str]] = {}
        for brand_id, codes in value.items():
            clean_brand_id = brand_id.strip()
            if not clean_brand_id or len(clean_brand_id) > 64:
                raise ValueError("Manufacturer key in excluded_shade_codes_by_brand must be 1–64 characters.")
            if len(codes) > 500:
                raise ValueError(
                    f"Too many excluded shade codes for manufacturer '{clean_brand_id}' (max 500)."
                )
            dedup: list[str] = []
            seen: set[str] = set()
            for code in codes:
                c = (code or "").strip()
                if not c or len(c) > 32:
                    continue
                cu = c.upper()
                if cu not in seen:
                    seen.add(cu)
                    dedup.append(c)
            if dedup:
                cleaned[clean_brand_id] = dedup
        return cleaned


class CandidateShadeResult(BaseModel):
    """A single candidate shade match across brands."""

    model_config = ConfigDict(from_attributes=True)

    manufacturer: str
    manufacturer_id: UUID
    product_line: str
    product_line_id: UUID
    product_name: str
    product_id: UUID
    shade_id: UUID
    shade_code: str = Field(description="Original manufacturer shade code preserved verbatim")
    shade_name: str | None = None
    universal_mapping: dict[str, Any]
    match_classification: MatchClassificationEnum
    measured_delta_e00: float | None = None
    estimated_delta_e00: float | None = None
    predicted_cielab: dict[str, float] | None = None
    evidence_quality: str
    mapping_status: str
    chemical_equivalence: ChemicalEquivalenceEnum = ChemicalEquivalenceEnum.NOT_ESTABLISHED
    confidence: ConfidenceTierEnum
    composite_distance: float
    level_distance: float
    tone_distance: float
    accuracy_percentage: int = Field(
        default=95,
        ge=0,
        le=100,
        description="Calibrated match accuracy percentage (0-100%)",
    )


class CrossBrandCompareResponse(BaseModel):
    """Response payload for cross-brand candidate search."""

    results: list[CandidateShadeResult]
    total: int
    catalogue_versions: list[dict[str, Any]]
    mapping_engine_version: str = "1.0"
