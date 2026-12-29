"""Unit tests for scripts/calibration_feedback.py CLI helpers."""

from __future__ import annotations

import csv
import json
import sys
from argparse import Namespace
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts import calibration_feedback as cf  # noqa: E402


def _make_log_args(**overrides: object) -> Namespace:
    defaults: dict[str, object] = {
        "manufacturer": "Wella Professionals",
        "product_line": "Koleston Perfect",
        "shade_code": "7/0",
        "shade_name": "Medium Blonde",
        "uhcr_level": 7,
        "primary_tone": "NATURAL",
        "secondary_tone": "",
        "start_level": 7,
        "developer_pct": 6.0,
        "grey_percentage": 0.0,
        "l_star": 49.0,
        "a_star": 3.0,
        "b_star": 19.0,
        "notes": "unit-test row",
    }
    defaults.update(overrides)
    return Namespace(**defaults)


def test_calibration_feedback_log_validation_and_roundtrip(tmp_path: Path) -> None:
    log_path = tmp_path / "strand_test_log.jsonl"
    out_csv = tmp_path / "exported_swatches.csv"

    # Reject unknown manufacturer without creating the log file
    rc_bad_brand = cf.cmd_log(_make_log_args(manufacturer="No Such Brand"), log_path)
    assert rc_bad_brand == 1
    assert not log_path.exists()

    # Reject invalid CIELAB coordinates (L* > 100)
    rc_bad_lab = cf.cmd_log(_make_log_args(l_star=125.0), log_path)
    assert rc_bad_lab == 1
    assert not log_path.exists()

    # Log a valid real-format row to tmp_path only
    rc_ok = cf.cmd_log(_make_log_args(), log_path)
    assert rc_ok == 0
    lines = log_path.read_text(encoding="utf-8").splitlines()
    assert len(lines) == 1
    row = json.loads(lines[0])
    assert row["manufacturer"] == "Wella Professionals"
    assert row["measured_lab"] == [49.0, 3.0, 19.0]
    assert len(row["predicted_lab"]) == 3
    assert row["delta_e00"] >= 0.0

    # Status, residuals, and export-csv succeed on tmp log
    assert cf.cmd_status(log_path) == 0
    assert cf.cmd_residuals(log_path) == 0
    assert cf.cmd_export_csv(log_path, out_csv) == 0
    with out_csv.open(encoding="utf-8", newline="") as fh:
        exported = list(csv.DictReader(fh))
    assert len(exported) == 1
    assert exported[0]["manufacturer"] == "Wella Professionals"
    assert exported[0]["shade_code"] == "7/0"
    assert exported[0]["l_star"] == "49.0"
    assert exported[0]["a_star"] == "3.0"
    assert exported[0]["b_star"] == "19.0"
