"""Calibrate smooth, physically non-negative 38-band Kubelka-Munk DYE_UNIT_KS curves.

Targets:
- All 15 Konica Minolta CM-26dG swatches in data/validation/physical_swatches.json (weighted 5x).
- Perceptually aligned salon hair target curves from frontend/services/hairColorimetryService.ts
  for tones without physical measurements (VIOLET, PEARL, BEIGE, MAHOGANY, BLUE, GREEN, YELLOW, ORANGE, PINK).
"""

from __future__ import annotations

import json
import math
import re
from pathlib import Path

from backend.app.universal_colour.colour_science import ciede2000
from backend.app.universal_colour.kubelka_munk import (
    _LEVEL_DYE_LOAD,
    DYE_UNIT_KS,
    SUBSTRATE_REFLECTANCE,
    WAVELENGTHS,
    apply_saunderson_spectrum,
    calculate_spectrum_ks,
    calculate_spectrum_reflectance,
    spectral_to_cielab,
)

ROOT = Path(__file__).resolve().parents[1]
ALL_TONES = (
    "NATURAL",
    "ASH",
    "GOLD",
    "COPPER",
    "RED",
    "VIOLET",
    "PEARL",
    "BEIGE",
    "MAHOGANY",
    "BLUE",
    "GREEN",
    "YELLOW",
    "ORANGE",
    "PINK",
)
# Refit ALL 14 curves against the corrected CIE 1964 10-degree observer
PRESERVE_EXISTING: set[str] = set()
# Sharper smooth RBF centers across 380-750 nm capture real organic dye absorption bands
CENTERS = [390, 422, 454, 486, 518, 550, 582, 614, 646, 678, 710, 742]
SIGMA = 28.0
BASIS = [[math.exp(-0.5 * ((w - c) / SIGMA) ** 2) for w in WAVELENGTHS] for c in CENTERS]
SUB_KS = {lvl: calculate_spectrum_ks(SUBSTRATE_REFLECTANCE[lvl]) for lvl in range(1, 11)}


def _hex_to_lab(hex_str: str) -> tuple[float, float, float]:
    h = hex_str.lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))

    def lin(c: float) -> float:
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    r, g, b = lin(r), lin(g), lin(b)
    x = r * 0.4124564 + g * 0.3575761 + b * 0.1804375
    y = r * 0.2126729 + g * 0.7151522 + b * 0.0721750
    z = r * 0.0193339 + g * 0.1191920 + b * 0.9503041

    def f(t: float) -> float:
        return t ** (1.0 / 3.0) if t > 0.008856451679 else 7.787037 * t + 16.0 / 116.0

    fx, fy, fz = f(x / 0.95047), f(y / 1.0), f(z / 1.08883)
    return (116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz))


def load_targets() -> tuple[dict[str, dict[int, tuple[float, float, float]]], set[tuple[str, int]]]:
    txt = (ROOT / "frontend/services/hairColorimetryService.ts").read_text(encoding="utf-8")
    targets: dict[str, dict[int, tuple[float, float, float]]] = {}
    for tone in ALL_TONES:
        m = re.search(rf"  {tone}:\s*\{{.*?levels:\s*\{{(.*?)\n    \}},", txt, re.S)
        assert m is not None, f"Missing tone {tone} in hairColorimetryService.ts"
        targets[tone] = {}
        for lm in re.finditer(r'(\d+):\s*\{\s*base:\s*"(#[0-9a-fA-F]{6})"', m.group(1)):
            targets[tone][int(lm.group(1))] = _hex_to_lab(lm.group(2))

    swatches = json.loads((ROOT / "data/validation/physical_swatches.json").read_text(encoding="utf-8"))["swatches"]
    phys: dict[tuple[str, int], list[tuple[float, float, float]]] = {}
    for sw in swatches:
        if sw.get("secondary_tone") is None:
            lab = sw["cielab"]
            phys.setdefault((sw["primary_tone"].upper(), int(sw["uhcr_level"])), []).append(
                (float(lab["l_star"]), float(lab["a_star"]), float(lab["b_star"]))
            )
    for (tn, lv), labs in phys.items():
        targets[tn][lv] = (
            sum(x[0] for x in labs) / len(labs),
            sum(x[1] for x in labs) / len(labs),
            sum(x[2] for x in labs) / len(labs),
        )
    return targets, set(phys.keys())


# Balanced per-tone peak K/S caps keep multi-tube mixing optical potency physically proportionate
# (e.g. Pearl/Beige never overpower Ash/Blue when blended).
TONE_MAX_KS: dict[str, float] = {
    "PEARL": 10.0,
    "BEIGE": 6.5,
    "BLUE": 9.0,
    "GREEN": 12.0,
    "YELLOW": 12.0,
    "ORANGE": 16.0,
    "PINK": 16.0,
    "RED": 22.0,
    "VIOLET": 16.0,
    "MAHOGANY": 16.0,
    "NATURAL": 14.0,
    "ASH": 14.0,
    "GOLD": 14.0,
    "COPPER": 16.0,
}


def curve_from_params(params: list[float], max_ks: float = 14.0) -> list[float]:
    out = [0.005] * 38
    for k, wk in enumerate(params):
        if wk > 0.0:
            bk = BASIS[k]
            for i in range(38):
                out[i] += wk * bk[i]
    return [min(max_ks, v) for v in out]


def eval_curve(
    tone: str,
    curve: list[float],
    targets: dict[str, dict[int, tuple[float, float, float]]],
    phys_keys: set[tuple[str, int]],
) -> float:
    err = 0.0
    for lvl in range(2, 10):
        load = _LEVEL_DYE_LOAD[lvl]
        tot_ks = [SUB_KS[lvl][i] + load * curve[i] for i in range(38)]
        refl = apply_saunderson_spectrum(calculate_spectrum_reflectance(tot_ks))
        pred = spectral_to_cielab(refl, "D65")
        tgt = targets[tone][lvl]
        de = ciede2000(*tgt, *pred)
        w = 8.0 if (tone, lvl) in phys_keys else (2.0 if 5 <= lvl <= 8 else (1.2 if lvl in (4, 9) else 0.7))
        err += w * (de * de)
    # Regularize curvature / peak spikes to keep metamerism and mixing curves smooth
    for i in range(1, 37):
        d2 = curve[i - 1] - 2.0 * curve[i] + curve[i + 1]
        err += 0.015 * d2 * d2
    return err


def fit_tone(
    tone: str,
    targets: dict[str, dict[int, tuple[float, float, float]]],
    phys_keys: set[tuple[str, int]],
) -> list[float]:
    max_ks = TONE_MAX_KS.get(tone, 14.0)
    params = [0.4] * len(CENTERS)
    best = eval_curve(tone, curve_from_params(params, max_ks), targets, phys_keys)
    for step in (3.0, 1.5, 0.75, 0.35, 0.15, 0.06, 0.02):
        improved = True
        iters = 0
        while improved and iters < 25:
            improved = False
            iters += 1
            for k in range(len(CENTERS)):
                for d in (step, -step):
                    cand = max(0.0, min(max_ks, params[k] + d))
                    if cand == params[k]:
                        continue
                    old = params[k]
                    params[k] = cand
                    val = eval_curve(tone, curve_from_params(params, max_ks), targets, phys_keys)
                    if val + 1e-6 < best:
                        best = val
                        improved = True
                    else:
                        params[k] = old
    return [round(v, 4) for v in curve_from_params(params, max_ks)]


def main() -> None:
    targets, phys_keys = load_targets()
    fitted: dict[str, list[float]] = {}
    for tone in ALL_TONES:
        curve = list(DYE_UNIT_KS[tone]) if tone in PRESERVE_EXISTING else fit_tone(tone, targets, phys_keys)
        fitted[tone] = curve
        des: list[tuple[int, float, tuple[float, float, float], tuple[float, float, float]]] = []
        for lvl in range(1, 11):
            load = _LEVEL_DYE_LOAD[lvl]
            refl = apply_saunderson_spectrum(
                calculate_spectrum_reflectance([SUB_KS[lvl][i] + load * curve[i] for i in range(38)])
            )
            pred = spectral_to_cielab(refl, "D65")
            tgt = targets[tone][lvl]
            des.append((lvl, ciede2000(*tgt, *pred), pred, tgt))
        mean_29 = sum(x[1] for x in des[1:9]) / 8.0
        max_29 = max(des[1:9], key=lambda x: x[1])
        l8 = des[7]
        tag = "KEPT" if tone in PRESERVE_EXISTING else "FIT "
        print(
            f"[{tag}] {tone:9s} | mean(L2-9)={mean_29:5.2f} | max={max_29[1]:5.2f}@L{max_29[0]} "
            f"| L8 pred=({l8[2][0]:4.1f},{l8[2][1]:+5.1f},{l8[2][2]:+5.1f}) "
            f"tgt=({l8[3][0]:4.1f},{l8[3][1]:+5.1f},{l8[3][2]:+5.1f})"
        )

    out_path = ROOT / "scripts/_calibrated_dye_ks.json"
    out_path.write_text(json.dumps(fitted, indent=2), encoding="utf-8")
    print(f"\nWrote {out_path}")


if __name__ == "__main__":
    main()
