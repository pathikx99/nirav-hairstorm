"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { FlaskConical, X } from "lucide-react";
import {
  BrandCalibrationStatus,
  StrandTestEntryResponse,
} from "../../types/formulation";
import { ToneFamily } from "../../types/uhcr";
import { getCalibrationStatus, logStrandTest } from "../../services/formulationService";

interface LogStrandTestModalProps {
  open: boolean;
  onClose: () => void;
  manufacturerId?: string | null;
  manufacturerName?: string | null;
  productLine?: string;
  shadeCode?: string;
  shadeName?: string;
  uhcrLevel: number;
  primaryTone: ToneFamily;
  secondaryTone?: ToneFamily | null;
  startLevel: number;
  developerPct: number;
  greyPercentage: number;
}

export function LogStrandTestModal({
  open,
  onClose,
  manufacturerId,
  manufacturerName,
  productLine = "",
  shadeCode = "",
  shadeName = "",
  uhcrLevel,
  primaryTone,
  secondaryTone = null,
  startLevel,
  developerPct,
  greyPercentage,
}: LogStrandTestModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const [codeOverride, setCodeOverride] = useState<string | null>(null);
  const codeInput = codeOverride ?? shadeCode;
  const [lStar, setLStar] = useState("");
  const [aStar, setAStar] = useState("");
  const [bStar, setBStar] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedEntry, setSavedEntry] = useState<StrandTestEntryResponse | null>(null);
  const [brandStatus, setBrandStatus] = useState<BrandCalibrationStatus | null>(null);

  // Sync native modal state and fetch brand calibration status when opened
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;

    if (open) {
      if (!dlg.open) {
        dlg.showModal();
      }
      getCalibrationStatus()
        .then((res) => {
          const found = res.brands.find(
            (b) =>
              (manufacturerId && b.manufacturer_id === manufacturerId) ||
              (manufacturerName && b.manufacturer === manufacturerName)
          );
          setBrandStatus(found ?? null);
        })
        .catch(() => setBrandStatus(null));
    } else if (dlg.open) {
      dlg.close();
    }
  }, [open, manufacturerId, manufacturerName]);

  // Progressive enhancement: click-outside light dismiss where closedby="any" is unsupported
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg || "closedBy" in HTMLDialogElement.prototype) return;

    const outside = (e: PointerEvent) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) dlg.close();
    };
    dlg.addEventListener("pointerdown", onDown);
    dlg.addEventListener("pointerup", onUp);
    return () => {
      dlg.removeEventListener("pointerdown", onDown);
      dlg.removeEventListener("pointerup", onUp);
    };
  }, []);

  const handleCloseEvent = () => {
    const dlg = dialogRef.current;
    if (dlg) dlg.returnValue = "";
    setCodeOverride(null);
    setErrorMsg(null);
    setSavedEntry(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const L = Number(lStar);
    const a = Number(aStar);
    const b = Number(bStar);
    if (!codeInput.trim()) {
      setErrorMsg("Enter the shade code tested (e.g. 7/0).");
      return;
    }
    if (!Number.isFinite(L) || L < 0 || L > 100) {
      setErrorMsg("Measured L* must be between 0 and 100.");
      return;
    }
    if (!Number.isFinite(a) || a < -128 || a > 127 || !Number.isFinite(b) || b < -128 || b > 127) {
      setErrorMsg("Measured a* and b* must be between -128 and 127.");
      return;
    }

    try {
      setSubmitting(true);
      const entry = await logStrandTest({
        manufacturer_id: manufacturerId || undefined,
        manufacturer: !manufacturerId && manufacturerName ? manufacturerName : undefined,
        product_line: productLine,
        shade_code: codeInput.trim(),
        shade_name: shadeName || codeInput.trim(),
        uhcr_level: uhcrLevel,
        primary_tone: primaryTone,
        secondary_tone: secondaryTone,
        start_level: startLevel,
        developer_pct: developerPct,
        grey_percentage: greyPercentage,
        measured_l_star: L,
        measured_a_star: a,
        measured_b_star: b,
        notes: notes.trim(),
      });
      setSavedEntry(entry);
      setLStar("");
      setAStar("");
      setBStar("");
      setNotes("");
      getCalibrationStatus()
        .then((res) => {
          const found = res.brands.find(
            (row) =>
              (manufacturerId && row.manufacturer_id === manufacturerId) ||
              (manufacturerName && row.manufacturer === manufacturerName)
          );
          setBrandStatus(found ?? null);
        })
        .catch(() => undefined);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save strand test.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={handleCloseEvent}
      {...({ closedby: "any" } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      className="m-auto w-full max-w-md rounded-3xl border border-neutral-700 bg-neutral-950 p-0 text-neutral-100 shadow-2xl backdrop:bg-black/75 print:hidden"
    >
      <div className="flex items-start justify-between gap-3 border-b border-neutral-800 px-5 py-4">
        <div>
          <h1 id={titleId} className="text-base font-black text-white flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-sky-400 shrink-0" aria-hidden="true" />
            <span>Log Measured Strand Test</span>
          </h1>
          <p className="text-[11px] text-neutral-400 mt-0.5">
            {manufacturerName || "Brand"} • L{uhcrLevel} {primaryTone}
            {secondaryTone ? `/${secondaryTone}` : ""} • Start L{startLevel} • {developerPct}% dev
          </p>
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close strand test dialog"
          className="rounded-lg border border-neutral-800 bg-neutral-900 p-1.5 text-neutral-400 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={handleSubmit} noValidate className="p-5 space-y-3.5 text-xs">
        {brandStatus && (
          <div className="rounded-xl border border-neutral-800 bg-neutral-900/70 px-3 py-2 text-[11px] text-neutral-300">
            <span className="font-bold text-white">{brandStatus.manufacturer}:</span>{" "}
            {brandStatus.swatch_count}/{brandStatus.total_shades} swatches ({brandStatus.coverage_pct.toFixed(1)}%)
            {" · "}
            {brandStatus.logged_test_count} logged test{brandStatus.logged_test_count === 1 ? "" : "s"}
            {brandStatus.mean_delta_e00 != null && (
              <span className="block text-[10px] text-sky-300 mt-0.5 font-mono">
                Mean residual ΔE₀₀ {brandStatus.mean_delta_e00.toFixed(2)} (ΔL* {brandStatus.mean_delta_l! >= 0 ? "+" : ""}
                {brandStatus.mean_delta_l!.toFixed(2)})
              </span>
            )}
          </div>
        )}

        <label className="block space-y-1">
          <span className="text-[11px] font-bold text-neutral-300">Shade / Formula Tested</span>
          <input
            type="text"
            required
            maxLength={40}
            value={codeInput}
            onChange={(e) => setCodeOverride(e.target.value)}
            placeholder="e.g. 7/0 or 8/97+9/8"
            className="w-full rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-white"
          />
        </label>

        <div className="grid grid-cols-3 gap-2">
          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-neutral-300">Measured L*</span>
            <input
              type="number"
              required
              autoFocus
              step="0.01"
              min="0"
              max="100"
              value={lStar}
              onChange={(e) => setLStar(e.target.value)}
              placeholder="0–100"
              className="w-full rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-2 text-white font-mono"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-neutral-300">Measured a*</span>
            <input
              type="number"
              required
              step="0.01"
              min="-128"
              max="127"
              value={aStar}
              onChange={(e) => setAStar(e.target.value)}
              placeholder="-128..127"
              className="w-full rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-2 text-white font-mono"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-neutral-300">Measured b*</span>
            <input
              type="number"
              required
              step="0.01"
              min="-128"
              max="127"
              value={bStar}
              onChange={(e) => setBStar(e.target.value)}
              placeholder="-128..127"
              className="w-full rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-2 text-white font-mono"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-[11px] font-bold text-neutral-300">Notes (optional)</span>
          <input
            type="text"
            maxLength={500}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. D65 Konica Minolta reading, 35 min room temp"
            className="w-full rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-white"
          />
        </label>

        {errorMsg && (
          <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-rose-200">
            {errorMsg}
          </p>
        )}

        {savedEntry && (
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-3 py-2 text-emerald-100 space-y-0.5">
            <p className="font-bold">Saved real strand test for {savedEntry.shade_code}.</p>
            <p className="font-mono text-[11px]">
              ΔE₀₀ {savedEntry.delta_e00.toFixed(2)} · ΔL* {savedEntry.delta_l_star >= 0 ? "+" : ""}
              {savedEntry.delta_l_star.toFixed(2)} · ΔC* {savedEntry.delta_c_star >= 0 ? "+" : ""}
              {savedEntry.delta_c_star.toFixed(2)} · ΔH* {savedEntry.delta_h_star >= 0 ? "+" : ""}
              {savedEntry.delta_h_star.toFixed(2)}
            </p>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="rounded-xl border border-neutral-700 bg-neutral-900 px-3.5 py-2 font-bold text-neutral-300 hover:bg-neutral-800 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-sky-500 px-4 py-2 font-black text-neutral-950 hover:bg-sky-400 disabled:opacity-60 cursor-pointer"
          >
            {submitting ? "Saving…" : "Save Reading"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
