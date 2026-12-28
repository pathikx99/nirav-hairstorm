"use client";

import React from "react";
import { Building2, Lightbulb, Palette, Sun } from "lucide-react";
import { ToneFamily, UniversalLevel } from "../../types/uhcr";
import { ApplicationTechnique } from "../../types/formulation";
import { LightingMode, useApp } from "../../context/AppContext";
import { ClientPhotoTryOn } from "./ClientPhotoTryOn";
import {
  getDisplayedHairColor,
  computeHairColorimetry,
  getSalonShadeCode,
  getUndertoneColor,
  getHairPreviewShade,
  estimateIlluminantShiftDeltaE,
  type HairShadeSpec,
} from "../../services/hairColorimetryService";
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
  onLevelChange?: (level: UniversalLevel) => void;
  onShadeChange?: (level: UniversalLevel, primary: ToneFamily, secondary: ToneFamily | null) => void;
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
  onLevelChange,
  onShadeChange,
}: StrandColourViewProps) {
  const context = useApp();
  const isMultiBlend = (activeSpec.blendShades?.length ?? 0) >= 2;
  const previewShade = getHairPreviewShade(activeSpec);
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
  const displayDayHex = getDisplayedHairColor(
    previewShade.base,
    "DAYLIGHT",
    previewShade.referenceColour
  );
  const displayWarmHex = getDisplayedHairColor(
    previewShade.base,
    "WARM",
    previewShade.referenceColour
  );
  const displayCoolHex = getDisplayedHairColor(
    previewShade.base,
    "COOL",
    previewShade.referenceColour
  );
  const activeDisplayHex =
    lightingMode === "WARM"
      ? displayWarmHex
      : lightingMode === "COOL"
      ? displayCoolHex
      : displayDayHex;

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
          {/* Realistic curved cylindrical hair tress swatch with directional specular luster */}
          <div className="mx-auto w-full max-w-48 overflow-hidden rounded-2xl border border-white/20 bg-neutral-900 shadow-lg">
            <div className="relative h-28 w-full">
              <HairPhotoSwatch
                className="block h-full w-full object-cover scale-105"
                shade={lightPhotoShade(previewShade, lightingMode)}
                greyPercentage={activeSpec.greyPercentage || 0}
              />
              {/* Cylindrical hair-bundle shadow & dual specular rim */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    "linear-gradient(90deg, rgba(0,0,0,0.42) 0%, rgba(0,0,0,0.08) 28%, rgba(255,255,255,0.14) 50%, rgba(0,0,0,0.12) 74%, rgba(0,0,0,0.48) 100%)",
                }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-1/3 h-6 opacity-45 mix-blend-screen"
                style={{
                  background: `radial-gradient(ellipse at 50% 50%, ${activeDisplayHex} 0%, transparent 72%)`,
                }}
              />
              <span className="absolute bottom-1.5 right-2 rounded-md bg-black/70 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white/90 border border-white/15">
                {lightingMode === "WARM" ? "3000K" : lightingMode === "COOL" ? "4000K" : "D65"}
              </span>
            </div>
          </div>
          <figcaption>
            <span className="block text-xs font-black text-white">
              {exposedPigment?.name ?? (isMultiBlend ? `Custom ${activeSpec.blendShades!.length}-Colour Blend` : activeShadeInfo.name)}
            </span>
            <span className="block text-[10px] text-neutral-400">
              {exposedPigment
                ? "Exposed pigment"
                : isMultiBlend
                  ? "Blended Kubelka-Munk shade"
                  : activeColorimetry.undertoneSummaryEn}
            </span>
            <span className="mt-0.5 block font-mono text-[10px] text-amber-300/90">
              {activeDisplayHex.toUpperCase()} • ΔE₀₀ shift{" "}
              {lightingMode === "WARM"
                ? estimateIlluminantShiftDeltaE(previewShade.base, "WARM").toFixed(1)
                : lightingMode === "COOL"
                  ? estimateIlluminantShiftDeltaE(previewShade.base, "COOL").toFixed(1)
                  : "0.0"}{" "}
              vs D65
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
                  shade={lightPhotoShade(previewShade, lt.mode)}
                  greyPercentage={activeSpec.greyPercentage || 0}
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

      {context.clientPhoto && (
        <div className="lg:col-span-12">
          <ClientPhotoTryOn
            photoDataUrl={context.clientPhoto}
            targetHex={previewShade.base}
            rootHex={technique === "SHADOW_ROOT" || technique === "BALAYAGE" ? previewShade.shadow : previewShade.base}
            targetLevel={activeSpec.level}
            greyPercentage={activeSpec.greyPercentage || 0}
            technique={technique}
            lightingMode={lightingMode}
          />
        </div>
      )}
    </div>
  );
}
