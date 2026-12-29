"""
Same-Brand Single- vs Multi-Tube Simplex Optimizer.

Finds the highest-accuracy, chemically compatible formulation strictly WITHIN one
manufacturer and one ``service_type`` (Principle 4) using the exact same 38-band
Kubelka-Munk + Saunderson + CIEDE2000 forward model as ``FormulationEngine``.

Key properties:
- Unconstrained N-tube active-set optimization in ``AUTO`` and ``MULTI_TUBE`` modes
  (no artificial 3-tube or 6-tube ceiling; bounded only by safe chemistry limits and
  practical salon scale precision).
- Prefers the same product line first; allows same-brand lines sharing identical
  ``service_type`` only when it materially lowers real-substrate ΔE₀₀ (Decision #1).
- Default ``1.0g`` body step with ``0.5g`` corrector micro-precision on a 60g bowl
  (Decision #2).
- Single tube ALWAYS wins on a tie in ``AUTO`` and ``MAX_3_TUBES`` modes (Decision #4).
"""

from __future__ import annotations

import hashlib
from collections import OrderedDict
from dataclasses import dataclass
from typing import Any

from backend.app.formulation.enums import MixStrategyEnum
from backend.app.formulation.schemas import TargetColourInput
from backend.app.universal_colour.colour_science import (
    ciede2000,
    delta_e00_to_match_int,
)
from backend.app.universal_colour.kubelka_munk import (
    compute_grey_partition_weights,
    estimate_shade_cielab,
    get_component_delta_ks,
    get_effective_substrate_ks,
    ks_spectrum_to_lab_d65_fast,
    lookup_physical_swatch_lab,
)

# Backwards-compatible constants referenced by callers/tests
MAX_ACCEPTABLE_BLEND_DELTA_E = 5.5
MAX_RECOVERY_BLEND_DELTA_E = 25.0
MIN_IMPROVEMENT_OVER_SINGLE = 0.15
MIN_IMPROVEMENT_RECOVERY = 0.15
BRAND_SWITCH_DELTA_E_THRESHOLD = 4.0

_CLEAR_CODES = frozenset({"0/00", "0-00", "0.00", "000SSS", "0SP", "PASTELFIER", "CLEAR"})
_BLEND_CACHE: OrderedDict[tuple[Any, ...], SameBrandBlendPlan | None] = OrderedDict()
_BLEND_CACHE_MAX = 512
_SINGLE_TIE_EPS = 0.15          # AUTO/MAX_3_TUBES: blend must beat single by >= 0.15 ΔE₀₀
_ADD_TUBE_MIN_GAIN_AUTO = 0.06  # Each extra tube in AUTO must improve ΔE₀₀ by >= 0.06
_ADD_TUBE_MIN_GAIN_MULTI = 0.02 # In explicit MULTI_TUBE mode, keep adding for >= 0.02 gain
_PRUNE_TOL_AUTO = 0.10          # Drop redundant tube if removal costs < 0.10 ΔE₀₀
_PRUNE_TOL_MULTI = 0.02
_CROSS_LINE_MIN_GAIN = 0.25     # Same-brand cross-line bowl must beat single-line by >= 0.25
_MAX_SINGLE_CORRECTOR_SHARE = 0.25
_MAX_TOTAL_CORRECTOR_SHARE = 0.35
_CONVERGENCE_DE = 0.04


@dataclass(frozen=True)
class BowlSubstrateContext:
    """Real client hair canvas and chemistry constraints passed to the solver."""

    start_level: int
    target_level: int
    developer_pct: float = 6.0
    grey_percentage: float = 0.0
    porosity: str = "NORMAL"
    has_artificial_colour: bool = False
    is_bleached: bool = False
    # Fixed clinical components (p_tone, s_tone, level, intensity, weight_fraction)
    # e.g. locked Pure Natural base for >=30% grey coverage or repigmentation filler.
    locked_components: tuple[tuple[str, str | None, int, str, float], ...] = ()
    prefer_demi: bool = False
    prefer_highlift: bool = False
    preferred_service_type: str | None = None
    preferred_line_key: str | None = None
    scale_precision_grams: float = 1.0
    bowl_grams: float = 60.0


@dataclass(frozen=True)
class SameBrandBlendPlan:
    """Result of evaluating single-tube vs N-tube blends within one brand."""

    components: list[tuple[Any, float]]  # (ManufacturerShade, fraction summing to 1.0 of variable slot)
    blend_delta_e00: float
    single_closest_shade: Any | None
    single_closest_delta_e00: float
    is_multi_tube: bool
    reason: str
    uses_cross_line_same_brand: bool = False
    product_line_name: str | None = None
    service_type: str | None = None
    match_percentage: int | None = None
    single_match_percentage: int | None = None
    selection_type: str = "SINGLE_TUBE"


@dataclass(frozen=True)
class _Candidate:
    shade: Any
    code: str
    role: str  # "SHADE" | "CORRECTOR" | "CLEAR"
    level: int
    primary_tone: str
    secondary_tone: str | None
    intensity: str
    delta_ks: tuple[float, ...]
    line_key: str
    line_name: str | None
    service_type: str
    max_share: float
    key: str
    is_calibrated: bool


def _is_clear_diluent(shade: Any) -> bool:
    code = (getattr(shade, "shade_code", "") or "").strip().upper()
    name = (getattr(shade, "shade_name", "") or "").lower()
    if any(tok in name for tok in ("blondor", "lighten", "bleach")):
        return False
    mappings = getattr(shade, "shade_mappings", None) or []
    if mappings:
        fam = (getattr(mappings[0], "colour_family", None) or "").upper()
        if fam == "LIGHTENER":
            return False
    return code in _CLEAR_CODES or "clear" in name


def _is_corrector_tube(shade: Any) -> bool:
    code = (getattr(shade, "shade_code", "") or "").strip().upper()
    name = (getattr(shade, "shade_name", "") or "").lower()
    if code in _CLEAR_CODES or "clear" in name:
        return False
    if any(tok in name for tok in ("blondor", "lighten", "bleach")):
        return False
    mappings = getattr(shade, "shade_mappings", None) or []
    if not mappings:
        return False
    fam = (getattr(mappings[0], "colour_family", None) or "").upper()
    if fam == "LIGHTENER":
        return False
    return code.startswith(("0/", "0-", "0.")) or fam in ("CORRECTOR", "SPECIAL_MIX")


def _is_lightener(shade: Any) -> bool:
    name = (getattr(shade, "shade_name", "") or "").lower()
    if any(tok in name for tok in ("blondor", "lighten", "bleach")):
        return True
    mappings = getattr(shade, "shade_mappings", None) or []
    if mappings:
        fam = (getattr(mappings[0], "colour_family", None) or "").upper()
        if fam == "LIGHTENER":
            return True
    return False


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


def _resolve_strategy(
    mix_strategy: MixStrategyEnum | str | None,
    optimize_multi_tube: bool,
) -> MixStrategyEnum:
    if mix_strategy is None:
        return MixStrategyEnum.AUTO if optimize_multi_tube else MixStrategyEnum.SINGLE_TUBE
    if isinstance(mix_strategy, MixStrategyEnum):
        return mix_strategy
    try:
        return MixStrategyEnum(str(mix_strategy).upper())
    except ValueError:
        return MixStrategyEnum.AUTO if optimize_multi_tube else MixStrategyEnum.SINGLE_TUBE


class _BowlObjective:
    """Exact shared evaluator matching ``engine._compute_spectral_prediction`` bit-for-bit."""

    def __init__(
        self,
        ctx: BowlSubstrateContext,
        target_lab: tuple[float, float, float],
    ) -> None:
        self.ctx = ctx
        self.target_lab = target_lab
        self.locked_total = sum(w for *_, w in ctx.locked_components)
        self.rem = max(0.05, 1.0 - self.locked_total)
        self.locked_tones = [p for p, *_ in ctx.locked_components]
        self.locked_weights = [w for *_, w in ctx.locked_components]
        self.locked_dks = [
            get_component_delta_ks(lvl, p, s, inten)
            for p, s, lvl, inten, _ in ctx.locked_components
        ]
        self.has_locked_nat = any(
            (p or "").upper() == "NATURAL" and w > 0.0
            for p, _, _, _, w in ctx.locked_components
        )
        self._sub_false = get_effective_substrate_ks(
            start_level=ctx.start_level,
            target_level=ctx.target_level,
            developer_pct=ctx.developer_pct,
            porosity=ctx.porosity,
            has_artificial_colour=ctx.has_artificial_colour,
            is_bleached=ctx.is_bleached,
            grey_percentage=ctx.grey_percentage,
            has_natural_coverage_base=False,
        )
        self._sub_true = get_effective_substrate_ks(
            start_level=ctx.start_level,
            target_level=ctx.target_level,
            developer_pct=ctx.developer_pct,
            porosity=ctx.porosity,
            has_artificial_colour=ctx.has_artificial_colour,
            is_bleached=ctx.is_bleached,
            grey_percentage=ctx.grey_percentage,
            has_natural_coverage_base=True,
        )
        self._use_grey = ctx.grey_percentage >= 30.0 and ctx.developer_pct >= 5.0
        self._porosity_mult = 1.12 if ctx.porosity.upper() in ("HIGH", "EXTREME") else 1.0
        self._tl, self._ta, self._tb = target_lab

    def eval_delta_e(
        self,
        cands: list[_Candidate],
        var_weights: list[float],
    ) -> float:
        """Evaluates exact Saunderson D65 CIEDE2000 for variable weights summing to 1.0."""
        rem = self.rem
        if not self._use_grey and not self.ctx.locked_components:
            sub = self._sub_false
            pm = self._porosity_mult
            ks = [0.0] * 38
            for b in range(38):
                ks[b] = sub[b]
            for c, w in zip(cands, var_weights, strict=True):
                if w <= 0.0 or c.role == "CLEAR":
                    continue
                scale = w * pm
                dks = c.delta_ks
                for b in range(38):
                    ks[b] += scale * dks[b]
            l, a, b_val = ks_spectrum_to_lab_d65_fast(ks)
            return float(ciede2000(self._tl, self._ta, self._tb, l, a, b_val))

        # Full path matching predict_formulation_spectral_outcome (locked bases + grey partition)
        tones: list[str] = list(self.locked_tones)
        raw_w: list[float] = list(self.locked_weights)
        dks_list: list[tuple[float, ...]] = list(self.locked_dks)
        for c, w in zip(cands, var_weights, strict=True):
            if w <= 0.0 or c.role == "CLEAR":
                continue
            tones.append(c.primary_tone)
            raw_w.append(w * rem)
            dks_list.append(c.delta_ks)

        has_nat, dye_mult, eff_w = compute_grey_partition_weights(
            tones,
            raw_w,
            grey_percentage=self.ctx.grey_percentage,
            developer_pct=self.ctx.developer_pct,
            porosity=self.ctx.porosity,
        )
        sub = self._sub_true if has_nat else self._sub_false
        ks = list(sub)
        for dks, fw in zip(dks_list, eff_w, strict=True):
            if fw <= 0.0:
                continue
            scale = fw * dye_mult
            for b in range(38):
                ks[b] += scale * dks[b]
        l, a, b_val = ks_spectrum_to_lab_d65_fast(ks)
        return float(ciede2000(self._tl, self._ta, self._tb, l, a, b_val))


def _clamp_and_renorm(
    cands: list[_Candidate],
    weights: list[float],
    max_total_corr: float = _MAX_TOTAL_CORRECTOR_SHARE,
) -> list[float]:
    """Projects weights onto the chemistry-bounded simplex {0 <= w_i <= cap_i, sum w = 1, sum_corr <= cap}."""
    n = len(cands)
    if n == 0:
        return []
    w = [max(0.0, min(cands[i].max_share, weights[i])) for i in range(n)]

    # Cap total corrector share so bowl never becomes pure concentrate unless no body shades exist
    corr_idxs = [i for i, c in enumerate(cands) if c.role == "CORRECTOR"]
    body_idxs = [i for i, c in enumerate(cands) if c.role != "CORRECTOR"]
    if corr_idxs and body_idxs:
        corr_sum = sum(w[i] for i in corr_idxs)
        if corr_sum > max_total_corr:
            s = max_total_corr / corr_sum
            for i in corr_idxs:
                w[i] *= s

    total = sum(w)
    if total <= 1e-12:
        # Uniform over non-correctors if available
        fallback = body_idxs if body_idxs else list(range(n))
        share = 1.0 / len(fallback)
        out = [0.0] * n
        for i in fallback:
            out[i] = share
        return out

    # Water-filling redistribution so sum == 1.0 strictly within caps
    for _ in range(6):
        diff = 1.0 - sum(w)
        if abs(diff) <= 1e-7:
            break
        if diff > 0:
            corr_room = max_total_corr - sum(w[i] for i in corr_idxs) if (corr_idxs and body_idxs) else 1.0
            free = [
                i for i in range(n)
                if w[i] + 1e-7 < cands[i].max_share
                and not (cands[i].role == "CORRECTOR" and body_idxs and corr_room <= 1e-7)
            ]
            if not free:
                break
            add = diff / len(free)
            for i in free:
                cap = cands[i].max_share
                if cands[i].role == "CORRECTOR" and body_idxs:
                    cap = min(cap, w[i] + max(0.0, corr_room / max(1, sum(1 for k in free if cands[k].role == "CORRECTOR"))))
                w[i] = min(cap, w[i] + add)
        else:
            free = [i for i in range(n) if w[i] > 1e-7]
            if not free:
                break
            sub_amt = (-diff) / len(free)
            for i in free:
                w[i] = max(0.0, w[i] - sub_amt)
    tot = sum(w) or 1.0
    return [v / tot for v in w]


def _polish_continuous(
    obj: _BowlObjective,
    cands: list[_Candidate],
    init_w: list[float],
    max_total_corr: float = _MAX_TOTAL_CORRECTOR_SHARE,
) -> tuple[list[float], float]:
    """Fast pairwise simplex coordinate descent with chemistry box bounds."""
    n = len(cands)
    w = _clamp_and_renorm(cands, list(init_w), max_total_corr=max_total_corr)
    best_de = obj.eval_delta_e(cands, w)
    if n < 2:
        return w, best_de

    has_body = any(c.role != "CORRECTOR" for c in cands)
    for step in (0.14, 0.06, 0.025, 0.01):
        improved = True
        iters = 0
        while improved and iters < 10:
            improved = False
            iters += 1
            corr_sum = sum(w[k] for k in range(n) if cands[k].role == "CORRECTOR")
            for i in range(n):
                if w[i] + 1e-6 >= cands[i].max_share:
                    continue
                for j in range(n):
                    if i == j or w[j] <= 1e-6:
                        continue
                    max_delta = min(step, cands[i].max_share - w[i], w[j])
                    if cands[i].role == "CORRECTOR" and cands[j].role != "CORRECTOR" and has_body:
                        max_delta = min(max_delta, max(0.0, max_total_corr - corr_sum))
                    if max_delta <= 1e-4:
                        continue
                    w[i] += max_delta
                    w[j] -= max_delta
                    de = obj.eval_delta_e(cands, w)
                    if de + 0.002 < best_de:
                        best_de = de
                        improved = True
                        if cands[i].role == "CORRECTOR":
                            corr_sum += max_delta
                        if cands[j].role == "CORRECTOR":
                            corr_sum -= max_delta
                    else:
                        w[i] -= max_delta
                        w[j] += max_delta
    return w, best_de


def _quantize_salon_grams(
    obj: _BowlObjective,
    cands: list[_Candidate],
    weights: list[float],
    scale_precision_grams: float = 1.0,
    max_total_corr: float = _MAX_TOTAL_CORRECTOR_SHARE,
) -> tuple[list[_Candidate], list[float], float]:
    """
    Quantizes continuous simplex fractions to practical salon digital-scale steps.

    Decision #2: defaults to 1.0g steps for body shades on a 60g bowl, while
    automatically allowing 0.5g steps for potent correctors when it improves ΔE₀₀
    by >= 0.05 (or 0.5g for all tubes when ``scale_precision_grams == 0.5``).
    """
    total_g = max(5.0, obj.ctx.bowl_grams * obj.rem)
    # Use integer half-grams (1 unit = 0.5g) throughout so sums are exact with zero float drift
    total_half_g = max(2, round(total_g * 2.0))
    n = len(cands)

    def _step_half_g(c: _Candidate) -> int:
        if scale_precision_grams <= 0.5 or c.role == "CORRECTOR":
            return 1  # 0.5g step
        return 2  # 1.0g step

    def _min_half_g(c: _Candidate) -> int:
        return 1 if (scale_precision_grams <= 0.5 or c.role == "CORRECTOR") else 2

    def _max_half_g(c: _Candidate) -> int:
        return max(_min_half_g(c), round(c.max_share * total_half_g))

    # Drop components whose scaled weight rounds below their minimum pourable threshold
    kept_c: list[_Candidate] = []
    kept_w: list[float] = []
    for c, w in zip(cands, weights, strict=True):
        if w * total_half_g >= _min_half_g(c) * 0.75:
            kept_c.append(c)
            kept_w.append(w)
    if not kept_c:
        top_i = max(range(n), key=lambda i: weights[i])
        return [cands[top_i]], [1.0], obj.eval_delta_e([cands[top_i]], [1.0])

    kept_w = _clamp_and_renorm(kept_c, kept_w, max_total_corr=max_total_corr)
    m = len(kept_c)
    if m == 1:
        return kept_c, [1.0], obj.eval_delta_e(kept_c, [1.0])

    steps = [_step_half_g(c) for c in kept_c]
    mins = [_min_half_g(c) for c in kept_c]
    maxs = [_max_half_g(c) for c in kept_c]
    units = [
        max(mins[i], min(maxs[i], round((kept_w[i] * total_half_g) / steps[i]) * steps[i]))
        for i in range(m)
    ]

    # Rebalance to exact total_half_g respecting steps (use 1 half-gram if needed for odd remainder)
    diff = total_half_g - sum(units)
    guard = 0
    while diff != 0 and guard < 200:
        guard += 1
        if diff > 0:
            idx = max(
                (i for i in range(m) if units[i] + (steps[i] if diff >= steps[i] else 1) <= maxs[i]),
                key=lambda i: (kept_w[i] * total_half_g) - units[i],
                default=-1,
            )
            if idx < 0:
                break
            delta = steps[idx] if diff >= steps[idx] else 1
            units[idx] += delta
            diff -= delta
        else:
            idx = max(
                (i for i in range(m) if units[i] - (steps[i] if -diff >= steps[i] else 1) >= mins[i]),
                key=lambda i: units[i] - (kept_w[i] * total_half_g),
                default=-1,
            )
            if idx < 0:
                break
            delta = steps[idx] if -diff >= steps[idx] else 1
            units[idx] -= delta
            diff += delta

    has_body = any(c.role != "CORRECTOR" for c in kept_c)
    max_corr_units = round(max_total_corr * total_half_g)

    def _eval_u(u_list: list[int]) -> float:
        w_list = [u / total_half_g for u in u_list]
        return obj.eval_delta_e(kept_c, w_list)

    best_de = _eval_u(units)
    # Discrete polish respecting exact gram / half-gram scale steps
    for _ in range(6):
        improved = False
        corr_units = sum(units[k] for k in range(m) if kept_c[k].role == "CORRECTOR")
        for i in range(m):
            si = steps[i]
            if units[i] + si > maxs[i]:
                continue
            for j in range(m):
                if i == j or steps[j] != si or units[j] - si < mins[j]:
                    continue
                if kept_c[i].role == "CORRECTOR" and kept_c[j].role != "CORRECTOR" and has_body and corr_units + si > max_corr_units:
                    continue
                units[i] += si
                units[j] -= si
                de = _eval_u(units)
                if de + 0.005 < best_de:
                    best_de = de
                    improved = True
                    if kept_c[i].role == "CORRECTOR":
                        corr_units += si
                    if kept_c[j].role == "CORRECTOR":
                        corr_units -= si
                else:
                    units[i] -= si
                    units[j] += si
        if not improved:
            break

    # If 0.5g corrector adjustment only gave tiny benefit (< 0.05) in 1.0g mode, snap odd half-grams to 1.0g
    if scale_precision_grams >= 1.0 and any(u % 2 == 1 for u in units):
        snapped = list(units)
        odd_idxs = [i for i in range(m) if snapped[i] % 2 == 1]
        if len(odd_idxs) >= 2:
            for k in range(0, len(odd_idxs) - 1, 2):
                a_i, b_i = odd_idxs[k], odd_idxs[k + 1]
                if snapped[a_i] + 1 <= maxs[a_i] and snapped[b_i] - 1 >= mins[b_i]:
                    snapped[a_i] += 1
                    snapped[b_i] -= 1
            snap_de = _eval_u(snapped)
            if snap_de <= best_de + 0.05 and sum(snapped) == total_half_g:
                units = snapped
                best_de = snap_de

    final_w = [round(u / total_half_g, 6) for u in units]
    return kept_c, final_w, best_de


def _build_candidates(
    shades: list[Any],
    target_lvl: int,
    prefer_highlift: bool,
    manufacturer_name: str,
    *,
    allow_vivid_corrector_ratio: bool = False,
) -> list[_Candidate]:
    """Builds deduplicated, verified candidate pool with zero level/count truncation."""
    corr_cap = 0.65 if allow_vivid_corrector_ratio else _MAX_SINGLE_CORRECTOR_SHARE
    out: list[_Candidate] = []
    seen: set[str] = set()
    for s in shades:
        if _is_lightener(s) or not getattr(s, "shade_mappings", None):
            continue
        code = (getattr(s, "shade_code", "") or "").strip()
        if not code:
            continue
        lk = _line_key(s)
        key = f"{lk}|{code}"
        if key in seen:
            continue
        m = s.shade_mappings[0]
        lvl = int(m.uhcr_level)
        fam = (getattr(m, "colour_family", None) or "").upper()
        lname = _line_name(s)
        svc = _service_type(s)

        if _is_clear_diluent(s):
            seen.add(key)
            clear_cap = 0.60 if target_lvl >= 9 else 0.50
            out.append(
                _Candidate(
                    shade=s,
                    code=code,
                    role="CLEAR",
                    level=target_lvl,
                    primary_tone="CLEAR",
                    secondary_tone=None,
                    intensity="STANDARD",
                    delta_ks=get_component_delta_ks(target_lvl, "NATURAL", is_clear=True),
                    line_key=lk,
                    line_name=lname,
                    service_type=svc,
                    max_share=clear_cap,
                    key=key,
                    is_calibrated=False,
                )
            )
            continue

        if _is_corrector_tube(s):
            seen.add(key)
            cp = str(m.primary_tone).upper()
            cs = str(m.secondary_tone).upper() if m.secondary_tone else None
            # Model pure corrector concentrate at target level density (matches engine._compute_spectral_prediction)
            out.append(
                _Candidate(
                    shade=s,
                    code=code,
                    role="CORRECTOR",
                    level=target_lvl,
                    primary_tone=cp,
                    secondary_tone=cs,
                    intensity="EXTRA_INTENSE",
                    delta_ks=get_component_delta_ks(target_lvl, cp, cs, "EXTRA_INTENSE"),
                    line_key=lk,
                    line_name=lname,
                    service_type=svc,
                    max_share=corr_cap,
                    key=key,
                    is_calibrated=False,
                )
            )
            continue

        is_hl = fam in ("SPECIAL_BLONDE", "HIGH_LIFT") or any(
            code.startswith(pre) for pre in ("12/", "12-", "11.", "12.", "13.")
        )
        if (is_hl or fam == "PASTEL") and not prefer_highlift and target_lvl < 9:
            continue

        seen.add(key)
        pt = str(m.primary_tone).upper()
        st = str(m.secondary_tone).upper() if m.secondary_tone else None
        inten = str(getattr(m, "tone_intensity", None) or "STANDARD").upper()
        is_cal = bool(
            manufacturer_name
            and lookup_physical_swatch_lab(
                manufacturer_name=manufacturer_name,
                shade_code=code,
                product_line=lname,
            )
            is not None
        )
        out.append(
            _Candidate(
                shade=s,
                code=code,
                role="SHADE",
                level=lvl,
                primary_tone=pt,
                secondary_tone=st,
                intensity=inten,
                delta_ks=get_component_delta_ks(lvl, pt, st, inten),
                line_key=lk,
                line_name=lname,
                service_type=svc,
                max_share=1.0,
                key=key,
                is_calibrated=is_cal,
            )
        )
    return out


def _solve_pool(
    pool: list[_Candidate],
    obj: _BowlObjective,
    strategy: MixStrategyEnum,
    cross_line: bool,
    max_total_corr: float = _MAX_TOTAL_CORRECTOR_SHARE,
) -> tuple[list[_Candidate], list[float], float, _Candidate, float] | None:
    """
    Solves a single chemically homogeneous candidate pool (identical ``service_type``).
    Returns ``(best_cands, best_weights, best_de, best_single_cand, best_single_de)``.
    """
    body_cands = [c for c in pool if c.role == "SHADE"]
    if not body_cands:
        return None

    # 1. Exact global single-tube scan on the real client substrate
    scored_body = sorted(
        ((obj.eval_delta_e([c], [1.0]), c) for c in body_cands),
        key=lambda t: t[0],
    )
    single_de, single_cand = scored_body[0]

    if strategy == MixStrategyEnum.SINGLE_TUBE:
        return ([single_cand], [1.0], single_de, single_cand, single_de)

    # Determine tube cap & tolerances per strategy (Decision #4)
    if strategy == MixStrategyEnum.MAX_3_TUBES:
        max_tubes: int | None = 3
        add_gain = _ADD_TUBE_MIN_GAIN_AUTO
        prune_tol = _PRUNE_TOL_AUTO
        tie_eps = _SINGLE_TIE_EPS
        require_multi = False
    elif strategy == MixStrategyEnum.MULTI_TUBE:
        max_tubes = None
        add_gain = _ADD_TUBE_MIN_GAIN_MULTI
        prune_tol = _PRUNE_TOL_MULTI
        tie_eps = -0.10  # Allow multi-tube even on a tie (within 0.10 ΔE₀₀)
        require_multi = True
    else:
        max_tubes = None
        add_gain = _ADD_TUBE_MIN_GAIN_AUTO
        prune_tol = _PRUNE_TOL_AUTO
        tie_eps = _SINGLE_TIE_EPS
        require_multi = False

    # Short-circuit in AUTO if single tube is already essentially exact (< 0.15 ΔE₀₀)
    if not require_multi and single_de <= _SINGLE_TIE_EPS:
        return ([single_cand], [1.0], single_de, single_cand, single_de)

    # 2. Build diverse initial 2-tube seeds (top closest + best per tone family)
    seed_basis: list[_Candidate] = []
    seen_basis: set[str] = set()
    for _, c in scored_body[:10]:
        if c.key not in seen_basis:
            seed_basis.append(c)
            seen_basis.add(c.key)
    best_per_tone: dict[str, tuple[float, _Candidate]] = {}
    for de_c, c in scored_body:
        if c.primary_tone not in best_per_tone or de_c < best_per_tone[c.primary_tone][0]:
            best_per_tone[c.primary_tone] = (de_c, c)
    for _, c in sorted(best_per_tone.values(), key=lambda t: t[0]):
        if c.key not in seen_basis:
            seed_basis.append(c)
            seen_basis.add(c.key)

    pair_candidates: list[tuple[float, list[_Candidate], list[float]]] = []
    # Screen all pairs among seed_basis (compact ~16-22 tubes => <= 230 pairs, very fast)
    n_sb = len(seed_basis)
    for i in range(n_sb):
        c1 = seed_basis[i]
        for j in range(i + 1, n_sb):
            c2 = seed_basis[j]
            best_p_de = 999.0
            best_p_f = 0.5
            for f1 in (0.50, 0.70, 0.30):
                de = obj.eval_delta_e([c1, c2], [f1, 1.0 - f1])
                if de < best_p_de:
                    best_p_de = de
                    best_p_f = f1
            if best_p_de < single_de + 0.35:
                pair_candidates.append((best_p_de, [c1, c2], [best_p_f, 1.0 - best_p_f]))

    # Also probe best single + every corrector / clear in pool
    specials = [c for c in pool if c.role in ("CORRECTOR", "CLEAR")]
    for sp in specials:
        if sp.role == "CORRECTOR":
            probes: tuple[float, ...] = (
                (0.10, 0.25, 0.45, 0.60) if max_total_corr >= 0.60 else (0.06, 0.14, 0.22)
            )
        else:
            probes = (0.15, 0.30, 0.45)
        best_s_de = 999.0
        best_s_f = probes[0]
        for f_sp in probes:
            if f_sp > sp.max_share or (sp.role == "CORRECTOR" and f_sp > max_total_corr):
                continue
            de = obj.eval_delta_e([single_cand, sp], [1.0 - f_sp, f_sp])
            if de < best_s_de:
                best_s_de = de
                best_s_f = f_sp
        if best_s_de < single_de + 0.35:
            pair_candidates.append((best_s_de, [single_cand, sp], [1.0 - best_s_f, best_s_f]))

    pair_candidates.sort(key=lambda t: t[0])

    # 3. Run unconstrained Forward Active-Set Simplex Optimization from top seeds
    def _expand_from_seed(
        seed_c: list[_Candidate],
        seed_w: list[float],
    ) -> tuple[list[_Candidate], list[float], float]:
        active_c = list(seed_c)
        active_w, cur_de = _polish_continuous(obj, active_c, seed_w, max_total_corr=max_total_corr)
        active_keys = {c.key for c in active_c}
        # Safety cap on iterations to prevent pathological loops while remaining unconstrained in practice
        max_iters = min(len(pool), max_tubes if max_tubes is not None else 12)

        # Fast screening helper: precompute base active spectrum once per expansion step
        fast_linear = not obj._use_grey and not obj.ctx.locked_components
        sub_false = obj._sub_false
        pm = obj._porosity_mult
        tl, ta, tb = obj._tl, obj._ta, obj._tb

        while len(active_c) < max_iters and cur_de > _CONVERGENCE_DE:
            active_mix_ks: list[float] | None = None
            if fast_linear:
                mix = list(sub_false)
                for ac_i, aw_i in zip(active_c, active_w, strict=True):
                    if aw_i <= 0.0 or ac_i.role == "CLEAR":
                        continue
                    sc_i = aw_i * pm
                    dks_i = ac_i.delta_ks
                    for b in range(38):
                        mix[b] += sc_i * dks_i[b]
                active_mix_ks = mix

            # Screen ALL remaining tubes in pool (zero truncation!)
            screened: list[tuple[float, _Candidate, float]] = []
            for cand in pool:
                if cand.key in active_keys:
                    continue
                probes = (
                    (0.15, 0.30, 0.45)
                    if cand.role == "CLEAR"
                    else (
                        ((0.08, 0.20, 0.40) if max_total_corr >= 0.60 else (0.05, 0.12, 0.20))
                        if cand.role == "CORRECTOR"
                        else (0.08, 0.20, 0.35)
                    )
                )
                best_c_de = cur_de
                best_c_f = 0.0
                cand_dks = cand.delta_ks
                cand_is_clear = cand.role == "CLEAR"
                cand_is_corr = cand.role == "CORRECTOR"
                for f_new in probes:
                    if f_new > cand.max_share:
                        continue
                    sc = 1.0 - f_new
                    if cand_is_corr:
                        corr_tot = sum(w * sc for cc, w in zip(active_c, active_w, strict=True) if cc.role == "CORRECTOR") + f_new
                        if corr_tot > max_total_corr + 1e-6:
                            continue
                    if active_mix_ks is not None:
                        if cand_is_clear:
                            ks_b = [sub_false[b] + sc * (active_mix_ks[b] - sub_false[b]) for b in range(38)]
                        else:
                            f_pm = f_new * pm
                            ks_b = [
                                sub_false[b] + sc * (active_mix_ks[b] - sub_false[b]) + f_pm * cand_dks[b]
                                for b in range(38)
                            ]
                        l_v, a_v, b_v = ks_spectrum_to_lab_d65_fast(ks_b)
                        de = float(ciede2000(tl, ta, tb, l_v, a_v, b_v))
                    else:
                        trial_w = [w * sc for w in active_w] + [f_new]
                        de = obj.eval_delta_e(active_c + [cand], trial_w)
                    if de < best_c_de:
                        best_c_de = de
                        best_c_f = f_new
                if best_c_f > 0.0 and best_c_de + (add_gain * 0.4) < cur_de:
                    screened.append((best_c_de, cand, best_c_f))

            if not screened:
                break
            screened.sort(key=lambda t: t[0])

            # Jointly polish top 2 screened additions and pick the steepest true winner
            best_add: tuple[float, list[_Candidate], list[float], str] | None = None
            for _, cand, f_new in screened[:2]:
                sc = 1.0 - f_new
                cand_list = active_c + [cand]
                init_list = [w * sc for w in active_w] + [f_new]
                pw, pde = _polish_continuous(obj, cand_list, init_list, max_total_corr=max_total_corr)
                if pde + add_gain <= cur_de and (best_add is None or pde < best_add[0]):
                    best_add = (pde, cand_list, pw, cand.key)
            if best_add is None:
                break
            cur_de, active_c, active_w, added_key = best_add
            active_keys.add(added_key)

        return active_c, active_w, cur_de

    best_multi: tuple[list[_Candidate], list[float], float] | None = None
    seeds_to_try = pair_candidates[:2] if pair_candidates else []
    for _, sc, sw in seeds_to_try:
        ac, aw, ade = _expand_from_seed(sc, sw)
        qc, qw, qde = _quantize_salon_grams(
            obj, ac, aw, obj.ctx.scale_precision_grams, max_total_corr=max_total_corr
        )

        # Prune redundant tubes whose removal costs < prune_tol
        min_keep = 2 if require_multi else 1
        pruned = True
        while pruned and len(qc) > min_keep:
            pruned = False
            for idx in range(len(qc)):
                sub_c = qc[:idx] + qc[idx + 1 :]
                sub_w = qw[:idx] + qw[idx + 1 :]
                # Never leave bowl as pure corrector unless no body remains
                if not any(c.role == "SHADE" for c in sub_c):
                    continue
                rw, _ = _polish_continuous(obj, sub_c, sub_w, max_total_corr=max_total_corr)
                qsc, qsw, qsde = _quantize_salon_grams(
                    obj, sub_c, rw, obj.ctx.scale_precision_grams, max_total_corr=max_total_corr
                )
                if qsde <= qde + prune_tol:
                    qc, qw, qde = qsc, qsw, qsde
                    pruned = True
                    break

        if best_multi is None or qde < best_multi[2] or (
            abs(qde - best_multi[2]) <= 0.02 and len(qc) < len(best_multi[0])
        ):
            best_multi = (qc, qw, qde)

    # Cross-line small penalty so identical same-line bowl always wins ties
    del cross_line

    if best_multi is not None:
        mc, mw, mde = best_multi
        if require_multi and len(mc) >= 2 and mde <= single_de - tie_eps:
            return (mc, mw, mde, single_cand, single_de)
        if not require_multi and len(mc) >= 2 and mde + tie_eps < single_de:
            return (mc, mw, mde, single_cand, single_de)

    return ([single_cand], [1.0], single_de, single_cand, single_de)


def solve_same_brand_blend(
    shades: list[Any],
    target: TargetColourInput,
    prefer_highlift: bool = False,
    manufacturer_name: str = "",
    max_tubes: int | None = None,
    *,
    substrate_context: BowlSubstrateContext | None = None,
    mix_strategy: MixStrategyEnum | str | None = None,
    optimize_multi_tube: bool = True,
) -> SameBrandBlendPlan | None:
    """
    Finds the best same-brand single-tube or unconstrained multi-tube Kubelka-Munk
    blend matching ``target`` on the real client substrate.

    Backward compatible with positional calls ``solve_same_brand_blend(shades, target, ...)``.
    """
    strategy = _resolve_strategy(mix_strategy, optimize_multi_tube)
    # Honor explicit legacy max_tubes=3 cap if passed directly by caller
    if max_tubes is not None and max_tubes <= 3 and strategy == MixStrategyEnum.AUTO:
        strategy = MixStrategyEnum.MAX_3_TUBES

    target_lvl = int(target.universal_level)
    ctx = substrate_context or BowlSubstrateContext(
        start_level=target_lvl,
        target_level=target_lvl,
        prefer_highlift=prefer_highlift,
    )
    shades_sig = hashlib.blake2b(
        "|".join(
            sorted(
                f"{getattr(s, 'id', '')}:{getattr(s, 'shade_code', '')}"
                for s in shades
            )
        ).encode("utf-8"),
        digest_size=12,
    ).hexdigest()
    cache_key = (
        manufacturer_name,
        target_lvl,
        target.primary_tone.value,
        target.secondary_tone.value if target.secondary_tone else None,
        target.tone_intensity.value if target.tone_intensity else "STANDARD",
        bool(prefer_highlift),
        strategy.value,
        ctx,
        shades_sig,
    )
    if cache_key in _BLEND_CACHE:
        _BLEND_CACHE.move_to_end(cache_key)
        return _BLEND_CACHE[cache_key]

    target_lab = estimate_shade_cielab(
        level=target_lvl,
        primary_tone=target.primary_tone.value,
        secondary_tone=target.secondary_tone.value if target.secondary_tone else None,
        tone_intensity=target.tone_intensity.value if target.tone_intensity else "STANDARD",
        illuminant="D65",
    )
    obj = _BowlObjective(ctx, target_lab)

    # Allow higher corrector share (up to 65%) ONLY when the brand lacks standalone body shades
    # near the target level (within ±2 levels) for a rare/vivid primary tone (e.g. Level 1 Blue-Black
    # does not provide a Level 9 Blue tube). Matches official Special Mix / fashion-booster protocol.
    req_primary = target.primary_tone.value
    has_standalone_tone = any(
        not _is_lightener(s)
        and not _is_corrector_tube(s)
        and not _is_clear_diluent(s)
        and bool(getattr(s, "shade_mappings", None))
        and str(s.shade_mappings[0].primary_tone).upper() == req_primary
        and abs(int(s.shade_mappings[0].uhcr_level) - target_lvl) <= 2
        for s in shades
    )
    allow_vivid_corr = (not has_standalone_tone) and req_primary in (
        "BLUE",
        "GREEN",
        "PINK",
        "RED",
        "VIOLET",
        "YELLOW",
        "ORANGE",
    )
    candidates = _build_candidates(
        shades=shades,
        target_lvl=target_lvl,
        prefer_highlift=ctx.prefer_highlift or prefer_highlift,
        manufacturer_name=manufacturer_name,
        allow_vivid_corrector_ratio=allow_vivid_corr,
    )
    if not candidates:
        return None

    # Group strictly by service_type (NEVER mix permanent + demi in one bowl — Principle 4)
    by_svc: dict[str, list[_Candidate]] = {}
    for c in candidates:
        by_svc.setdefault(c.service_type, []).append(c)

    if ctx.preferred_service_type and ctx.preferred_service_type.upper() in by_svc:
        svc_order = [ctx.preferred_service_type.upper()]
    elif ctx.prefer_demi and "DEMI_PERMANENT_COLOUR" in by_svc:
        svc_order = ["DEMI_PERMANENT_COLOUR"]
    elif "PERMANENT_COLOUR" in by_svc and not ctx.prefer_demi:
        # When deposit-only low grey, evaluate demi separately too if available
        svc_order = ["PERMANENT_COLOUR"]
        if (
            ctx.start_level >= target_lvl
            and ctx.grey_percentage < 30.0
            and "DEMI_PERMANENT_COLOUR" in by_svc
        ):
            svc_order.append("DEMI_PERMANENT_COLOUR")
    else:
        svc_order = list(by_svc.keys())

    best_overall: tuple[
        list[_Candidate], list[float], float, _Candidate, float, bool, str
    ] | None = None

    for svc in svc_order:
        svc_pool = by_svc[svc]
        # Group by product line so we always evaluate single-line chemistry FIRST (Decision #1)
        by_line: dict[str, list[_Candidate]] = {}
        for c in svc_pool:
            by_line.setdefault(c.line_key, []).append(c)

        line_keys = (
            [ctx.preferred_line_key]
            if (ctx.preferred_line_key and ctx.preferred_line_key in by_line)
            else sorted(by_line.keys(), key=lambda lk: -len(by_line[lk]))
        )
        max_total_corr = 0.65 if allow_vivid_corr else _MAX_TOTAL_CORRECTOR_SHARE
        # Evaluate single product line(s)
        best_single_line: tuple[list[_Candidate], list[float], float, _Candidate, float] | None = None
        for lk in line_keys:
            res = _solve_pool(
                by_line[lk], obj, strategy, cross_line=False, max_total_corr=max_total_corr
            )
            if res is None:
                continue
            if best_single_line is None or res[2] < best_single_line[2] - 0.02:
                best_single_line = res

        # Also evaluate cross-line same-brand (strictly identical service_type) if >1 line exists
        # and single-line error is still above 0.25 ΔE₀₀ (saves redundant cross-line scans when exact).
        chosen_svc_res = best_single_line
        used_cross_line = False
        if (
            len(by_line) > 1
            and best_single_line is not None
            and strategy != MixStrategyEnum.SINGLE_TUBE
            and best_single_line[2] > 0.25
        ):
            cross_res = _solve_pool(
                svc_pool, obj, strategy, cross_line=True, max_total_corr=max_total_corr
            )
            if cross_res is not None:
                distinct_lines = {c.line_key for c in cross_res[0]}
                if len(distinct_lines) > 1 and cross_res[2] + _CROSS_LINE_MIN_GAIN < best_single_line[2]:
                    chosen_svc_res = cross_res
                    used_cross_line = True

        if chosen_svc_res is None:
            continue
        if best_overall is None or chosen_svc_res[2] + (
            0.0 if svc == svc_order[0] else 0.15
        ) < best_overall[2]:
            best_overall = (*chosen_svc_res, used_cross_line, svc)

    if best_overall is None:
        return None

    win_c, win_w, win_de, single_c, single_de, used_cross_line, win_svc = best_overall
    # Normalize & order descending by weight so primary tube appears first
    pairs = sorted(zip(win_c, win_w, strict=True), key=lambda t: t[1], reverse=True)
    tot_w = sum(w for _, w in pairs) or 1.0
    components = [(c.shade, round(w / tot_w, 6)) for c, w in pairs]
    win_de_r = round(win_de, 2)
    single_de_r = round(single_de, 2)
    is_multi = len(components) >= 2
    match_pct = delta_e00_to_match_int(win_de_r)
    single_match_pct = delta_e00_to_match_int(single_de_r)
    line_names = list(dict.fromkeys(c.line_name for c, _ in pairs if c.line_name))
    line_label = " + ".join(line_names) if line_names else None
    tone_label = f"L{target_lvl} {target.primary_tone.value}" + (
        f"/{target.secondary_tone.value}" if target.secondary_tone else ""
    )

    if is_multi:
        parts_txt = " + ".join(f"{round(w * 100)}% {s.shade_code}" for s, w in components)
        cross_note = (
            f" (same-brand cross-line within {win_svc})" if used_cross_line else ""
        )
        reason = (
            f"Same-brand {len(components)}-tube blend ({parts_txt}){cross_note} "
            f"improves match from {single_match_pct}% (ΔE₀₀ {single_de_r:.1f}) → "
            f"{match_pct}% (ΔE₀₀ {win_de_r:.1f}) vs {tone_label}."
        )
        sel_type = "MULTI_TUBE_BLEND"
    else:
        reason = (
            f"Single shade {single_c.code} achieves best match "
            f"({single_match_pct}%, ΔE₀₀ {single_de_r:.1f}) vs {tone_label}."
        )
        sel_type = "SINGLE_TUBE"

    plan = SameBrandBlendPlan(
        components=components,
        blend_delta_e00=win_de_r,
        single_closest_shade=single_c.shade,
        single_closest_delta_e00=single_de_r,
        is_multi_tube=is_multi,
        reason=reason,
        uses_cross_line_same_brand=used_cross_line,
        product_line_name=line_label,
        service_type=win_svc,
        match_percentage=match_pct,
        single_match_percentage=single_match_pct,
        selection_type=sel_type,
    )
    _BLEND_CACHE[cache_key] = plan
    if len(_BLEND_CACHE) > _BLEND_CACHE_MAX:
        _BLEND_CACHE.popitem(last=False)
    return plan
