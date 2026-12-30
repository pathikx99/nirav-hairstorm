"""
Formulation Engine Schemas — Version 1.0.

Defines Pydantic v2 schemas for hair assessment inputs, target colour definition,
safety evaluation diagnostics, formulation stages, and complete formulation results.
Conforms strictly to Technical Specification §5.2, §5.8, §5.9, §5.10, §5.12, §5.13.
"""

from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from backend.app.formulation.enums import (
    ApplicationTechniqueEnum,
    FormulationResultStatusEnum,
    HairConditionEnum,
    MixStrategyEnum,
    PorosityEnum,
    ProcessModeEnum,
    SafetyStatusEnum,
    ServiceClassificationEnum,
)
from backend.app.universal_colour.enums import (
    AssessmentProvenanceEnum,
    HairRegionEnum,
    ToneFamilyEnum,
    ToneIntensityEnum,
    UniversalLevel,
)
from backend.app.universal_colour.schemas import CIELABMeasurement, UHCRRecord

# ---------------------------------------------------------------------------
# Client History & Hair Assessment Inputs
# ---------------------------------------------------------------------------


class ClientHistoryInput(BaseModel):
    """Client chemical and allergy history."""

    model_config = ConfigDict(frozen=True)

    has_allergy_history: bool = Field(
        default=False,
        description="Whether the client has known allergy or adverse reaction history to hair colour.",
    )
    allergy_details: str | None = Field(
        default=None,
        max_length=500,
        description="Specific details of any prior allergic reaction.",
    )
    patch_test_completed_48h: bool = Field(
        default=False,
        description="Whether a 48-hour allergy alert test (patch test) was performed with negative result.",
    )
    scalp_condition: str = Field(
        default="normal",
        max_length=64,
        description="Scalp state: 'normal', 'sensitive', 'irritated', 'broken_skin', 'abrasions'.",
    )
    previous_chemical_services: list[Annotated[str, Field(max_length=64)]] = Field(
        default_factory=list,
        max_length=20,
        description="Chemical service history: 'bleach', 'highlights', 'permanent_colour', 'relaxer', 'perm', 'henna', 'keratin'.",
    )
    has_metallic_salts_or_henna: bool = Field(
        default=False,
        description="Whether hair has been treated with henna, vegetable dye, or metallic salt compounds.",
    )
    has_sodium_hydroxide_relaxer: bool = Field(
        default=False,
        description="Whether hair has been chemically straightened with sodium hydroxide / lye relaxer.",
    )
    hair_texture: Literal[
        "FINE",
        "THIN",
        "MEDIUM",
        "COARSE",
        "RESISTANT",
        "COARSE_RESISTANT",
    ] = Field(
        default="MEDIUM",
        description="Hair fiber diameter/texture: 'FINE', 'MEDIUM', 'COARSE_RESISTANT'.",
    )

    @field_validator("hair_texture", mode="before")
    @classmethod
    def _normalize_hair_texture(cls, v: object) -> object:
        if isinstance(v, str):
            return v.strip().upper()
        return v
    has_hard_water: bool = Field(
        default=False,
        description="Whether client regularly washes hair with hard or high-TDS mineral water (>800 ppm).",
    )
    water_quality_notes: str | None = Field(
        default=None,
        max_length=500,
        description="Optional water quality details (e.g. borewell water, copper pipes, municipal hardness).",
    )
    client_age: int | None = Field(
        default=None,
        ge=0,
        le=120,
        description="Optional client age in years; permanent oxidative hair dyes are prohibited under age 16.",
    )
    eye_area_application: bool = Field(
        default=False,
        description="Set True if the user attempts to apply scalp hair dye to eyebrows or eyelashes (strictly prohibited).",
    )


class HairRegionInput(BaseModel):
    """Assessment of a single anatomical hair zone (roots, mid-lengths, or ends)."""

    model_config = ConfigDict(frozen=True)

    region: HairRegionEnum = Field(
        description="Hair region identifier: ROOTS, MID_LENGTHS, or ENDS.",
    )
    observed_level: UniversalLevel = Field(
        description="Observed hair depth level (1–10).",
    )
    observed_undertone: ToneFamilyEnum | None = Field(
        default=None,
        description="Observed natural or artificial undertone.",
    )
    existing_artificial_colour: bool = Field(
        default=False,
        description="Whether this region contains existing artificial dye or pigment.",
    )
    is_bleached: bool = Field(
        default=False,
        description="Whether this region has been bleached or pre-lightened, exposing the raw warm undertone.",
    )
    grey_percentage: Decimal = Field(
        default=Decimal("0.0"),
        ge=0,
        le=100,
        description="Observed percentage of unpigmented/white hair (0–100%).",
    )
    porosity: PorosityEnum = Field(
        default=PorosityEnum.NORMAL,
        description="Cuticle porosity level.",
    )
    condition: HairConditionEnum = Field(
        default=HairConditionEnum.HEALTHY,
        description="Hair fiber integrity and condition.",
    )
    is_on_scalp: bool = Field(
        default=False,
        description="Whether product applied to this region contacts the scalp (typically True for ROOTS).",
    )
    colourist_confirmed: bool = Field(
        default=False,
        description="Whether a qualified colourist has visually confirmed this assessment.",
    )


class HairAssessmentInput(BaseModel):
    """Complete multi-region starting hair assessment."""

    model_config = ConfigDict(frozen=True)

    assessment_id: UUID = Field(
        default_factory=uuid4,
        description="Unique identifier for this assessment.",
    )
    market: str = Field(
        default="IN",
        min_length=2,
        max_length=16,
        description="Target geographic market code (e.g., 'IN').",
    )
    history: ClientHistoryInput = Field(
        default_factory=ClientHistoryInput,
        description="Client health, allergy, and chemical service history.",
    )
    roots: HairRegionInput = Field(
        description="Roots / regrowth region assessment.",
    )
    mid_lengths: HairRegionInput = Field(
        description="Mid-lengths region assessment.",
    )
    ends: HairRegionInput = Field(
        description="Ends region assessment.",
    )
    assessment_provenance: AssessmentProvenanceEnum = Field(
        default=AssessmentProvenanceEnum.COLOURIST_CONFIRMED,
        description="Provenance of the hair assessment.",
    )
    colourist_confirmation_status: bool = Field(
        default=True,
        description="Overall colourist confirmation of the starting condition.",
    )

    @model_validator(mode="after")
    def _validate_region_slots(self) -> HairAssessmentInput:
        if self.roots.region != HairRegionEnum.ROOTS:
            raise ValueError("roots.region must be 'ROOTS'.")
        if self.mid_lengths.region != HairRegionEnum.MID_LENGTHS:
            raise ValueError("mid_lengths.region must be 'MID_LENGTHS'.")
        if self.ends.region != HairRegionEnum.ENDS:
            raise ValueError("ends.region must be 'ENDS'.")
        return self


# ---------------------------------------------------------------------------
# Target Colour Definition
# ---------------------------------------------------------------------------


class TargetColourInput(BaseModel):
    """Desired target hair colour representation."""

    model_config = ConfigDict(frozen=True)

    target_colour_id: UUID = Field(
        default_factory=uuid4,
        description="Unique identifier for this target colour specification.",
    )
    universal_level: UniversalLevel = Field(
        description="Target universal depth level (1–10).",
    )
    primary_tone: ToneFamilyEnum = Field(
        description="Target primary tonal direction.",
    )
    secondary_tone: ToneFamilyEnum | None = Field(
        default=None,
        description="Target secondary / subtle reflect direction.",
    )
    tone_intensity: ToneIntensityEnum = Field(
        default=ToneIntensityEnum.STANDARD,
        description="Target tone saturation / prominence.",
    )
    reference_image_id: UUID | None = Field(
        default=None,
        description="Optional reference image asset ID.",
    )
    notes: str | None = Field(
        default=None,
        max_length=2000,
        description="Optional colourist notes regarding target look.",
    )


# ---------------------------------------------------------------------------
# Formulation Request
# ---------------------------------------------------------------------------


class FormulationEvaluateRequest(BaseModel):
    """Request payload for POST /api/v1/formulations/evaluate."""

    model_config = ConfigDict(frozen=True)

    assessment_id: UUID | None = Field(
        default=None,
        description="UUID of previously persisted hair assessment, if applicable.",
    )
    assessment: HairAssessmentInput | None = Field(
        default=None,
        description="Inline starting hair assessment.",
    )
    target_colour_id: UUID | None = Field(
        default=None,
        description="UUID of previously persisted target colour, if applicable.",
    )
    target_colour: TargetColourInput | None = Field(
        default=None,
        description="Inline target colour definition.",
    )
    mode: ProcessModeEnum = Field(
        default=ProcessModeEnum.PREFERRED_MANUFACTURER,
        description="Operating mode: PREFERRED_MANUFACTURER or CROSS_BRAND_COMPARISON.",
    )
    manufacturer_id: UUID | None = Field(
        default=None,
        description="Target manufacturer ID for PREFERRED_MANUFACTURER mode.",
    )
    manufacturer_ids: list[UUID] = Field(
        default_factory=list,
        max_length=32,
        description="Target manufacturer IDs for CROSS_BRAND_COMPARISON mode.",
    )
    market: str = Field(
        default="IN",
        min_length=2,
        max_length=16,
        description="Target market code (default: 'IN').",
    )
    technique: ApplicationTechniqueEnum | None = Field(
        default=None,
        description="Application technique: 'ALL_OVER', 'ROOT_TOUCH_UP', 'SHADOW_ROOT', 'COLOR_MELT', 'GLOSS_TONING', 'BALAYAGE'.",
    )
    excluded_shade_codes: list[Annotated[str, Field(max_length=32)]] = Field(
        default_factory=list,
        max_length=500,
        description="Shade codes currently out of stock in the preferred manufacturer (excluded before Tier 1/Tier 2).",
    )
    excluded_shade_codes_by_brand: dict[str, list[str]] = Field(
        default_factory=dict,
        description=(
            "Optional per-manufacturer out-of-stock shade codes keyed by manufacturer UUID string. "
            "Respected across Tier 1, Tier 2 whole-bowl brand fallback, and cross-brand comparison."
        ),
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

    stage_manufacturer_ids: dict[int, UUID] = Field(
        default_factory=dict,
        description=(
            "Optional separate-bowl cross-brand override mapping 1-based stage_number "
            "to a manufacturer UUID. Each bowl uses strictly ONE manufacturer's products "
            "and developer (Principle 4); two brands are never mixed in the same bowl."
        ),
    )
    optimize_multi_tube: bool = Field(
        default=True,
        description=(
            "Backward-compatible toggle for multi-tube optimization. When mix_strategy is "
            "omitted, True maps to AUTO (single tube wins on tie) and False maps to SINGLE_TUBE."
        ),
    )
    mix_strategy: MixStrategyEnum | None = Field(
        default=None,
        description=(
            "Explicit bowl optimization strategy: AUTO (single wins on tie, unconstrained N-tube "
            "when clearly better), SINGLE_TUBE, MAX_3_TUBES, or MULTI_TUBE (prefer best >=2 tube mix)."
        ),
    )
    excluded_manufacturer_ids: list[UUID] = Field(
        default_factory=list,
        max_length=64,
        description=(
            "Manufacturer UUIDs not stocked by the salon. Automatically excluded from Tier 2 "
            "fallback and cross-brand comparison; promotes best available brand if primary is excluded."
        ),
    )
    scale_precision_grams: Decimal = Field(
        default=Decimal("1.0"),
        description="Salon scale step on a 60g bowl (1.0g default with 0.5g corrector precision, or 0.5g global).",
    )

    @field_validator("scale_precision_grams")
    @classmethod
    def _validate_scale_precision(cls, value: Decimal) -> Decimal:
        if value not in (Decimal("0.5"), Decimal("1.0"), Decimal("1")):
            raise ValueError("scale_precision_grams must be 0.5 or 1.0.")
        return value.quantize(Decimal("0.1"))

    @field_validator("stage_manufacturer_ids")
    @classmethod
    def _validate_stage_manufacturer_ids(
        cls, value: dict[int, UUID]
    ) -> dict[int, UUID]:
        if len(value) > 10:
            raise ValueError("Too many stage manufacturer overrides (max 10).")
        for stage_num in value:
            if stage_num < 1 or stage_num > 10:
                raise ValueError(
                    f"Invalid stage_number {stage_num} in stage_manufacturer_ids (must be 1–10)."
                )
        return value

    @model_validator(mode="after")
    def _validate_inputs_present(self) -> FormulationEvaluateRequest:
        if self.assessment is None and self.assessment_id is None:
            raise ValueError("Either assessment or assessment_id must be provided.")
        if self.target_colour is None and self.target_colour_id is None:
            raise ValueError("Either target_colour or target_colour_id must be provided.")
        if self.mode == ProcessModeEnum.PREFERRED_MANUFACTURER and self.manufacturer_id is None:
            raise ValueError("manufacturer_id is required when mode is PREFERRED_MANUFACTURER.")
        return self


# ---------------------------------------------------------------------------
# Formulation Output Components
# ---------------------------------------------------------------------------


class SafetyCheckResult(BaseModel):
    """Diagnostic result of a specific safety check."""

    model_config = ConfigDict(frozen=True)

    check_code: str = Field(
        description="Unique code identifying the safety constraint checked.",
    )
    status: SafetyStatusEnum = Field(
        description="Safety status: PASS, WARNING, BLOCKED, or NEEDS_ASSESSMENT.",
    )
    title: str = Field(
        description="Brief human-readable title of the safety check.",
    )
    detail: str = Field(
        description="Detailed technical rationale and assessment.",
    )
    blocked_reason: str | None = Field(
        default=None,
        description="Explains why this check blocked formulation execution, if blocked.",
    )
    recommendation: str | None = Field(
        default=None,
        description="Clinical or technical recommendation to resolve or mitigate risk.",
    )


class ProductComponentFormula(BaseModel):
    """A single product component in a chemical formula (e.g. colour shade, lightener, additive)."""

    model_config = ConfigDict(frozen=True)

    product_type: str = Field(
        description="Component role: 'SHADE', 'PURE_NATURAL', 'SPECIAL_MIX', 'LIGHTENER', 'ADDITIVE'.",
    )
    product_id: UUID | None = Field(
        default=None,
        description="Manufacturer product UUID.",
    )
    product_name: str = Field(
        description="Product trade name (e.g., 'Koleston Perfect ME+', 'Blondor Multi-Blonde Powder').",
    )
    shade_id: UUID | None = Field(
        default=None,
        description="Manufacturer shade UUID if component is a specific shade.",
    )
    shade_code: str | None = Field(
        default=None,
        description="Verbatim manufacturer shade notation (e.g. '7/43', '7/0', '0/43', '7.43').",
    )
    shade_name: str | None = Field(
        default=None,
        description="Verbatim shade name (e.g. 'Medium Blonde Red Gold').",
    )
    parts: Decimal = Field(
        description="Proportional parts in the formula mixture (e.g., 1.0, 0.5).",
    )
    weight_grams: Decimal | None = Field(
        default=None,
        description="Illustrative weight in grams for a standard salon application.",
    )
    length_cm: Decimal | None = Field(
        default=None,
        description="Length in centimeters for Special Mix ribbons (Rule of 12).",
    )
    is_pure_natural: bool = Field(
        default=False,
        description="Flag indicating whether this component was added for grey coverage.",
    )
    notes: str | None = Field(
        default=None,
        description="Technical usage notes for this component.",
    )
    uhcr_level: int | None = Field(
        default=None,
        description="Component's own universal depth level (1–10) for accurate per-tube color rendering.",
    )
    primary_tone: str | None = Field(
        default=None,
        description="Component's own primary tone family (e.g. ASH, COPPER, VIOLET).",
    )
    secondary_tone: str | None = Field(
        default=None,
        description="Component's own secondary tone reflect if any.",
    )
    tone_intensity: str | None = Field(
        default=None,
        description="Component's own tone intensity (SOFT, STANDARD, INTENSE, EXTRA_INTENSE).",
    )
    component_role: Literal[
        "BASE", "TONE", "CORRECTOR", "CLEAR", "FILLER", "LIGHTENER", "CHELATING"
    ] | None = Field(
        default=None,
        description="Functional role in the bowl for accurate rendering and bounds.",
    )
    swatch_hex: str | None = Field(
        default=None,
        description="D65 sRGB hex swatch computed from this tube's own colorimetry.",
    )
    is_lab_calibrated: bool = Field(
        default=False,
        description="True when this exact brand/line tube has a physical spectrophotometer swatch.",
    )


class DeveloperComponentFormula(BaseModel):
    """Developer component required for oxidative activation."""

    model_config = ConfigDict(frozen=True)

    developer_id: UUID | None = Field(
        default=None,
        description="Manufacturer developer UUID.",
    )
    developer_name: str = Field(
        description="Trade name of the developer (e.g. 'Welloxon Perfect 6% 20 Vol').",
    )
    concentration_percent: Decimal = Field(
        description="Hydrogen peroxide concentration percentage (e.g. 6.0, 9.0).",
    )
    volume_in_vol: int | None = Field(
        default=None,
        description="Volume strength designation (e.g. 20, 30, 40 Vol).",
    )
    parts: Decimal = Field(
        description="Parts developer relative to colour/lightener base.",
    )
    weight_grams: Decimal | None = Field(
        default=None,
        description="Illustrative weight in grams for standard application.",
    )


class FormulationStage(BaseModel):
    """An executable stage in a multi-stage or single-stage colouring process."""

    model_config = ConfigDict(frozen=True)

    stage_number: int = Field(
        description="Execution order: 1, 2, ...",
    )
    manufacturer_id: UUID | None = Field(
        default=None,
        description="Manufacturer UUID supplying this bowl's products and developer.",
    )
    manufacturer_name: str | None = Field(
        default=None,
        description="Manufacturer trade name supplying this bowl's products and developer.",
    )
    service_type: ServiceClassificationEnum = Field(
        description="Service type for this stage (e.g. LIGHTENING, TONING, DEPOSIT, LIFTING).",
    )
    stage_description: str = Field(
        description="Clear operational summary of this stage.",
    )
    target_regions: list[HairRegionEnum] = Field(
        description="Anatomical hair regions treated during this stage.",
    )
    products: list[ProductComponentFormula] = Field(
        description="List of colour/lightening products to mix.",
    )
    developer: DeveloperComponentFormula | None = Field(
        default=None,
        description="Prescribed developer and strength.",
    )
    mixing_ratio_text: str = Field(
        description="Standard mixing ratio description (e.g. '1:1', '1:2', '1:1.5').",
    )
    development_time_minutes: int = Field(
        description="Standard development time in minutes.",
    )
    development_time_range: str = Field(
        description="Permitted development time window (e.g. '30–40 min', '50–60 min').",
    )
    heat_permitted: bool = Field(
        default=False,
        description="Whether climatic heat / Climazon acceleration is permitted.",
    )
    application_instructions: str = Field(
        description="Step-by-step application technique and placement instructions.",
    )
    rules_applied: list[str] = Field(
        default_factory=list,
        description="Rule codes applied during formula generation.",
    )
    source_document_references: list[str] = Field(
        default_factory=list,
        description="Citations to authoritative manufacturer technical documents.",
    )


class RegionFormulationPlan(BaseModel):
    """Formulation plan and diagnostic analysis for a specific hair region."""

    model_config = ConfigDict(frozen=True)

    region: HairRegionEnum = Field(
        description="Hair region: ROOTS, MID_LENGTHS, or ENDS.",
    )
    initial_level: int = Field(
        description="Observed starting level.",
    )
    target_level: int = Field(
        description="Target final level.",
    )
    level_delta: int = Field(
        description="Depth delta (target - initial). Positive = lift, negative = darken.",
    )
    service_classification: ServiceClassificationEnum = Field(
        description="Classified service for this specific region.",
    )
    stages: list[FormulationStage] = Field(
        description="Ordered stages applicable to this region.",
    )
    grey_coverage_notes: str | None = Field(
        default=None,
        description="Grey coverage instructions and Pure Naturals inclusion rationale.",
    )
    special_mix_notes: str | None = Field(
        default=None,
        description="Corrective tone or intensifying ribbon calculations.",
    )
    repigmentation_notes: str | None = Field(
        default=None,
        description="Pre-pigmentation / filler formulation instructions when darkening by >= 2 levels.",
    )
    porosity_compensation_notes: str | None = Field(
        default=None,
        description="Developer and timing adjustments for high/extreme cuticle porosity.",
    )


class PredictedResult(BaseModel):
    """Theoretical outcome prediction and validation disclaimer."""

    model_config = ConfigDict(frozen=True)

    universal_colour: UHCRRecord | None = Field(
        default=None,
        description="Theoretical resulting UHCR colour record.",
    )
    lab_measurement: CIELABMeasurement | None = Field(
        default=None,
        description="Predicted CIELAB coordinates if empirical model available.",
    )
    illuminant_labs: dict[str, CIELABMeasurement] | None = Field(
        default=None,
        description="Predicted CIELAB coordinates per standard illuminant (D65, A, SALON_LED) from 38-band Kubelka-Munk simulation.",
    )
    predicted_delta_e00: float | None = Field(
        default=None,
        description="Predicted CIEDE2000 colour difference ΔE00 from ideal target colour under D65.",
    )
    match_percentage: int | None = Field(
        default=None,
        ge=0,
        le=100,
        description="Canonical perceptual Match % derived from predicted CIEDE2000 ΔE00.",
    )
    delta_l_star: float | None = Field(
        default=None,
        description="Signed lightness difference ΔL* (predicted - target).",
    )
    delta_c_star: float | None = Field(
        default=None,
        description="Signed chroma difference ΔC* (predicted - target).",
    )
    delta_h_star: float | None = Field(
        default=None,
        description="Signed hue difference ΔH* (predicted - target).",
    )
    predicted_swatch_hex: str | None = Field(
        default=None,
        description="D65 sRGB hex representation of the predicted mixed bowl outcome.",
    )
    illuminant_display_hexes: dict[str, str] | None = Field(
        default=None,
        description="Display-referred sRGB hexes per illuminant (D65, A, SALON_LED) using partial Bradford chromatic adaptation.",
    )
    metamerism_d65_to_a: float | None = Field(
        default=None,
        description="Predicted CIEDE2000 colour shift between D65 daylight and 2856K warm incandescent (Illuminant A).",
    )
    metamerism_d65_to_led: float | None = Field(
        default=None,
        description="Predicted CIEDE2000 colour shift between D65 daylight and 4000K Salon LED lighting.",
    )
    metamerism_risk: Literal["LOW", "MODERATE", "HIGH"] | None = Field(
        default=None,
        description="Categorised lighting shift risk based on multi-illuminant Kubelka-Munk simulation.",
    )
    confidence: Literal["HIGH", "MEDIUM", "LOW", "INSUFFICIENT"] = Field(
        default="INSUFFICIENT",
        description="Confidence in theoretical outcome.",
    )
    swatch_lab_calibrated: bool = Field(
        default=False,
        description="True when every pigmented component in the poured bowl matches a measured entry in physical_swatches.json.",
    )
    calibration_coverage: float = Field(
        default=0.0,
        ge=0.0,
        le=1.0,
        description="Weight fraction (0.0–1.0) of pigmented bowl components backed by physical swatch measurements.",
    )
    guarantee_disclaimer: str = Field(
        default=(
            "Predicted results are theoretical estimations based on verified manufacturer guidelines "
            "and do not constitute a chemical guarantee of final colour. Strand tests remain mandatory."
        ),
        description="Architectural Principle 10 disclaimer.",
    )


class FallbackBlendComponent(BaseModel):
    """Single tube contribution inside a Tier 1 same-brand auto-blend."""

    model_config = ConfigDict(frozen=True)

    shade_code: str = Field(description="Manufacturer shade code (e.g. '7/4').")
    shade_name: str = Field(description="Manufacturer shade name.")
    percentage: int = Field(ge=1, le=100, description="Weight percentage in the dye base.")
    weight_grams: Decimal = Field(ge=Decimal("0.0"), description="Grams in the formulation bowl.")
    swatch_hex: str | None = Field(default=None, description="D65 sRGB hex swatch of this tube.")
    component_role: str | None = Field(default=None, description="Functional role (BASE, TONE, CORRECTOR, CLEAR, etc.).")


class BrandFallbackRecommendation(BaseModel):
    """Tier 1 (same-brand 2–3 tube blend) and Tier 2 (whole-bowl Brand 2 switch) guidance."""

    model_config = ConfigDict(frozen=True)

    tier: Literal["EXACT", "SAME_BRAND_BLEND", "SINGLE_CLOSEST", "BRAND_SWITCH_RECOMMENDED"] = Field(
        description="Resolved fallback strategy; never mixes two brands in the same bowl."
    )
    exact_match_available: bool = Field(
        default=True,
        description="Whether an exact standalone shade existed in the preferred manufacturer.",
    )
    same_brand_delta_e00: float | None = Field(
        default=None,
        description="Predicted CIEDE2000 colour error for the preferred brand formula.",
    )
    single_closest_delta_e00: float | None = Field(
        default=None,
        description="Predicted CIEDE2000 error of the single closest shade before blending.",
    )
    blend_components: list[FallbackBlendComponent] = Field(
        default_factory=list,
        description="Same-brand 2–3 tube mix breakdown when Tier 1 auto-blend is active.",
    )
    recommended_manufacturer_id: UUID | None = Field(
        default=None,
        description="Tier 2 alternative manufacturer UUID for a whole-bowl switch.",
    )
    recommended_manufacturer_name: str | None = Field(
        default=None,
        description="Tier 2 alternative manufacturer name for a whole-bowl switch.",
    )
    recommended_shades: list[str] = Field(
        default_factory=list,
        description="Primary shade codes in the Tier 2 whole-bowl alternative.",
    )
    recommended_delta_e00: float | None = Field(
        default=None,
        description="Predicted CIEDE2000 error of the Tier 2 whole-bowl alternative.",
    )
    recommended_stage_number: int | None = Field(
        default=None,
        description=(
            "For multi-stage services (e.g. Bowl 1 lift + Bowl 2 tone), the dye/toning bowl "
            "number that can switch independently to recommended_manufacturer_id (Principle 4 separate bowls)."
        ),
    )
    recommended_multi_bowl_pairs: list[MultiBowlBrandPair] = Field(
        default_factory=list,
        description=(
            "Top ranked separate-bowl cross-brand pairings for multi-stage services "
            "(each bowl uses strictly ONE manufacturer's products and matched developer — Principle 4)."
        ),
    )
    reason: str = Field(
        description="Human-readable explanation of the fallback choice."
    )


class MultiBowlBrandPair(BaseModel):
    """A Principle 4-compliant separate-bowl cross-brand stage pairing."""

    model_config = ConfigDict(frozen=True)

    primary_stage_number: int = Field(description="Bowl number kept on the primary brand (e.g. Bowl 1 lift).")
    primary_manufacturer_name: str = Field(description="Brand supplying the primary bowl.")
    secondary_stage_number: int = Field(description="Separate clean bowl number switched to secondary brand.")
    secondary_manufacturer_id: UUID = Field(description="Secondary manufacturer UUID.")
    secondary_manufacturer_name: str = Field(description="Secondary manufacturer name.")
    secondary_shades: list[str] = Field(default_factory=list, description="Shade codes used in secondary bowl.")
    predicted_delta_e00: float = Field(description="Predicted CIEDE2000 colour error of the secondary brand bowl.")
    stage_manufacturer_ids: dict[int, UUID] = Field(description="Exact override map to pass back to /evaluate.")


class CrossBrandPlanSummary(BaseModel):
    """Structured summary of a manufacturer evaluation in CROSS_BRAND_COMPARISON mode."""

    model_config = ConfigDict(frozen=True)

    manufacturer_id: UUID = Field(description="Manufacturer UUID.")
    manufacturer_name: str = Field(description="Manufacturer trade name.")
    status: FormulationResultStatusEnum = Field(description="Formulation execution status.")
    service_classification: ServiceClassificationEnum = Field(
        description="Overall service classification."
    )
    stages_count: int = Field(default=0, description="Number of technical formulation stages.")
    primary_shades: list[str] = Field(
        default_factory=list,
        description="Primary shade codes recommended across stages.",
    )
    developer_volumes: list[int] = Field(
        default_factory=list,
        description="Developer volume strengths (Vol) used across stages.",
    )
    predicted_delta_e00: float | None = Field(
        default=None,
        description="Predicted CIEDE2000 colour error vs target.",
    )
    match_percentage: int | None = Field(
        default=None,
        ge=0,
        le=100,
        description="Canonical perceptual Match % derived from predicted CIEDE2000 ΔE00.",
    )
    single_tube_match_percentage: int | None = Field(
        default=None,
        ge=0,
        le=100,
        description="Best single-tube Match % before multi-tube optimization (shows lift from blending).",
    )
    selection_type: Literal["SINGLE_TUBE", "MULTI_TUBE_BLEND", "INTERMIX", "LIGHTENING_ONLY"] | None = Field(
        default=None,
        description="Whether this brand's winning recipe uses one standalone tube or multiple tubes.",
    )
    tube_count: int = Field(default=0, ge=0, description="Number of colour/additive tubes in the primary dye bowl.")
    blend_components: list[FallbackBlendComponent] = Field(
        default_factory=list,
        description="Ordered tube breakdown of this brand's winning primary dye bowl.",
    )
    predicted_swatch_hex: str | None = Field(
        default=None,
        description="Predicted D65 sRGB swatch hex for this brand's winning recipe.",
    )
    calibration_coverage: float = Field(
        default=0.0,
        ge=0.0,
        le=1.0,
        description="Fraction of pigmented weight backed by physical swatch measurements.",
    )
    product_line_name: str | None = Field(
        default=None,
        description="Product line used for the primary dye bowl.",
    )
    service_type: str | None = Field(
        default=None,
        description="Oxidative chemistry type of the primary dye bowl (PERMANENT_COLOUR or DEMI_PERMANENT_COLOUR).",
    )
    warnings_count: int = Field(default=0, description="Number of advisory warnings raised.")


class FormulationResultResponse(BaseModel):
    """Complete formulation evaluation result conforming to Technical Specification §5.12."""

    model_config = ConfigDict(frozen=True)

    formulation_id: UUID = Field(
        default_factory=uuid4,
        description="Unique formulation evaluation identifier.",
    )
    status: FormulationResultStatusEnum = Field(
        description="Formulation execution status (DRAFT, BLOCKED, REQUIRES_PROFESSIONAL_REVIEW, etc.).",
    )
    market: str = Field(
        default="IN",
        description="Geographic market code.",
    )
    manufacturer_id: UUID | None = Field(
        default=None,
        description="Manufacturer UUID for single-brand evaluation.",
    )
    manufacturer_name: str | None = Field(
        default=None,
        description="Manufacturer trade name.",
    )
    catalogue_version_id: UUID | None = Field(
        default=None,
        description="Versioned manufacturer catalogue UUID used for calculation.",
    )
    engine_version: str = Field(
        default="1.0",
        description="Formulation engine algorithm version.",
    )
    assessment_id: UUID | None = Field(
        default=None,
        description="Hair assessment ID.",
    )
    target_colour_id: UUID | None = Field(
        default=None,
        description="Target colour ID.",
    )
    service_classification: ServiceClassificationEnum = Field(
        description="Overall service classification.",
    )
    stages: list[FormulationStage] = Field(
        default_factory=list,
        description="Sequenced technical formulation stages.",
    )
    regions: list[RegionFormulationPlan] = Field(
        default_factory=list,
        description="Per-region technical formulation plans.",
    )
    shared_regional_formulation: bool = Field(
        default=False,
        description="True if all regions share identical initial conditions and can receive a single formula.",
    )
    safety_checks: list[SafetyCheckResult] = Field(
        default_factory=list,
        description="Detailed diagnostic results for all evaluated safety constraints.",
    )
    warnings: list[str] = Field(
        default_factory=list,
        description="Advisory warnings for professional colourist consideration.",
    )
    missing_information: list[str] = Field(
        default_factory=list,
        description="Explicit list of missing data elements that impeded evaluation.",
    )
    predicted_result: PredictedResult = Field(
        default_factory=PredictedResult,
        description="Predicted colour outcome and uncertainty.",
    )
    source_references: list[str] = Field(
        default_factory=list,
        description="Citations to verified manufacturer technical documentation.",
    )
    technique: str | None = Field(
        default="ALL_OVER",
        description="Application technique applied (e.g. ALL_OVER, SHADOW_ROOT, COLOR_MELT).",
    )
    exposed_underlying_pigment: str | None = Field(
        default=None,
        description="Natural contributing pigment (NRP) exposed during lift.",
    )
    counter_toner_recommendation: str | None = Field(
        default=None,
        description="Color wheel counter-toner neutralization recommendation.",
    )
    chemical_equivalence: Literal["NOT_ESTABLISHED"] = Field(
        default="NOT_ESTABLISHED",
        description="Strictly non-negotiable chemical equivalence boundary.",
    )
    cross_brand_alternatives: list[CrossBrandPlanSummary] = Field(
        default_factory=list,
        description="Structured per-manufacturer formulation summaries when mode is CROSS_BRAND_COMPARISON.",
    )
    is_cross_brand_multi_bowl: bool = Field(
        default=False,
        description="True when separate bowls/stages intentionally use different manufacturers (never mixed in the same bowl).",
    )
    fallback_recommendation: BrandFallbackRecommendation | None = Field(
        default=None,
        description="Tier 1 same-brand blend or Tier 2 whole-bowl Brand 2 switch when exact shade is absent.",
    )
    evaluated_at: datetime = Field(
        default_factory=lambda: datetime.now(UTC),
        description="Timestamp when formulation was evaluated.",
    )
