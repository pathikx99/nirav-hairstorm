"""Integration tests for Brand Data Expansion in JsonCatalogueStore:
- Alfaparf Milano Professional (Evolution of the Color)
- Proads Professional (Absolute Premium Permanent Hair Color)
- Wella Professionals expansions (Illumina Color & Pure Perfection)
"""

from __future__ import annotations

from backend.app.catalogue.store import JsonCatalogueStore


def _find_shade(store: JsonCatalogueStore, slug: str, shade_code: str):
    mfg = store.manufacturers_by_slug[slug]
    prod_ids = {p.id for p in store.list_manufacturer_products(mfg.id)}
    return next(
        (
            s
            for s in store.shades.values()
            if s.product_id in prod_ids and s.shade_code == shade_code and s.market == "IN"
        ),
        None,
    )


def test_alfaparf_catalogue_loaded(catalogue_store: JsonCatalogueStore):
    """Verify Alfaparf Milano Professional India is loaded in JsonCatalogueStore."""
    m = catalogue_store.manufacturers_by_slug.get("alfaparf-milano-india")
    assert m is not None
    assert m.name == "Alfaparf Milano Professional"
    assert m.country_of_origin == "Italy"

    shades = catalogue_store.get_manufacturer_shades(m.id, market="IN")
    assert len(shades) == 119

    # Verify shade 7.32 (Medium Golden Irisé Blonde)
    shade_7_32 = _find_shade(catalogue_store, "alfaparf-milano-india", "7.32")
    assert shade_7_32 is not None
    assert "Golden" in (shade_7_32.shade_name or "")
    assert shade_7_32.manufacturer_tone_code == "32"
    mapping_7_32 = catalogue_store.get_shade_mapping(shade_7_32.id)
    assert mapping_7_32 is not None
    assert mapping_7_32.uhcr_level == 7
    assert mapping_7_32.primary_tone == "GOLD"
    assert mapping_7_32.secondary_tone == "VIOLET"

    # Verify Platinum shade 11.11 (Platinum Intense Ash)
    shade_11_11 = _find_shade(catalogue_store, "alfaparf-milano-india", "11.11")
    assert shade_11_11 is not None
    mapping_11_11 = catalogue_store.get_shade_mapping(shade_11_11.id)
    assert mapping_11_11 is not None
    assert mapping_11_11.uhcr_level == 10
    assert mapping_11_11.primary_tone == "ASH"
    assert mapping_11_11.secondary_tone is None
    assert mapping_11_11.tone_intensity == "INTENSE"
    assert mapping_11_11.colour_family == "HIGH_LIFT"

    devs = catalogue_store.list_developers(manufacturer_id=m.id, market="IN")
    assert len(devs) == 5
    dev_names = {d.product_name for d in devs}
    assert any("Oxid'o 10 Vol" in name for name in dev_names)
    assert any("Oxid'o 20 Vol" in name for name in dev_names)
    assert any("Oxid'o 30 Vol" in name for name in dev_names)
    assert any("Oxid'o 40 Vol" in name for name in dev_names)

    rules = catalogue_store.get_manufacturer_rules(m.id, market="IN")
    assert len(rules) == 5


def test_proads_catalogue_loaded(catalogue_store: JsonCatalogueStore):
    """Verify Proads Professional India is loaded in JsonCatalogueStore."""
    m = catalogue_store.manufacturers_by_slug.get("proads-professional-india")
    assert m is not None
    assert m.name == "Proads Professional"

    shades = catalogue_store.get_manufacturer_shades(m.id, market="IN")
    assert len(shades) == 118

    shade_6_13 = _find_shade(catalogue_store, "proads-professional-india", "6.13")
    assert shade_6_13 is not None
    assert shade_6_13.manufacturer_tone_code == "13"
    mapping_6_13 = catalogue_store.get_shade_mapping(shade_6_13.id)
    assert mapping_6_13 is not None
    assert mapping_6_13.uhcr_level == 6
    assert mapping_6_13.primary_tone == "ASH"
    assert mapping_6_13.secondary_tone == "GOLD"

    shade_13_00 = _find_shade(catalogue_store, "proads-professional-india", "13.00")
    assert shade_13_00 is not None
    mapping_13_00 = catalogue_store.get_shade_mapping(shade_13_00.id)
    assert mapping_13_00 is not None
    assert mapping_13_00.uhcr_level == 10
    assert mapping_13_00.colour_family == "HIGH_LIFT"

    devs = catalogue_store.list_developers(manufacturer_id=m.id, market="IN")
    assert len(devs) == 4
    rules = catalogue_store.get_manufacturer_rules(m.id, market="IN")
    assert len(rules) == 4


def test_wella_brand_expansions_loaded(catalogue_store: JsonCatalogueStore):
    """Verify Illumina Color and Pure Perfection are loaded under Wella Professionals."""
    wella = catalogue_store.manufacturers_by_slug["wella-india"]

    shade_10_81 = _find_shade(catalogue_store, "wella-india", "10/81")
    assert shade_10_81 is not None
    mapping_10_81 = catalogue_store.get_shade_mapping(shade_10_81.id)
    assert mapping_10_81 is not None
    assert mapping_10_81.uhcr_level == 10
    assert mapping_10_81.primary_tone == "PEARL"
    assert mapping_10_81.secondary_tone == "ASH"

    lines = catalogue_store.list_product_lines(wella.id, market="IN")
    line_names = {line.name for line in lines}
    assert "Illumina Color" in line_names
    assert "Pure Perfection" in line_names
    assert "Koleston Perfect ME+" in line_names
    assert len(lines) == 5
