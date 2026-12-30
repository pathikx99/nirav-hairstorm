"use client";

import { UserRound } from "lucide-react";
import { useApp } from "../../context/AppContext";
import { getGreyFibreColor, getStartingHairPreviewShade, type HairShadeSpec } from "../../services/hairColorimetryService";
import { lightPhotoShade } from "../../services/hairPhotoPreview";
import type { StrandCaliber, StrandCondition, StrandPorosity } from "./GeneratedHairStrands";
import { HeadingTooltip } from "../HeadingTooltip";

interface VisualGreySelectorProps {
  value: number;
  hair: HairShadeSpec;
  caliber?: StrandCaliber;
  porosity?: StrandPorosity;
  condition?: StrandCondition;
  onChange: (greyPct: number) => void;
}

const GREY_PRESETS = [
  {
    pct: 0,
    label: "0%",
    title: "None",
    sublabel: "Full pigment",
  },
  {
    pct: 25,
    label: "25%",
    title: "Mild",
    sublabel: "Scattered & clusters",
  },
  {
    pct: 50,
    label: "50%",
    title: "Salt & pepper",
    sublabel: "Even blend",
  },
  {
    pct: 75,
    label: "75%",
    title: "Mostly silver",
    sublabel: "Few dark strands",
  },
  {
    pct: 100,
    label: "100%",
    title: "All white",
    sublabel: "Full canities",
  },
];

export function VisualGreySelector({ value, hair, onChange }: VisualGreySelectorProps) {
  const { lightingMode, mode } = useApp();
  const isChemist = mode === "CHEMIST";
  const shade = lightPhotoShade(getStartingHairPreviewShade(hair), lightingMode);
  const silver = getGreyFibreColor(lightingMode);
  return (
    <div className="rounded-2xl border border-neutral-800 bg-neutral-900/80 p-4 sm:p-5 shadow-lg space-y-4">
      {/* Header with Title and Live Diagnostic Badge */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral-800/80 pb-3">
        <div>
          <HeadingTooltip
            as="label"
            description={
              isChemist
                ? "Real human white hair lacks melanin completely. Adjust slider to match customer ratio."
                : "Slide to match how much white hair the client has."
            }
            className="text-sm font-black text-white flex items-center gap-2"
          >
            <UserRound className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span>{isChemist ? "White & Grey Hair Diagnostic (Canities)" : "White Hair"}</span>
          </HeadingTooltip>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-center">
          <span className="text-xs font-mono font-black text-amber-300 bg-amber-500/15 border border-amber-500/30 px-3 py-1 rounded-xl shadow-xs">
            {value}% {isChemist ? "White Hairs" : "white"}
          </span>
        </div>
      </div>

      {/* Preset Visual Cards (0%, 25%, 50%, 75%, 100%) */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
        {GREY_PRESETS.map((opt) => {
          const isSelected =
            (opt.pct === 0 && value === 0) ||
            (opt.pct === 25 && value > 0 && value <= 35) ||
            (opt.pct === 50 && value > 35 && value <= 65) ||
            (opt.pct === 75 && value > 65 && value < 90) ||
            (opt.pct === 100 && value >= 90);

          return (
            <button
              key={opt.pct}
              type="button"
              onClick={() => onChange(opt.pct)}
              className={`group flex flex-col items-center rounded-2xl border p-2.5 transition-all text-center cursor-pointer relative ${
                isSelected
                  ? "border-amber-400 bg-amber-500/15 ring-2 ring-amber-400 scale-[1.02] shadow-md shadow-amber-500/20"
                  : "border-neutral-800 bg-neutral-950/80 hover:border-neutral-700 hover:bg-neutral-800/60"
              }`}
            >
              {/* Hair visual representation swatch inside neutral L*50 proofing surround */}
              <div className="w-full rounded-xl bg-[#767676] p-1 border border-neutral-600/50 mb-2">
                <div className="w-full h-12 rounded-lg border border-black/25 shadow-inner overflow-hidden relative">
                  <div
                    aria-hidden="true"
                    className="block h-full w-full"
                    style={{
                      background:
                        opt.pct === 0
                          ? shade.base
                          : opt.pct === 100
                            ? silver
                            : `linear-gradient(to right, ${shade.base} 0% ${100 - opt.pct}%, ${silver} ${100 - opt.pct}% 100%)`,
                      forcedColorAdjust: "none",
                    }}
                  />
                  {isSelected && (
                    <div className="absolute top-1 right-1 flex items-center justify-center h-4 w-4 rounded-full bg-amber-400 text-neutral-950 font-black text-[9px] shadow-sm">
                      ✓
                    </div>
                  )}
                </div>
              </div>

              <span className="text-xs font-black text-white block">
                {opt.label}
              </span>
              <span className="text-[10px] font-bold text-amber-300 block truncate w-full">
                {opt.title}
              </span>
              <span className="text-[9px] text-neutral-400 block truncate w-full">
                {opt.sublabel}
              </span>
            </button>
          );
        })}
      </div>

      {/* Smooth Precision Slider (0% to 100% in 5% increments) */}
      <div className="space-y-1.5 pt-1">
        <div className="flex items-center justify-between text-[11px] font-mono text-neutral-400">
          <span>{isChemist ? "0% (Virgin Black/Brown)" : "0%"}</span>
          <span className="text-amber-400 font-bold">{value}%</span>
          <span>{isChemist ? "100% (Solid Silver White)" : "100%"}</span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-full h-2.5 bg-neutral-800 rounded-lg appearance-none cursor-pointer accent-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-400"
        />
      </div>

      {isChemist && (
        <p className="mt-3 rounded-xl bg-neutral-900 px-3 py-2 text-xs text-neutral-300">
          {value}% grey selected. The coverage plan depends on the full assessment and target colour.
        </p>
      )}
    </div>
  );
}
