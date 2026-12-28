"""Integration tests for Wella India catalogue loaded via JsonCatalogueStore."""

from __future__ import annotations

from backend.app.catalogue.store import JsonCatalogueStore


def test_wella_india_catalogue_loaded(catalogue_store: JsonCatalogueStore):
    m = catalogue_store.manufacturers_by_slug["wella-india"]
    assert m.name == "Wella Professionals"
    assert m.country_of_origin == "Germany"
    assert m.supported_markets.get("IN") is True
    assert m.status == "ACTIVE"

    cat = catalogue_store.get_catalogue_version(m.id, "IN")
    assert cat is not None
    assert cat.market == "IN"
    assert cat.version == "1.0"
    assert cat.status == "PUBLISHED"

    lines = catalogue_store.list_product_lines(m.id, market="IN")
    assert len(lines) == 5

    shades = catalogue_store.get_manufacturer_shades(m.id, market="IN")
    assert len(shades) >= 140

    by_code = {s.shade_code: s for s in shades}

    # Verify Original Shade Notation Preservation
    for code in ["7/1", "7/0", "12/89", "0/43", "44/0", "99/44", "88/02"]:
        shade = by_code.get(code)
        assert shade is not None, f"Shade {code} should exist verbatim!"
        assert shade.shade_code == code
        mapping = catalogue_store.get_shade_mapping(shade.id)
        assert mapping is not None
        assert 1 <= mapping.uhcr_level <= 10
        assert mapping.verification_status == "VERIFIED"

    # Specific Shade Mapping Checks
    map_7_1 = catalogue_store.get_shade_mapping(by_code["7/1"].id)
    assert map_7_1 is not None
    assert map_7_1.uhcr_level == 7
    assert map_7_1.primary_tone == "ASH"

    map_12_89 = catalogue_store.get_shade_mapping(by_code["12/89"].id)
    assert map_12_89 is not None
    assert map_12_89.uhcr_level == 10
    assert map_12_89.primary_tone == "PEARL"
    assert map_12_89.secondary_tone == "VIOLET"
    assert map_12_89.colour_family == "SPECIAL_BLONDE"

    # Verify Developers Range
    devs = catalogue_store.list_developers(manufacturer_id=m.id, market="IN")
    assert len(devs) >= 8
    dev_names = {d.product_name for d in devs}
    assert "Welloxon Perfect 1.9% (Pastel)" in dev_names
    assert "Welloxon Perfect 6% (20 Vol)" in dev_names
    assert "Welloxon Perfect 9% (30 Vol)" in dev_names
    assert "Welloxon Perfect 12% (40 Vol)" in dev_names
    assert "Blondor Freelights Developer 6% (20 Vol)" in dev_names

    # Verify Blondor Lightening Records
    products = catalogue_store.list_manufacturer_products(m.id)
    lightener_names = {p.product_name for p in products if p.product_type == "LIGHTENER"}
    assert "Blondor Multi-Blonde Powder" in lightener_names
    assert "BlondorPlex" in lightener_names
    assert "Blondor Soft Blonde Cream" in lightener_names
    assert "Blondor Freelights White Lightening Powder" in lightener_names
    assert "Blondor Meches" in lightener_names
    assert "Blondor Extra Cool Blonde" in lightener_names
    assert "Blondor Base Breakers" in lightener_names
    assert "Magma by Blondor" in lightener_names

    # Verify Executable Technical Rules
    rules = catalogue_store.get_manufacturer_rules(m.id, market="IN")
    assert len(rules) >= 14
    rule_types = {r.rule_type for r in rules}
    assert "MIXING_RATIO" in rule_types
    assert "DEVELOPER_COMPATIBILITY" in rule_types
    assert "GREY_COVERAGE" in rule_types
    assert "PROCESSING_TIME" in rule_types
    assert "CONTRAINDICATION" in rule_types

    sb_rule = [
        r
        for r in rules
        if r.conditions.get("product_family") == "Special Blonde" and r.rule_type == "MIXING_RATIO"
    ][0]
    assert sb_rule.actions["mixing_ratio"]["colour_parts"] == 1.0
    assert sb_rule.actions["mixing_ratio"]["developer_parts"] == 2.0

    std_rule = [
        r
        for r in rules
        if r.rule_type == "MIXING_RATIO"
        and "Pure Naturals" in r.conditions.get("product_family_in", [])
    ][0]
    assert std_rule.actions["mixing_ratio"]["colour_parts"] == 1.0
    assert std_rule.actions["mixing_ratio"]["developer_parts"] == 1.0

    fl_rule = [r for r in rules if r.conditions.get("product_code") == "BLONDOR-FL-POWDER"][0]
    assert fl_rule.actions["mandatory_developer"] == "Blondor Freelights Developer"
    assert "Welloxon Perfect" in fl_rule.actions["disallowed_developers"]

    bb_rule = [r for r in rules if r.conditions.get("product_code") == "BLONDOR-BB"][0]
    assert bb_rule.actions["is_blocked"] is True

    magma_rule = [r for r in rules if r.conditions.get("product_code") == "BLONDOR-MAGMA"][0]
    assert magma_rule.actions["is_blocked"] is True
