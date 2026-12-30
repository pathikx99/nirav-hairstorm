#!/usr/bin/env python3
"""
Validate Konica Minolta physical swatch entries in data/validation/physical_swatches.json.

Checks:
- Required top-level metadata & swatches list
- Unique swatch_id across all entries
- Valid CIELAB bounds (0 <= L* <= 100, -128 <= a*, b* <= 128)
- Valid manufacturer name matching data/manufacturers/ active brands
- Non-empty shade_code and valid measurement_status
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SWATCH_PATH = ROOT / "data" / "validation" / "physical_swatches.json"
MFG_DIR = ROOT / "data" / "manufacturers"
VALID_STATUSES = {"VALID", "PROVISIONAL", "INVALID", "NOT_AVAILABLE"}


def load_known_product_lines() -> list[tuple[str, str]]:
    """Return sorted (manufacturer_name, product_line_name) pairs across all shade-bearing catalogue lines."""
    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))
    from backend.app.catalogue.store import JsonCatalogueStore

    store = JsonCatalogueStore.get()
    store.ensure_loaded()
    lines: set[tuple[str, str]] = set()
    for pl in store.product_lines.values():
        mfg = store.manufacturers.get(pl.manufacturer_id)
        if not mfg:
            continue
        product_ids = {p.id for p in store.products.values() if p.product_line_id == pl.id}
        if not any(s.product_id in product_ids for s in store.shades.values()):
            continue
        lines.add((mfg.name.strip(), pl.name.strip()))
    return sorted(lines)


def load_known_manufacturers() -> set[str]:
    return {mfg for mfg, _ in load_known_product_lines()}


def validate_physical_swatches(
    path: Path = SWATCH_PATH,
) -> tuple[list[str], dict[str, int]]:
    errors: list[str] = []
    counts: dict[str, int] = {}
    line_counts: dict[tuple[str, str], int] = {}

    if not path.exists():
        return [f"Missing file: {path}"], counts

    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        return [f"Invalid JSON in {path}: {exc}"], counts

    swatches = payload.get("swatches")
    if not isinstance(swatches, list) or not swatches:
        return ["'swatches' must be a non-empty list."], counts

    known_mfgs = load_known_manufacturers()
    seen_ids: set[str] = set()
    seen_keys: set[tuple[str, str, str]] = set()

    for idx, sw in enumerate(swatches):
        label = f"swatches[{idx}]"
        if not isinstance(sw, dict):
            errors.append(f"{label}: expected object.")
            continue

        sid = (sw.get("swatch_id") or "").strip()
        if not sid:
            errors.append(f"{label}: missing swatch_id.")
        elif sid in seen_ids:
            errors.append(f"{label}: duplicate swatch_id '{sid}'.")
        seen_ids.add(sid)

        mfg = (sw.get("manufacturer") or "").strip()
        line = (sw.get("product_line") or "").strip()
        if not mfg:
            errors.append(f"{label} ({sid}): missing manufacturer.")
        elif known_mfgs and mfg not in known_mfgs:
            errors.append(f"{label} ({sid}): unknown manufacturer '{mfg}' (known: {sorted(known_mfgs)}).")
        else:
            counts[mfg] = counts.get(mfg, 0) + 1
            line_counts[(mfg, line)] = line_counts.get((mfg, line), 0) + 1

        code = (sw.get("shade_code") or "").strip()
        if not code:
            errors.append(f"{label} ({sid}): missing shade_code.")
        elif mfg:
            tkey = (mfg.lower(), line.lower(), code.upper())
            if tkey in seen_keys:
                errors.append(f"{label} ({sid}): duplicate (manufacturer, product_line, shade_code) '{mfg} / {line} / {code}'.")
            seen_keys.add(tkey)

        lab = sw.get("cielab")
        if not isinstance(lab, dict):
            errors.append(f"{label} ({sid}): missing cielab object.")
        else:
            l_star = lab.get("l_star")
            a_star = lab.get("a_star")
            b_star = lab.get("b_star")
            if not isinstance(l_star, (int, float)) or not (0.0 <= l_star <= 100.0):
                errors.append(f"{label} ({sid}): invalid L* value {l_star!r} (expected 0..100).")
            if not isinstance(a_star, (int, float)) or not (-128.0 <= a_star <= 128.0):
                errors.append(f"{label} ({sid}): invalid a* value {a_star!r} (expected -128..128).")
            if not isinstance(b_star, (int, float)) or not (-128.0 <= b_star <= 128.0):
                errors.append(f"{label} ({sid}): invalid b* value {b_star!r} (expected -128..128).")

        status = (sw.get("measurement_status") or "").strip()
        if status not in VALID_STATUSES:
            errors.append(f"{label} ({sid}): invalid measurement_status '{status}'.")

    return errors, counts


def main() -> int:
    errors, counts = validate_physical_swatches()
    if errors:
        print("FAILED physical_swatches.json validation:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1
    total = sum(counts.values())
    print(f"OK: {total} calibrated physical swatches validated.")
    for mfg, cnt in sorted(counts.items()):
        print(f"  - {mfg}: {cnt}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
