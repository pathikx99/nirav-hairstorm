"use client";

import React, { useState } from "react";
import { Building2, Contrast, Info, Lightbulb, Palette, Sun } from "lucide-react";
import { ToneFamily, UniversalLevel } from "../../types/uhcr";
import { ApplicationTechnique, LabMeasurement, PredictedResult } from "../../types/formulation";
import { LightingMode, useApp } from "../../context/AppContext";
import {
  buildShadeFromHex,
  cielabD65ToHex,
  getDisplayedHairColor,
  computeHairColorimetry,
  getSalonShadeCode,
  getUndertoneColor,
  getHairPreviewShade,
  estimateIlluminantShiftDeltaE,
  type HairShadeSpec,
} from "../../services/hairColorimetryService";
import { deltaEToMatchPercent, getMatchAccuracyInfo } from "../../services/matchAccuracy";
import { HairPhotoSwatch } from "./HairPhotoSwatch";
import { lightPhotoShade } from "../../services/hairPhotoPreview";
import { HairStrandMacroStudio } from "./HairStrandMacroStudio";

interface StrandPreviewSpec extends HairShadeSpec {
  greyPercentage?: number;
}

interface StrandColourViewProps {
  shade: StrandPreviewSpec;
  lightingMode: LightingMode;
  onLightingModeChange: (mode: LightingMode) => void;
  technique?: ApplicationTechnique;
  showLightingComparison?: boolean;
  showPaletteReference?: boolean;
  isLivePreview?: boolean;
  predictedResult?: PredictedResult | null;
  onLevelChange?: (level: UniversalLevel) => void;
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
  predictedResult = null,
  onLevelChange,
  onShadeChange,
  swatchExposure,
}: StrandColourViewProps) {
  const context = useApp();
  const isChemist = context?.mode === "CHEMIST";
  const [greyMat, setGreyMat] = useState<boolean>(false);
  const isMultiBlend = (activeSpec.blendShades?.length ?? 0) >= 2;
  const previewShade = getHairPreviewShade(activeSpec);

  const labD65 = parseLabTuple(predictedResult?.illuminant_labs?.D65 ?? predictedResult?.lab_measurement);
  const labWarm = parseLabTuple(predictedResult?.illuminant_labs?.A);
  const labCool = parseLabTuple(predictedResult?.illuminant_labs?.SALON_LED);
  const hasSpectralPrediction = labD65 !== null;

  const targetDayHex = getDisplayedHairColor(
    previewShade.base,
    "DAYLIGHT",
    previewShade.referenceColour
  );
  const predictedDayHex = labD65 ? cielabD65ToHex(labD65[0], labD65[1], labD65[2]) : null;
  const predictedWarmHex = labWarm
    ? cielabD65ToHex(labWarm[0], labWarm[1], labWarm[2])
    : predictedDayHex
      ? getDisplayedHairColor(predictedDayHex, "WARM", true)
      : null;
  const predictedCoolHex = labCool
    ? cielabD65ToHex(labCool[0], labCool[1], labCool[2])
    : predictedDayHex
      ? getDisplayedHairColor(predictedDayHex, "COOL", true)
      : null;
  const predictedHexMap =
    predictedDayHex && predictedWarmHex && predictedCoolHex
      ? {
          DAYLIGHT: predictedDayHex,
          WARM: predictedWarmHex,
          COOL: predictedCoolHex,
        }
      : undefined;

  const activeColorimetry = computeHairColorimetry(
    activeSpec.level,
    activeSpec.primaryTone,
    activeSpec.secondaryTone ?? null,
    activeSpec.intensity || "STANDARD"
  );
  const exposedPigment = activeSpec.isBleached ? getUndertoneColor(activeSpec.level) : undefined;
  const activeShadeInfo = getSalonShadeCode(
    activeSpec.level,
    activeSpec.primaryTone,
    activeSpec.secondaryTone ?? null
  );
  const displayDayHex = predictedHexMap?.DAYLIGHT ?? targetDayHex;
  const displayWarmHex =
    predictedHexMap?.WARM ??
    getDisplayedHairColor(previewShade.base, "WARM", previewShade.referenceColour);
  const displayCoolHex =
    predictedHexMap?.COOL ??
    getDisplayedHairColor(previewShade.base, "COOL", previewShade.referenceColour);
  const activeDisplayHex =
    lightingMode === "WARM"
      ? displayWarmHex
      : lightingMode === "COOL"
      ? displayCoolHex
      : displayDayHex;
  const swatchShadeForMode = (mode: LightingMode) => {
    const predHex = predictedHexMap?.[mode];
    if (predHex) return buildShadeFromHex(predHex);
    return lightPhotoShade(previewShade, mode);
  };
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
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
      <div className="lg:col-span-8 flex flex-col gap-3">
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
          blendCount={isMultiBlend ? activeSpec.blendShades!.length : 0}
          showLightingComparison={showLightingComparison}
          proofingMat={greyMat}
          predictedDisplayHexes={predictedHexMap}
          swatchExposure={swatchExposure}
          className="h-full"
        />
      </div>

      <div className="lg:col-span-4 rounded-3xl border border-neutral-800 bg-neutral-950/90 p-4 sm:p-5 shadow-2xl self-start space-y-3">
        <div className="flex items-center justify-between gap-2 border-b border-neutral-800/80 pb-2.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <h3 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-1.5">
              <Palette className="h-3.5 w-3.5 text-amber-400 shrink-0" aria-hidden="true" /> Colour Palette
            </h3>
            {isLivePreview && (
              <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full bg-amber-400 text-neutral-950 shrink-0">
                Live
              </span>
            )}
          </div>
          <span className="text-[10px] font-mono font-bold text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded-full border border-amber-500/30 shrink-0">
            L{activeSpec.level} • {exposedPigment ? "Bleached base" : isMultiBlend ? `${activeSpec.blendShades!.length}-Colour Mix` : activeShadeInfo.code}
          </span>
        </div>

        <figure className="space-y-2.5 text-center">
          {/* Pure black default background for hair previews; optional 18% grey proofing mat */}
          <div
            className={`mx-auto w-full max-w-52 rounded-2xl transition-colors ${
              greyMat
                ? "bg-[#777777] p-2.5 border border-neutral-500/60"
                : "bg-black p-2 border border-neutral-800/80"
            }`}
          >
            <div className="overflow-hidden rounded-xl border border-white/20 bg-neutral-900 shadow-lg">
              <div className="relative h-28 w-full">
                <HairPhotoSwatch
                  className="block h-full w-full object-cover scale-105"
                  shade={swatchShadeForMode(lightingMode)}
                  greyPercentage={activeSpec.greyPercentage || 0}
                  exposure={swatchExposure}
                />
                {/* Ultra-subtle cylindrical edge shading (avoids shifting perceived mean tone/hue) */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background:
                      "linear-gradient(90deg, rgba(0,0,0,0.14) 0%, rgba(0,0,0,0) 24%, rgba(0,0,0,0) 76%, rgba(0,0,0,0.14) 100%)",
                  }}
                />
                <span className="absolute bottom-1.5 right-2 rounded-md bg-black/70 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white/90 border border-white/15">
                  {lightingMode === "WARM" ? "3000K" : lightingMode === "COOL" ? "4000K" : "D65"}
                </span>
                {hasSpectralPrediction && (
                  <span
                    data-testid="spectral-preview-badge"
                    className="absolute top-1.5 left-1.5 rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-300 border border-emerald-500/40"
                  >
                    {isChemist ? "KM Spectral" : "Formula Preview"}
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex justify-center">
            <button
              type="button"
              aria-pressed={greyMat}
              onClick={() => setGreyMat((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
                greyMat
                  ? "border-neutral-400 bg-neutral-700 text-white"
                  : "border-neutral-700 bg-neutral-900 text-neutral-400 hover:text-white"
              }`}
            >
              <Contrast className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{greyMat ? "18% Grey Mat: On" : "18% Grey Mat: Off"}</span>
            </button>
          </div>
          {hasSpectralPrediction && predictedDayHex && (
            <div className="mx-auto max-w-52 rounded-xl border border-neutral-800 bg-neutral-900/70 p-2 space-y-1.5">
              <div className="grid grid-cols-2 gap-1.5">
                <div className="space-y-0.5">
                  <div
                    className={`h-7 rounded-md border border-white/15 ${greyMat ? "ring-2 ring-[#777777]" : ""}`}
                    style={{ backgroundColor: targetDayHex }}
                  />
                  <span className="block text-[9px] font-bold text-neutral-400">Target (D65)</span>
                </div>
                <div className="space-y-0.5">
                  <div
                    className={`h-7 rounded-md border border-white/15 ${greyMat ? "ring-2 ring-[#777777]" : ""}`}
                    style={{ backgroundColor: activeDisplayHex }}
                  />
                  <span className="block text-[9px] font-bold text-amber-300">
                    Predicted ({lightingMode === "WARM" ? "3000K" : lightingMode === "COOL" ? "4000K" : "D65"})
                  </span>
                </div>
              </div>
              {matchInfo && (
                <span className={`inline-flex items-center justify-center rounded-md border px-2 py-0.5 text-[10px] font-bold ${matchInfo.badgeClass}`}>
                  {matchInfo.badgeText}
                  {isChemist && predictedResult?.predicted_delta_e00 != null
                    ? ` · ΔE₀₀ ${predictedResult.predicted_delta_e00.toFixed(1)}`
                    : ""}
                </span>
              )}
              {predictedResult && predictedResult.predicted_delta_e00 != null && (
                <span className="block text-[9px] text-neutral-300 font-mono">
                  {isChemist &&
                  predictedResult.delta_l_star != null &&
                  predictedResult.delta_c_star != null &&
                  predictedResult.delta_h_star != null
                    ? `ΔL* ${predictedResult.delta_l_star >= 0 ? "+" : ""}${predictedResult.delta_l_star.toFixed(1)} · ΔC* ${predictedResult.delta_c_star >= 0 ? "+" : ""}${predictedResult.delta_c_star.toFixed(1)} · ΔH* ${predictedResult.delta_h_star >= 0 ? "+" : ""}${predictedResult.delta_h_star.toFixed(1)}`
                    : plainDeltaHint}
                </span>
              )}
              {isChemist && predictedResult?.calibration_coverage != null && (
                <span className="block text-[9px] text-neutral-400 font-mono">
                  Lab-calibrated: {Math.round(predictedResult.calibration_coverage * 100)}% of bowl
                </span>
              )}
            </div>
          )}
          <figcaption>
            <span className="block text-xs font-black text-white">
              {exposedPigment?.name ?? (isMultiBlend ? `Custom ${activeSpec.blendShades!.length}-Colour Blend` : activeShadeInfo.name)}
            </span>
            <span className="block text-[10px] text-neutral-400">
              {exposedPigment
                ? "Exposed pigment"
                : hasSpectralPrediction
                  ? isChemist
                    ? `Kubelka-Munk 380–750 nm · ${predictedResult?.swatch_lab_calibrated ? "Lab-calibrated" : "Provisional"}`
                    : "Predicted result for your mixed bowl"
                  : isMultiBlend
                    ? "Blended Kubelka-Munk shade"
                    : activeColorimetry.undertoneSummaryEn}
            </span>
            <span className={`mt-0.5 block text-[10px] text-amber-300/90 ${isChemist ? "font-mono" : "font-semibold"}`}>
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
            <span className="mt-1 inline-flex items-center justify-center gap-1 text-[10px] text-neutral-400">
              <Info className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Turn off Night Shift / True Tone for accurate colour</span>
            </span>
          </figcaption>
        </figure>

        {onLevelChange && (
          <label className="block text-xs font-semibold text-neutral-300">
            Hair level
            <select
              value={activeSpec.level}
              onChange={(event) => onLevelChange(Number(event.target.value) as UniversalLevel)}
              className="mt-1.5 block w-full rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-white"
            >
              {Array.from({ length: 10 }, (_, index) => index + 1).map((level) => (
                <option key={level} value={level}>
                  {activeSpec.isBleached
                    ? `Level ${level} · ${getUndertoneColor(level as UniversalLevel).name}`
                    : `Level ${level}`}
                </option>
              ))}
            </select>
          </label>
        )}

        {onShadeChange && (
          <label className="block text-xs font-semibold text-neutral-300">
            Target shade
            <select
              value={selectedPreset?.label ?? ""}
              onChange={(event) => {
                const shade = PALETTE_SWATCHES.find((swatch) => swatch.label === event.target.value);
                if (shade) onShadeChange(shade.level, shade.primary, shade.secondary);
              }}
              className="mt-1.5 block w-full rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-white"
            >
              <option value="" disabled>Custom shade</option>
              {PALETTE_SWATCHES.map((swatch) => (
                <option key={swatch.label} value={swatch.label}>{swatch.label}</option>
              ))}
            </select>
          </label>
        )}
        <div className="rounded-2xl border border-neutral-800 bg-neutral-900/70 p-3 space-y-2.5">
          <div className="grid grid-cols-3 gap-1.5">
            {[
              { mode: "DAYLIGHT" as LightingMode, label: "Sun", Icon: Sun, hex: displayDayHex },
              { mode: "WARM" as LightingMode, label: "Salon", Icon: Lightbulb, hex: displayWarmHex },
              { mode: "COOL" as LightingMode, label: "Cool", Icon: Building2, hex: displayCoolHex },
            ].map((lt) => (
              <button
                key={lt.mode}
                type="button"
                onClick={() => onLightingModeChange(lt.mode)}
                aria-pressed={lightingMode === lt.mode}
                className={`rounded-lg border p-1.5 text-left transition-all cursor-pointer ${
                  lightingMode === lt.mode
                    ? "border-amber-400 bg-amber-500/15"
                    : "border-neutral-800 bg-neutral-950 hover:border-neutral-700"
                }`}
              >
                <HairPhotoSwatch
                  className="w-full h-5 rounded-md border border-white/15 mb-1 object-cover block"
                  shade={swatchShadeForMode(lt.mode)}
                  greyPercentage={activeSpec.greyPercentage || 0}
                  exposure={swatchExposure}
                />
                <span className="flex items-center justify-center gap-1 text-[9px] font-bold text-neutral-200">
                  <lt.Icon className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                  <span>{lt.label}</span>
                </span>
              </button>
            ))}
          </div>
        </div>

        {showPaletteReference && (
          <div className="space-y-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 block">
              Salon Colour Palette Reference:
            </span>
            <div className="grid grid-cols-3 gap-1.5">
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
                    <HairPhotoSwatch
                      className="block h-8 w-full rounded-md border border-white/20 mb-1 object-cover"
                      shade={lightPhotoShade(shade, lightingMode)}
                    />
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
