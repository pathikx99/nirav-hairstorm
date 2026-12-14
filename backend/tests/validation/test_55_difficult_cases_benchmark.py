"""In-process pytest wrapper running all 55 difficult salon cases against JsonCatalogueStore."""

from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

from backend.app.catalogue.store import JsonCatalogueStore
from backend.app.main import create_app
from scripts import benchmark_55_difficult_cases as b55


def test_55_difficult_salon_cases_live_accuracy() -> None:
    """Execute all 55 difficult salon cases live against the JSON catalogue API."""
    store = JsonCatalogueStore.get()
    store.ensure_loaded()

    slug_to_id = {m.slug: str(m.id) for m in store.manufacturers.values()}
    mfg_map = {
        b55.MFG_WELLA: slug_to_id["wella-india"],
        b55.MFG_LOREAL: slug_to_id["loreal-india"],
        b55.MFG_SCHWARZKOPF: slug_to_id["schwarzkopf-india"],
    }

    app = create_app()
    with TestClient(app) as client:

        def _post(path: str, payload: dict[str, Any]) -> Any:
            return client.post(path, json=payload)

        results, summary = b55.run_suite(
            post_fn=_post,
            mfg_id_map=mfg_map,
            save_artifact=False,
        )

    assert len(results) == 55
    failed = [f"{r.case_id}: {r.notes}" for r in results if not r.passed]
    assert summary["total_passed"] == 55, f"Failed cases: {failed}"
    assert summary["mean_delta_e00"] <= 2.5
    assert summary["mean_accuracy_pct"] >= 95.0
