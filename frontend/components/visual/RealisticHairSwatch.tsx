"use client";

import { Building2, Lightbulb, Sun } from "lucide-react";
import { getStartingHairPreviewShade } from "../../services/hairColorimetryService";
import { lightPhotoShade } from "../../services/hairPhotoPreview";
import { UniversalLevel } from "../../types/uhcr";
import { useApp } from "../../context/AppContext";

interface RealisticHairSwatchProps {
  level: UniversalLevel;
  selected?: boolean;
  onClick?: (level: UniversalLevel) => void;
  size?: "sm" | "md" | "lg";
  lightingMode?: "DAYLIGHT" | "WARM" | "COOL";
  isBleached?: boolean;
}

const LEVEL_NAMES: Record<UniversalLevel, string> = {
  1: "Jet Black",
  2: "Darkest Brown",
  3: "Dark Brown",
  4: "Medium Brown",
  5: "Light Brown",
  6: "Dark Blonde",
  7: "Medium Blonde",
  8: "Light Blonde",
  9: "Very Light Blonde",
  10: "Platinum Blonde",
};

const UNDERTONE_NAMES: Record<UniversalLevel, string> = {
  1: "Blue / Red",
  2: "Dark Red",
  3: "Deep Red",
  4: "Red",
  5: "Red-Orange",
  6: "Orange",
  7: "Yellow-Orange",
  8: "Yellow",
  9: "Pale Yellow",
  10: "Extra Pale Yellow",
};

export function RealisticHairSwatch({
  level,
  selected = false,
  onClick,
  lightingMode: propLightingMode,
  isBleached = false,
}: RealisticHairSwatchProps) {
  const { lightingMode: contextLightingMode } = useApp();
  const activeLight = propLightingMode || contextLightingMode || "DAYLIGHT";
  const name = isBleached
    ? UNDERTONE_NAMES[level] || `Undertone ${level}`
    : LEVEL_NAMES[level] || `Level ${level}`;

  const shade = lightPhotoShade(getStartingHairPreviewShade({ level, primaryTone: "NATURAL", isBleached }), activeLight);

  return (
    <button
      type="button"
      onClick={() => onClick?.(level)}
      className={`group relative flex flex-col items-center justify-between rounded-2xl border p-2.5 transition-all text-left w-full ${
        selected
          ? "border-amber-400 bg-amber-500/15 ring-2 ring-amber-400 scale-[1.03] shadow-lg shadow-amber-500/20"
          : "border-neutral-800 bg-neutral-900/70 hover:border-neutral-600 hover:bg-neutral-800"
      }`}
      aria-pressed={selected}
    >
      <div className="relative w-full rounded-xl bg-[#767676] p-1 border border-neutral-600/50">
        <div className="relative w-full h-24 rounded-lg overflow-hidden border border-black/25">
          <div
            aria-hidden="true"
            className="block h-full w-full"
            style={{ backgroundColor: shade.base, forcedColorAdjust: "none" }}
          />

          {/* Level Badge Overlay */}
          <div className="absolute top-2 left-2 flex items-center justify-center h-8 w-8 rounded-full bg-black/80 backdrop-blur-md border border-white/20 text-white font-black text-sm shadow-md">
            {level}
          </div>

          {selected && (
            <div className="absolute top-2 right-2 flex items-center justify-center h-7 w-7 rounded-full bg-amber-400 text-neutral-950 font-black text-xs shadow-lg">
              ✓
            </div>
          )}

          {/* Bleached / Undertone Indicator Tag */}
          {isBleached && (
            <div className="absolute bottom-1 left-1.5 px-1.5 py-0.5 rounded bg-amber-500/90 text-[8px] font-black text-neutral-950 uppercase tracking-tighter">
              Undertone
            </div>
          )}

          {/* Ambient Light Indicator Tag */}
          <div className="absolute bottom-1 right-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/60 text-[9px] font-mono text-neutral-300 backdrop-blur-xs">
            {activeLight === "WARM" ? (
              <>
                <Lightbulb className="h-2.5 w-2.5 text-amber-300 shrink-0" aria-hidden="true" />
                <span>3000K</span>
              </>
            ) : activeLight === "COOL" ? (
              <>
                <Building2 className="h-2.5 w-2.5 text-sky-300 shrink-0" aria-hidden="true" />
                <span>4000K</span>
              </>
            ) : (
              <>
                <Sun className="h-2.5 w-2.5 text-amber-200 shrink-0" aria-hidden="true" />
                <span>6500K</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Label under swatch */}
      <div className="mt-2.5 w-full text-center">
        <span className="block text-xs font-bold text-white tracking-wide">
          Level {level}
        </span>
        <span className={`block text-[11px] font-medium truncate mt-0.5 ${isBleached ? "text-amber-400 font-bold" : "text-amber-300"}`}>
          {name}
        </span>
      </div>
    </button>
  );
}
