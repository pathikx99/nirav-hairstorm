# Physical Hair Swatch Calibration Guide

This project **never fabricates** spectrophotometer CIELAB coordinates. Unmeasured shades honestly display `"Estimated (Provisional Model — Strand Test Mandatory)"` until real lab measurements are added to `data/validation/physical_swatches.json`.

## Current Coverage (Verified)

Run at any time:
```bash
.venv/bin/python scripts/import_physical_swatches.py --coverage
```

| Manufacturer | Measured Swatches | Status |
| :--- | ---: | :--- |
| Wella Professionals | 11 | CALIBRATED |
| L'Oréal Professionnel | 4 | CALIBRATED |
| Alfaparf Milano Professional | 0 | UNCALIBRATED |
| Goldwell Professional | 0 | UNCALIBRATED |
| Keune Haircosmetics | 0 | UNCALIBRATED |
| Matrix Professional | 0 | UNCALIBRATED |
| Proads Professional | 0 | UNCALIBRATED |
| Schwarzkopf Professional | 0 | UNCALIBRATED |

## Required Measurement Protocol

Match `dataset_metadata.instrument_configuration` in `data/validation/physical_swatches.json`:

- **Instrument:** Konica Minolta CM-26dG (or equivalent d/8 sphere)
- **Illuminant / Observer:** D65 / 10°
- **Mode:** SCI (Specular Component Included), MAV 8mm aperture
- **Sample:** Triple-layer aligned dry tress over certified white ceramic tile (L* 98.5)
- **Conditioning:** 21 °C, 50% RH for 24 h

## Priority Shades to Measure First (Per Uncalibrated Brand)

1. Natural depth anchors: Levels `3`, `5`, `6`, `7`, `8`, `9` (`.0` / `N`)
2. Top commercial reflects: `7.1` / `7-1` (Ash), `7.3` / `7-5` (Gold), `7.4` / `7-7` (Copper), `7.43` (Copper Gold)
3. Boosters / correctors (e.g., Alfaparf `7000`, Schwarzkopf `0-22`, Matrix `Blue`)

## CSV Import Format & Commands

Use the exact manufacturer name reported by `--coverage` (e.g., `Matrix Professional`, not `Matrix`):

```csv
manufacturer,product_line,shade_code,shade_name,uhcr_level,primary_tone,secondary_tone,l_star,a_star,b_star
Matrix Professional,SoColor,7N,Medium Blonde,7,NATURAL,,51.20,4.10,16.50
Alfaparf Milano Professional,Evolution of the Color,7,Medium Blonde,7,NATURAL,,50.80,4.30,15.90
```

Validate first (no writes), then import and confirm coverage:

```bash
.venv/bin/python scripts/import_physical_swatches.py path/to/lab_export.csv --dry-run
.venv/bin/python scripts/import_physical_swatches.py path/to/lab_export.csv
.venv/bin/python scripts/import_physical_swatches.py --coverage
```

Once imported, exact non-fallback formulations for those shades automatically report `swatch_lab_calibrated: true` and show the emerald **`✓ Lab-Calibrated Swatch`** pill in Step 3 (`lab_measurement.status` stays `PROVISIONAL` because live on-head predictions remain theoretical simulations).

## Real-World Strand-Test Feedback Loop

Use `scripts/calibration_feedback.py` to log verified salon strand tests, track per-brand residuals (`ΔL*`, `Δa*`, `Δb*`, `ΔE₀₀`), and export measured outcomes to the CSV format above:

```bash
.venv/bin/python scripts/calibration_feedback.py --status
.venv/bin/python scripts/calibration_feedback.py --residuals
.venv/bin/python scripts/calibration_feedback.py --log \
  --manufacturer "Schwarzkopf Professional" --product-line "Igora Royal" \
  --shade-code "7-1" --shade-name "Medium Blonde Cendré" \
  --uhcr-level 7 --primary-tone ASH --l-star 50.8 --a-star 1.4 --b-star 13.6
.venv/bin/python scripts/calibration_feedback.py --export-csv /tmp/strand_export.csv
.venv/bin/python scripts/import_physical_swatches.py /tmp/strand_export.csv --dry-run
```
