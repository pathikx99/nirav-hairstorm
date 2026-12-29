"""
Shade Mapping Engine v1.0 — Core Domain Service.

Executes candidate shade search across manufacturers, evaluating:
- Hard eligibility filters (market, published status, category, verified mappings)
- Level distance D_L
- Versioned tone relationship matrix D_T
- Intensity distance D_I
- CIEDE2000 physical measurement distance D_C
- Categorical match classification and confidence tiering
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from backend.app.catalogue.store import JsonCatalogueStore
from backend.app.manufacturers.enums import (
    CatalogueStatusEnum,
    ManufacturerStatusEnum,
    VerificationStatusEnum,
)
from backend.app.shade_mapping.distance import (
    calculate_composite_distance,
    calculate_intensity_distance,
    calculate_level_distance,
)
from backend.app.shade_mapping.enums import (
    ChemicalEquivalenceEnum,
    ConfidenceTierEnum,
    MatchClassificationEnum,
)
from backend.app.shade_mapping.schemas import (
    CandidateShadeResult,
    CrossBrandCompareRequest,
    CrossBrandCompareResponse,
)
from backend.app.shade_mapping.tone_matrix import calculate_compound_tone_distance
from backend.app.universal_colour.colour_science import (
    ciede2000,
    delta_e00_to_match_int,
)
from backend.app.universal_colour.enums import (
    ColourFamilyEnum,
    MeasurementStatusEnum,
    ToneFamilyEnum,
    ToneIntensityEnum,
)
from backend.app.universal_colour.kubelka_munk import (
    estimate_shade_cielab,
    lookup_physical_swatch_lab,
)


class ShadeMappingEngine:
    """
    Search and comparison engine for cross-brand hair colour candidates.
    """

    @classmethod
    async def compare_shades(
        cls,
        session: JsonCatalogueStore,
        request: CrossBrandCompareRequest,
    ) -> CrossBrandCompareResponse:
        """
        Identify and rank candidate shades matching the target universal colour
        across all eligible manufacturers.
        """
        target = request.target
        target_level = int(target.level)
        target_primary = target.primary_tone
        target_secondary = target.secondary_tone
        target_intensity = target.tone_intensity

        # ── 1. Query with Hard Eligibility Filters ────────────────────────
        min_lvl = max(1, target_level - request.max_level_difference)
        max_lvl = min(10, target_level + request.max_level_difference)
        excluded_by_brand: dict[str, set[str]] = {
            k.strip(): {c.strip().upper() for c in v if c and c.strip()}
            for k, v in (request.excluded_shade_codes_by_brand or {}).items()
        }

        shades: list[Any] = []

        for shade in session.shades.values():
            if not shade.active_status or shade.market != request.market or not shade.shade_mappings:
                continue
            prod = shade.product
            pl = prod.product_line if prod else None
            mfg = pl.manufacturer if pl else None
            cv = shade.catalogue_version
            if not (prod and pl and mfg and cv):
                continue
            if mfg.status != ManufacturerStatusEnum.ACTIVE.value:
                continue
            if cv.status != CatalogueStatusEnum.PUBLISHED.value:
                continue
            if request.manufacturer_ids and mfg.id not in request.manufacturer_ids:
                continue

            mapping = shade.shade_mappings[0]
            is_additive = mapping.colour_family in ("CORRECTOR", "SPECIAL_MIX")

            if request.require_verified_mapping and mapping.verification_status != VerificationStatusEnum.VERIFIED.value:
                continue
            if target.colour_family not in (ColourFamilyEnum.CORRECTOR, ColourFamilyEnum.SPECIAL_MIX) and is_additive:
                continue
            if request.product_categories and pl.service_type not in request.product_categories:
                continue
            if not (min_lvl <= int(mapping.uhcr_level) <= max_lvl):
                continue
            shades.append(shade)

        # ── 2. Evaluate Candidates & Calculate Distances ──────────────────
        candidates: list[CandidateShadeResult] = []
        catalogue_versions_map: dict[UUID, dict[str, Any]] = {}

        has_valid_target_measurement = (
            request.include_physical_measurements
            and target.measurement is not None
            and target.measurement.status == MeasurementStatusEnum.VALID
            and target.measurement.l_star is not None
            and target.measurement.a_star is not None
            and target.measurement.b_star is not None
        )
        if has_valid_target_measurement:
            assert target.measurement is not None
            target_ref_lab = (
                float(target.measurement.l_star),  # type: ignore[arg-type]
                float(target.measurement.a_star),  # type: ignore[arg-type]
                float(target.measurement.b_star),  # type: ignore[arg-type]
            )
        else:
            target_ref_lab = estimate_shade_cielab(
                level=target_level,
                primary_tone=target_primary.value,
                secondary_tone=target_secondary.value if target_secondary else None,
                tone_intensity=target_intensity.value,
            )

        for shade in shades:
            if not shade.shade_mappings:
                continue
            mapping = shade.shade_mappings[0]

            # Track catalogue version for reproducibility (Principle 10)
            cat = shade.catalogue_version
            product = shade.product
            product_line = product.product_line if product else None
            manufacturer = product_line.manufacturer if product_line else None
            if not (cat and product and product_line and manufacturer):
                continue

            mfg_excluded = excluded_by_brand.get(str(manufacturer.id))
            if mfg_excluded and (shade.shade_code or "").strip().upper() in mfg_excluded:
                continue

            if cat.id not in catalogue_versions_map:
                catalogue_versions_map[cat.id] = {
                    "catalogue_version_id": str(cat.id),
                    "manufacturer_id": str(cat.manufacturer_id),
                    "market": cat.market,
                    "version": cat.version,
                    "status": cat.status,
                }

            cand_level = int(mapping.uhcr_level)
            cand_primary = (
                ToneFamilyEnum(mapping.primary_tone)
                if mapping.primary_tone in ToneFamilyEnum._value2member_map_
                else ToneFamilyEnum.UNKNOWN
            )
            cand_secondary = (
                ToneFamilyEnum(mapping.secondary_tone)
                if mapping.secondary_tone in ToneFamilyEnum._value2member_map_
                else None
            )
            cand_intensity = (
                ToneIntensityEnum(mapping.tone_intensity)
                if mapping.tone_intensity in ToneIntensityEnum._value2member_map_
                else ToneIntensityEnum.UNKNOWN
            )

            # Distances
            d_l = calculate_level_distance(target_level, cand_level)
            d_t = calculate_compound_tone_distance(
                target_primary, target_secondary, cand_primary, cand_secondary
            )
            calculate_intensity_distance(target_intensity, cand_intensity)

            # CIEDE2000 physical colour difference & Kubelka-Munk spectral estimate
            # Scoped strictly by product_line so Majirel 7.1 and Dia Light 7.1 never collide.
            phys_cand_lab = lookup_physical_swatch_lab(
                manufacturer.name,
                shade.shade_code,
                product_line=product_line.name,
            )
            cand_lab = phys_cand_lab or estimate_shade_cielab(
                level=cand_level,
                primary_tone=cand_primary.value,
                secondary_tone=cand_secondary.value if cand_secondary else None,
                tone_intensity=cand_intensity.value,
            )
            est_delta_e = round(
                ciede2000(
                    target_ref_lab[0], target_ref_lab[1], target_ref_lab[2],
                    cand_lab[0], cand_lab[1], cand_lab[2],
                ),
                2,
            )
            delta_e: float | None = (
                est_delta_e if (has_valid_target_measurement and phys_cand_lab is not None) else None
            )
            pred_cielab_dict = {
                "l_star": round(cand_lab[0], 2),
                "a_star": round(cand_lab[1], 2),
                "b_star": round(cand_lab[2], 2),
            }

            comp_dist = calculate_composite_distance(
                target_level=target_level,
                target_primary_tone=target_primary,
                target_secondary_tone=target_secondary,
                target_intensity=target_intensity,
                candidate_level=cand_level,
                candidate_primary_tone=cand_primary,
                candidate_secondary_tone=cand_secondary,
                candidate_intensity=cand_intensity,
                delta_e00=delta_e,
            )

            # Match classification
            if delta_e is not None and delta_e <= 3.0:
                match_class = MatchClassificationEnum.MEASURED_COLOUR_MATCH
            elif mapping.verification_status == VerificationStatusEnum.VERIFIED.value:
                match_class = MatchClassificationEnum.THEORETICAL_SHADE_MATCH
            else:
                match_class = MatchClassificationEnum.INSUFFICIENT_EVIDENCE

            # Categorical confidence
            conf = cls._determine_confidence(
                verification_status=mapping.verification_status,
                has_evidence=mapping.evidence_reference is not None,
                level_distance=d_l,
                tone_distance=d_t,
                delta_e00=delta_e,
            )

            # Canonical perceptual Match Accuracy Percentage derived from CIEDE2000 ΔE₀₀
            rounded_dist = round(comp_dist, 4)
            accuracy_pct = delta_e00_to_match_int(est_delta_e)
            if accuracy_pct is None:
                accuracy_pct = 50

            candidates.append(
                CandidateShadeResult(
                    manufacturer=manufacturer.name,
                    manufacturer_id=manufacturer.id,
                    product_line=product_line.name,
                    product_line_id=product_line.id,
                    product_name=product.product_name,
                    product_id=product.id,
                    shade_id=shade.id,
                    shade_code=shade.shade_code,  # Verbatim notation (7/1, 7.1, 7A)
                    shade_name=shade.shade_name,
                    universal_mapping={
                        "level": mapping.uhcr_level,
                        "primary_tone": mapping.primary_tone,
                        "secondary_tone": mapping.secondary_tone,
                        "tone_intensity": mapping.tone_intensity,
                        "colour_family": mapping.colour_family,
                    },
                    match_classification=match_class,
                    measured_delta_e00=delta_e,
                    estimated_delta_e00=est_delta_e,
                    predicted_cielab=pred_cielab_dict,
                    evidence_quality=mapping.mapping_method,
                    mapping_status=mapping.verification_status,
                    chemical_equivalence=ChemicalEquivalenceEnum.NOT_ESTABLISHED,
                    confidence=conf,
                    composite_distance=rounded_dist,
                    level_distance=d_l,
                    tone_distance=round(d_t, 4),
                    accuracy_percentage=accuracy_pct,
                )
            )

        # Only rank catalogue shades. Blends and developer choices require an assessment.
        # ── 3. Rank Candidates by Composite Distance (or ΔE₀₀ when no close match exists) ──
        min_tone_dist = min((c.tone_distance for c in candidates), default=0.0)
        min_est_de = min(
            (c.estimated_delta_e00 for c in candidates if c.estimated_delta_e00 is not None),
            default=0.0,
        )
        use_perceptual_fallback = min_tone_dist > 0.0 and min_est_de > 3.5
        if use_perceptual_fallback:
            candidates.sort(
                key=lambda c: (
                    c.level_distance,
                    c.estimated_delta_e00 if c.estimated_delta_e00 is not None else 999.0,
                    c.composite_distance,
                )
            )
        else:
            candidates.sort(
                key=lambda c: (
                    c.composite_distance,
                    c.level_distance,
                    c.tone_distance,
                    c.estimated_delta_e00 if c.estimated_delta_e00 is not None else 999.0,
                )
            )

        if not request.manufacturer_ids and len(candidates) > request.limit:
            # Ensure best match from each represented manufacturer stays visible in Top N
            selected: list[CandidateShadeResult] = []
            seen_keys: set[tuple[UUID, str]] = set()
            seen_mfgs: set[UUID] = set()
            for c in candidates:
                cand_key: tuple[UUID, str] = (c.manufacturer_id, c.shade_code)
                if c.manufacturer_id not in seen_mfgs and len(selected) < request.limit:
                    selected.append(c)
                    seen_keys.add(cand_key)
                    seen_mfgs.add(c.manufacturer_id)
            for c in candidates:
                if len(selected) >= request.limit:
                    break
                cand_key = (c.manufacturer_id, c.shade_code)
                if cand_key not in seen_keys:
                    selected.append(c)
                    seen_keys.add(cand_key)
            if use_perceptual_fallback:
                selected.sort(
                    key=lambda c: (
                        c.level_distance,
                        c.estimated_delta_e00 if c.estimated_delta_e00 is not None else 999.0,
                        c.composite_distance,
                    )
                )
            else:
                selected.sort(key=lambda c: (c.composite_distance, c.level_distance, c.tone_distance))
            limited_candidates = selected
        else:
            limited_candidates = candidates[: request.limit]

        return CrossBrandCompareResponse(
            results=limited_candidates,
            total=len(candidates),
            catalogue_versions=list(catalogue_versions_map.values()),
            mapping_engine_version="1.0",
        )

    @staticmethod
    def _determine_confidence(
        verification_status: str,
        has_evidence: bool,
        level_distance: float,
        tone_distance: float,
        delta_e00: float | None = None,
    ) -> ConfidenceTierEnum:
        """
        Categorical confidence based on verification rigor and tonal proximity.
        """
        if verification_status != VerificationStatusEnum.VERIFIED.value:
            return ConfidenceTierEnum.INSUFFICIENT

        if delta_e00 is not None:
            if delta_e00 <= 1.5:
                return ConfidenceTierEnum.HIGH
            if delta_e00 <= 3.0:
                return ConfidenceTierEnum.MEDIUM
            return ConfidenceTierEnum.LOW

        # Theoretical match confidence
        if level_distance == 0 and tone_distance <= 0.20 and has_evidence:
            return ConfidenceTierEnum.HIGH
        elif level_distance <= 1 and tone_distance <= 0.40:
            return ConfidenceTierEnum.MEDIUM
        elif level_distance <= 2 and tone_distance <= 0.60:
            return ConfidenceTierEnum.LOW

        return ConfidenceTierEnum.INSUFFICIENT
