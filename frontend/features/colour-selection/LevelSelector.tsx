"use client";

import { Target } from "lucide-react";
import { LevelSwatch } from "../../components/LevelSwatch";
import { HeadingTooltip } from "../../components/HeadingTooltip";
import { UniversalLevel } from "../../types/uhcr";
import { useApp } from "../../context/AppContext";

interface LevelSelectorProps {
  selectedLevel: UniversalLevel;
  onChange: (level: UniversalLevel) => void;
}

export function LevelSelector({ selectedLevel, onChange }: LevelSelectorProps) {
  const { mode } = useApp();
  const isChemist = mode === "CHEMIST";
  const levels: UniversalLevel[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  return (
    <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 shadow-sm">
      <div className="flex justify-between items-center mb-4">
        <HeadingTooltip
          as="h3"
          description={
            isChemist
              ? "Standardised universal depth independent of manufacturer numbers."
              : "1 is black. 10 is very light blonde."
          }
          className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2"
        >
          <Target className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" /> {isChemist ? "Target Universal Depth Level (UHCR 1–10)" : "Dark or Light (1–10)"}
        </HeadingTooltip>
        <span className="text-xs font-mono font-bold text-amber-400">
          {isChemist ? `Target: Level ${selectedLevel}` : `Picked: ${selectedLevel}`}
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
        {levels.map((lvl) => (
          <LevelSwatch
            key={lvl}
            level={lvl}
            selected={selectedLevel === lvl}
            onClick={onChange}
            size="md"
          />
        ))}
      </div>
    </div>
  );
}
