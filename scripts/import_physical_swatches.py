#!/usr/bin/env python3
"""
Merge Konica Minolta CSV lab measurements into data/validation/physical_swatches.json
with strict validation via validate_physical_swatches.py.

Usage:
  .venv/bin/python scripts/import_physical_swatches.py --coverage
  .venv/bin/python scripts/import_physical_swatches.py path/to/lab_export.csv --dry-run
  .venv/bin/python scripts/import_physical_swatches.py path/to/lab_export.csv

Required CSV columns:
  manufacturer,product_line,shade_code,shade_name,uhcr_level,primary_tone,secondary_tone,l_star,a_star,b_star
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))

from validate_physical_swatches import (  # noqa: E402
    SWATCH_PATH,
    load_known_product_lines,
    validate_physical_swatches,
)


def print_coverage(path: Path = SWATCH_PATH) -> int:
    errors, _ = validate_physical_swatches(path)
    if errors:
        print("Validation errors:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1
    payload = json.loads(path.read_text(encoding="utf-8"))
    by_line: dict[tuple[str, str], int] = {}
    for sw in payload.get("swatches", []):
        key = (sw.get("manufacturer", "").strip(), sw.get("product_line", "").strip())
        by_line[key] = by_line.get(key, 0) + 1

    known_lines = load_known_product_lines()
    all_keys = sorted(set(known_lines) | set(by_line.keys()))
    total = sum(by_line.values())
    print(f"Physical Swatch Coverage ({total} measured swatches across {len(all_keys)} product lines):")
    for mfg, line in all_keys:
        c = by_line.get((mfg, line), 0)
        status = "CALIBRATED" if c > 0 else "UNCALIBRATED (0 swatches)"
        label = f"{mfg} — {line}" if line else mfg
        print(f"  - {label}: {c} [{status}]")

    id_warnings: list[str] = []
    for sw in payload.get("swatches", []):
        sid = str(sw.get("swatch_id", "")).strip()
        code = str(sw.get("shade_code", "")).strip()
        code_slug = "".join(ch if ch.isalnum() else "-" for ch in code.upper()).strip("-")
        if sid and code_slug and not sid.upper().endswith(f"-{code_slug}"):
            id_warnings.append(f"{sid} stores shade_code '{code}' (ID suffix does not match shade code)")
    if id_warnings:
        print("Warnings:")
        for w in id_warnings:
            print(f"  - {w}")
    return 0


def _build_swatch_id(mfg: str, product_line: str, code: str) -> str:
    mfg_slug = "".join(ch if ch.isalnum() else "-" for ch in mfg.upper()).strip("-").split("-")[0]
    line_tokens = [tok for tok in "".join(ch if ch.isalnum() else " " for ch in product_line.upper()).split() if tok]
    line_slug = "".join(tok[:3] for tok in line_tokens[:2]) if line_tokens else "STD"
    code_slug = "".join(ch if ch.isalnum() else "-" for ch in code.upper()).strip("-")
    return f"SW-{mfg_slug}-{line_slug}-{code_slug}"


def import_csv(csv_path: Path, swatch_path: Path = SWATCH_PATH, dry_run: bool = False) -> int:
    if not csv_path.exists():
        print(f"Missing CSV file: {csv_path}", file=sys.stderr)
        return 1
    payload = json.loads(swatch_path.read_text(encoding="utf-8"))
    swatches = list(payload.get("swatches", []))
    by_key = {
        (
            s.get("manufacturer", "").strip().lower(),
            s.get("product_line", "").strip().lower(),
            s.get("shade_code", "").strip().upper(),
        ): i
        for i, s in enumerate(swatches)
    }

    added = 0
    updated = 0
    with csv_path.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        required = {
            "manufacturer",
            "product_line",
            "shade_code",
            "shade_name",
            "uhcr_level",
            "primary_tone",
            "l_star",
            "a_star",
            "b_star",
        }
        missing = required - set(reader.fieldnames or [])
        if missing:
            print(f"CSV missing required columns: {sorted(missing)}", file=sys.stderr)
            return 1

        for row in reader:
            mfg = row["manufacturer"].strip()
            line = row["product_line"].strip()
            code = row["shade_code"].strip()
            l_star = round(float(row["l_star"]), 2)
            a_star = round(float(row["a_star"]), 2)
            b_star = round(float(row["b_star"]), 2)
            chroma = round(math.hypot(a_star, b_star), 2)
            hue = round((math.degrees(math.atan2(b_star, a_star)) + 360.0) % 360.0, 2)
            sec_raw = (row.get("secondary_tone") or "").strip().upper()
            entry = {
                "swatch_id": _build_swatch_id(mfg, line, code),
                "manufacturer": mfg,
                "product_line": line,
                "shade_code": code,
                "shade_name": row["shade_name"].strip(),
                "uhcr_level": int(row["uhcr_level"]),
                "primary_tone": row["primary_tone"].strip().upper(),
                "secondary_tone": sec_raw if sec_raw else None,
                "cielab": {"l_star": l_star, "a_star": a_star, "b_star": b_star},
                "cielch": {"chroma_c": chroma, "hue_angle": hue},
                "measurement_status": "VALID",
            }
            key = (mfg.lower(), line.lower(), code.upper())
            if key in by_key:
                # Preserve existing lab swatch_id when updating an already-measured line/shade
                entry["swatch_id"] = swatches[by_key[key]].get("swatch_id") or entry["swatch_id"]
                swatches[by_key[key]] = entry
                updated += 1
            else:
                by_key[key] = len(swatches)
                swatches.append(entry)
                added += 1

    merged = dict(payload)
    merged["swatches"] = swatches

    with tempfile.NamedTemporaryFile("w", suffix=".json", encoding="utf-8", delete=False) as tmp:
        json.dump(merged, tmp, indent=2)
        tmp_path = Path(tmp.name)

    try:
        errors, _ = validate_physical_swatches(tmp_path)
        if errors:
            print("Validation FAILED — refusing to write:", file=sys.stderr)
            for err in errors:
                print(f"  - {err}", file=sys.stderr)
            return 1
        if dry_run:
            print(f"DRY RUN OK: would add {added}, update {updated} swatch(es).")
            return 0
        swatch_path.write_text(tmp_path.read_text(encoding="utf-8"), encoding="utf-8")
        print(f"OK: added {added}, updated {updated} swatch(es) in {swatch_path}.")
        return 0
    finally:
        tmp_path.unlink(missing_ok=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="Import and check physical spectrophotometer swatches.")
    parser.add_argument("csv_path", nargs="?", type=Path, help="Lab CSV export to merge.")
    parser.add_argument("--coverage", action="store_true", help="Print calibrated swatch counts per brand.")
    parser.add_argument("--dry-run", action="store_true", help="Validate without modifying physical_swatches.json.")
    args = parser.parse_args()

    if args.coverage:
        return print_coverage()
    if args.csv_path is None:
        parser.print_help()
        return 1
    return import_csv(args.csv_path, dry_run=args.dry_run)


if __name__ == "__main__":
    raise SystemExit(main())
