"""Unit tests for the Deterministic Formulation Engine."""

from decimal import Decimal
from uuid import uuid4

from backend.app.catalogue.store import (
    CatalogueVersionRecord as CatalogueVersion,
)
from backend.app.catalogue.store import (
    DeveloperRecord as Developer,
)
from backend.app.catalogue.store import (
    ManufacturerProductRecord as ManufacturerProduct,
)
from backend.app.catalogue.store import (
    ManufacturerRecord as Manufacturer,
)
from backend.app.catalogue.store import (
    ManufacturerShadeRecord as ManufacturerShade,
)
from backend.app.catalogue.store import (
    ProductLineRecord as ProductLine,
)
from backend.app.catalogue.store import (
    ProductRuleRecord as ProductRule,
)
from backend.app.catalogue.store import (
    ShadeMappingRecord as ShadeMapping,
)
from backend.app.formulation.engine import FormulationEngine
from backend.app.formulation.enums import (
    FormulationResultStatusEnum,
    SafetyStatusEnum,
    ServiceClassificationEnum,
)
from backend.app.formulation.schemas import (
    ClientHistoryInput,
    HairAssessmentInput,
    HairRegionInput,
    TargetColourInput,
)
from backend.app.manufacturers.enums import (
    CatalogueStatusEnum,
    ManufacturerStatusEnum,
    ProductTypeEnum,
    ServiceTypeEnum,
    VerificationStatusEnum,
)
from backend.app.universal_colour.enums import (
    HairRegionEnum,
    MeasurementStatusEnum,
    ToneFamilyEnum,
    UniversalLevel,
)


def _build_mock_wella_context():
    mfg = Manufacturer(
        id=uuid4(),
        name="Wella Professionals",
        slug="wella-professionals-test",
        country_of_origin="Germany",
        supported_markets={"IN": True},
        website=None,
        status=ManufacturerStatusEnum.ACTIVE.value,
    )
    cat_ver = CatalogueVersion(
        id=uuid4(),
        manufacturer_id=mfg.id,
        market="IN",
        version="1.0",
        status=CatalogueStatusEnum.PUBLISHED.value,
    )
    prod_line = ProductLine(
        id=uuid4(),
        manufacturer_id=mfg.id,
        name="Koleston Perfect ME+",
        service_type=ServiceTypeEnum.PERMANENT_COLOUR.value,
        market="IN",
        status=ManufacturerStatusEnum.ACTIVE.value,
        catalogue_version_id=cat_ver.id,
    )
    product = ManufacturerProduct(
        id=uuid4(),
        product_line_id=prod_line.id,
        product_name="Koleston Perfect ME+ Crème",
        product_code="KP-ME-PLUS",
        product_type=ProductTypeEnum.COLOUR.value,
        market="IN",
        active_status=True,
        source_document_id=None,
        verification_status=VerificationStatusEnum.VERIFIED.value,
    )

    # Shades
    # 7/0 Pure Natural
    shade_7_0 = ManufacturerShade(
        id=uuid4(),
        product_id=product.id,
        shade_code="7/0",
        shade_name="Medium Blonde Pure Natural",
        manufacturer_depth="7",
        manufacturer_tone_code="0",
        manufacturer_family="Pure Naturals",
        original_description=None,
        market="IN",
        active_status=True,
        catalogue_version_id=cat_ver.id,
        source_document_id=None,
        verification_status=VerificationStatusEnum.VERIFIED.value,
    )
    shade_7_0.shade_mappings = [
        ShadeMapping(
            id=uuid4(),
            manufacturer_shade_id=shade_7_0.id,
            uhcr_level=7,
            primary_tone="NATURAL",
            secondary_tone=None,
            tone_intensity="STANDARD",
            colour_family=None,
            mapping_method="MANUAL",
            mapping_confidence=Decimal("1.0"),
            verification_status=VerificationStatusEnum.VERIFIED.value,
            evidence_reference=None,
        )
    ]

    # 7/43 Vibrant Reds / Copper Gold
    shade_7_43 = ManufacturerShade(
        id=uuid4(),
        product_id=product.id,
        shade_code="7/43",
        shade_name="Medium Blonde Red Gold",
        manufacturer_depth="7",
        manufacturer_tone_code="43",
        manufacturer_family="Vibrant Reds",
        original_description=None,
        market="IN",
        active_status=True,
        catalogue_version_id=cat_ver.id,
        source_document_id=None,
        verification_status=VerificationStatusEnum.VERIFIED.value,
    )
    shade_7_43.shade_mappings = [
        ShadeMapping(
            id=uuid4(),
            manufacturer_shade_id=shade_7_43.id,
            uhcr_level=7,
            primary_tone="COPPER",
            secondary_tone="GOLD",
            tone_intensity="STANDARD",
            colour_family=None,
            mapping_method="MANUAL",
            mapping_confidence=Decimal("1.0"),
            verification_status=VerificationStatusEnum.VERIFIED.value,
            evidence_reference=None,
        )
    ]

    # Special Mix 0/43
    shade_0_43 = ManufacturerShade(
        id=uuid4(),
        product_id=product.id,
        shade_code="0/43",
        shade_name="Special Mix Red Gold",
        manufacturer_depth="0",
        manufacturer_tone_code="43",
        manufacturer_family="Special Mix",
        original_description=None,
        market="IN",
        active_status=True,
        catalogue_version_id=cat_ver.id,
        source_document_id=None,
        verification_status=VerificationStatusEnum.VERIFIED.value,
    )
    shade_0_43.shade_mappings = [
        ShadeMapping(
            id=uuid4(),
            manufacturer_shade_id=shade_0_43.id,
            uhcr_level=0,
            primary_tone="COPPER",
            secondary_tone="GOLD",
            tone_intensity="EXTRA_INTENSE",
            colour_family=None,
            mapping_method="MANUAL",
            mapping_confidence=Decimal("1.0"),
            verification_status=VerificationStatusEnum.VERIFIED.value,
            evidence_reference=None,
        )
    ]

    # Lightener (Blondor)
    blondor_shade = ManufacturerShade(
        id=uuid4(),
        product_id=product.id,
        shade_code="BLONDOR-MBP",
        shade_name="Blondor Multi-Blonde Powder",
        manufacturer_depth="",
        manufacturer_tone_code="",
        manufacturer_family="Blondor",
        original_description=None,
        market="IN",
        active_status=True,
        catalogue_version_id=cat_ver.id,
        source_document_id=None,
        verification_status=VerificationStatusEnum.VERIFIED.value,
    )
    blondor_shade.shade_mappings = []

    shades = [shade_7_0, shade_7_43, shade_0_43, blondor_shade]

    # Developers
    devs = [
        Developer(
            id=uuid4(),
            manufacturer_id=mfg.id,
            product_id=product.id,
            product_name="Welloxon Perfect 1.9%",
            concentration_percent=Decimal("1.9"),
            concentration_type="PERCENTAGE",
            intended_use={"volumes": 6},
            market="IN",
            source_document_id=None,
            verification_status=VerificationStatusEnum.VERIFIED.value,
        ),
        Developer(
            id=uuid4(),
            manufacturer_id=mfg.id,
            product_id=product.id,
            product_name="Welloxon Perfect 6%",
            concentration_percent=Decimal("6.0"),
            concentration_type="PERCENTAGE",
            intended_use={"volumes": 20},
            market="IN",
            source_document_id=None,
            verification_status=VerificationStatusEnum.VERIFIED.value,
        ),
        Developer(
            id=uuid4(),
            manufacturer_id=mfg.id,
            product_id=product.id,
            product_name="Welloxon Perfect 9%",
            concentration_percent=Decimal("9.0"),
            concentration_type="PERCENTAGE",
            intended_use={"volumes": 30},
            market="IN",
            source_document_id=None,
            verification_status=VerificationStatusEnum.VERIFIED.value,
        ),
        Developer(
            id=uuid4(),
            manufacturer_id=mfg.id,
            product_id=product.id,
            product_name="Welloxon Perfect 12%",
            concentration_percent=Decimal("12.0"),
            concentration_type="PERCENTAGE",
            intended_use={"volumes": 40},
            market="IN",
            source_document_id=None,
            verification_status=VerificationStatusEnum.VERIFIED.value,
        ),
    ]

    rules = [
        ProductRule(
            id=uuid4(),
            product_id=product.id,
            market="IN",
            service_type="PERMANENT_COLOUR",
            rule_type="MIXING_RATIO",
            conditions={},
            actions={"mixing_ratio": {"colour_parts": 1.0, "developer_parts": 1.0}},
            priority=0,
            source_document_id=None,
            source_section=None,
            verification_status=VerificationStatusEnum.VERIFIED.value,
            rule_version="1.0",
        )
    ]

    return mfg, [prod_line], shades, devs, rules, cat_ver


def test_formulation_engine_blocked_by_allergy():
    mfg, lines, shades, devs, rules, cat_ver = _build_mock_wella_context()

    assessment = HairAssessmentInput(
        history=ClientHistoryInput(has_allergy_history=True),  # Allergy reported!
        roots=HairRegionInput(region=HairRegionEnum.ROOTS, observed_level=UniversalLevel(5)),
        mid_lengths=HairRegionInput(
            region=HairRegionEnum.MID_LENGTHS, observed_level=UniversalLevel(5)
        ),
        ends=HairRegionInput(region=HairRegionEnum.ENDS, observed_level=UniversalLevel(5)),
    )
    target = TargetColourInput(
        universal_level=UniversalLevel(7),
        primary_tone=ToneFamilyEnum.COPPER,
        secondary_tone=ToneFamilyEnum.GOLD,
    )

    res = FormulationEngine.evaluate(
        assessment=assessment,
        target=target,
        manufacturer=mfg,
        product_lines=lines,
        shades=shades,
        developers=devs,
        rules=rules,
        catalogue_version=cat_ver,
    )

    assert res.status == FormulationResultStatusEnum.BLOCKED
    assert len(res.stages) == 0  # Principle 6: Zero executable stages when blocked!
    assert any(c.status == SafetyStatusEnum.BLOCKED for c in res.safety_checks)


def test_formulation_engine_virgin_hair_lifting():
    mfg, lines, shades, devs, rules, cat_ver = _build_mock_wella_context()

    # Virgin level 4 targeting level 7 Copper Gold (3 levels of lift)
    assessment = HairAssessmentInput(
        history=ClientHistoryInput(patch_test_completed_48h=True),
        roots=HairRegionInput(region=HairRegionEnum.ROOTS, observed_level=UniversalLevel(4)),
        mid_lengths=HairRegionInput(
            region=HairRegionEnum.MID_LENGTHS, observed_level=UniversalLevel(4)
        ),
        ends=HairRegionInput(region=HairRegionEnum.ENDS, observed_level=UniversalLevel(4)),
    )
    target = TargetColourInput(
        universal_level=UniversalLevel(7),
        primary_tone=ToneFamilyEnum.COPPER,
        secondary_tone=ToneFamilyEnum.GOLD,
    )

    res = FormulationEngine.evaluate(
        assessment=assessment,
        target=target,
        manufacturer=mfg,
        product_lines=lines,
        shades=shades,
        developers=devs,
        rules=rules,
        catalogue_version=cat_ver,
    )

    assert res.status == FormulationResultStatusEnum.ELIGIBLE_FOR_REVIEW
    assert res.service_classification == ServiceClassificationEnum.LIFTING
    assert len(res.stages) == 1
    st = res.stages[0]
    # 3 levels of lift requires 12% (40 Vol) developer
    assert st.developer.concentration_percent == Decimal("12.0")
    assert st.mixing_ratio_text == "1:1"
    # Target shade 7/43 was matched
    assert st.products[0].shade_code == "7/43"


def test_formulation_engine_grey_coverage_50_percent():
    mfg, lines, shades, devs, rules, cat_ver = _build_mock_wella_context()

    # Level 7 target with 50% grey hair at roots
    assessment = HairAssessmentInput(
        history=ClientHistoryInput(patch_test_completed_48h=True),
        roots=HairRegionInput(
            region=HairRegionEnum.ROOTS,
            observed_level=UniversalLevel(6),
            grey_percentage=Decimal("50.0"),  # 50% white hair
        ),
        mid_lengths=HairRegionInput(
            region=HairRegionEnum.MID_LENGTHS, observed_level=UniversalLevel(6)
        ),
        ends=HairRegionInput(region=HairRegionEnum.ENDS, observed_level=UniversalLevel(6)),
    )
    target = TargetColourInput(
        universal_level=UniversalLevel(7),
        primary_tone=ToneFamilyEnum.COPPER,
        secondary_tone=ToneFamilyEnum.GOLD,
    )

    res = FormulationEngine.evaluate(
        assessment=assessment,
        target=target,
        manufacturer=mfg,
        product_lines=lines,
        shades=shades,
        developers=devs,
        rules=rules,
        catalogue_version=cat_ver,
    )

    assert res.status == FormulationResultStatusEnum.ELIGIBLE_FOR_REVIEW
    st = res.stages[0]
    # Should contain BOTH Pure Natural (7/0) and Fashion Shade (7/43) in 1:1 proportion (30g each)
    prod_codes = {p.shade_code for p in st.products}
    assert "7/0" in prod_codes
    assert "7/43" in prod_codes
    pure_nat_comp = [p for p in st.products if p.shade_code == "7/0"][0]
    assert pure_nat_comp.is_pure_natural is True
    assert pure_nat_comp.parts == Decimal("0.5")


def test_formulation_engine_multi_stage_for_precoloured_hair():
    mfg, lines, shades, devs, rules, cat_ver = _build_mock_wella_context()

    # Previously coloured hair at level 5 targeting level 7
    # "Color does not lift color" -> requires multi-stage (lightener stage 1 + toner stage 2)
    assessment = HairAssessmentInput(
        history=ClientHistoryInput(patch_test_completed_48h=True),
        roots=HairRegionInput(
            region=HairRegionEnum.ROOTS,
            observed_level=UniversalLevel(5),
            existing_artificial_colour=True,
        ),
        mid_lengths=HairRegionInput(
            region=HairRegionEnum.MID_LENGTHS,
            observed_level=UniversalLevel(5),
            existing_artificial_colour=True,
        ),
        ends=HairRegionInput(
            region=HairRegionEnum.ENDS,
            observed_level=UniversalLevel(5),
            existing_artificial_colour=True,
        ),
    )
    target = TargetColourInput(
        universal_level=UniversalLevel(7),
        primary_tone=ToneFamilyEnum.COPPER,
        secondary_tone=ToneFamilyEnum.GOLD,
    )

    res = FormulationEngine.evaluate(
        assessment=assessment,
        target=target,
        manufacturer=mfg,
        product_lines=lines,
        shades=shades,
        developers=devs,
        rules=rules,
        catalogue_version=cat_ver,
    )

    assert res.service_classification == ServiceClassificationEnum.MULTI_STAGE_PROCESS
    assert len(res.stages) == 2
    assert res.stages[0].service_type == ServiceClassificationEnum.LIGHTENING
    assert res.stages[0].developer.concentration_percent == Decimal("6.0")  # max 6% on scalp
    assert res.stages[1].service_type == ServiceClassificationEnum.TONING
    assert res.stages[1].products[0].shade_code == "7/43"


def test_formulation_engine_emits_spectral_prediction_and_zonal_grey_parity():
    """Verify Kubelka-Munk PredictedResult population and multi-bowl grey blending on ends."""
    mfg, lines, shades, devs, rules, cat_ver = _build_mock_wella_context()

    # Virgin Level 5 roots with 0% grey, Level 7 bleached ends with 60% grey targeting Level 7/43
    assessment = HairAssessmentInput(
        history=ClientHistoryInput(patch_test_completed_48h=True),
        roots=HairRegionInput(
            region=HairRegionEnum.ROOTS,
            observed_level=UniversalLevel(5),
            grey_percentage=0,
        ),
        mid_lengths=HairRegionInput(
            region=HairRegionEnum.MID_LENGTHS,
            observed_level=UniversalLevel(5),
            grey_percentage=60,
        ),
        ends=HairRegionInput(
            region=HairRegionEnum.ENDS,
            observed_level=UniversalLevel(7),
            grey_percentage=60,
        ),
    )
    target = TargetColourInput(
        universal_level=UniversalLevel(7),
        primary_tone=ToneFamilyEnum.COPPER,
        secondary_tone=ToneFamilyEnum.GOLD,
    )

    res = FormulationEngine.evaluate(
        assessment=assessment,
        target=target,
        manufacturer=mfg,
        product_lines=lines,
        shades=shades,
        developers=devs,
        rules=rules,
        catalogue_version=cat_ver,
    )

    assert res.status == FormulationResultStatusEnum.ELIGIBLE_FOR_REVIEW
    assert res.predicted_result.lab_measurement is not None
    assert res.predicted_result.lab_measurement.status == MeasurementStatusEnum.PROVISIONAL
    assert res.predicted_result.predicted_delta_e00 is not None
    assert res.predicted_result.metamerism_risk in ("LOW", "MODERATE", "HIGH")

    # Mid-lengths & Ends bowls with 60% grey must ALSO include Pure Natural (7/0), not just Bowl 1
    non_root_stages = [
        st for st in res.stages
        if any(r in (HairRegionEnum.MID_LENGTHS, HairRegionEnum.ENDS) for r in st.target_regions)
        and HairRegionEnum.ROOTS not in st.target_regions
    ]
    assert len(non_root_stages) >= 1
    for st in non_root_stages:
        assert "7/0" in {p.shade_code for p in st.products}


def test_formulation_engine_blocks_magma_on_scalp_under_principle6():
    """Verify SafetyValidationService.validate_product_and_application_rules blocks Magma on-scalp."""
    mfg, lines, shades, devs, rules, cat_ver = _build_mock_wella_context()
    # Replace lightener shade with Wella Magma (strictly off-scalp highlight product)
    shades[3].shade_code = "MAGMA-LIGHTENER"
    shades[3].shade_name = "Wella Magma Lightener Powder"

    assessment = HairAssessmentInput(
        history=ClientHistoryInput(patch_test_completed_48h=True),
        roots=HairRegionInput(
            region=HairRegionEnum.ROOTS,
            observed_level=UniversalLevel(5),
            existing_artificial_colour=True,
            is_on_scalp=True,
        ),
        mid_lengths=HairRegionInput(
            region=HairRegionEnum.MID_LENGTHS,
            observed_level=UniversalLevel(5),
            existing_artificial_colour=True,
            is_on_scalp=False,
        ),
        ends=HairRegionInput(
            region=HairRegionEnum.ENDS,
            observed_level=UniversalLevel(5),
            existing_artificial_colour=True,
            is_on_scalp=False,
        ),
    )
    target = TargetColourInput(
        universal_level=UniversalLevel(7),
        primary_tone=ToneFamilyEnum.COPPER,
        secondary_tone=ToneFamilyEnum.GOLD,
    )

    res = FormulationEngine.evaluate(
        assessment=assessment,
        target=target,
        manufacturer=mfg,
        product_lines=lines,
        shades=shades,
        developers=devs,
        rules=rules,
        catalogue_version=cat_ver,
    )

    assert res.status == FormulationResultStatusEnum.BLOCKED
    assert res.stages == []
    assert any(c.check_code == "SAFETY_MAGMA_ON_SCALP" and c.status == SafetyStatusEnum.BLOCKED for c in res.safety_checks)


def test_formulation_engine_closest_shade_fallback_avoids_xx_placeholder():
    """Verify missing exact level+tone resolves closest real shade and labels it clearly instead of 9/xx."""
    mfg, lines, shades, devs, rules, cat_ver = _build_mock_wella_context()

    # Request Level 9 COPPER (mock Wella context has 7/43 COPPER/GOLD and 7/0, 9/0 etc., no 9/4)
    assessment = HairAssessmentInput(
        history=ClientHistoryInput(patch_test_completed_48h=True),
        roots=HairRegionInput(region=HairRegionEnum.ROOTS, observed_level=UniversalLevel(5)),
        mid_lengths=HairRegionInput(region=HairRegionEnum.MID_LENGTHS, observed_level=UniversalLevel(5)),
        ends=HairRegionInput(region=HairRegionEnum.ENDS, observed_level=UniversalLevel(5)),
    )
    target = TargetColourInput(
        universal_level=UniversalLevel(9),
        primary_tone=ToneFamilyEnum.COPPER,
        secondary_tone=None,
    )

    res = FormulationEngine.evaluate(
        assessment=assessment,
        target=target,
        manufacturer=mfg,
        product_lines=lines,
        shades=shades,
        developers=devs,
        rules=rules,
        catalogue_version=cat_ver,
    )

    assert len(res.stages) >= 1
    toner_or_deposit_products = [
        p for st in res.stages for p in st.products if p.product_type in ("SHADE", "MELT_GLAZE")
    ]
    assert len(toner_or_deposit_products) >= 1
    chosen = toner_or_deposit_products[0]
    assert chosen.shade_code != "9/xx"
    is_blended = any("TIER1_SAME_BRAND_BLEND" in st.rules_applied for st in res.stages)
    assert "(Closest Shade)" in (chosen.shade_name or "") or is_blended
    assert "Closest shade" in (chosen.notes or "") or is_blended
    assert any("using closest shade" in w.lower() for w in res.warnings)
