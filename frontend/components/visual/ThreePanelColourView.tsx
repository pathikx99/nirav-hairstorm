"use client";

import React from "react";
import { ToneFamily, ToneIntensity, UniversalLevel } from "../../types/uhcr";
import { ApplicationTechnique } from "../../types/formulation";
import { LightingMode } from "../../context/AppContext";
import {
  applyMetamerism,
  computeHairColorimetry,
  getSalonShadeCode,
} from "../../services/hairColorimetryService";
import { HairAvatar } from "./HairAvatar";
import { HairStrandMacroStudio } from "./HairStrandMacroStudio";

export type AvatarZone = "ROOTS" | "MID_LENGTHS" | "ENDS";

export interface ZonePreviewSpec {
  level: UniversalLevel;
  primaryTone: ToneFamily;
  secondaryTone?: ToneFamily | null;
  intensity?: ToneIntensity;
  greyPercentage?: number;
  isBleached?: boolean;
  customColor?: string;
}

interface ThreePanelColourViewProps {
  zones: Record<AvatarZone, ZonePreviewSpec>;
  selectedZone: AvatarZone | null;
  onSelectZone: (zone: AvatarZone | null) => void;
  lightingMode: LightingMode;
  onLightingModeChange: (mode: LightingMode) => void;
  technique?: ApplicationTechnique;
  onSelectPaletteColor?: (
    level: UniversalLevel,
    primaryTone: ToneFamily,
    secondaryTone: ToneFamily | null,
    targetZone: AvatarZone
  ) => void;
  showLightingComparison?: boolean;
}

const PALETTE_SWATCHES: Array<{
  label: string;
  level: UniversalLevel;
  primary: ToneFamily;
  secondary: ToneFamily | null;
}> = [
  { label: "1 Natural", level: 1, primary: "NATURAL", secondary: null },
  { label: "3 Dark Brown", level: 3, primary: "NATURAL", secondary: null },
  { label: "4 Med Brown", level: 4, primary: "NATURAL", secondary: null },
  { label: "5 Chocolate", level: 5, primary: "NATURAL", secondary: "GOLD" },
  { label: "5.46 Burgundy", level: 5, primary: "RED", secondary: "VIOLET" },
  { label: "6 Dark Blonde", level: 6, primary: "NATURAL", secondary: null },
  { label: "6.4 Copper", level: 6, primary: "COPPER", secondary: null },
  { label: "7.1 Ash", level: 7, primary: "ASH", secondary: null },
  { label: "7.3 Gold", level: 7, primary: "GOLD", secondary: null },
  { label: "7.43 Copper Gold", level: 7, primary: "COPPER", secondary: "GOLD" },
  { label: "8.3 Honey", level: 8, primary: "GOLD", secondary: "NATURAL" },
  { label: "8.1 Cool Ash", level: 8, primary: "ASH", secondary: "PEARL" },
  { label: "9.31 Champagne", level: 9, primary: "GOLD", secondary: "ASH" },
  { label: "9.81 Pearl", level: 9, primary: "PEARL", secondary: "ASH" },
  { label: "10.16 Platinum", level: 10, primary: "ASH", secondary: "VIOLET" },
  { label: "10 Natural", level: 10, primary: "NATURAL", secondary: null },
];

const ZONE_META: Record<AvatarZone, { title: string; short: string; badge: string }> = {
  ROOTS: { title: "Roots", short: "Roots", badge: "Crown & Regrowth" },
  MID_LENGTHS: { title: "Mid-Lengths", short: "Mids", badge: "Mid Strand" },
  ENDS: { title: "Ends", short: "Ends", badge: "Lower Tips" },
};

export function ThreePanelColourView({
  zones,
  selectedZone,
  onSelectZone,
  lightingMode,
  onLightingModeChange,
  technique = "ALL_OVER",
  onSelectPaletteColor,
  showLightingComparison = false,
}: ThreePanelColourViewProps) {
  // Core rule: if no zone is selected on the Avatar, show Ends in Hair Macro & Colour Palette
  const displayedZone: AvatarZone = selectedZone ?? "ENDS";
  const activeSpec = zones[displayedZone];

  const zoneHex = (zoneKey: AvatarZone) => {
    const z = zones[zoneKey];
    const base =
      z.customColor ||
      computeHairColorimetry(
        z.level,
        z.primaryTone,
        z.secondaryTone ?? null,
        z.intensity || "STANDARD"
      ).baseHex;
    return applyMetamerism(base, lightingMode);
  };

  const rootsHex = zoneHex("ROOTS");
  const midsHex = zoneHex("MID_LENGTHS");
  const endsHex = zoneHex("ENDS");

  const activeColorimetry = computeHairColorimetry(
    activeSpec.level,
    activeSpec.primaryTone,
    activeSpec.secondaryTone ?? null,
    activeSpec.intensity || "STANDARD"
  );
  const activeShadeInfo = getSalonShadeCode(
    activeSpec.level,
    activeSpec.primaryTone,
    activeSpec.secondaryTone ?? null
  );
  const displayDayHex = applyMetamerism(
    activeSpec.customColor || activeColorimetry.baseHex,
    "DAYLIGHT"
  );
  const displayWarmHex = applyMetamerism(
    activeSpec.customColor || activeColorimetry.baseHex,
    "WARM"
  );
  const displayCoolHex = applyMetamerism(
    activeSpec.customColor || activeColorimetry.baseHex,
    "COOL"
  );
  const activeDisplayHex =
    lightingMode === "WARM"
      ? displayWarmHex
      : lightingMode === "COOL"
      ? displayCoolHex
      : displayDayHex;

  const toggleAvatarZone = (zoneKey: AvatarZone) => {
    onSelectZone(selectedZone === zoneKey ? null : zoneKey);
  };

  const zoneLabelText = selectedZone
    ? `${ZONE_META[displayedZone].title} (Selected)`
    : "Ends (Default)";

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
      {/* PANEL 1: INTERACTIVE AVATAR (ROOTS / MIDS / ENDS) */}
      <div className="lg:col-span-3 rounded-3xl border border-neutral-800 bg-neutral-950/90 p-4 shadow-2xl flex flex-col justify-between space-y-3">
        <div className="flex items-center justify-between gap-2 border-b border-neutral-800/80 pb-2.5">
          <div>
            <h3 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-1.5">
              <span>🧍‍♀️</span> Hair Avatar
            </h3>
            <p className="text-[10px] text-neutral-400">
              {selectedZone
                ? `Selected: ${ZONE_META[selectedZone].title} (tap again to reset)`
                : "None selected — showing Ends"}
            </p>
          </div>
          {selectedZone && (
            <button
              type="button"
              onClick={() => onSelectZone(null)}
              className="text-[10px] font-bold px-2 py-1 rounded-lg border border-neutral-700 bg-neutral-900 text-neutral-300 hover:text-white cursor-pointer"
            >
              Reset → Ends
            </button>
          )}
        </div>

        <HairAvatar
          roots={rootsHex}
          mids={midsHex}
          ends={endsHex}
          onSelectZone={toggleAvatarZone}
        />

        {/* Direct Zone Pills for Quick Tap */}
        <div className="grid grid-cols-3 gap-1.5">
          {(["ROOTS", "MID_LENGTHS", "ENDS"] as AvatarZone[]).map((zKey) => {
            const isSelected = selectedZone === zKey;
            const isDefaultEnds = selectedZone === null && zKey === "ENDS";
            const hex = zKey === "ROOTS" ? rootsHex : zKey === "MID_LENGTHS" ? midsHex : endsHex;
            return (
              <button
                key={zKey}
                type="button"
                aria-pressed={isSelected}
                onClick={() => toggleAvatarZone(zKey)}
                className={`rounded-xl border p-2 text-left transition-all cursor-pointer ${
                  isSelected
                    ? "border-amber-400 bg-amber-500/15 text-white ring-1 ring-amber-400/50"
                    : isDefaultEnds
                    ? "border-amber-500/50 bg-neutral-900 text-amber-200"
                    : "border-neutral-800 bg-neutral-900/70 text-neutral-300 hover:border-neutral-700"
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-white/40 shrink-0"
                    style={{ backgroundColor: hex }}
                  />
                  <span className="text-[10px] font-black truncate">{ZONE_META[zKey].short}</span>
                </div>
                <span className="text-[9px] font-mono text-neutral-400 block mt-0.5">
                  L{zones[zKey].level}
                  {isDefaultEnds ? " • Default" : ""}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* PANEL 2: HAIR MACRO VIEW */}
      <div className="lg:col-span-5 flex flex-col">
        <HairStrandMacroStudio
          level={activeSpec.level}
          primaryTone={activeSpec.primaryTone}
          secondaryTone={activeSpec.secondaryTone ?? null}
          intensity={activeSpec.intensity || "STANDARD"}
          technique={technique}
          lightingMode={lightingMode}
          onLightingModeChange={onLightingModeChange}
          greyPercentage={activeSpec.greyPercentage || 0}
          customColor={activeSpec.customColor}
          isBleached={activeSpec.isBleached}
          zoneLabel={zoneLabelText}
          showLightingComparison={showLightingComparison}
          className="h-full"
        />
      </div>

      {/* PANEL 3: COLOUR PALETTE */}
      <div className="lg:col-span-4 rounded-3xl border border-neutral-800 bg-neutral-950/90 p-4 sm:p-5 shadow-2xl flex flex-col justify-between space-y-3">
        <div className="flex items-center justify-between gap-2 border-b border-neutral-800/80 pb-2.5">
          <div>
            <h3 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-1.5">
              <span>🎨</span> Colour Palette
            </h3>
            <p className="text-[10px] text-neutral-400">
              Showing <strong className="text-amber-300">{ZONE_META[displayedZone].title}</strong>{" "}
              {selectedZone === null ? "(default when none selected)" : "(selected on avatar)"}
            </p>
          </div>
          <span className="text-[10px] font-mono font-bold text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded-full border border-amber-500/30">
            L{activeSpec.level} • {activeShadeInfo.code}
          </span>
        </div>

        {/* Active Zone Big Swatch Card + 3-Light Strip */}
        <div className="rounded-2xl border border-neutral-800 bg-neutral-900/70 p-3 space-y-2.5">
          <div className="flex items-center gap-3">
            <div
              className="h-12 w-12 rounded-xl border border-white/25 shadow-inner shrink-0"
              style={{ backgroundColor: activeDisplayHex }}
            />
            <div className="min-w-0 flex-1">
              <span className="text-xs font-black text-white block truncate">
                {activeShadeInfo.name}
              </span>
              <span className="text-[10px] text-neutral-400 block">
                {activeColorimetry.undertoneSummaryEn}
              </span>
              <span className="text-[10px] font-mono text-amber-300/90 block mt-0.5">
                {activeDisplayHex.toUpperCase()}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {[
              { mode: "DAYLIGHT" as LightingMode, label: "☀️ Sun", hex: displayDayHex },
              { mode: "WARM" as LightingMode, label: "💡 Salon", hex: displayWarmHex },
              { mode: "COOL" as LightingMode, label: "🏢 Cool", hex: displayCoolHex },
            ].map((lt) => (
              <button
                key={lt.mode}
                type="button"
                onClick={() => onLightingModeChange(lt.mode)}
                className={`rounded-lg border p-1.5 text-left transition-all cursor-pointer ${
                  lightingMode === lt.mode
                    ? "border-amber-400 bg-amber-500/15"
                    : "border-neutral-800 bg-neutral-950 hover:border-neutral-700"
                }`}
              >
                <div
                  className="w-full h-3.5 rounded-sm border border-white/15 mb-1"
                  style={{ backgroundColor: lt.hex }}
                />
                <span className="text-[9px] font-bold text-neutral-200 block text-center">
                  {lt.label}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Palette Swatches Grid */}
        <div className="space-y-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 block">
            {onSelectPaletteColor
              ? `Tap swatch to update ${ZONE_META[displayedZone].title}:`
              : "Salon Colour Palette Reference:"}
          </span>
          <div className="grid grid-cols-4 gap-1.5">
            {PALETTE_SWATCHES.map((sw) => {
              const hex = applyMetamerism(
                computeHairColorimetry(sw.level, sw.primary, sw.secondary).baseHex,
                lightingMode
              );
              const isMatch =
                activeSpec.level === sw.level &&
                activeSpec.primaryTone === sw.primary &&
                (activeSpec.secondaryTone ?? null) === sw.secondary;
              return (
                <button
                  key={sw.label}
                  type="button"
                  disabled={!onSelectPaletteColor}
                  onClick={() =>
                    onSelectPaletteColor?.(sw.level, sw.primary, sw.secondary, displayedZone)
                  }
                  className={`rounded-xl border p-1.5 text-left transition-all ${
                    onSelectPaletteColor ? "cursor-pointer hover:scale-[1.03]" : "cursor-default"
                  } ${
                    isMatch
                      ? "border-amber-400 bg-amber-500/20 ring-1 ring-amber-400/60"
                      : "border-neutral-800 bg-neutral-900/70 hover:border-neutral-600"
                  }`}
                  title={sw.label}
                >
                  <div
                    className="w-full h-5 rounded-md border border-white/20 mb-1"
                    style={{ backgroundColor: hex }}
                  />
                  <span className="text-[9px] font-bold text-neutral-200 block truncate leading-tight">
                    {sw.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
