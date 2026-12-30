#!/usr/bin/env python3
"""
Real-World Salon Strand-Test Feedback & Per-Brand Calibration Residuals CLI.

Closes the physical-accuracy loop without fabricating measurements:
  1. --status         Per-brand swatch coverage vs catalog size + logged trial counts
  2. --log            Append one real strand-test outcome to data/validation/strand_test_log.jsonl
  3. --residuals      Compute per-brand (ΔL*, Δa*, Δb*, ΔE₀₀) residuals vs KM model
  4. --export-csv     Export measured strand-test rows to import_physical_swatches.py CSV format
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.catalogue.store import JsonCatalogueStore  # noqa: E402
from backend.app.universal_colour.colour_science import (  # noqa: E402
    ciede2000,
    validate_lab_values,
)
from backend.app.universal_colour.kubelka_munk import estimate_shade_cielab  # noqa: E402

SWATCH_PATH = ROOT / "data" / "validation" / "physical_swatches.json"
DEFAULT_LOG_PATH = ROOT / "data" / "validation" / "strand_test_log.jsonl"


def _load_log(log_path: Path) -> list[dict[str, Any]]:
    if not log_path.exists():
        return []
    entries: list[dict[str, Any]] = []
    for line in log_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        entries.append(json.loads(line))
    return entries


def cmd_status(log_path: Path) -> int:
    store = JsonCatalogueStore.get()
    store.ensure_loaded()
    sw_payload = json.loads(SWATCH_PATH.read_text(encoding="utf-8"))
    sw_counts: dict[tuple[str, str], int] = {}
    for sw in sw_payload.get("swatches", []):
        key = (
            str(sw.get("manufacturer", "")).strip(),
            str(sw.get("product_line", "")).strip(),
        )
        sw_counts[key] = sw_counts.get(key, 0) + 1

    log_entries = _load_log(log_path)
    log_counts: dict[tuple[str, str], int] = {}
    for row in log_entries:
        key = (
            str(row.get("manufacturer", "")).strip(),
            str(row.get("product_line", "")).strip(),
        )
        log_counts[key] = log_counts.get(key, 0) + 1

    print(
        f"Calibration Status ({len(sw_payload.get('swatches', []))} physical swatches, "
        f"{len(log_entries)} logged strand tests):"
    )
    rows: list[tuple[str, str, int, int, int]] = []
    for pl in store.product_lines.values():
        mfg = store.manufacturers.get(pl.manufacturer_id)
        if not mfg:
            continue
        product_ids = {p.id for p in store.products.values() if p.product_line_id == pl.id}
        shades_n = sum(1 for s in store.shades.values() if s.product_id in product_ids)
        if shades_n == 0:
            continue
        key = (mfg.name.strip(), pl.name.strip())
        rows.append((key[0], key[1], sw_counts.get(key, 0), shades_n, log_counts.get(key, 0)))

    for mfg_name, line_name, sw_n, shades_n, lg_n in sorted(rows):
        pct = (100.0 * sw_n / shades_n) if shades_n else 0.0
        label = f"{mfg_name} — {line_name}"
        print(f"  - {label:60s}: {sw_n:2d}/{shades_n:3d} ({pct:4.1f}%) swatches | {lg_n:2d} logged tests")
    return 0


def cmd_residuals(log_path: Path) -> int:
    sw_payload = json.loads(SWATCH_PATH.read_text(encoding="utf-8"))
    by_line: dict[tuple[str, str], list[tuple[float, float, float, float]]] = {}

    for sw in sw_payload.get("swatches", []):
        lab = sw.get("cielab") or {}
        if not all(k in lab for k in ("l_star", "a_star", "b_star")):
            continue
        pred = estimate_shade_cielab(
            level=int(sw.get("uhcr_level", 7)),
            primary_tone=str(sw.get("primary_tone", "NATURAL")).upper(),
            secondary_tone=sw.get("secondary_tone"),
            illuminant="D65",
        )
        ml = float(lab["l_star"])
        ma = float(lab["a_star"])
        mb = float(lab["b_star"])
        de = ciede2000(*pred, ml, ma, mb)
        key = (
            str(sw.get("manufacturer", "Unknown")).strip(),
            str(sw.get("product_line", "")).strip(),
        )
        by_line.setdefault(key, []).append((ml - pred[0], ma - pred[1], mb - pred[2], de))

    for row in _load_log(log_path):
        ml_raw = row.get("measured_lab")
        pl_raw = row.get("predicted_lab")
        if not (isinstance(ml_raw, list) and len(ml_raw) == 3 and isinstance(pl_raw, list) and len(pl_raw) == 3):
            continue
        ml, ma, mb = (float(x) for x in ml_raw)
        pl, pa, pb = (float(x) for x in pl_raw)
        de = ciede2000(pl, pa, pb, ml, ma, mb)
        key = (
            str(row.get("manufacturer", "Unknown")).strip(),
            str(row.get("product_line", "")).strip(),
        )
        by_line.setdefault(key, []).append((ml - pl, ma - pa, mb - pb, de))

    if not by_line:
        print("No measured CIELAB entries found for residual computation.")
        return 0

    print("Per-Product-Line CIELAB Residuals (Measured - Model):")
    for mfg_name, line_name in sorted(by_line):
        items = by_line[(mfg_name, line_name)]
        n = len(items)
        avg_dl = sum(x[0] for x in items) / n
        avg_da = sum(x[1] for x in items) / n
        avg_db = sum(x[2] for x in items) / n
        avg_de = sum(x[3] for x in items) / n
        label = f"{mfg_name} — {line_name}" if line_name else mfg_name
        print(
            f"  - {label:60s} (n={n:2d}): ΔL*={avg_dl:+5.2f} Δa*={avg_da:+5.2f} Δb*={avg_db:+5.2f} | mean ΔE₀₀={avg_de:.2f}"
        )
    return 0


def cmd_log(args: argparse.Namespace, log_path: Path) -> int:
    store = JsonCatalogueStore.get()
    store.ensure_loaded()
    known_names = {m.name for m in store.manufacturers.values()}
    if args.manufacturer not in known_names:
        print(f"Unknown manufacturer '{args.manufacturer}'. Valid: {sorted(known_names)}", file=sys.stderr)
        return 1
    if not validate_lab_values(args.l_star, args.a_star, args.b_star):
        print("Invalid measured CIELAB values (expected L* 0..100, a*/b* -128..127).", file=sys.stderr)
        return 1

    pred = estimate_shade_cielab(
        level=args.uhcr_level,
        primary_tone=args.primary_tone.upper(),
        secondary_tone=args.secondary_tone.upper() if args.secondary_tone else None,
        illuminant="D65",
    )
    entry = {
        "logged_at": dt.datetime.now(dt.UTC).isoformat(),
        "manufacturer": args.manufacturer,
        "product_line": args.product_line,
        "shade_code": args.shade_code.strip(),
        "shade_name": args.shade_name.strip(),
        "uhcr_level": int(args.uhcr_level),
        "primary_tone": args.primary_tone.upper(),
        "secondary_tone": args.secondary_tone.upper() if args.secondary_tone else None,
        "start_level": int(args.start_level),
        "developer_pct": float(args.developer_pct),
        "grey_percentage": float(args.grey_percentage),
        "measured_lab": [round(args.l_star, 2), round(args.a_star, 2), round(args.b_star, 2)],
        "predicted_lab": [round(pred[0], 2), round(pred[1], 2), round(pred[2], 2)],
        "delta_e00": round(ciede2000(*pred, args.l_star, args.a_star, args.b_star), 2),
        "notes": args.notes or "",
    }
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with log_path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(entry) + "\n")
    print(f"Logged strand test for {args.manufacturer} {args.shade_code} (ΔE₀₀={entry['delta_e00']:.2f}) -> {log_path}")
    return 0


def cmd_export_csv(log_path: Path, out_csv: Path) -> int:
    rows = _load_log(log_path)
    out_csv.parent.mkdir(parents=True, exist_ok=True)
    fields = [
        "manufacturer",
        "product_line",
        "shade_code",
        "shade_name",
        "uhcr_level",
        "primary_tone",
        "secondary_tone",
        "l_star",
        "a_star",
        "b_star",
    ]
    written = 0
    with out_csv.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=fields)
        writer.writeheader()
        for row in rows:
            ml = row.get("measured_lab")
            if not (isinstance(ml, list) and len(ml) == 3):
                continue
            writer.writerow(
                {
                    "manufacturer": row["manufacturer"],
                    "product_line": row["product_line"],
                    "shade_code": row["shade_code"],
                    "shade_name": row.get("shade_name", row["shade_code"]),
                    "uhcr_level": row["uhcr_level"],
                    "primary_tone": row["primary_tone"],
                    "secondary_tone": row.get("secondary_tone") or "",
                    "l_star": ml[0],
                    "a_star": ml[1],
                    "b_star": ml[2],
                }
            )
            written += 1
    print(f"Exported {written} measured row(s) to {out_csv}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Real-world strand-test calibration feedback CLI.")
    parser.add_argument("--log-file", type=Path, default=DEFAULT_LOG_PATH)
    sub = parser.add_mutually_exclusive_group(required=True)
    sub.add_argument("--status", action="store_true")
    sub.add_argument("--residuals", action="store_true")
    sub.add_argument("--export-csv", type=Path)
    sub.add_argument("--log", action="store_true")

    parser.add_argument("--manufacturer", type=str)
    parser.add_argument("--product-line", type=str, default="")
    parser.add_argument("--shade-code", type=str, default="")
    parser.add_argument("--shade-name", type=str, default="")
    parser.add_argument("--uhcr-level", type=int, default=7)
    parser.add_argument("--primary-tone", type=str, default="NATURAL")
    parser.add_argument("--secondary-tone", type=str, default="")
    parser.add_argument("--start-level", type=int, default=7)
    parser.add_argument("--developer-pct", type=float, default=6.0)
    parser.add_argument("--grey-percentage", type=float, default=0.0)
    parser.add_argument("--l-star", type=float, default=50.0)
    parser.add_argument("--a-star", type=float, default=0.0)
    parser.add_argument("--b-star", type=float, default=0.0)
    parser.add_argument("--notes", type=str, default="")

    args = parser.parse_args()
    if args.status:
        return cmd_status(args.log_file)
    if args.residuals:
        return cmd_residuals(args.log_file)
    if args.export_csv is not None:
        return cmd_export_csv(args.log_file, args.export_csv)
    return cmd_log(args, args.log_file)


if __name__ == "__main__":
    raise SystemExit(main())
