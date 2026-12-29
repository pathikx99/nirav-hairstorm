"use client";

import React, { useState } from "react";
import { Square, Volume2 } from "lucide-react";
import { FormulationResultResponse, ProductComponentFormula, TargetColourInput } from "../../types/formulation";
import { CandidateShadeMatch, Manufacturer } from "../../types/manufacturer";
import { ToneFamily, UniversalLevel } from "../../types/uhcr";
import { computeHairColorimetry } from "../../services/hairColorimetryService";
import { VisualKitchenTimer, type BowlTimer } from "../../components/visual/VisualKitchenTimer";

interface EasyStylistRecipeViewProps {
  result: FormulationResultResponse;
  targetData: TargetColourInput;
  crossBrandCandidates: CandidateShadeMatch[];
  onSelectCandidate: (candidate: CandidateShadeMatch) => void;
  onSwitchToChemistView?: () => void;
  onViewSteps?: () => void;
  activeStageIdx: number;
  batchSize?: 30 | 60 | 120;
  onBatchSizeChange?: (size: 30 | 60 | 120) => void;
  timers: Record<number, BowlTimer>;
  onTimerChange: (stage: number, timer: BowlTimer) => void;
  notices: string[];
  onActiveStageChange: (stageIdx: number) => void;
  manufacturers?: Manufacturer[];
  onStageBrandChange?: (stageNumber: number, manufacturerId: string) => void;
  onExcludeShade?: (manufacturerId: string, shadeCode: string) => void;
}

function formatRegions(_regions?: string[]): string {
  void _regions;
  return "All Hair";
}

function getIngredientKind(p: ProductComponentFormula, multiProduct: boolean, sharePct: number) {
  if (p.product_type === "LIGHTENER" || p.component_role === "LIGHTENER") {
    return {
      categoryBadge: "Bleach",
      noun: "Bleach Powder",
      hint: "Makes hair light first",
      swatchHex: p.swatch_hex || "#f3e5ab",
      cardClass: "border-amber-400/50 bg-amber-500/10",
      badgeClass: "text-amber-300",
    };
  }
  if (p.product_type === "CHELATING_TREATMENT" || p.component_role === "CHELATING") {
    return {
      categoryBadge: "Prep Spray",
      noun: "Wash Spray",
      hint: "Spray on hair only (no cream)",
      swatchHex: p.swatch_hex || "#38bdf8",
      cardClass: "border-sky-400/50 bg-sky-500/10",
      badgeClass: "text-sky-300",
    };
  }
  if (p.component_role === "CLEAR") {
    return {
      categoryBadge: `Clear Diluent (${sharePct}%)`,
      noun: "Clear Base",
      hint: "Unpigmented softener — lightens dye load",
      swatchHex: p.swatch_hex || "#f8fafc",
      cardClass: "border-neutral-500/60 bg-neutral-900/70",
      badgeClass: "text-neutral-200",
    };
  }
  if (p.product_type === "FILLER" || p.component_role === "FILLER") {
    return {
      categoryBadge: `Warm Base (${sharePct}%)`,
      noun: "Warm Base",
      hint: "Helps colour hold evenly",
      swatchHex: p.swatch_hex || "#b8862d",
      cardClass: "border-amber-400/50 bg-amber-500/10",
      badgeClass: "text-amber-300",
    };
  }
  if (p.product_type === "SPECIAL_MIX" || p.component_role === "CORRECTOR") {
    return {
      categoryBadge: `Corrector (${sharePct}%)`,
      noun: "Colour Drop",
      hint: "Strong pigment — measure exact",
      swatchHex: p.swatch_hex || null,
      cardClass: "border-rose-400/50 bg-rose-500/10",
      badgeClass: "text-rose-300",
    };
  }
  if (p.is_pure_natural || p.component_role === "BASE") {
    return {
      categoryBadge: `Grey Cover (${sharePct}%)`,
      noun: "Grey Cover Tube",
      hint: "Covers white hairs",
      swatchHex: p.swatch_hex || "#524031",
      cardClass: "border-amber-400/50 bg-amber-500/10",
      badgeClass: "text-amber-300",
    };
  }
  return {
    categoryBadge: multiProduct ? `Colour (${sharePct}%)` : "",
    noun: "Colour Tube",
    hint: "",
    swatchHex: p.swatch_hex || null,
    cardClass: "border-amber-400/60 bg-neutral-900",
    badgeClass: "text-amber-300",
  };
}

function estimateProductSwatchHex(
  p: ProductComponentFormula,
  fallbackLevel: UniversalLevel,
  fallbackPrimary: ToneFamily,
  fallbackSecondary: ToneFamily | null | undefined,
  overrideHex: string | null
): string {
  if (p.swatch_hex) return p.swatch_hex;
  if (overrideHex) return overrideHex;
  if (p.uhcr_level && p.primary_tone) {
    return computeHairColorimetry(
      Math.min(10, Math.max(1, p.uhcr_level)) as UniversalLevel,
      p.primary_tone as ToneFamily,
      (p.secondary_tone as ToneFamily | null | undefined) ?? null
    ).baseHex;
  }
  const code = p.shade_code || "";
  const match = code.match(/^(\d{1,2})/);
  const parsedLevel = match ? Math.min(10, Math.max(1, parseInt(match[1], 10))) : fallbackLevel;
  const isPureNatural =
    p.product_type === "SHADOW_BASE" ||
    /^\d+(\/0|\.0|-0|N)?$/.test(code) ||
    p.is_pure_natural;
  if (isPureNatural) {
    return computeHairColorimetry(parsedLevel as UniversalLevel, "NATURAL", null).baseHex;
  }
  return computeHairColorimetry(
    parsedLevel as UniversalLevel,
    fallbackPrimary,
    fallbackSecondary ?? null
  ).baseHex;
}

export function EasyStylistRecipeView({
  result,
  targetData,
  onViewSteps,
  activeStageIdx,
  batchSize: controlledBatchSize,
  onBatchSizeChange,
  timers, onTimerChange, notices, onActiveStageChange,
  manufacturers, onStageBrandChange, onExcludeShade,
}: EasyStylistRecipeViewProps) {
  const [localBatchSize, setLocalBatchSize] = useState<30 | 60 | 120>(60);
  const batchSize = controlledBatchSize ?? localBatchSize;
  const setBatchSize = onBatchSizeChange ?? setLocalBatchSize;
  const [speaking, setSpeaking] = useState(false);

  if (result.status === "BLOCKED" || !result.stages.length) return null;
  const scaleMultiplier = batchSize / 60;
  const stages = result.stages || [];
  const safeStageIdx = Math.min(activeStageIdx, Math.max(0, stages.length - 1));
  const primaryStage = stages[safeStageIdx];
  const brandName = primaryStage?.manufacturer_name || result.manufacturer_name || "Salon Brand";
  const stageBrandId = primaryStage?.manufacturer_id || result.manufacturer_id || "";

  const selectBowl = (idx: number) => {
    onActiveStageChange(idx);
  };

  const getDeveloperCap = (vol: number) => {
    switch (vol) {
      case 6:
        return {
          capColor: "#8b5cf6",
          label: "Pastel Cap · Soft shine",
          shortLabel: "6 Vol (1.9%)",
          sublabel: "Gentle shine / tone",
          bgClass: "border-neutral-600 bg-neutral-800 text-neutral-200",
        };
      case 10:
        return {
          capColor: "#64748b",
          label: "Grey Cap · Colour only",
          shortLabel: "10 Vol (3%)",
          sublabel: "Does not lighten",
          bgClass: "border-neutral-600 bg-neutral-800 text-neutral-200",
        };
      case 13:
        return {
          capColor: "#94a3b8",
          label: "Soft Cap · Gentle colour",
          shortLabel: "13 Vol (4%)",
          sublabel: "Gentle colour",
          bgClass: "border-neutral-600 bg-neutral-800 text-neutral-200",
        };
      case 20:
        return {
          capColor: "#2563eb",
          label: "Blue Cap · Little lighter",
          shortLabel: "20 Vol (6%)",
          sublabel: "1–2 shades lighter",
          bgClass: "border-sky-500/40 bg-sky-500/15 text-sky-200",
        };
      case 30:
        return {
          capColor: "#f59e0b",
          label: "Gold Cap · Lighter",
          shortLabel: "30 Vol (9%)",
          sublabel: "2–3 shades lighter",
          bgClass: "border-amber-500/40 bg-amber-500/15 text-amber-200",
        };
      case 40:
        return {
          capColor: "#dc2626",
          label: "Red Cap · Very light",
          shortLabel: "40 Vol (12%)",
          sublabel: "Strongest lightening",
          bgClass: "border-rose-500/40 bg-rose-500/15 text-rose-200",
        };
      default:
        return {
          capColor: "#2563eb",
          label: `${vol} Vol Mixing Cream`,
          shortLabel: `${vol} Vol`,
          sublabel: "Mixing cream",
          bgClass: "border-sky-500/40 bg-sky-500/15 text-sky-200",
        };
    }
  };

  const hasDev = Boolean(primaryStage?.developer);
  const devVol = primaryStage?.developer?.volume_in_vol ?? 0;
  const devPct = primaryStage?.developer?.concentration_percent;
  const devCap = getDeveloperCap(devVol);

  const rawProducts = primaryStage?.products || [];
  const baseTotalColourGrams =
    rawProducts.reduce((sum, p) => sum + (Number(p.weight_grams) || 0), 0) || 60;

  const scaledProducts = rawProducts.map((p) => {
    const baseG = Number(p.weight_grams) || 0;
    const scaledG = Math.round(baseG * scaleMultiplier * 10) / 10;
    const sharePct = Math.round((baseG / baseTotalColourGrams) * 100);
    const kind = getIngredientKind(p, rawProducts.length > 1, sharePct);
    const swatchHex = estimateProductSwatchHex(
      p,
      targetData.universal_level,
      targetData.primary_tone,
      targetData.secondary_tone,
      kind.swatchHex
    );
    return { ...p, scaledWeight: scaledG, sharePct, kind, swatchHex };
  });

  const totalColourGrams =
    Math.round(scaledProducts.reduce((sum, p) => sum + p.scaledWeight, 0) * 10) / 10;
  const baseDevGrams = Number(primaryStage?.developer?.weight_grams) || 0;
  const scaledDevGrams = Math.round(baseDevGrams * scaleMultiplier * 10) / 10;
  const totalBowlWeight = Math.round((totalColourGrams + scaledDevGrams) * 10) / 10;
  const dwellMinutes = primaryStage?.development_time_minutes ?? 0;
  const targetRegionName = formatRegions(primaryStage?.target_regions);

  const plainIngredientList = scaledProducts
    .map(
      (p) =>
        `${p.scaledWeight}g of ${p.kind.noun} #${p.shade_code}${
          p.shade_name ? ` (${p.shade_name})` : ""
        }`
    )
    .join(" + ");

  const handleSpeakRecipe = () => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }

    const devPhrase =
      hasDev && scaledDevGrams > 0
        ? ` plus ${scaledDevGrams} grams of ${devCap.shortLabel} Developer cream`
        : "";
    const ingredients = hasDev
      ? `For ${targetRegionName} using ${brandName}. ${plainIngredientList}${devPhrase}.`
      : "";
    const utterance = new SpeechSynthesisUtterance(
      [...notices, ingredients, primaryStage.application_instructions].join(" ")
    );
    utterance.rate = 0.95;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  return (
    <div className="space-y-3">
      {/* Multi-Bowl Selector (shown only when >1 bowl needed) */}
      {stages.length > 1 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2" role="tablist" aria-label="Formulation Bowls">
          {stages.map((st, idx) => {
            const isActiveBowl = idx === safeStageIdx;
            const stProdText = st.products
              .map(
                (p) =>
                  `${p.product_type === "LIGHTENER" ? "Bleach" : "#" + p.shade_code} (${
                    Math.round((Number(p.weight_grams) || 0) * scaleMultiplier * 10) / 10
                  }g)`
              )
              .join(" + ");
            const stDevText = st.developer
              ? `+ ${st.developer.volume_in_vol}V (${
                  Math.round((Number(st.developer.weight_grams) || 0) * scaleMultiplier * 10) / 10
                }g)`
              : "No developer";
            return (
              <button
                key={st.stage_number || idx}
                type="button"
                role="tab"
                aria-selected={isActiveBowl}
                onClick={() => selectBowl(idx)}
                className={`rounded-xl border px-3 py-2 text-left transition-all cursor-pointer ${
                  isActiveBowl
                    ? "border-amber-400 bg-amber-500/15 text-white ring-1 ring-amber-400/50"
                    : "border-neutral-800 bg-neutral-950/80 text-neutral-300 hover:border-neutral-600"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-black text-amber-300 truncate">
                    Bowl {st.stage_number} · {(st.manufacturer_name || result.manufacturer_name || "").split(" ")[0] || formatRegions(st.target_regions)}
                  </span>
                  <span className="text-[10px] font-mono text-emerald-300 font-bold shrink-0">
                    {st.development_time_minutes}m
                  </span>
                </div>
                <p className="text-xs font-semibold text-white mt-0.5 truncate">{stProdText}</p>
                <p className="text-[10px] text-neutral-400 truncate">{stDevText}</p>
              </button>
            );
          })}
        </div>
      )}

      {/* Side-by-Side Mixing & Apply Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* CARD A: 1. MIX */}
        <div className="lg:col-span-7 rounded-3xl border border-neutral-800 bg-neutral-900/90 p-4 sm:p-5 flex flex-col gap-3.5 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800 pb-2.5">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-500 text-neutral-950 text-xs font-black">
                1
              </span>
              <h2 className="text-sm sm:text-base font-black text-white">
                Mix{targetRegionName !== "All Hair" ? ` (${targetRegionName})` : ""}
              </h2>
              {stages.length > 1 && manufacturers && manufacturers.length > 1 && onStageBrandChange && (
                <select
                  aria-label={`Bowl ${primaryStage.stage_number} brand`}
                  value={stageBrandId}
                  onChange={(e) => onStageBrandChange(primaryStage.stage_number, e.target.value)}
                  className="rounded-lg border border-sky-500/40 bg-neutral-950 px-2 py-1 text-[11px] font-black text-sky-200 focus:border-sky-400 focus:outline-none cursor-pointer"
                >
                  {manufacturers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-0.5 bg-neutral-950 p-0.5 rounded-lg border border-neutral-800" role="group" aria-label="Hair length">
                {[
                  { size: 30 as const, label: "Short", hint: "Short hair (half mix)" },
                  { size: 60 as const, label: "Normal", hint: "Normal hair (standard mix)" },
                  { size: 120 as const, label: "Long", hint: "Long or thick hair (double mix)" },
                ].map((opt) => (
                  <button
                    key={opt.size}
                    type="button"
                    aria-pressed={batchSize === opt.size}
                    title={opt.hint}
                    onClick={() => setBatchSize(opt.size)}
                    className={`px-2 py-1 rounded-md text-[11px] font-black transition-all cursor-pointer ${
                      batchSize === opt.size
                        ? "bg-amber-400 text-neutral-950"
                        : "text-neutral-300 hover:text-white hover:bg-neutral-800"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <span className="rounded-lg bg-emerald-500/15 border border-emerald-500/40 px-2.5 py-1 text-xs font-mono font-black text-emerald-300">
                {totalBowlWeight}g total
              </span>
            </div>
          </div>

          {stages.length > 1 && (
            <p className="text-[11px] text-sky-200/90 bg-sky-950/25 border border-sky-500/30 rounded-xl px-3 py-1.5">
              Separate bowl: use only <strong>{brandName}</strong> here. Never mix brands in one bowl.
            </p>
          )}

          <div className="flex flex-col sm:flex-row items-stretch gap-3">
            {/* Ingredient 1: Colour / Bleach */}
            <div className="flex-1 rounded-2xl border border-amber-500/35 bg-neutral-950/80 p-3.5 flex flex-col justify-start gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black uppercase tracking-wider text-amber-400">
                  Tube
                </span>
                {scaledProducts.length > 1 && (
                  <span className="text-xs font-mono font-bold text-amber-300">{totalColourGrams}g</span>
                )}
              </div>

              <div className="space-y-2.5">
                {scaledProducts.map((p, idx) => (
                  <div
                    key={idx}
                    className={`rounded-2xl border p-3 space-y-2 ${p.kind.cardClass}`}
                  >
                    {(p.kind.categoryBadge || p.product_type === "SPECIAL_MIX" || p.product_type === "CORRECTOR") && (
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          {p.kind.categoryBadge && (
                            <span className={`text-[10px] font-black uppercase tracking-wider ${p.kind.badgeClass}`}>
                              {p.kind.categoryBadge}
                            </span>
                          )}
                          {(p.product_type === "SPECIAL_MIX" || p.product_type === "CORRECTOR") && (
                            <span className="rounded-md border border-rose-400/50 bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-black text-rose-200 uppercase">
                              Exact weight
                            </span>
                          )}
                        </div>
                        <span className="rounded-lg bg-amber-500 text-neutral-950 px-2.5 py-0.5 font-mono font-black text-sm shrink-0">
                          {p.scaledWeight}g
                          {p.length_cm != null ? ` (${p.length_cm} cm)` : ""}
                        </span>
                      </div>
                    )}

                    {(p.product_type === "SPECIAL_MIX" || p.product_type === "CORRECTOR") && p.length_cm == null && (
                      <p className="text-[10px] font-semibold text-rose-200/90 -mt-1">
                        Use scale only. Do not guess.
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="h-9 w-9 rounded-xl border border-white/30 shadow-inner shrink-0"
                          style={
                            p.component_role === "CLEAR"
                              ? {
                                  backgroundImage:
                                    "repeating-conic-gradient(#cbd5e1 0% 25%, #f8fafc 0% 50%)",
                                  backgroundSize: "10px 10px",
                                }
                              : { backgroundColor: p.swatchHex }
                          }
                          title={`Colour preview for ${p.shade_code}`}
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-2">
                            <span className="text-lg font-mono font-black text-white">
                              #{p.shade_code}
                            </span>
                            <span className="text-xs font-bold text-neutral-200 truncate">
                              {p.shade_name || p.product_name}
                            </span>
                            {(p.shade_name?.includes("Closest Shade") || p.notes?.toLowerCase().includes("closest shade")) && (
                              <span className="rounded-md bg-amber-500/20 border border-amber-400/40 px-1.5 py-0.5 text-[10px] font-black text-amber-300">
                                ≈ Closest
                              </span>
                            )}
                          </div>
                          {p.kind.hint && (
                            <span className="text-[11px] text-neutral-400 block">
                              {p.kind.hint}
                            </span>
                          )}
                          {p.notes && !/tier\s*\d|ΔE|auto-blend|closest shade/i.test(p.notes) && (
                            <span className="text-[11px] text-amber-300/90 block mt-0.5">
                              {p.notes}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {onExcludeShade && p.shade_code && p.product_type !== "LIGHTENER" && p.product_type !== "CHELATING_TREATMENT" && stageBrandId && (
                          <button
                            type="button"
                            onClick={() => onExcludeShade(stageBrandId, p.shade_code!)}
                            title={`Mark ${p.shade_code} out of stock and re-optimize automatically`}
                            className="rounded-lg border border-neutral-700 bg-neutral-900 hover:border-rose-400/60 hover:text-rose-200 px-2 py-1 text-[10px] font-bold text-neutral-400 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Out of stock
                          </button>
                        )}
                        {!(p.kind.categoryBadge || p.product_type === "SPECIAL_MIX" || p.product_type === "CORRECTOR") && (
                          <span className="rounded-lg bg-amber-500 text-neutral-950 px-2.5 py-0.5 font-mono font-black text-sm shrink-0">
                            {p.scaledWeight}g
                            {p.length_cm != null ? ` (${p.length_cm} cm)` : ""}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {hasDev && (
              <>
                <div className="flex items-center justify-center text-2xl font-black text-neutral-500 shrink-0">
                  +
                </div>

                {/* Ingredient 2: Developer Cream */}
                <div className="sm:w-52 rounded-2xl border border-sky-500/35 bg-neutral-950/80 p-3.5 flex flex-col justify-start items-center text-center gap-2.5">
                  <div className="flex items-center justify-between w-full">
                    <span className="text-[11px] font-black uppercase tracking-wider text-sky-400">
                      Cream
                    </span>
                    <span className="text-[11px] font-mono font-bold text-sky-300">
                      {primaryStage?.mixing_ratio_text === "1:1" ? "Equal mix" : primaryStage?.mixing_ratio_text}
                    </span>
                  </div>

                  <div className="w-full rounded-2xl bg-neutral-900 border border-sky-400/50 p-3 flex flex-col items-center gap-1.5">
                    <div
                      className="w-10 h-3 rounded-t-md border border-white/30"
                      style={{ backgroundColor: devCap.capColor }}
                      aria-hidden="true"
                    />
                    <span className="text-xl font-mono font-black text-white">
                      {devVol} Vol{devPct ? ` (${Number(devPct).toFixed(1).replace(/\.0$/, "")}%)` : ""}
                    </span>
                    <div className="rounded-xl bg-sky-500 text-neutral-950 px-3 py-1 font-mono font-black text-base w-full">
                      {scaledDevGrams}g
                    </div>
                  </div>

                  <span className={`inline-block rounded-lg px-2 py-1 text-[10px] font-black border w-full ${devCap.bgClass}`}>
                    {devCap.label}
                  </span>
                </div>
              </>
            )}
          </div>
          {!hasDev && (
            <p className="text-[11px] text-sky-200/90">No mixing cream needed for this step.</p>
          )}
        </div>

        {/* CARD B: 2. TIMER */}
        <div className="lg:col-span-5 rounded-3xl border border-emerald-500/35 bg-neutral-900/90 p-4 sm:p-5 flex flex-col justify-between shadow-xl space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-neutral-800 pb-2.5">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-neutral-950 text-xs font-black">
                2
              </span>
              <h2 className="text-sm sm:text-base font-black text-white">
                Timer
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSpeakRecipe}
                aria-label={speaking ? "Stop reading recipe aloud" : "Read recipe aloud"}
                className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-black transition-all cursor-pointer ${
                  speaking
                    ? "bg-rose-500 text-white animate-pulse"
                    : "bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35"
                }`}
              >
                {speaking ? (
                  <Square className="h-3 w-3 fill-current shrink-0" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>{speaking ? "Stop" : "Listen"}</span>
              </button>
              <span className="text-xs font-mono font-black text-emerald-400">
                {dwellMinutes}m
              </span>
            </div>
          </div>

          <VisualKitchenTimer
            key={primaryStage.stage_number}
            initialMinutes={dwellMinutes}
            timer={timers[primaryStage.stage_number]}
            onTimerChange={timer => onTimerChange(primaryStage.stage_number, timer)}
          />

          {onViewSteps && (
            <button
              type="button"
              onClick={onViewSteps}
              className="w-full rounded-xl border border-neutral-800 bg-neutral-950/70 hover:bg-neutral-800 px-3 py-2 text-xs font-bold text-amber-300 transition-colors cursor-pointer"
            >
              See how to apply →
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
