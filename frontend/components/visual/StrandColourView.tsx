"use client";

import React, { useState, useSyncExternalStore } from "react";
import { ChevronDown, Contrast, Info } from "lucide-react";
import { ToneFamily, UniversalLevel } from "../../types/uhcr";
import { ApplicationTechnique, LabMeasurement, PredictedResult } from "../../types/formulation";
import { LightingMode, useApp } from "../../context/AppContext";
import {
  applyMetamerism,
  cielabD65ToHex,
  getDisplayedHairColor,
  getGreyFibreColor,
  getStartingHairPreviewShade,
  getUndertoneColor,
  getHairPreviewShade,
  estimateIlluminantShiftDeltaE,
  type HairShadeSpec,
} from "../../services/hairColorimetryService";
import { deltaEToMatchPercent, getMatchAccuracyInfo } from "../../services/matchAccuracy";
import { HairPhotoSwatch } from "./HairPhotoSwatch";
import { lightPhotoShade } from "../../services/hairPhotoPreview";
import { HairStrandMacroStudio } from "./HairStrandMacroStudio";
import type { StrandCaliber, StrandCondition, StrandPorosity } from "./GeneratedHairStrands";

interface StrandPreviewSpec extends HairShadeSpec {
  greyPercentage?: number;
  caliber?: StrandCaliber;
  porosity?: StrandPorosity;
  condition?: StrandCondition;
}

interface StrandColourViewProps {
  shade: StrandPreviewSpec;
  lightingMode: LightingMode;
  onLightingModeChange: (mode: LightingMode) => void;
  technique?: ApplicationTechnique;
  showLightingComparison?: boolean;
  showPaletteReference?: boolean;
  isLivePreview?: boolean;
  useStartingChartPalette?: boolean;
  predictedResult?: PredictedResult | null;
  onShadeChange?: (level: UniversalLevel, primary: ToneFamily, secondary: ToneFamily | null) => void;
  swatchExposure?: number;
}

function parseLabTuple(lab?: LabMeasurement | null): [number, number, number] | null {
  if (!lab || lab.l_star == null || lab.a_star == null || lab.b_star == null) return null;
  const L = Number(lab.l_star);
  const a = Number(lab.a_star);
  const b = Number(lab.b_star);
  if (!Number.isFinite(L) || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  return [L, a, b];
}

const subscribeDisplayGamut = (onChange: () => void) => {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mq = window.matchMedia("(color-gamut: p3)");
  mq.addEventListener?.("change", onChange);
  return () => mq.removeEventListener?.("change", onChange);
};
const getDisplayGamutSnapshot = (): "sRGB" | "Display-P3" =>
  typeof window !== "undefined" && window.matchMedia?.("(color-gamut: p3)").matches ? "Display-P3" : "sRGB";
const getDisplayGamutServerSnapshot = (): "sRGB" | "Display-P3" | null => null;

const PALETTE_SWATCHES: Array<{
  label: string;
  level: UniversalLevel;
  primary: ToneFamily;
  secondary: ToneFamily | null;
}> = [
  { label: "1 Black", level: 1, primary: "NATURAL", secondary: null },
  { label: "2 Brown Black", level: 2, primary: "NATURAL", secondary: null },
  { label: "3 Dark Brown", level: 3, primary: "NATURAL", secondary: null },
  { label: "4 Med Brown", level: 4, primary: "NATURAL", secondary: null },
  { label: "5 Light Brown", level: 5, primary: "NATURAL", secondary: null },
  { label: "5 Chocolate", level: 5, primary: "NATURAL", secondary: "GOLD" },
  { label: "5 Burgundy", level: 5, primary: "RED", secondary: "VIOLET" },
  { label: "6 Dark Blonde", level: 6, primary: "NATURAL", secondary: null },
  { label: "6 Copper", level: 6, primary: "COPPER", secondary: null },
  { label: "7 Medium Blonde", level: 7, primary: "NATURAL", secondary: null },
  { label: "7 Ash", level: 7, primary: "ASH", secondary: null },
  { label: "7 Gold", level: 7, primary: "GOLD", secondary: null },
  { label: "7 Copper Gold", level: 7, primary: "COPPER", secondary: "GOLD" },
  { label: "8 Light Blonde", level: 8, primary: "NATURAL", secondary: null },
  { label: "8 Honey", level: 8, primary: "GOLD", secondary: "NATURAL" },
  { label: "8 Cool Ash", level: 8, primary: "ASH", secondary: "PEARL" },
  { label: "9 Very Light Blonde", level: 9, primary: "NATURAL", secondary: null },
  { label: "9 Champagne", level: 9, primary: "GOLD", secondary: "ASH" },
  { label: "9 Pearl", level: 9, primary: "PEARL", secondary: "ASH" },
  { label: "10 Platinum", level: 10, primary: "ASH", secondary: "VIOLET" },
  { label: "10 Natural Blonde", level: 10, primary: "NATURAL", secondary: null },
];

export function StrandColourView({
  shade: activeSpec,
  lightingMode,
  onLightingModeChange,
  technique = "ALL_OVER",
  showLightingComparison = false,
  showPaletteReference = false,
  isLivePreview = false,
  useStartingChartPalette = false,
  predictedResult = null,
  onShadeChange,
  swatchExposure,
}: StrandColourViewProps) {
  const context = useApp();
  const isChemist = context?.mode === "CHEMIST";
  const [greyMat, setGreyMat] = useState<boolean>(true);
  const displayGamut = useSyncExternalStore(
    subscribeDisplayGamut,
    getDisplayGamutSnapshot,
    getDisplayGamutServerSnapshot,
  );
  const isMultiBlend = (activeSpec.blendShades?.length ?? 0) >= 2;
  const previewShade = useStartingChartPalette
    ? getStartingHairPreviewShade(activeSpec)
    : getHairPreviewShade(activeSpec);
  const exactChartColour = "exactChartColour" in previewShade && Boolean(previewShade.exactChartColour);
  // Only show raw exposed warm undercoat on starting/bleached hair — dyed target shades
  // (BLUE, ASH, PEARL, VIOLET, GREEN) must keep clean self-hue shadows without orange-brown mud.
  const undercoatHex =
    useStartingChartPalette || activeSpec.isBleached
      ? getUndertoneColor(activeSpec.level).base
      : undefined;

  const labD65 = parseLabTuple(predictedResult?.illuminant_labs?.D65 ?? predictedResult?.lab_measurement);
  const hasSpectralPrediction = labD65 !== null;

  const targetDayHex = exactChartColour
    ? applyMetamerism(previewShade.base, "DAYLIGHT")
    : getDisplayedHairColor(
        previewShade.base,
        "DAYLIGHT",
        previewShade.referenceColour
      );
  const apiDisplayHexes = predictedResult?.illuminant_display_hexes;
  const rawPredictedDayHex =
    apiDisplayHexes?.D65 ??
    (labD65 ? cielabD65ToHex(labD65[0], labD65[1], labD65[2]) : null);
  const predictedDayHex = rawPredictedDayHex
    ? getDisplayedHairColor(rawPredictedDayHex, "DAYLIGHT", true)
    : null;
  const predictedWarmHex = apiDisplayHexes?.A
    ? getDisplayedHairColor(apiDisplayHexes.A, "DAYLIGHT", true)
    : rawPredictedDayHex
      ? getDisplayedHairColor(rawPredictedDayHex, "WARM", true)
      : null;
  const predictedCoolHex = apiDisplayHexes?.SALON_LED
    ? getDisplayedHairColor(apiDisplayHexes.SALON_LED, "DAYLIGHT", true)
    : rawPredictedDayHex
      ? getDisplayedHairColor(rawPredictedDayHex, "COOL", true)
      : null;
  const predictedHexMap =
    predictedDayHex && predictedWarmHex && predictedCoolHex
      ? {
          DAYLIGHT: predictedDayHex,
          WARM: predictedWarmHex,
          COOL: predictedCoolHex,
        }
      : undefined;

  const exposedPigment = activeSpec.isBleached ? getUndertoneColor(activeSpec.level) : undefined;
  const displayDayHex = predictedHexMap?.DAYLIGHT ?? targetDayHex;
  const activeDisplayHex =
    lightingMode === "WARM"
      ? predictedHexMap?.WARM ??
        (exactChartColour
          ? applyMetamerism(previewShade.base, "WARM")
          : getDisplayedHairColor(previewShade.base, "WARM", previewShade.referenceColour))
      : lightingMode === "COOL"
      ? predictedHexMap?.COOL ??
        (exactChartColour
          ? applyMetamerism(previewShade.base, "COOL")
          : getDisplayedHairColor(previewShade.base, "COOL", previewShade.referenceColour))
      : displayDayHex;
  const activeDeltaEShift = hasSpectralPrediction
    ? lightingMode === "WARM"
      ? (predictedResult?.metamerism_d65_to_a ?? estimateIlluminantShiftDeltaE(displayDayHex, "WARM"))
      : lightingMode === "COOL"
        ? (predictedResult?.metamerism_d65_to_led ?? estimateIlluminantShiftDeltaE(displayDayHex, "COOL"))
        : 0
    : lightingMode === "WARM"
      ? estimateIlluminantShiftDeltaE(previewShade.base, "WARM")
      : lightingMode === "COOL"
        ? estimateIlluminantShiftDeltaE(previewShade.base, "COOL")
        : 0;
  const matchPct =
    predictedResult?.match_percentage ??
    (predictedResult?.predicted_delta_e00 != null
      ? deltaEToMatchPercent(predictedResult.predicted_delta_e00)
      : null);
  const matchInfo = matchPct != null ? getMatchAccuracyInfo(matchPct, !isChemist) : null;
  const plainDeltaHint = (() => {
    const dl = predictedResult?.delta_l_star ?? 0;
    const dc = predictedResult?.delta_c_star ?? 0;
    const dh = predictedResult?.delta_h_star ?? 0;
    const de = predictedResult?.predicted_delta_e00 ?? 0;
    if (de <= 1.2) return "Spot on match";
    const hints: string[] = [];
    if (Math.abs(dl) >= 2.0) hints.push(dl > 0 ? "slightly lighter" : "slightly darker");
    if (Math.abs(dc) >= 2.5) hints.push(dc > 0 ? "more vivid" : "softer/muted");
    if (Math.abs(dh) >= 2.5) hints.push(dh > 0 ? "slight hue shift warmer" : "slight hue shift cooler");
    return hints.length ? hints.join(", ") : "Very close visual match";
  })();

  const selectedPreset = PALETTE_SWATCHES.find((swatch) =>
    swatch.level === activeSpec.level &&
    swatch.primary === activeSpec.primaryTone &&
    swatch.secondary === (activeSpec.secondaryTone ?? null),
  );

  return (
    <div className="space-y-3">
      <HairStrandMacroStudio
        level={activeSpec.level}
        primaryTone={activeSpec.primaryTone}
        secondaryTone={activeSpec.secondaryTone ?? null}
        intensity={activeSpec.intensity || "STANDARD"}
        technique={technique}
        lightingMode={lightingMode}
        onLightingModeChange={onLightingModeChange}
        greyPercentage={activeSpec.greyPercentage || 0}
        previewShade={previewShade}
        isBleached={activeSpec.isBleached}
        initialCaliber={activeSpec.caliber}
        porosity={activeSpec.porosity}
        condition={activeSpec.condition}
        undercoatHex={undercoatHex}
        blendCount={isMultiBlend ? activeSpec.blendShades!.length : 0}
        isLivePreview={isLivePreview}
        hasSpectralPrediction={hasSpectralPrediction}
        showLightingComparison={showLightingComparison}
        proofingMat={greyMat}
        predictedDisplayHexes={predictedHexMap}
        swatchExposure={swatchExposure}
      />

      {/* Compact full-width proofing, calibration & page-specific controls moved from removed sidebar */}
      <div className="rounded-2xl border border-neutral-800 bg-neutral-950/90 px-4 py-3 shadow-lg space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <button
              type="button"
              aria-pressed={greyMat}
              onClick={() => setGreyMat((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold transition-colors cursor-pointer shrink-0 ${
                greyMat
                  ? "border-neutral-400 bg-neutral-700 text-white"
                  : "border-neutral-700 bg-neutral-900 text-neutral-400 hover:text-white"
              }`}
            >
              <Contrast className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{greyMat ? "18% Grey Mat: On" : "18% Grey Mat: Off"}</span>
            </button>

            <span className={`text-[11px] text-amber-300/90 ${isChemist ? "font-mono" : "font-semibold"}`}>
              {isChemist
                ? `${activeDisplayHex.toUpperCase()} • ΔE₀₀ shift ${activeDeltaEShift.toFixed(1)} vs D65`
                : lightingMode === "DAYLIGHT"
                  ? "Outdoor daylight (true shade)"
                  : activeDeltaEShift < 1.0
                    ? "Looks almost the same indoors"
                    : activeDeltaEShift <= 3.0
                      ? "Looks slightly different in this light"
                      : "Noticeable shift in this light"}
            </span>

            <span className="inline-flex items-center gap-1 text-[10px] text-neutral-400">
              <Info className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Turn off Night Shift / True Tone for accurate colour</span>
            </span>
          </div>

          {onShadeChange && (
            <label className="flex items-center gap-2 text-xs font-semibold text-neutral-300 shrink-0">
              <span className="whitespace-nowrap">Target shade</span>
              <div className="relative">
                <select
                  value={selectedPreset?.label ?? ""}
                  onChange={(event) => {
                    const shade = PALETTE_SWATCHES.find((swatch) => swatch.label === event.target.value);
                    if (shade) onShadeChange(shade.level, shade.primary, shade.secondary);
                  }}
                  className="appearance-none rounded-lg border border-neutral-700 bg-neutral-900 pl-2.5 pr-8 py-1 text-xs text-white cursor-pointer"
                >
                  <option value="" disabled>Custom shade</option>
                  {PALETTE_SWATCHES.map((swatch) => (
                    <option key={swatch.label} value={swatch.label}>{swatch.label}</option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-neutral-400"
                  aria-hidden="true"
                />
              </div>
            </label>
          )}
        </div>

        {/* Step 3: Full-width Target vs Predicted proofing strip */}
        {hasSpectralPrediction && predictedDayHex && (
          <div className="rounded-xl border border-neutral-800 bg-neutral-900/70 p-3 flex flex-col sm:flex-row sm:items-center gap-3">
            <div className={`grid grid-cols-2 gap-2 rounded-lg shrink-0 sm:w-64 ${greyMat ? "bg-[#767676] p-1.5" : ""}`}>
              <div className="space-y-0.5 text-center">
                <div
                  className="h-8 rounded-md border border-black/25"
                  style={{ backgroundColor: targetDayHex, forcedColorAdjust: "none" }}
                />
                <span className={`block text-[9px] font-bold ${greyMat ? "text-neutral-950" : "text-neutral-400"}`}>
                  Target (D65)
                </span>
              </div>
              <div className="space-y-0.5 text-center">
                <div
                  className="h-8 rounded-md border border-black/25"
                  style={{ backgroundColor: activeDisplayHex, forcedColorAdjust: "none" }}
                />
                <span className={`block text-[9px] font-bold ${greyMat ? "text-neutral-950" : "text-amber-300"}`}>
                  Predicted ({lightingMode === "WARM" ? "3000K" : lightingMode === "COOL" ? "4000K" : "D65"})
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 min-w-0">
              {matchInfo && (
                <span className={`inline-flex items-center justify-center rounded-md border px-2 py-0.5 text-[10px] font-bold ${matchInfo.badgeClass}`}>
                  {matchInfo.badgeText}
                  {isChemist && predictedResult?.predicted_delta_e00 != null
                    ? ` · ΔE₀₀ ${predictedResult.predicted_delta_e00.toFixed(1)}`
                    : ""}
                </span>
              )}
              <span className="text-[10px] text-neutral-300 font-semibold">
                {exposedPigment
                  ? "Exposed pigment"
                  : isChemist
                    ? `Kubelka-Munk 380–750 nm · ${predictedResult?.swatch_lab_calibrated ? "Lab-calibrated" : "Provisional"}`
                    : "Predicted result for your mixed bowl"}
              </span>
              {predictedResult && predictedResult.predicted_delta_e00 != null && (
                <span className="text-[10px] text-neutral-300 font-mono">
                  {isChemist &&
                  predictedResult.delta_l_star != null &&
                  predictedResult.delta_c_star != null &&
                  predictedResult.delta_h_star != null
                    ? (() => {
                        const fmt = (v: number) => {
                          const n = Math.abs(v) < 0.05 ? 0 : v;
                          return `${n >= 0 ? "+" : ""}${n.toFixed(1)}`;
                        };
                        return `ΔL* ${fmt(predictedResult.delta_l_star)} · ΔC* ${fmt(predictedResult.delta_c_star)} · ΔH* ${fmt(predictedResult.delta_h_star)}`;
                      })()
                    : plainDeltaHint}
                </span>
              )}
              {isChemist && predictedResult?.calibration_coverage != null && (
                <span className="text-[10px] text-neutral-400 font-mono">
                  Lab-calibrated: {Math.round(predictedResult.calibration_coverage * 100)}% of bowl
                </span>
              )}
            </div>
          </div>
        )}

        <details className="rounded-xl border border-neutral-800/80 bg-neutral-900/50 px-3 py-1.5 text-[10px] text-neutral-300">
          <summary className="cursor-pointer font-bold text-neutral-300 hover:text-white select-none">
            Quick Screen Calibration Check
          </summary>
          <div className="mt-2 flex flex-col sm:flex-row sm:items-center gap-3">
            <div
              aria-label="5-step greyscale calibration ramp"
              className="grid grid-cols-5 gap-0.5 rounded-md overflow-hidden border border-neutral-700 sm:w-52 shrink-0"
            >
              {["#141414", "#2e2e2e", "#767676", "#bcbcbc", "#f0f0f0"].map((step) => (
                <span key={step} className="h-4 block" style={{ backgroundColor: step, forcedColorAdjust: "none" }} />
              ))}
            </div>
            <ul className="flex flex-wrap gap-x-4 gap-y-0.5 text-[9px] text-neutral-400 leading-snug">
              <li>• Confirm all 5 grey steps look distinct (L1–L2 black detail visible).</li>
              <li>• Disable Night Shift, True Tone, Vivid OLED, and auto-brightness.</li>
              <li>• Match Sun / Salon / Cool above to the chair&apos;s mirror light.</li>
              {displayGamut && (
                <li>
                  • Screen gamut: <span className="font-mono text-neutral-200">{displayGamut}</span>{" "}
                  (natural shades fit sRGB; vivid fashion reds benefit from Display-P3).
                </li>
              )}
            </ul>
          </div>
        </details>

        {showPaletteReference && (
          <div className="space-y-1.5 pt-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 block">
              Salon Colour Palette Reference:
            </span>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
              {PALETTE_SWATCHES.map((sw) => {
                const shade = getHairPreviewShade({
                  level: sw.level,
                  primaryTone: sw.primary,
                  secondaryTone: sw.secondary,
                  intensity: activeSpec.intensity,
                });
                const isMatch =
                  activeSpec.level === sw.level &&
                  activeSpec.primaryTone === sw.primary &&
                  (activeSpec.secondaryTone ?? null) === sw.secondary;
                return (
                  <div
                    key={sw.label}
                    className={`rounded-xl border p-1.5 ${isMatch
                      ? "border-amber-400 bg-amber-500/20 ring-1 ring-amber-400/60"
                      : "border-neutral-800 bg-neutral-900/70"}`}
                  >
                    <span className="block rounded-[7px] bg-[#767676] p-[2px] mb-1">
                      <HairPhotoSwatch
                        className="block h-8 w-full rounded-[5px] border border-black/25 object-cover"
                        shade={lightPhotoShade(shade, lightingMode)}
                        silver={getGreyFibreColor(lightingMode)}
                      />
                    </span>
                    <span className="text-[10px] font-bold text-neutral-200 block leading-tight">
                      {sw.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
