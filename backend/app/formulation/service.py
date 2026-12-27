"""
Formulation Service — Version 1.0.

Orchestrates formulation evaluation workflows for both PREFERRED_MANUFACTURER
and CROSS_BRAND_COMPARISON modes. Loads versioned catalogues, executes the
FormulationEngine, and formats standardized responses.
"""

from __future__ import annotations

import time
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.app.catalogue.store import CatalogueVersionRecord, JsonCatalogueStore
from backend.app.config import get_settings
from backend.app.formulation.engine import FormulationEngine
from backend.app.formulation.enums import (
    FormulationResultStatusEnum,
    ProcessModeEnum,
    ServiceClassificationEnum,
)
from backend.app.formulation.schemas import (
    BrandFallbackRecommendation,
    CrossBrandPlanSummary,
    FormulationEvaluateRequest,
    FormulationResultResponse,
    HairAssessmentInput,
    TargetColourInput,
)
from backend.app.manufacturers.enums import (
    CatalogueStatusEnum,
    ManufacturerStatusEnum,
    VerificationStatusEnum,
)
from backend.app.models.manufacturers import (
    CatalogueVersion,
    Developer,
    Manufacturer,
    ManufacturerProduct,
    ManufacturerShade,
    ProductLine,
    ProductRule,
)


class FormulationService:
    # Short-lived bounded in-memory snapshot cache for DB-backed rival catalogues (60s TTL)
    # Keyed by (bind_id, manufacturer_id, market, catalogue_version_id, cv_stamp)
    _db_catalogue_cache: dict[tuple[str, str, str, str, str], tuple[float, tuple[Any, list[Any], list[Any], list[Any], list[Any]]]] = {}
    _DB_CACHE_TTL_SECONDS = 60.0
    _DB_CACHE_MAX_ENTRIES = 64

    @classmethod
    def _cache_set(
        cls,
        key: tuple[str, str, str, str, str],
        now_ts: float,
        value: tuple[Any, list[Any], list[Any], list[Any], list[Any]],
    ) -> None:
        # Evict expired entries first, then oldest entries if at capacity
        expired = [k for k, (ts, _) in cls._db_catalogue_cache.items() if (now_ts - ts) >= cls._DB_CACHE_TTL_SECONDS]
        for k in expired:
            cls._db_catalogue_cache.pop(k, None)
        if len(cls._db_catalogue_cache) >= cls._DB_CACHE_MAX_ENTRIES and key not in cls._db_catalogue_cache:
            oldest_key = min(cls._db_catalogue_cache.items(), key=lambda item: item[1][0])[0]
            cls._db_catalogue_cache.pop(oldest_key, None)
        cls._db_catalogue_cache[key] = (now_ts, value)

    @classmethod
    def clear_db_cache(cls) -> None:
        cls._db_catalogue_cache.clear()

    @classmethod
    async def evaluate_formulation(
        cls,
        request: FormulationEvaluateRequest,
        db: JsonCatalogueStore | AsyncSession,
    ) -> FormulationResultResponse:
        """
        Evaluates a formulation request.
        """
        assessment = request.assessment
        target = request.target_colour

        if assessment is None or target is None:
            raise HTTPException(
                status_code=400,
                detail="Inline assessment and target_colour objects are currently required.",
            )

        # -------------------------------------------------------------------
        # Mode 1: Preferred Manufacturer
        # -------------------------------------------------------------------
        if request.mode == ProcessModeEnum.PREFERRED_MANUFACTURER:
            mfg_id = request.manufacturer_id
            mfg: Any = None
            if isinstance(db, JsonCatalogueStore):
                if mfg_id is not None:
                    mfg = db.get_manufacturer(mfg_id)
                    if mfg is None:
                        raise HTTPException(
                            status_code=404,
                            detail=f"Manufacturer '{mfg_id}' not found.",
                        )
                else:
                    mfg = next(
                        (
                            m
                            for m in db.manufacturers.values()
                            if m.status == ManufacturerStatusEnum.ACTIVE.value
                        ),
                        None,
                    )
            else:
                if mfg_id is not None:
                    mfg = await db.get(Manufacturer, mfg_id)
                    if mfg is None:
                        raise HTTPException(
                            status_code=404,
                            detail=f"Manufacturer '{mfg_id}' not found.",
                        )
                else:
                    stmt = select(Manufacturer).where(
                        Manufacturer.status == ManufacturerStatusEnum.ACTIVE
                    )
                    res = await db.execute(stmt)
                    mfg = res.scalars().first()

            if mfg is None:
                raise HTTPException(
                    status_code=404,
                    detail="No active manufacturer catalogue found in system.",
                )

            excluded_codes = {
                c.strip().upper()
                for c in (request.excluded_shade_codes or [])
                if c and c.strip()
            }
            primary = await cls._evaluate_single_manufacturer(
                assessment=assessment,
                target=target,
                manufacturer=mfg,
                market=request.market,
                technique=request.technique.value if request.technique else None,
                db=db,
                excluded_shade_codes=excluded_codes,
            )

            # Tier 2: When Brand 1 lacks the exact shade OR has high ΔE₀₀ (> 4.0)
            # OR had stock exclusions (and is NOT safety-blocked), evaluate other
            # active brands for a safe WHOLE-BOWL Brand 2 alternative.
            primary_de = (
                float(primary.predicted_result.predicted_delta_e00)
                if (primary.predicted_result and primary.predicted_result.predicted_delta_e00 is not None)
                else 999.0
            )
            should_check_tier2 = (
                get_settings().ENABLE_TIER2_FALLBACK
                and primary.status != FormulationResultStatusEnum.BLOCKED
                and (
                    primary.fallback_recommendation is not None
                    or primary_de > 4.0
                    or bool(excluded_codes)
                    or not primary.stages
                )
            )
            if should_check_tier2:
                return await cls._attach_tier2_brand_alternatives(
                    primary=primary,
                    assessment=assessment,
                    target=target,
                    market=request.market,
                    technique=request.technique.value if request.technique else None,
                    db=db,
                    excluded_shade_codes=excluded_codes,
                )
            return primary

        # -------------------------------------------------------------------
        # Mode 2: Cross-Brand Comparison
        # -------------------------------------------------------------------
        elif request.mode == ProcessModeEnum.CROSS_BRAND_COMPARISON:
            unique_mfg_ids = list(dict.fromkeys(request.manufacturer_ids))
            manufacturers: list[Any]
            if isinstance(db, JsonCatalogueStore):
                manufacturers = [
                    m
                    for m in db.manufacturers.values()
                    if m.status == ManufacturerStatusEnum.ACTIVE.value
                    and (not unique_mfg_ids or m.id in unique_mfg_ids)
                ]
            else:
                mfg_stmt = select(Manufacturer).where(
                    Manufacturer.status == ManufacturerStatusEnum.ACTIVE
                )
                if unique_mfg_ids:
                    mfg_stmt = mfg_stmt.where(Manufacturer.id.in_(unique_mfg_ids))

                mfg_res = await db.execute(mfg_stmt)
                manufacturers = list(mfg_res.scalars().all())

            if not manufacturers:
                raise HTTPException(
                    status_code=404,
                    detail="No active manufacturers found matching comparison request.",
                )

            # Evaluate each manufacturer
            evaluated_results: list[FormulationResultResponse] = []
            for m in manufacturers:
                eval_res = await cls._evaluate_single_manufacturer(
                    assessment=assessment,
                    target=target,
                    manufacturer=m,
                    market=request.market,
                    technique=request.technique.value if request.technique else None,
                    db=db,
                )
                evaluated_results.append(eval_res)

            # Rank evaluated results: ELIGIBLE_FOR_REVIEW > REQUIRES_PROFESSIONAL_REVIEW > others,
            # preferring lower predicted CIEDE2000 and non-empty stages.
            status_rank = {
                FormulationResultStatusEnum.ELIGIBLE_FOR_REVIEW: 0,
                FormulationResultStatusEnum.REQUIRES_PROFESSIONAL_REVIEW: 1,
                FormulationResultStatusEnum.APPROVED_BY_COLOURIST: 2,
                FormulationResultStatusEnum.DRAFT: 3,
                FormulationResultStatusEnum.INSUFFICIENT_INFORMATION: 4,
                FormulationResultStatusEnum.BLOCKED: 5,
            }

            def _rank_key(res: FormulationResultResponse) -> tuple[int, int, float, int]:
                de = res.predicted_result.predicted_delta_e00 if res.predicted_result else None
                return (
                    status_rank.get(res.status, 9),
                    0 if res.stages else 1,
                    float(de) if de is not None else 999.0,
                    len(res.warnings),
                )

            ranked_results = sorted(evaluated_results, key=_rank_key)
            primary = ranked_results[0]

            alternatives: list[CrossBrandPlanSummary] = []
            for r in ranked_results:
                if r.manufacturer_id is None or r.manufacturer_name is None:
                    continue
                shades_used = [
                    p.shade_code
                    for st in r.stages
                    for p in st.products
                    if p.shade_code
                ]
                devs_used = [
                    int(st.developer.volume_in_vol)
                    for st in r.stages
                    if st.developer and st.developer.volume_in_vol is not None
                ]
                alternatives.append(
                    CrossBrandPlanSummary(
                        manufacturer_id=r.manufacturer_id,
                        manufacturer_name=r.manufacturer_name,
                        status=r.status,
                        service_classification=r.service_classification,
                        stages_count=len(r.stages),
                        primary_shades=list(dict.fromkeys(shades_used)),
                        developer_volumes=devs_used,
                        predicted_delta_e00=(
                            r.predicted_result.predicted_delta_e00 if r.predicted_result else None
                        ),
                        warnings_count=len(r.warnings),
                    )
                )

            comp_warnings = list(primary.warnings)
            comp_warnings.append(
                f"Cross-brand evaluation performed across {len(evaluated_results)} manufacturers: "
                + ", ".join(
                    [f"{r.manufacturer_name} ({r.status.value})" for r in ranked_results]
                )
            )

            return primary.model_copy(
                update={
                    "warnings": comp_warnings,
                    "cross_brand_alternatives": alternatives,
                }
            )

        raise HTTPException(status_code=400, detail=f"Unsupported mode: {request.mode}")

    @classmethod
    async def _attach_tier2_brand_alternatives(
        cls,
        primary: FormulationResultResponse,
        assessment: HairAssessmentInput,
        target: TargetColourInput,
        market: str,
        technique: str | None,
        db: JsonCatalogueStore | AsyncSession,
        excluded_shade_codes: set[str] | None = None,
    ) -> FormulationResultResponse:
        """Evaluates rival brands for a safer, higher-accuracy whole-bowl Brand 2 switch."""
        del excluded_shade_codes  # Exclusions apply strictly to Brand 1 shelf stock
        all_mfgs: list[Any]
        if isinstance(db, JsonCatalogueStore):
            all_mfgs = [
                m
                for m in db.manufacturers.values()
                if m.status == ManufacturerStatusEnum.ACTIVE.value and m.id != primary.manufacturer_id
            ]
        else:
            stmt = select(Manufacturer).where(
                Manufacturer.status == ManufacturerStatusEnum.ACTIVE,
                Manufacturer.id != primary.manufacturer_id,
            )
            res = await db.execute(stmt)
            all_mfgs = list(res.scalars().all())

        rival_results: list[FormulationResultResponse] = []
        for rival in all_mfgs:
            r_eval = await cls._evaluate_single_manufacturer(
                assessment=assessment,
                target=target,
                manufacturer=rival,
                market=market,
                technique=technique,
                db=db,
            )
            if r_eval.status != FormulationResultStatusEnum.BLOCKED and r_eval.stages:
                rival_results.append(r_eval)

        if not rival_results:
            return primary

        def _rival_rank(r: FormulationResultResponse) -> tuple[int, float, int]:
            exact_flag = 0 if (r.fallback_recommendation is None or r.fallback_recommendation.exact_match_available) else 1
            de = (
                float(r.predicted_result.predicted_delta_e00)
                if (r.predicted_result and r.predicted_result.predicted_delta_e00 is not None)
                else 999.0
            )
            return (exact_flag, de, len(r.warnings))

        rival_results.sort(key=_rival_rank)

        alternatives: list[CrossBrandPlanSummary] = []
        for r in [primary, *rival_results]:
            if r.manufacturer_id is None or r.manufacturer_name is None:
                continue
            shades_used = [
                p.shade_code
                for st in r.stages
                for p in st.products
                if p.shade_code
            ]
            devs_used = [
                int(st.developer.volume_in_vol)
                for st in r.stages
                if st.developer and st.developer.volume_in_vol is not None
            ]
            alternatives.append(
                CrossBrandPlanSummary(
                    manufacturer_id=r.manufacturer_id,
                    manufacturer_name=r.manufacturer_name,
                    status=r.status,
                    service_classification=r.service_classification,
                    stages_count=len(r.stages),
                    primary_shades=list(dict.fromkeys(shades_used)),
                    developer_volumes=devs_used,
                    predicted_delta_e00=(
                        r.predicted_result.predicted_delta_e00 if r.predicted_result else None
                    ),
                    warnings_count=len(r.warnings),
                )
            )

        has_placeholder_shade = any(
            (p.shade_code or "").endswith("/xx")
            for st in primary.stages
            for p in st.products
        )
        best = rival_results[0]
        primary_de = (
            999.0
            if has_placeholder_shade
            else (
                float(primary.predicted_result.predicted_delta_e00)
                if (primary.predicted_result and primary.predicted_result.predicted_delta_e00 is not None)
                else 999.0
            )
        )
        best_de = (
            float(best.predicted_result.predicted_delta_e00)
            if (best.predicted_result and best.predicted_result.predicted_delta_e00 is not None)
            else 999.0
        )
        best_exact = best.fallback_recommendation is None or best.fallback_recommendation.exact_match_available
        primary_missing_exact = has_placeholder_shade or (
            primary.fallback_recommendation is not None and not primary.fallback_recommendation.exact_match_available
        )
        best_shades = list(
            dict.fromkeys(
                p.shade_code for st in best.stages for p in st.products if p.shade_code
            )
        )

        # Recommend a whole-bowl switch when Brand 2 is materially more accurate
        # (never mix Brand 1 + Brand 2 in the same bowl — Principle 4).
        recommend_switch = (
            (not primary.stages)
            or has_placeholder_shade
            or (primary_missing_exact and best_exact and best_de <= primary_de + 0.2)
            or (best_de + 1.0 < primary_de)
            or (primary_de > 4.0 and best_de <= 4.0)
        )

        updated_rec = primary.fallback_recommendation
        updated_warnings = list(primary.warnings)
        if recommend_switch and best.manufacturer_id is not None and best.manufacturer_name is not None:
            primary_gap_label = (
                "has no in-stock matching shade"
                if (not primary.stages or has_placeholder_shade or primary_de >= 900.0)
                else f"(ΔE₀₀ {primary_de:.1f}) lacks an exact close match"
            )
            switch_reason = (
                f"{primary.manufacturer_name} {primary_gap_label}; "
                f"switching the entire bowl to {best.manufacturer_name} ({', '.join(best_shades[:3])}) "
                f"achieves ΔE₀₀ {best_de:.1f}. Never mix {primary.manufacturer_name} and "
                f"{best.manufacturer_name} in the same bowl."
            )
            if best_de > 4.0:
                close_match_note = (
                    f"Close Match Only (ΔE₀₀ {best_de:.1f} > 4.0): True pastel/vivid accuracy may require "
                    "pre-lightening or a direct/semi-permanent dye — always run a strand test first."
                )
                switch_reason = f"{switch_reason} {close_match_note}"
                updated_warnings.append(close_match_note)
            if updated_rec is not None:
                updated_rec = updated_rec.model_copy(
                    update={
                        "tier": "BRAND_SWITCH_RECOMMENDED",
                        "recommended_manufacturer_id": best.manufacturer_id,
                        "recommended_manufacturer_name": best.manufacturer_name,
                        "recommended_shades": best_shades[:4],
                        "recommended_delta_e00": best_de,
                        "reason": f"{updated_rec.reason} Alternative: {switch_reason}",
                    }
                )
            else:
                updated_rec = BrandFallbackRecommendation(
                    tier="BRAND_SWITCH_RECOMMENDED",
                    exact_match_available=(primary_de <= 0.5 and not has_placeholder_shade),
                    same_brand_delta_e00=primary_de,
                    recommended_manufacturer_id=best.manufacturer_id,
                    recommended_manufacturer_name=best.manufacturer_name,
                    recommended_shades=best_shades[:4],
                    recommended_delta_e00=best_de,
                    reason=switch_reason,
                )
            updated_warnings.append(f"Tier 2 Whole-Bowl Brand Switch Available: {switch_reason}")
        elif primary_de > 4.0:
            close_match_note = (
                f"Close Match Only (ΔE₀₀ {primary_de:.1f} > 4.0): True pastel/vivid accuracy may require "
                "pre-lightening or a direct/semi-permanent dye — always run a strand test first."
            )
            updated_warnings.append(close_match_note)

        return primary.model_copy(
            update={
                "warnings": updated_warnings,
                "cross_brand_alternatives": alternatives,
                "fallback_recommendation": updated_rec,
            }
        )

    @classmethod
    async def _evaluate_single_manufacturer(
        cls,
        assessment: HairAssessmentInput,
        target: TargetColourInput,
        manufacturer: Any,
        market: str,
        db: JsonCatalogueStore | AsyncSession,
        technique: str | None = None,
        excluded_shade_codes: set[str] | None = None,
    ) -> FormulationResultResponse:
        """Loads manufacturer records from JSON store or database and runs FormulationEngine."""
        catalogue_version: CatalogueVersion | CatalogueVersionRecord | None
        product_lines: list[Any]
        shades: list[Any]
        developers: list[Any]
        rules: list[Any]
        if isinstance(db, JsonCatalogueStore):
            catalogue_version = db.get_catalogue_version(manufacturer.id, market)
            if catalogue_version is None:
                return FormulationResultResponse(
                    status=FormulationResultStatusEnum.BLOCKED,
                    market=market,
                    manufacturer_id=manufacturer.id,
                    manufacturer_name=manufacturer.name,
                    catalogue_version_id=None,
                    assessment_id=assessment.assessment_id,
                    target_colour_id=target.target_colour_id,
                    service_classification=ServiceClassificationEnum.INSUFFICIENT_INFORMATION,
                    stages=[],
                    regions=[],
                    safety_checks=[],
                    warnings=[
                        f"No verified or published catalogue found for {manufacturer.name} in market {market}."
                    ],
                    missing_information=["CatalogueVersion"],
                )
            product_lines = db.list_product_lines(manufacturer.id, market=market)
            shades = db.get_manufacturer_shades(manufacturer.id, market=market)
            if excluded_shade_codes:
                shades = [
                    s
                    for s in shades
                    if (getattr(s, "shade_code", "") or "").strip().upper() not in excluded_shade_codes
                ]
            developers = db.list_developers(manufacturer_id=manufacturer.id, market=market)
            rules = db.get_manufacturer_rules(manufacturer.id, market=market)
            return FormulationEngine.evaluate(
                assessment=assessment,
                target=target,
                manufacturer=manufacturer,
                product_lines=product_lines,
                shades=shades,
                developers=developers,
                rules=rules,
                catalogue_version=catalogue_version,
                technique=technique,
            )

        # 1. Fetch active catalogue version first (1 indexed row) so cache key
        # stays strictly isolated by DB bind and invalidates immediately on version change.
        cat_stmt = (
            select(CatalogueVersion)
            .where(
                CatalogueVersion.manufacturer_id == manufacturer.id,
                CatalogueVersion.market == market,
                CatalogueVersion.status == CatalogueStatusEnum.PUBLISHED,
            )
            .order_by(CatalogueVersion.created_at.desc())
        )
        cat_res = await db.execute(cat_stmt)
        catalogue_version = cat_res.scalars().first()

        if catalogue_version is None:
            # Check for draft/approved
            fallback_stmt = (
                select(CatalogueVersion)
                .where(
                    CatalogueVersion.manufacturer_id == manufacturer.id,
                    CatalogueVersion.market == market,
                )
                .order_by(CatalogueVersion.created_at.desc())
            )
            fb_res = await db.execute(fallback_stmt)
            catalogue_version = fb_res.scalars().first()

        if catalogue_version is None:
            return FormulationResultResponse(
                status=FormulationResultStatusEnum.BLOCKED,
                market=market,
                manufacturer_id=manufacturer.id,
                manufacturer_name=manufacturer.name,
                catalogue_version_id=None,
                assessment_id=assessment.assessment_id,
                target_colour_id=target.target_colour_id,
                service_classification=ServiceClassificationEnum.INSUFFICIENT_INFORMATION,
                stages=[],
                regions=[],
                safety_checks=[],
                warnings=[
                    f"No verified or published catalogue found for {manufacturer.name} in market {market}."
                ],
                missing_information=["CatalogueVersion"],
            )

        bind_obj = db.get_bind() if hasattr(db, "get_bind") else None
        bind_id = str(id(bind_obj)) if bind_obj is not None else "default"
        cv_stamp = str(
            getattr(catalogue_version, "updated_at", None)
            or getattr(catalogue_version, "created_at", None)
            or ""
        )
        cache_key = (bind_id, str(manufacturer.id), market, str(catalogue_version.id), cv_stamp)
        cached = cls._db_catalogue_cache.get(cache_key)
        now_ts = time.monotonic()
        if cached is not None and (now_ts - cached[0]) < cls._DB_CACHE_TTL_SECONDS:
            cached_cv, product_lines, shades, developers, rules = cached[1]
            if excluded_shade_codes:
                shades = [
                    s
                    for s in shades
                    if (getattr(s, "shade_code", "") or "").strip().upper() not in excluded_shade_codes
                ]
            return FormulationEngine.evaluate(
                assessment=assessment,
                target=target,
                manufacturer=manufacturer,
                product_lines=product_lines,
                shades=shades,
                developers=developers,
                rules=rules,
                catalogue_version=cached_cv,
                technique=technique,
            )

        # 2. Fetch product lines
        lines_stmt = select(ProductLine).where(
            ProductLine.manufacturer_id == manufacturer.id,
            ProductLine.market == market,
        )
        lines_res = await db.execute(lines_stmt)
        product_lines = list(lines_res.scalars().all())

        # 3. Fetch verified shades belonging to the active catalogue version
        shades_stmt = (
            select(ManufacturerShade)
            .join(ManufacturerProduct)
            .join(ProductLine)
            .where(
                ProductLine.manufacturer_id == manufacturer.id,
                ManufacturerShade.market == market,
                ManufacturerShade.active_status.is_(True),
                ManufacturerShade.verification_status == VerificationStatusEnum.VERIFIED.value,
                ManufacturerShade.catalogue_version_id == catalogue_version.id,
            )
            .options(selectinload(ManufacturerShade.shade_mappings))
        )
        shades_res = await db.execute(shades_stmt)
        shades = list(shades_res.scalars().all())

        # 4. Fetch developers
        devs_stmt = select(Developer).where(
            Developer.manufacturer_id == manufacturer.id,
            Developer.market == market,
        )
        devs_res = await db.execute(devs_stmt)
        developers = list(devs_res.scalars().all())

        # 5. Fetch verified product rules for this manufacturer
        rules_stmt = (
            select(ProductRule)
            .join(ManufacturerProduct, ProductRule.product_id == ManufacturerProduct.id)
            .join(ProductLine, ManufacturerProduct.product_line_id == ProductLine.id)
            .where(
                ProductLine.manufacturer_id == manufacturer.id,
                ProductRule.market == market,
                ProductRule.verification_status == VerificationStatusEnum.VERIFIED,
            )
        )
        rules_res = await db.execute(rules_stmt)
        rules = list(rules_res.scalars().all())

        # Cache unfiltered snapshot for 60s (bounded) so Tier 2 rival scans don't hammer Postgres
        cls._cache_set(
            cache_key,
            now_ts,
            (catalogue_version, product_lines, shades, developers, rules),
        )

        # Apply optional shelf-stock exclusions strictly to this brand
        if excluded_shade_codes:
            shades = [
                s
                for s in shades
                if (getattr(s, "shade_code", "") or "").strip().upper() not in excluded_shade_codes
            ]

        # 6. Run FormulationEngine
        return FormulationEngine.evaluate(
            assessment=assessment,
            target=target,
            manufacturer=manufacturer,
            product_lines=product_lines,
            shades=shades,
            developers=developers,
            rules=rules,
            catalogue_version=catalogue_version,
            technique=technique,
        )
