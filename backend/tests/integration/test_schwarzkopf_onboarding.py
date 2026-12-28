"""Integration tests for Schwarzkopf Professional India in JsonCatalogueStore."""

from __future__ import annotations

from backend.app.catalogue.store import JsonCatalogueStore


def test_schwarzkopf_catalogue_loaded(catalogue_store: JsonCatalogueStore):
    """Verify Schwarzkopf Professional India shades, developers, and mappings."""
    m = catalogue_store.manufacturers_by_slug.get("schwarzkopf-india")
    assert m is not None
    assert m.name == "Schwarzkopf Professional"

    shades = catalogue_store.get_manufacturer_shades(m.id, market="IN")
    assert len(shades) >= 18
    devs = catalogue_store.list_developers(manufacturer_id=m.id, market="IN")
    assert len(devs) == 6  # 4 IGORA Royal Oil Developers + 2 IGORA Vibrance Activator Lotions
    rules = catalogue_store.get_manufacturer_rules(m.id, market="IN")
    assert len(rules) == 6  # 4 IGORA Royal rules + 2 IGORA Vibrance rules

    by_code = {s.shade_code: s for s in shades}

    # Verify shade 7-77 (Copper Extra)
    shade_7_77 = by_code.get("7-77")
    assert shade_7_77 is not None
    assert shade_7_77.shade_name == "Igora Royal 7-77 Medium Blonde Copper Extra"
    assert shade_7_77.manufacturer_tone_code == "77"

    mapping_7_77 = catalogue_store.get_shade_mapping(shade_7_77.id)
    assert mapping_7_77 is not None
    assert mapping_7_77.uhcr_level == 7
    assert mapping_7_77.primary_tone == "COPPER"
    assert mapping_7_77.secondary_tone == "COPPER"
    assert mapping_7_77.tone_intensity == "EXTRA_INTENSE"

    # Verify shade 7-1 (Cendré / Ash)
    shade_7_1 = by_code.get("7-1")
    assert shade_7_1 is not None
    mapping_7_1 = catalogue_store.get_shade_mapping(shade_7_1.id)
    assert mapping_7_1 is not None
    assert mapping_7_1.uhcr_level == 7
    assert mapping_7_1.primary_tone == "ASH"
