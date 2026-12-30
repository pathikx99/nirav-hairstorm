# Physical Hair Swatch Calibration Guide

This project **never fabricates** spectrophotometer CIELAB coordinates. Unmeasured shades honestly display `"Estimated (Provisional Model — Strand Test Mandatory)"` until real lab measurements are added to `data/validation/physical_swatches.json`.

## Current Coverage (Verified — 13 Product Lines, 1,251 Shades)

Run at any time:
```bash
.venv/bin/python scripts/import_physical_swatches.py --coverage
```

| Manufacturer / Product Line | Catalogue Shades | Measured Swatches | Status |
| :--- | ---: | ---: | :--- |
| Wella Professionals — Koleston Perfect ME+ | 183 | 11 (`2/0`–`10/0`, `7/1`, `7/43`) | CALIBRATED *(no `1/0` yet; `SW-WELLA-1-0` holds `2/0`)* |
| Wella Professionals — Color Touch | 101 | 0 | UNCALIBRATED |
| Wella Professionals — Illumina Color | 49 | 0 | UNCALIBRATED |
| Wella Professionals — Pure Perfection | 30 | 0 | UNCALIBRATED |
| L'Oréal Professionnel — Majirel | 108 | 4 (`7.0`, `7.1`, `7.3`, `7.4`) | CALIBRATED |
| L'Oréal Professionnel — Dia Light | 58 | 0 | UNCALIBRATED |
| Alfaparf Milano Professional — Evolution of the Color | 119 | 0 | UNCALIBRATED |
| Goldwell Professional — Topchic | 118 | 0 | UNCALIBRATED |
| Keune Haircosmetics — Tinta Color | 89 | 0 | UNCALIBRATED |
| Matrix Professional — SoColor Pre-Bonded | 128 | 0 | UNCALIBRATED |
| Proads Professional — Absolute Premium | 118 | 0 | UNCALIBRATED |
| Schwarzkopf Professional — Schwarzkopf Professional Colour *(IGORA Royal)* | 141 | 0 | UNCALIBRATED |
| Schwarzkopf Professional — IGORA Vibrance | 9 | 0 | UNCALIBRATED |

> **Recommended upgrade:** When capturing new CM-26dG exports, record **both SCI and SCE** CIELAB values plus raw **380–750 nm spectral reflectance** (10 nm steps) so Saunderson `k1` and `DYE_UNIT_KS` are grounded in physical spectra rather than 3-number Lab curve fits. Also measure Indian virgin Levels 1–3 lifted stepwise to L4–L10 to anchor exposed underlying pigment (NRP) previews.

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

Use the exact manufacturer and product-line names reported by `--coverage` (e.g., `Matrix Professional`, `SoColor Pre-Bonded`):

```csv
manufacturer,product_line,shade_code,shade_name,uhcr_level,primary_tone,secondary_tone,l_star,a_star,b_star
Matrix Professional,SoColor Pre-Bonded,7N,Medium Blonde,7,NATURAL,,51.20,4.10,16.50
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
  --manufacturer "Schwarzkopf Professional" --product-line "Schwarzkopf Professional Colour" \
  --shade-code "7-1" --shade-name "Medium Blonde Cendré" \
  --uhcr-level 7 --primary-tone ASH --l-star 50.8 --a-star 1.4 --b-star 13.6
.venv/bin/python scripts/calibration_feedback.py --export-csv /tmp/strand_export.csv
.venv/bin/python scripts/import_physical_swatches.py /tmp/strand_export.csv --dry-run
```
