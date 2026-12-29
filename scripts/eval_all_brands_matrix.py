"""Evaluate automated formulation accuracy across ALL 8 active brands + best-available failover."""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.catalogue.store import JsonCatalogueStore  # noqa: E402
from backend.app.formulation.engine import FormulationEngine  # noqa: E402
from backend.app.formulation.enums import MixStrategyEnum  # noqa: E402
from backend.app.formulation.schemas import (  # noqa: E402
    ClientHistoryInput,
    HairAssessmentInput,
    HairConditionEnum,
    HairRegionEnum,
    HairRegionInput,
    PorosityEnum,
    TargetColourInput,
)
from backend.app.universal_colour.colour_science import delta_e00_to_match_int  # noqa: E402
from backend.app.universal_colour.enums import (  # noqa: E402
    ToneFamilyEnum,
    ToneIntensityEnum,
    UniversalLevel,
)

TARGET_LEVELS = (2, 3, 4, 5, 6, 7, 8, 9, 10)
TARGET_TONES = (
    ToneFamilyEnum.NATURAL,
    ToneFamilyEnum.ASH,
    ToneFamilyEnum.GOLD,
    ToneFamilyEnum.COPPER,
    ToneFamilyEnum.RED,
    ToneFamilyEnum.VIOLET,
    ToneFamilyEnum.PEARL,
    ToneFamilyEnum.BEIGE,
    ToneFamilyEnum.MAHOGANY,
)


def _assessment(level: int) -> HairAssessmentInput:
    def _z(region: HairRegionEnum, on_scalp: bool) -> HairRegionInput:
        return HairRegionInput(
            region=region,
            observed_level=UniversalLevel(level),
            observed_undertone=ToneFamilyEnum.NATURAL,
            existing_artificial_colour=False,
            grey_percentage=0.0,
            porosity=PorosityEnum.NORMAL,
            condition=HairConditionEnum.HEALTHY,
            is_on_scalp=on_scalp,
            colourist_confirmed=True,
        )

    return HairAssessmentInput(
        market="IN",
        history=ClientHistoryInput(
            has_allergy_history=False,
            patch_test_completed_48h=True,
            scalp_condition="normal",
        ),
        roots=_z(HairRegionEnum.ROOTS, True),
        mid_lengths=_z(HairRegionEnum.MID_LENGTHS, False),
        ends=_z(HairRegionEnum.ENDS, False),
    )


def evaluate_all_brands(strategy: MixStrategyEnum) -> dict[str, Any]:
    store = JsonCatalogueStore.get()
    store.ensure_loaded()
    mfgs = sorted(store.manufacturers.values(), key=lambda m: m.slug)
    best_per_target: dict[str, float] = {}
    summary: dict[str, Any] = {"strategy": strategy.value, "brands": {}}

    t_start = time.perf_counter()
    for mfg in mfgs:
        cat_ver = store.get_catalogue_version(mfg.id, "IN")
        plines = store.list_product_lines(mfg.id, market="IN")
        mfg_shades = store.get_manufacturer_shades(mfg.id, market="IN")
        devs = store.list_developers(manufacturer_id=mfg.id, market="IN")
        rules = store.get_manufacturer_rules(mfg.id, market="IN")
        assert cat_ver is not None

        deltas: list[float] = []
        matches: list[int] = []
        tube_counts: list[int] = []
        misses: list[dict[str, Any]] = []
        b0 = time.perf_counter()
        for lvl in TARGET_LEVELS:
            assessment = _assessment(lvl)
            for tone in TARGET_TONES:
                tkey = f"L{lvl} {tone.value}"
                target = TargetColourInput(
                    universal_level=UniversalLevel(lvl),
                    primary_tone=tone,
                    secondary_tone=None,
                    tone_intensity=ToneIntensityEnum.STANDARD,
                )
                res = FormulationEngine.evaluate(
                    assessment=assessment,
                    target=target,
                    manufacturer=mfg,
                    product_lines=plines,
                    shades=mfg_shades,
                    developers=devs,
                    rules=rules,
                    catalogue_version=cat_ver,
                    mix_strategy=strategy,
                )
                de = (
                    float(res.predicted_result.predicted_delta_e00)
                    if (res.predicted_result and res.predicted_result.predicted_delta_e00 is not None)
                    else 99.0
                )
                mp = delta_e00_to_match_int(de) or 0
                tc = sum(len(st.products) for st in res.stages)
                deltas.append(de)
                matches.append(mp)
                tube_counts.append(tc)
                if de < best_per_target.get(tkey, 999.0):
                    best_per_target[tkey] = de
                if de > 2.0:
                    misses.append({
                        "target": tkey,
                        "de": round(de, 2),
                        "match_pct": mp,
                        "shades": [p.shade_code for st in res.stages for p in st.products if p.shade_code],
                    })
        elapsed_ms = (time.perf_counter() - b0) * 1000.0
        n = len(deltas)
        misses.sort(key=lambda x: x["de"], reverse=True)
        summary["brands"][mfg.name] = {
            "mean_de": round(sum(deltas) / n, 2),
            "mean_match_pct": round(sum(matches) / n, 1),
            "pct_le_1_0": round(100.0 * sum(1 for d in deltas if d <= 1.0) / n, 1),
            "pct_le_2_0": round(100.0 * sum(1 for d in deltas if d <= 2.0) / n, 1),
            "avg_tubes": round(sum(tube_counts) / n, 2),
            "max_tubes": max(tube_counts),
            "ms_per_eval": round(elapsed_ms / n, 1),
            "count_gt_2_0": len(misses),
            "worst_3": misses[:3],
        }

    total_n = len(best_per_target)
    best_vals = list(best_per_target.values())
    summary["best_across_8_brands"] = {
        "total_targets": total_n,
        "mean_de": round(sum(best_vals) / total_n, 2),
        "mean_match_pct": round(sum((delta_e00_to_match_int(d) or 0) for d in best_vals) / total_n, 1),
        "pct_le_1_0": round(100.0 * sum(1 for d in best_vals if d <= 1.0) / total_n, 1),
        "pct_le_2_0": round(100.0 * sum(1 for d in best_vals if d <= 2.0) / total_n, 1),
        "total_seconds": round(time.perf_counter() - t_start, 2),
    }
    return summary


def main() -> None:
    modes = sys.argv[1:] or ["SINGLE_TUBE", "AUTO"]
    out = {m: evaluate_all_brands(MixStrategyEnum(m)) for m in modes}
    print(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()
