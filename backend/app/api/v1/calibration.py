"""
Real-World Calibration & Strand-Test Logging API.

Exposes per-brand swatch coverage/residuals and lets stylists/chemists log
measured salon strand tests directly from ``/formulation`` into the same JSONL
file consumed by ``scripts/calibration_feedback.py``.
"""

from __future__ import annotations

import datetime as dt
import json
import os
import threading
from pathlib import Path
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from backend.app.catalogue.store import JsonCatalogueStore, get_json_store
from backend.app.universal_colour.colour_science import (
    ciede2000,
    compute_lab_delta_breakdown,
    validate_lab_values,
)
from backend.app.universal_colour.enums import ToneFamilyEnum
from backend.app.universal_colour.kubelka_munk import estimate_shade_cielab

ROOT = Path(__file__).resolve().parents[4]
_LOCK = threading.Lock()
_SWATCH_PATH = ROOT / "data" / "validation" / "physical_swatches.json"

router = APIRouter(prefix="/calibration", tags=["Calibration"])


def _log_path() -> Path:
    override = os.getenv("STRAND_TEST_LOG_PATH")
    if override:
        return Path(override)
    return ROOT / "data" / "validation" / "strand_test_log.jsonl"


def _load_swatches() -> list[dict[str, Any]]:
    if not _SWATCH_PATH.exists():
        return []
    try:
        payload = json.loads(_SWATCH_PATH.read_text(encoding="utf-8"))
        rows = payload.get("swatches")
        return rows if isinstance(rows, list) else []
    except (OSError, json.JSONDecodeError):
        return []


def _load_log(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    rows: list[dict[str, Any]] = []
    try:
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line:
                continue
            rows.append(json.loads(line))
    except (OSError, json.JSONDecodeError):
        return []
    return rows


class BrandCalibrationStatus(BaseModel):
    manufacturer_id: str
    manufacturer: str
    swatch_count: int
    total_shades: int
    coverage_pct: float
    logged_test_count: int
    measured_n: int
    mean_delta_l: float | None = None
    mean_delta_a: float | None = None
    mean_delta_b: float | None = None
    mean_delta_e00: float | None = None


class CalibrationStatusResponse(BaseModel):
    total_swatches: int
    total_logged_tests: int
    brands: list[BrandCalibrationStatus]


class StrandTestCreateRequest(BaseModel):
    manufacturer_id: UUID | None = None
    manufacturer: str | None = Field(default=None, max_length=120)
    product_line: str = Field(default="", max_length=120)
    shade_code: str = Field(min_length=1, max_length=40)
    shade_name: str = Field(default="", max_length=160)
    uhcr_level: int = Field(ge=1, le=10)
    primary_tone: ToneFamilyEnum
    secondary_tone: ToneFamilyEnum | None = None
    start_level: int = Field(default=7, ge=1, le=10)
    developer_pct: float = Field(default=6.0, ge=0.0, le=12.0)
    grey_percentage: float = Field(default=0.0, ge=0.0, le=100.0)
    measured_l_star: float = Field(ge=0.0, le=100.0)
    measured_a_star: float = Field(ge=-128.0, le=127.0)
    measured_b_star: float = Field(ge=-128.0, le=127.0)
    notes: str = Field(default="", max_length=500)


class StrandTestEntryResponse(BaseModel):
    logged_at: str
    manufacturer: str
    product_line: str
    shade_code: str
    shade_name: str
    uhcr_level: int
    primary_tone: str
    secondary_tone: str | None
    start_level: int
    developer_pct: float
    grey_percentage: float
    measured_lab: list[float]
    predicted_lab: list[float]
    delta_e00: float
    delta_l_star: float
    delta_c_star: float
    delta_h_star: float
    notes: str


@router.get("/status", response_model=CalibrationStatusResponse)
async def get_calibration_status(
    store: JsonCatalogueStore = Depends(get_json_store),
) -> CalibrationStatusResponse:
    """Return real physical swatch coverage, logged strand-test counts, and CIELAB residuals."""
    swatches = _load_swatches()
    with _LOCK:
        log_entries = _load_log(_log_path())

    sw_counts: dict[str, int] = {}
    lg_counts: dict[str, int] = {}
    residuals: dict[str, list[tuple[float, float, float, float]]] = {}

    for sw in swatches:
        name = str(sw.get("manufacturer", "")).strip()
        if not name:
            continue
        sw_counts[name] = sw_counts.get(name, 0) + 1
        lab = sw.get("cielab") or {}
        if all(k in lab for k in ("l_star", "a_star", "b_star")):
            pred = estimate_shade_cielab(
                level=int(sw.get("uhcr_level", 7)),
                primary_tone=str(sw.get("primary_tone", "NATURAL")).upper(),
                secondary_tone=sw.get("secondary_tone"),
                illuminant="D65",
            )
            ml, ma, mb = float(lab["l_star"]), float(lab["a_star"]), float(lab["b_star"])
            residuals.setdefault(name, []).append(
                (ml - pred[0], ma - pred[1], mb - pred[2], ciede2000(*pred, ml, ma, mb))
            )

    for row in log_entries:
        name = str(row.get("manufacturer", "")).strip()
        if not name:
            continue
        lg_counts[name] = lg_counts.get(name, 0) + 1
        ml_raw = row.get("measured_lab")
        pl_raw = row.get("predicted_lab")
        if (
            isinstance(ml_raw, list)
            and len(ml_raw) == 3
            and isinstance(pl_raw, list)
            and len(pl_raw) == 3
        ):
            ml, ma, mb = (float(x) for x in ml_raw)
            pl, pa, pb = (float(x) for x in pl_raw)
            residuals.setdefault(name, []).append(
                (ml - pl, ma - pa, mb - pb, ciede2000(pl, pa, pb, ml, ma, mb))
            )

    brands: list[BrandCalibrationStatus] = []
    for mfg in sorted(store.manufacturers.values(), key=lambda m: m.name):
        shades_n = len(store.get_manufacturer_shades(mfg.id, market="IN"))
        sw_n = sw_counts.get(mfg.name, 0)
        res_items = residuals.get(mfg.name, [])
        n = len(res_items)
        brands.append(
            BrandCalibrationStatus(
                manufacturer_id=str(mfg.id),
                manufacturer=mfg.name,
                swatch_count=sw_n,
                total_shades=shades_n,
                coverage_pct=round((100.0 * sw_n / shades_n), 1) if shades_n else 0.0,
                logged_test_count=lg_counts.get(mfg.name, 0),
                measured_n=n,
                mean_delta_l=round(sum(x[0] for x in res_items) / n, 2) if n else None,
                mean_delta_a=round(sum(x[1] for x in res_items) / n, 2) if n else None,
                mean_delta_b=round(sum(x[2] for x in res_items) / n, 2) if n else None,
                mean_delta_e00=round(sum(x[3] for x in res_items) / n, 2) if n else None,
            )
        )

    return CalibrationStatusResponse(
        total_swatches=len(swatches),
        total_logged_tests=len(log_entries),
        brands=brands,
    )


@router.post(
    "/strand-tests",
    response_model=StrandTestEntryResponse,
    status_code=status.HTTP_201_CREATED,
)
async def log_strand_test(
    payload: StrandTestCreateRequest,
    store: JsonCatalogueStore = Depends(get_json_store),
) -> StrandTestEntryResponse:
    """Append a real salon strand-test measurement to the calibration log."""
    mfg_name: str | None = None
    if payload.manufacturer_id is not None:
        mfg = store.get_manufacturer(payload.manufacturer_id)
        if mfg is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Manufacturer '{payload.manufacturer_id}' not found.",
            )
        mfg_name = mfg.name
    elif payload.manufacturer:
        target_name = payload.manufacturer.strip()
        match = next(
            (m for m in store.manufacturers.values() if m.name == target_name),
            None,
        )
        if match is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"Unknown manufacturer '{target_name}'.",
            )
        mfg_name = match.name
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Either manufacturer_id or manufacturer is required.",
        )

    if not validate_lab_values(
        payload.measured_l_star,
        payload.measured_a_star,
        payload.measured_b_star,
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Invalid measured CIELAB values (expected finite L* 0..100, a*/b* -128..127).",
        )

    sec_tone = payload.secondary_tone.value if payload.secondary_tone else None
    pred = estimate_shade_cielab(
        level=payload.uhcr_level,
        primary_tone=payload.primary_tone.value,
        secondary_tone=sec_tone,
        illuminant="D65",
    )
    de = ciede2000(*pred, payload.measured_l_star, payload.measured_a_star, payload.measured_b_star)
    dl, dc, dh = compute_lab_delta_breakdown(
        pred,
        (payload.measured_l_star, payload.measured_a_star, payload.measured_b_star),
    )

    clean_code = payload.shade_code.strip()
    if not clean_code:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="shade_code cannot be empty.",
        )

    entry = {
        "logged_at": dt.datetime.now(dt.UTC).isoformat(),
        "manufacturer": mfg_name,
        "product_line": payload.product_line.strip(),
        "shade_code": clean_code,
        "shade_name": payload.shade_name.strip() or clean_code,
        "uhcr_level": payload.uhcr_level,
        "primary_tone": payload.primary_tone.value,
        "secondary_tone": sec_tone,
        "start_level": payload.start_level,
        "developer_pct": round(float(payload.developer_pct), 2),
        "grey_percentage": round(float(payload.grey_percentage), 1),
        "measured_lab": [
            round(float(payload.measured_l_star), 2),
            round(float(payload.measured_a_star), 2),
            round(float(payload.measured_b_star), 2),
        ],
        "predicted_lab": [round(pred[0], 2), round(pred[1], 2), round(pred[2], 2)],
        "delta_e00": round(de, 2),
        "notes": payload.notes.strip(),
    }

    target_log = _log_path()
    with _LOCK:
        target_log.parent.mkdir(parents=True, exist_ok=True)
        with target_log.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(entry) + "\n")

    return StrandTestEntryResponse(
        **entry,
        delta_l_star=round(dl, 2),
        delta_c_star=round(dc, 2),
        delta_h_star=round(dh, 2),
    )
