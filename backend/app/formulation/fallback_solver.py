"""
Tier 1 Same-Brand Multi-Tube Blend Solver.

When a requested target shade is absent from a manufacturer's catalogue, this
solver searches for the closest 2-tube or 3-tube blend strictly WITHIN the same
manufacturer (and preferring the same product line / mixing chemistry).

Never mixes different manufacturers' oxidative colour creams (Principle 4).
Uses 38-band Kubelka-Munk K/S additive mixing and CIEDE2000 perceptual error.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from backend.app.formulation.schemas import TargetColourInput
from backend.app.universal_colour.colour_science import ciede2000
from backend.app.universal_colour.kubelka_munk import (
    DYE_UNIT_KS,
    SUBSTRATE_REFLECTANCE,
    build_tone_dye_fractions,
    calculate_spectrum_ks,
    ks_to_reflectance,
    lookup_physical_swatch_lab,
    spectral_to_cielab,
)

# Practical salon pouring ratios (5% digital-scale increments on a 60g bowl = 3g steps)
_TWO_TUBE_RATIOS: tuple[tuple[float, float], ...] = (
    (0.50, 0.50),
    (0.55, 0.45),
    (0.60, 0.40),
    (0.65, 0.35),
    (0.70, 0.30),
    (0.75, 0.25),
    (0.80, 0.20),
    (0.85, 0.15),
    (0.90, 0.10),
    (0.45, 0.55),
    (0.40, 0.60),
    (0.35, 0.65),
    (0.30, 0.70),
    (0.25, 0.75),
    (0.20, 0.80),
    (0.15, 0.85),
    (0.10, 0.90),
)

_THREE_TUBE_RATIOS: tuple[tuple[float, float, float], ...] = (
    (0.34, 0.33, 0.33),
    (0.40, 0.30, 0.30),
    (0.40, 0.40, 0.20),
    (0.45, 0.35, 0.20),
    (0.50, 0.30, 0.20),
    (0.50, 0.25, 0.25),
    (0.55, 0.25, 0.20),
    (0.60, 0.25, 0.15),
    (0.60, 0.20, 0.20),
)

# Micro-dose fractions for same-brand / same-service-type corrector tubes (0/xx: 3g–6g per 60g bowl)
_CORRECTOR_MICRO_DOSES: tuple[float, ...] = (0.05, 0.08, 0.10)

# Allowed adjacent tone families per target so we never invent bogus mixes (e.g. GOLD+COPPER for PINK)
_CHROMA_COMPATIBLE_TONES: dict[str, set[str]] = {
    "PINK": {"PINK", "RED", "VIOLET", "MAHOGANY", "PEARL"},
    "RED": {"RED", "MAHOGANY", "COPPER", "ORANGE", "PINK", "VIOLET"},
    "VIOLET": {"VIOLET", "PEARL", "MAHOGANY", "RED", "BLUE", "PINK"},
    "BLUE": {"BLUE", "ASH", "PEARL", "VIOLET", "GREEN"},
    "GREEN": {"GREEN", "ASH", "BLUE", "BEIGE", "GOLD"},
    "PEARL": {"PEARL", "ASH", "VIOLET", "BLUE", "BEIGE"},
    "ASH": {"ASH", "BLUE", "PEARL", "GREEN", "NATURAL", "BEIGE"},
    "COPPER": {"COPPER", "ORANGE", "GOLD", "RED", "YELLOW", "MAHOGANY"},
    "ORANGE": {"ORANGE", "COPPER", "GOLD", "RED", "YELLOW"},
    "GOLD": {"GOLD", "YELLOW", "COPPER", "BEIGE", "NATURAL", "ORANGE"},
    "YELLOW": {"YELLOW", "GOLD", "BEIGE", "NATURAL", "COPPER"},
    "MAHOGANY": {"MAHOGANY", "RED", "VIOLET", "COPPER", "NATURAL"},
    "BEIGE": {"BEIGE", "NATURAL", "GOLD", "ASH", "PEARL"},
}
# Max allowed CIEDE2000 for a Tier 1 blend to be considered useful
MAX_ACCEPTABLE_BLEND_DELTA_E = 5.5
# Minimum ΔE00 improvement required over the single closest shade before recommending a multi-tube mix
MIN_IMPROVEMENT_OVER_SINGLE = 0.5
# Never exceed ±2 levels between mixed tubes and target (prevents unnatural black+platinum fakes)
MAX_LEVEL_SPREAD = 2
# Threshold above which Tier 2 whole-bowl Brand 2 recommendation is highlighted even with a blend
BRAND_SWITCH_DELTA_E_THRESHOLD = 4.0


@dataclass(frozen=True)
class SameBrandBlendPlan:
    """Result of evaluating single vs 2-3 tube blends within one brand."""

    components: list[tuple[Any, float]]  # (ManufacturerShade, weight_fraction summing to 1.0)
    blend_delta_e00: float
    single_closest_shade: Any | None
    single_closest_delta_e00: float
    is_multi_tube: bool
    reason: str


def _is_additive_or_lightener(shade: Any) -> bool:
    code = (getattr(shade, "shade_code", "") or "").strip()
    name = (getattr(shade, "shade_name", "") or "").lower()
    if code.startswith(("0/", "0-", "0.")) or code in ("000SSS", "0SP", "Pastelfier"):
        return True
    if any(tok in name for tok in ("blondor", "lighten", "bleach", "special mix", "corrector", "mix tone", "booster", "clear")):
        return True
    mappings = getattr(shade, "shade_mappings", None) or []
    if mappings:
        fam = (getattr(mappings[0], "colour_family", None) or "").upper()
        if fam in ("CORRECTOR", "SPECIAL_MIX", "LIGHTENER"):
            return True
    return False


def _spec_ks_for_tone(
    level: int,
    primary: str,
    secondary: str | None,
    intensity: str,
) -> list[float]:
    lvl = max(1, min(10, int(level)))
    sub_ks = calculate_spectrum_ks(SUBSTRATE_REFLECTANCE.get(lvl, SUBSTRATE_REFLECTANCE[5]))
    dye_fracs = build_tone_dye_fractions(lvl, primary, secondary, intensity)
    mix_ks = list(sub_ks)
    for dye, conc in dye_fracs.items():
        if conc <= 0.0:
            continue
        unit_ks = DYE_UNIT_KS.get(dye.upper(), DYE_UNIT_KS["NATURAL"])
        for idx in range(len(mix_ks)):
            mix_ks[idx] += conc * unit_ks[idx]
    return mix_ks


def _candidate_ks_spectrum(shade: Any) -> list[float]:
    """Computes the 38-band Kubelka-Munk K/S spectrum for a standalone shade."""
    m = shade.shade_mappings[0]
    return _spec_ks_for_tone(
        level=int(m.uhcr_level),
        primary=str(m.primary_tone),
        secondary=str(m.secondary_tone) if m.secondary_tone else None,
        intensity=str(getattr(m, "tone_intensity", None) or "STANDARD"),
    )


def _ks_to_lab(ks_spectrum: list[float]) -> tuple[float, float, float]:
    r_spec = [ks_to_reflectance(v) for v in ks_spectrum]
    return spectral_to_cielab(r_spec, illuminant="D65")


def _is_corrector_tube(shade: Any) -> bool:
    """Returns True for pigmented Special Mix / Corrector tubes (excluding clear/pastelfier/lighteners)."""
    code = (getattr(shade, "shade_code", "") or "").strip().upper()
    name = (getattr(shade, "shade_name", "") or "").lower()
    if code in ("0/00", "0-00", "0.00", "000SSS", "0SP", "PASTELFIER"):
        return False
    if any(tok in name for tok in ("blondor", "lighten", "bleach", "clear")):
        return False
    mappings = getattr(shade, "shade_mappings", None) or []
    if not mappings:
        return False
    fam = (getattr(mappings[0], "colour_family", None) or "").upper()
    if fam == "LIGHTENER":
        return False
    return code.startswith(("0/", "0-", "0.")) or fam in ("CORRECTOR", "SPECIAL_MIX")


def _line_name(shade: Any) -> str | None:
    prod = getattr(shade, "product", None)
    pline = getattr(prod, "product_line", None) if prod else None
    name = getattr(pline, "name", None) if pline else None
    return str(name) if name else None


def _service_type(shade: Any) -> str:
    prod = getattr(shade, "product", None)
    pline = getattr(prod, "product_line", None) if prod else None
    svc = getattr(pline, "service_type", None) if pline else None
    if svc is not None and hasattr(svc, "value"):
        svc = svc.value
    return str(svc or "PERMANENT_COLOUR").upper()


def _line_key(shade: Any) -> str:
    prod = getattr(shade, "product", None)
    pl_id = getattr(prod, "product_line_id", None) if prod else None
    if pl_id is not None:
        return str(pl_id)
    src = getattr(shade, "source_document_id", None)
    if src is not None:
        return f"src:{src}"
    return f"pid:{getattr(shade, 'product_id', 'default')}"


def _target_ks_spectrum(target: TargetColourInput) -> list[float]:
    return _spec_ks_for_tone(
        level=int(target.universal_level),
        primary=target.primary_tone.value,
        secondary=target.secondary_tone.value if target.secondary_tone else None,
        intensity=target.tone_intensity.value if target.tone_intensity else "STANDARD",
    )


def _mix_ks_spectra(spectra: list[list[float]], weights: tuple[float, ...]) -> list[float]:
    n_bands = len(spectra[0])
    out = [0.0] * n_bands
    for idx in range(n_bands):
        acc = 0.0
        for s_idx, spec in enumerate(spectra):
            acc += weights[s_idx] * spec[idx]
        out[idx] = acc
    return out


def _ciede(lab1: tuple[float, float, float], lab2: tuple[float, float, float]) -> float:
    return float(ciede2000(lab1[0], lab1[1], lab1[2], lab2[0], lab2[1], lab2[2]))


def _refine_weights_1g(
    spectra: list[list[float]],
    init_weights: tuple[float, ...],
    target_lab: tuple[float, float, float],
    bowl_grams: int = 60,
    min_grams: int = 2,
    max_corr_grams: int | None = None,
) -> tuple[tuple[float, ...], float]:
    """Deterministic coordinate-descent refinement in 1g steps on a 60g bowl."""
    n = len(spectra)
    grams = [max(min_grams, int(round(w * bowl_grams))) for w in init_weights]
    diff = bowl_grams - sum(grams)
    if diff != 0:
        idx_max = max(range(n), key=lambda i: grams[i])
        grams[idx_max] = max(min_grams, grams[idx_max] + diff)

    def _eval_g(g_list: list[int]) -> float:
        w = tuple(g / bowl_grams for g in g_list)
        return _ciede(_ks_to_lab(_mix_ks_spectra(spectra, w)), target_lab)

    best_de = _eval_g(grams)
    improved = True
    iters = 0
    while improved and iters < 40:
        improved = False
        iters += 1
        for i in range(n):
            for j in range(n):
                if i == j or grams[j] <= min_grams:
                    continue
                if max_corr_grams is not None and i == n - 1 and grams[i] >= max_corr_grams:
                    continue
                cand = list(grams)
                cand[i] += 1
                cand[j] -= 1
                de = _eval_g(cand)
                if de + 0.005 < best_de:
                    grams = cand
                    best_de = de
                    improved = True
    return (tuple(round(g / bowl_grams, 4) for g in grams), round(best_de, 2))


def solve_same_brand_blend(
    shades: list[Any],
    target: TargetColourInput,
    prefer_highlift: bool = False,
    manufacturer_name: str = "",
) -> SameBrandBlendPlan | None:
    """
    Finds the best same-brand 2-tube or 3-tube Kubelka-Munk blend matching ``target``.

    Returns ``None`` if the brand has no usable standalone shades.
    Returns a single-tube plan when no multi-tube blend improves meaningfully
    over the single closest shade.
    """
    target_lvl = int(target.universal_level)
    target_ks = _target_ks_spectrum(target)
    target_lab = _ks_to_lab(target_ks)

    # Gather eligible standalone shades within ±2 levels
    eligible: list[tuple[float, Any, list[float], tuple[float, float, float], str]] = []
    seen_codes: set[tuple[str, str]] = set()
    for s in shades:
        if _is_additive_or_lightener(s) or not getattr(s, "shade_mappings", None):
            continue
        code = (getattr(s, "shade_code", "") or "").strip()
        lk = _line_key(s)
        if not code or (lk, code) in seen_codes:
            continue
        m = s.shade_mappings[0]
        lvl = int(m.uhcr_level)
        if abs(lvl - target_lvl) > MAX_LEVEL_SPREAD:
            continue
        fam = (getattr(m, "colour_family", None) or "").upper()
        is_hl = fam in ("SPECIAL_BLONDE", "HIGH_LIFT") or any(
            code.startswith(pre) for pre in ("12/", "12-", "11.", "12.", "13.")
        )
        if is_hl and not prefer_highlift:
            continue
        if fam == "PASTEL" and not prefer_highlift:
            continue

        seen_codes.add((lk, code))
        ks = _candidate_ks_spectrum(s)
        # Prefer lab-measured spectrophotometer coordinates scoped strictly by product line
        measured_lab = (
            lookup_physical_swatch_lab(
                manufacturer_name=manufacturer_name,
                shade_code=code,
                product_line=_line_name(s),
            )
            if manufacturer_name
            else None
        )
        lab = (
            (float(measured_lab[0]), float(measured_lab[1]), float(measured_lab[2]))
            if measured_lab is not None
            else _ks_to_lab(ks)
        )
        de = _ciede(lab, target_lab)
        eligible.append((de, s, ks, lab, _line_key(s)))

    if not eligible:
        return None

    eligible.sort(key=lambda item: item[0])
    single_de, single_shade, _, _, single_line = eligible[0]

    # When target is a chromatic hue (e.g. PINK, BLUE, GREEN), require at least one
    # component of any candidate blend to belong to the compatible tone family so we
    # never fabricate a bogus cross-family mix (like Gold + Copper for Pink).
    req_primary = target.primary_tone.value
    compat_set = _CHROMA_COMPATIBLE_TONES.get(req_primary)

    # Build a compact, tone-diverse candidate pool strictly within the same service_type
    # (never mix permanent 1:1 ammonia creams with demi-permanent 1:2 emulsions in one bowl).
    single_svc = _service_type(single_shade)
    same_svc = [c for c in eligible if _service_type(c[1]) == single_svc]
    same_line = [c for c in same_svc if c[4] == single_line]
    search_source = same_line if len(same_line) >= 4 else (same_svc if same_svc else eligible)

    # Prioritize pure single-tone shades (cleanest blend building blocks) inside each (level, primary_tone) bucket
    # using consistent K/S-space distance so measured SCI swatches are never penalized against un-corrected K/S spectra.
    pool: list[tuple[float, Any, list[float], tuple[float, float, float], str]] = []
    per_tone_level: dict[tuple[int, str], int] = {}
    ordered_source = sorted(
        search_source,
        key=lambda e: (
            _ciede(_ks_to_lab(e[2]), target_lab)
            + (0.0 if not e[1].shade_mappings[0].secondary_tone else 0.35)
        ),
    )
    for entry in ordered_source:
        m = entry[1].shade_mappings[0]
        if compat_set is not None and str(m.primary_tone) not in compat_set and (
            not m.secondary_tone or str(m.secondary_tone) not in compat_set
        ):
            continue
        bucket = (int(m.uhcr_level), str(m.primary_tone))
        if per_tone_level.get(bucket, 0) >= 4:
            continue
        per_tone_level[bucket] = per_tone_level.get(bucket, 0) + 1
        pool.append(entry)
        if len(pool) >= 36:
            break

    # If brand has <2 compatible tones, stay with single closest (let Tier 2 suggest Brand 2!)
    if len(pool) < 2:
        single_de_rounded = round(single_de, 2)
        return SameBrandBlendPlan(
            components=[(single_shade, 1.0)],
            blend_delta_e00=single_de_rounded,
            single_closest_shade=single_shade,
            single_closest_delta_e00=single_de_rounded,
            is_multi_tube=False,
            reason=(
                f"Brand lacks compatible L{target_lvl} {req_primary} tubes to blend cleanly — "
                f"using closest single shade {single_shade.shade_code} (ΔE₀₀ {single_de_rounded:.1f})."
            ),
        )

    # ── 2-tube search ────────────────────────────────────────────────────────
    best_score = float("inf")
    best_plan: tuple[list[tuple[Any, float]], float] | None = None

    for i in range(len(pool)):
        _, s1, ks1, _, line1 = pool[i]
        lvl1 = int(s1.shade_mappings[0].uhcr_level)
        for j in range(i + 1, len(pool)):
            _, s2, ks2, _, line2 = pool[j]
            lvl2 = int(s2.shade_mappings[0].uhcr_level)
            if abs(lvl1 - lvl2) > MAX_LEVEL_SPREAD:
                continue
            cross_line_penalty = 0.40 if line1 != line2 else 0.0
            allowed_tones = {
                target.primary_tone.value,
                target.secondary_tone.value if target.secondary_tone else target.primary_tone.value,
            }
            unwanted_sec_penalty = sum(
                0.25
                for sh in (s1, s2)
                if sh.shade_mappings[0].secondary_tone
                and str(sh.shade_mappings[0].secondary_tone).upper() not in allowed_tones
            )
            for w1, w2 in _TWO_TUBE_RATIOS:
                mix_lab = _ks_to_lab(_mix_ks_spectra([ks1, ks2], (w1, w2)))
                de = _ciede(mix_lab, target_lab)
                if w1 in (0.5, 0.6, 0.4, 0.7, 0.3):
                    ratio_penalty = 0.0
                elif w1 in (0.55, 0.45, 0.65, 0.35, 0.75, 0.25, 0.8, 0.2):
                    ratio_penalty = 0.03
                else:
                    ratio_penalty = 0.06
                score = de + cross_line_penalty + unwanted_sec_penalty + ratio_penalty + abs(lvl1 - lvl2) * 0.08
                if score < best_score:
                    best_score = score
                    best_plan = ([(s1, w1), (s2, w2)], round(de, 2))

    # ── 3-tube search (only if 2-tube isn't already tight <= 1.8 ΔE00) ───────
    if best_plan is None or best_plan[1] > 1.8:
        pool3 = pool[:12]
        for i in range(len(pool3)):
            _, s1, ks1, _, line1 = pool3[i]
            lvl1 = int(s1.shade_mappings[0].uhcr_level)
            for j in range(i + 1, len(pool3)):
                _, s2, ks2, _, line2 = pool3[j]
                lvl2 = int(s2.shade_mappings[0].uhcr_level)
                if max(lvl1, lvl2) - min(lvl1, lvl2) > MAX_LEVEL_SPREAD:
                    continue
                for k in range(j + 1, len(pool3)):
                    _, s3, ks3, _, line3 = pool3[k]
                    lvl3 = int(s3.shade_mappings[0].uhcr_level)
                    if max(lvl1, lvl2, lvl3) - min(lvl1, lvl2, lvl3) > MAX_LEVEL_SPREAD:
                        continue
                    cross_line_penalty = 0.50 if len({line1, line2, line3}) > 1 else 0.0
                    for w1, w2, w3 in _THREE_TUBE_RATIOS:
                        mix_lab = _ks_to_lab(_mix_ks_spectra([ks1, ks2, ks3], (w1, w2, w3)))
                        de = _ciede(mix_lab, target_lab)
                        # Require 3-tube mix to beat 2-tube cleanly (slight simplicity penalty)
                        score = de + cross_line_penalty + 0.35 + (max(lvl1, lvl2, lvl3) - min(lvl1, lvl2, lvl3)) * 0.06
                        if score < best_score:
                            best_score = score
                            best_plan = ([(s1, w1), (s2, w2), (s3, w3)], round(de, 2))

    # ── Micro-dose Corrector / Special Mix (0/xx) search when error > 1.0 ────
    best_is_corrector = False
    if best_plan is None or best_plan[1] > 1.0:
        corrector_pool: list[tuple[Any, list[float], str]] = []
        seen_corr: set[str] = set()
        for cs in shades:
            if not _is_corrector_tube(cs) or _service_type(cs) != single_svc:
                continue
            ccode = (getattr(cs, "shade_code", "") or "").strip()
            if not ccode or ccode in seen_corr:
                continue
            cm = cs.shade_mappings[0]
            c_primary = str(cm.primary_tone).upper()
            if compat_set is not None and c_primary not in compat_set:
                continue
            seen_corr.add(ccode)
            # Model pure corrector concentrate at target level density
            corr_ks = _spec_ks_for_tone(
                level=target_lvl,
                primary=c_primary,
                secondary=str(cm.secondary_tone).upper() if cm.secondary_tone else None,
                intensity="EXTRA_INTENSE",
            )
            corrector_pool.append((cs, corr_ks, _line_key(cs)))

        if corrector_pool:
            for _, base_s, base_ks, _, base_line in pool[:8]:
                for corr_s, corr_ks, corr_line in corrector_pool:
                    cross_line_penalty = 0.40 if base_line != corr_line else 0.0
                    for corr_frac in _CORRECTOR_MICRO_DOSES:
                        base_frac = round(1.0 - corr_frac, 4)
                        mix_lab = _ks_to_lab(_mix_ks_spectra([base_ks, corr_ks], (base_frac, corr_frac)))
                        de = _ciede(mix_lab, target_lab)
                        score = de + cross_line_penalty + 0.25
                        if score < best_score:
                            best_score = score
                            best_plan = ([(base_s, base_frac), (corr_s, corr_frac)], round(de, 2))
                            best_is_corrector = True

    # ── Continuous 1g coordinate-descent refinement on the winning seed ──────
    if best_plan is not None and best_plan[1] > 0.25:
        seed_shades = [s for s, _ in best_plan[0]]
        seed_weights = tuple(w for _, w in best_plan[0])
        seed_spectra = [
            _spec_ks_for_tone(
                level=target_lvl,
                primary=str(s.shade_mappings[0].primary_tone).upper(),
                secondary=str(s.shade_mappings[0].secondary_tone).upper() if s.shade_mappings[0].secondary_tone else None,
                intensity="EXTRA_INTENSE",
            )
            if (best_is_corrector and idx == len(seed_shades) - 1)
            else _candidate_ks_spectrum(s)
            for idx, s in enumerate(seed_shades)
        ]
        refined_w, refined_de = _refine_weights_1g(
            spectra=seed_spectra,
            init_weights=seed_weights,
            target_lab=target_lab,
            bowl_grams=60,
            min_grams=2,
            max_corr_grams=12 if best_is_corrector else None,
        )
        if refined_de < best_plan[1]:
            best_plan = (list(zip(seed_shades, refined_w, strict=True)), refined_de)

    # Accept Tier 1 multi-tube blend only if it meaningfully beats the single closest shade
    single_de_rounded = round(single_de, 2)
    if (
        best_plan is not None
        and best_plan[1] <= MAX_ACCEPTABLE_BLEND_DELTA_E
        and best_plan[1] + MIN_IMPROVEMENT_OVER_SINGLE < single_de
    ):
        comps, blend_de = best_plan
        parts_txt = " + ".join(
            f"{round(w * 100)}% {s.shade_code}" for s, w in comps
        )
        return SameBrandBlendPlan(
            components=comps,
            blend_delta_e00=blend_de,
            single_closest_shade=single_shade,
            single_closest_delta_e00=single_de_rounded,
            is_multi_tube=True,
            reason=(
                f"Exact L{target_lvl} {target.primary_tone.value}"
                f"{f'/{target.secondary_tone.value}' if target.secondary_tone else ''} "
                f"tube unavailable — same-brand blend ({parts_txt}) reduces error from "
                f"ΔE₀₀ {single_de_rounded:.1f} → {blend_de:.1f}."
            ),
        )

    return SameBrandBlendPlan(
        components=[(single_shade, 1.0)],
        blend_delta_e00=single_de_rounded,
        single_closest_shade=single_shade,
        single_closest_delta_e00=single_de_rounded,
        is_multi_tube=False,
        reason=(
            f"Exact L{target_lvl} {target.primary_tone.value}"
            f"{f'/{target.secondary_tone.value}' if target.secondary_tone else ''} "
            f"tube unavailable — using closest single shade {single_shade.shade_code} "
            f"(ΔE₀₀ {single_de_rounded:.1f})."
        ),
    )
