"""
Formulation Service — Version 1.0.

Orchestrates formulation evaluation workflows for both PREFERRED_MANUFACTURER
and CROSS_BRAND_COMPARISON modes. Loads versioned catalogues, executes the
FormulationEngine, and formats standardized responses.
"""

from __future__ import annotations

from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.app.catalogue.store import CatalogueVersionRecord, JsonCatalogueStore
from backend.app.formulation.engine import FormulationEngine
from backend.app.formulation.enums import (
    FormulationResultStatusEnum,
    ProcessModeEnum,
    ServiceClassificationEnum,
)
from backend.app.formulation.schemas import (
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
    """Domain service managing formulation execution against manufacturer databases."""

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

            return await cls._evaluate_single_manufacturer(
                assessment=assessment,
                target=target,
                manufacturer=mfg,
                market=request.market,
                technique=request.technique.value if request.technique else None,
                db=db,
            )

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
    async def _evaluate_single_manufacturer(
        cls,
        assessment: HairAssessmentInput,
        target: TargetColourInput,
        manufacturer: Any,
        market: str,
        db: JsonCatalogueStore | AsyncSession,
        technique: str | None = None,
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

        # 1. Fetch published catalogue version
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
