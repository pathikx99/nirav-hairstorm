"""Evaluate theoretical formulation accuracy across the top 3 brands (Wella, L'Oreal, Schwarzkopf)."""

from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.catalogue.store import JsonCatalogueStore  # noqa: E402
from backend.app.formulation.engine import FormulationEngine  # noqa: E402
from backend.app.formulation.schemas import (  # noqa: E402
    ClientHistoryInput,
    HairAssessmentInput,
    HairConditionEnum,
    HairRegionEnum,
    HairRegionInput,
    PorosityEnum,
    TargetColourInput,
)
from backend.app.universal_colour.enums import (  # noqa: E402
    ToneFamilyEnum,
    ToneIntensityEnum,
    UniversalLevel,
)

TOP_3_SLUGS = ("wella-india", "loreal-india", "schwarzkopf-india")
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
    def zone(region: HairRegionEnum, on_scalp: bool) -> HairRegionInput:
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
            previous_chemical_services=[],
            has_metallic_salts_or_henna=False,
            has_sodium_hydroxide_relaxer=False,
        ),
        roots=zone(HairRegionEnum.ROOTS, True),
        mid_lengths=zone(HairRegionEnum.MID_LENGTHS, False),
        ends=zone(HairRegionEnum.ENDS, False),
    )


async def run_matrix(optimize_multi_tube: bool) -> dict[str, Any]:
    store = JsonCatalogueStore.get()
    store.ensure_loaded()
    summary: dict[str, Any] = {"optimize_multi_tube": optimize_multi_tube, "brands": {}}

    for slug in TOP_3_SLUGS:
        mfg = store.manufacturers_by_slug[slug]
        cat_ver = store.get_catalogue_version(mfg.id, "IN")
        plines = store.list_product_lines(mfg.id, market="IN")
        mfg_shades = store.get_manufacturer_shades(mfg.id, market="IN")
        devs = store.list_developers(manufacturer_id=mfg.id, market="IN")
        rules = store.get_manufacturer_rules(mfg.id, market="IN")
        deltas: list[float] = []
        misses: list[dict[str, Any]] = []
        for lvl in TARGET_LEVELS:
            # Evaluate on matching-level canvas to isolate pigment/shade-gamut accuracy cleanly
            assessment = _assessment(lvl)
            for tone in TARGET_TONES:
                target = TargetColourInput(
                    universal_level=UniversalLevel(lvl),
                    primary_tone=tone,
                    secondary_tone=None,
                    tone_intensity=ToneIntensityEnum.STANDARD,
                )
                assert cat_ver is not None
                res = FormulationEngine.evaluate(
                    assessment=assessment,
                    target=target,
                    manufacturer=mfg,
                    product_lines=plines,
                    shades=mfg_shades,
                    developers=devs,
                    rules=rules,
                    catalogue_version=cat_ver,
                    optimize_multi_tube=optimize_multi_tube,
                )
                de = (
                    float(res.predicted_result.predicted_delta_e00)
                    if (res.predicted_result and res.predicted_result.predicted_delta_e00 is not None)
                    else 99.0
                )
                deltas.append(de)
                if de > 2.0:
                    used_shades = [
                        p.shade_code
                        for st in res.stages
                        for p in st.products
                        if p.shade_code
                    ]
                    misses.append({
                        "target": f"L{lvl} {tone.value}",
                        "delta_e00": round(de, 2),
                        "shades": used_shades,
                    })

        n = len(deltas)
        le_05 = sum(1 for d in deltas if d <= 0.5)
        le_10 = sum(1 for d in deltas if d <= 1.0)
        le_20 = sum(1 for d in deltas if d <= 2.0)
        mean_de = sum(deltas) / n
        misses.sort(key=lambda x: x["delta_e00"], reverse=True)
        summary["brands"][mfg.name] = {
            "total_targets": n,
            "mean_delta_e00": round(mean_de, 2),
            "pct_le_0_5": round(100.0 * le_05 / n, 1),
            "pct_le_1_0": round(100.0 * le_10 / n, 1),
            "pct_le_2_0": round(100.0 * le_20 / n, 1),
            "count_gt_2_0": len(misses),
            "worst_misses": misses[:8],
        }
    return summary


def main() -> None:
    mode = sys.argv[1] if len(sys.argv) > 1 else "both"
    out: dict[str, Any] = {}
    if mode in ("single", "both"):
        out["single"] = asyncio.run(run_matrix(False))
    if mode in ("multi", "both"):
        out["multi"] = asyncio.run(run_matrix(True))
    print(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()
