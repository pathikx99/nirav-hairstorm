"""Unit tests for physical swatch CSV importer validation."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path


def test_import_physical_swatches_csv_validation(tmp_path: Path):
    script_path = Path(__file__).resolve().parents[3] / "scripts" / "import_physical_swatches.py"
    spec = importlib.util.spec_from_file_location("import_physical_swatches", script_path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    prod_swatches = Path(__file__).resolve().parents[3] / "data" / "validation" / "physical_swatches.json"
    swatch_copy = tmp_path / "swatches.json"
    swatch_copy.write_text(prod_swatches.read_text(encoding="utf-8"), encoding="utf-8")

    # Valid CSV dry-run succeeds
    valid_csv = tmp_path / "valid.csv"
    valid_csv.write_text(
        "manufacturer,product_line,shade_code,shade_name,uhcr_level,primary_tone,secondary_tone,l_star,a_star,b_star\n"
        "Matrix Professional,SoColor,7N,Medium Blonde,7,NATURAL,,51.2,4.1,16.5\n",
        encoding="utf-8",
    )
    assert mod.import_csv(valid_csv, swatch_path=swatch_copy, dry_run=True) == 0

    # Invalid L* (>100) rejected without modifying file
    bad_csv = tmp_path / "bad.csv"
    bad_csv.write_text(
        "manufacturer,product_line,shade_code,shade_name,uhcr_level,primary_tone,secondary_tone,l_star,a_star,b_star\n"
        "Matrix Professional,SoColor,7N,Medium Blonde,7,NATURAL,,140.0,4.1,16.5\n",
        encoding="utf-8",
    )
    assert mod.import_csv(bad_csv, swatch_path=swatch_copy, dry_run=False) == 1
    assert len(json.loads(swatch_copy.read_text(encoding="utf-8"))["swatches"]) == 15
