"use client";

import React, { useState } from "react";
import { FormulationResultResponse, ProductComponentFormula, TargetColourInput } from "../../types/formulation";
import { CandidateShadeMatch } from "../../types/manufacturer";
import { ToneFamily, UniversalLevel } from "../../types/uhcr";
import { computeHairColorimetry } from "../../services/hairColorimetryService";
import { VisualKitchenTimer, type BowlTimer } from "../../components/visual/VisualKitchenTimer";

interface EasyStylistRecipeViewProps {
  result: FormulationResultResponse;
  targetData: TargetColourInput;
  crossBrandCandidates: CandidateShadeMatch[];
  onSelectCandidate: (candidate: CandidateShadeMatch) => void;
  onSwitchToChemistView?: () => void;
  activeStageIdx: number;
  timers: Record<number, BowlTimer>;
  onTimerChange: (stage: number, timer: BowlTimer) => void;
  notices: string[];
  onActiveStageChange: (stageIdx: number) => void;
  onMarkOutOfStock?: (shadeCode: string) => void;
}

function formatRegions(_regions?: string[]): string {
  void _regions;
  return "All Hair";
}

function getIngredientKind(p: ProductComponentFormula, multiProduct: boolean, sharePct: number) {
  if (p.product_type === "LIGHTENER") {
    return {
      categoryBadge: "⚡ BLEACH / LIGHTENER POWDER",
      noun: "Bleach Powder",
      hint: "Pre-lightening powder (lift hair before toning)",
      swatchHex: "#f3e5ab",
      cardClass: "border-yellow-400/50 bg-yellow-500/10",
      badgeClass: "text-yellow-300",
    };
  }
  if (p.product_type === "CHELATING_TREATMENT") {
    return {
      categoryBadge: "💧 PRE-TREATMENT SPRAY",
      noun: "Detox Prep Spray",
      hint: "Spray directly on hair — do not mix with developer",
      swatchHex: "#38bdf8",
      cardClass: "border-sky-400/50 bg-sky-500/10",
      badgeClass: "text-sky-300",
    };
  }
  if (p.product_type === "FILLER") {
    return {
      categoryBadge: `🔥 WARM FILLER COLOUR (${sharePct}%)`,
      noun: "Warm Base Hair Colour Tube",
      hint: "Permanent colour tube that prevents hollow/greenish fade",
      swatchHex: "#b8862d",
      cardClass: "border-amber-400/50 bg-amber-500/10",
      badgeClass: "text-amber-300",
    };
  }
  if (p.product_type === "SPECIAL_MIX") {
    return {
      categoryBadge: `🎨 TONE BOOSTER TUBE (${sharePct}%)`,
      noun: "Colour Booster / Mixtone",
      hint: "Concentrated colour pigment booster added into bowl",
      swatchHex: "#dc2626",
      cardClass: "border-rose-400/50 bg-rose-500/10",
      badgeClass: "text-rose-300",
    };
  }
  if (p.is_pure_natural) {
    return {
      categoryBadge: `🎨 NATURAL GREY-COVER COLOUR (${sharePct}%)`,
      noun: "Natural Base Hair Colour Tube",
      hint: "Permanent hair colour cream for full grey coverage",
      swatchHex: "#524031",
      cardClass: "border-amber-400/50 bg-amber-500/10",
      badgeClass: "text-amber-300",
    };
  }
  return {
    categoryBadge: multiProduct ? `🎨 HAIR COLOUR TUBE (${sharePct}%)` : "🎨 HAIR COLOUR TUBE",
    noun: "Permanent Hair Colour Cream",
    hint: "Squeeze this colour cream tube into your mixing bowl",
    swatchHex: null as string | null,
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
  if (overrideHex) return overrideHex;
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
  crossBrandCandidates,
  onSelectCandidate,
  activeStageIdx, timers, onTimerChange, notices, onActiveStageChange, onMarkOutOfStock,
}: EasyStylistRecipeViewProps) {
  const [batchSize, setBatchSize] = useState<30 | 60 | 120>(60);
  const [speaking, setSpeaking] = useState(false);

  if (result.status === "BLOCKED" || !result.stages.length) return null;
  const scaleMultiplier = batchSize / 60;
  const stages = result.stages || [];
  const safeStageIdx = Math.min(activeStageIdx, Math.max(0, stages.length - 1));
  const primaryStage = stages[safeStageIdx];
  const brandName = result.manufacturer_name || "Salon Brand";

  const selectBowl = (idx: number) => {
    onActiveStageChange(idx);
  };

  const getDeveloperCap = (vol: number) => {
    switch (vol) {
      case 6:
        return {
          capColor: "#8b5cf6",
          label: "🟣 Pastel Cap • 6 Vol (1.9%)",
          shortLabel: "6 Vol (1.9% Pastel Cap)",
          sublabel: "Gentle toning & gloss liquid/cream",
          bgClass: "border-violet-500/40 bg-violet-500/15 text-violet-200",
        };
      case 10:
        return {
          capColor: "#64748b",
          label: "⚪ Grey Cap • 10 Vol (3%)",
          shortLabel: "10 Vol (3% Grey Cap)",
          sublabel: "Deposits colour with minimal lift",
          bgClass: "border-slate-500/40 bg-slate-500/15 text-slate-200",
        };
      case 13:
        return {
          capColor: "#94a3b8",
          label: "⚪ Soft Cap • 13 Vol (4%)",
          shortLabel: "13 Vol (4% Soft Cap)",
          sublabel: "Intensive soft demi-permanent deposit",
          bgClass: "border-slate-400/40 bg-slate-400/15 text-slate-200",
        };
      case 20:
        return {
          capColor: "#2563eb",
          label: "🔵 Blue Cap • 20 Vol (6%)",
          shortLabel: "20 Vol (6% Blue Cap)",
          sublabel: "Activates permanent colour (1–2 levels lift)",
          bgClass: "border-blue-500/40 bg-blue-500/15 text-blue-200",
        };
      case 30:
        return {
          capColor: "#f59e0b",
          label: "🟡 Gold Cap • 30 Vol (9%)",
          shortLabel: "30 Vol (9% Gold Cap)",
          sublabel: "Stronger lift (2–3 levels lighter)",
          bgClass: "border-amber-500/40 bg-amber-500/15 text-amber-200",
        };
      case 40:
        return {
          capColor: "#dc2626",
          label: "🔴 Red Cap • 40 Vol (12%)",
          shortLabel: "40 Vol (12% Red Cap)",
          sublabel: "Maximum high-lift / special blonde",
          bgClass: "border-rose-500/40 bg-rose-500/15 text-rose-200",
        };
      default:
        return {
          capColor: "#2563eb",
          label: `🔵 ${vol} Vol Developer`,
          shortLabel: `${vol} Vol Developer`,
          sublabel: `${vol} Vol oxidizing cream`,
          bgClass: "border-blue-500/40 bg-blue-500/15 text-blue-200",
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
    <div className="space-y-4">
      {/* 1. Compact Hair Amount + Bowl Tabs + Plain-English Action Summary */}
      <div className="rounded-2xl border border-neutral-800 bg-neutral-900/80 p-3.5 sm:p-4 space-y-3 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-black text-neutral-300">📏 Hair Amount:</span>
            <div className="flex items-center gap-1 bg-neutral-950 p-1 rounded-xl border border-neutral-800">
              {[
                { size: 30 as const, label: "Short (0.5×)" },
                { size: 60 as const, label: "Normal (1×)" },
                { size: 120 as const, label: "Long / Thick (2×)" },
              ].map((opt) => (
                <button
                  key={opt.size}
                  type="button"
                  onClick={() => setBatchSize(opt.size)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-black transition-all cursor-pointer ${
                    batchSize === opt.size
                      ? "bg-amber-400 text-neutral-950 shadow-sm"
                      : "text-neutral-300 hover:text-white hover:bg-neutral-800"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={handleSpeakRecipe}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-black transition-all cursor-pointer ${
              speaking
                ? "bg-rose-500 text-white animate-pulse"
                : "bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40"
            }`}
          >
            <span>{speaking ? "⏹️" : "🔊"}</span>
            <span>{speaking ? "Stop Audio" : "Read Aloud"}</span>
          </button>
        </div>

        {/* Multi-Bowl Selector (shown only when >1 bowl needed) */}
        {stages.length > 1 && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-neutral-800" role="tablist" aria-label="Formulation Bowls">
            {stages.map((st, idx) => {
              const isActiveBowl = idx === safeStageIdx;
              const stProdText = st.products
                .map(
                  (p) =>
                    `${p.product_type === "LIGHTENER" ? "Bleach" : "Colour"} #${p.shade_code} (${
                      Math.round((Number(p.weight_grams) || 0) * scaleMultiplier * 10) / 10
                    }g)`
                )
                .join(" + ");
              const stDevText = st.developer
                ? `+ ${st.developer.volume_in_vol}V Developer (${
                    Math.round((Number(st.developer.weight_grams) || 0) * scaleMultiplier * 10) / 10
                  }g)`
                : "No developer (spray only)";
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
                    <span className="text-[11px] font-black text-amber-300">
                      Bowl {st.stage_number} • {formatRegions(st.target_regions)}
                    </span>
                    <span className="text-[10px] font-mono text-emerald-300 font-bold">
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

        {/* Plain-English 1-Line Recipe Summary */}
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs sm:text-sm text-amber-100 leading-snug">
          <strong className="text-amber-300">{targetRegionName} Bowl ({totalBowlWeight}g):</strong>{" "}
          {!hasDev ? primaryStage.application_instructions : <>Mix <strong className="text-white">{plainIngredientList}</strong>
          {hasDev && scaledDevGrams > 0 && (
            <>
              {" "}
              + <strong className="text-white">{scaledDevGrams}g of {devCap.shortLabel} Developer</strong>
            </>
          )}
          . Stage timer{" "}
          <strong className="text-emerald-300">{dwellMinutes} minutes</strong>.</>}
        </div>
      </div>

      {/* 2. Side-by-Side Mixing Ingredients + Timer (Visible immediately above the fold) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* CARD A: WHAT TO MIX IN THIS BOWL */}
        <div className="lg:col-span-7 rounded-3xl border border-neutral-800 bg-neutral-900/90 p-4 sm:p-5 flex flex-col gap-4 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800 pb-2.5">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-500 text-neutral-950 text-xs font-black">
                A
              </span>
              <h2 className="text-sm sm:text-base font-black text-white">
                What to Mix in This Bowl ({targetRegionName})
              </h2>
            </div>
            <span className="rounded-xl bg-emerald-500/15 border border-emerald-500/40 px-2.5 py-1 text-xs font-mono font-black text-emerald-300">
              Total: {totalBowlWeight}g
            </span>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch gap-3">
            {/* Ingredient 1: Colour / Bleach */}
            <div className="flex-1 rounded-2xl border border-amber-500/35 bg-neutral-950/80 p-3.5 flex flex-col justify-between space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black uppercase tracking-wider text-amber-400">
                  Ingredient 1 • Colour / Product
                </span>
                <span className="text-xs font-mono font-bold text-amber-300">{totalColourGrams}g</span>
              </div>

              <div className="space-y-2.5">
                {scaledProducts.map((p, idx) => (
                  <div
                    key={idx}
                    className={`rounded-2xl border p-3 space-y-2 ${p.kind.cardClass}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className={`text-[10px] font-black uppercase tracking-wider ${p.kind.badgeClass}`}>
                          {p.kind.categoryBadge}
                        </span>
                        {(p.product_type === "SPECIAL_MIX" || p.product_type === "CORRECTOR") && (
                          <span className="rounded-md border border-rose-400/50 bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-black text-rose-200 uppercase">
                            Precision Weigh ±0.5g
                          </span>
                        )}
                      </div>
                      <span className="rounded-lg bg-amber-500 text-neutral-950 px-2.5 py-0.5 font-mono font-black text-sm shrink-0">
                        {p.scaledWeight}g
                        {p.length_cm != null ? ` (${p.length_cm} cm)` : ""}
                      </span>
                    </div>

                    {(p.product_type === "SPECIAL_MIX" || p.product_type === "CORRECTOR") && p.length_cm == null && (
                      <p className="text-[10px] font-semibold text-rose-200/90 -mt-1">
                        Weigh only — do not eyeball cm ribbon.
                      </p>
                    )}

                    <div className="flex items-center gap-2.5">
                      <span
                        className="h-9 w-9 rounded-xl border border-white/30 shadow-inner shrink-0"
                        style={{ backgroundColor: p.swatchHex }}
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
                              ≈ Closest Shade
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-neutral-400 block">
                          {p.kind.noun} • {p.kind.hint}
                        </span>
                        {p.notes && (
                          <span className="text-[11px] text-amber-300/90 block mt-0.5">
                            {p.notes}
                          </span>
                        )}
                        {onMarkOutOfStock && p.shade_code && p.product_type === "SHADE" && (
                          <button
                            type="button"
                            onClick={() => onMarkOutOfStock(p.shade_code!)}
                            className="mt-1.5 inline-flex items-center gap-1 rounded-lg border border-neutral-700 bg-neutral-900 hover:bg-rose-950/60 hover:border-rose-500/40 px-2 py-0.5 text-[10px] font-bold text-neutral-300 hover:text-rose-200 transition-colors cursor-pointer"
                          >
                            <span>Out of stock? Substitute</span>
                          </button>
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
                <div className="sm:w-56 rounded-2xl border border-blue-500/35 bg-neutral-950/80 p-3.5 flex flex-col justify-between items-center text-center space-y-2">
                  <div className="flex items-center justify-between w-full">
                    <span className="text-[11px] font-black uppercase tracking-wider text-blue-400">
                      Ingredient 2
                    </span>
                    <span className="text-[11px] font-mono font-bold text-blue-300">
                      Ratio {primaryStage?.mixing_ratio_text}
                    </span>
                  </div>

                  <div className="w-full rounded-2xl bg-neutral-900 border border-blue-400/50 p-3 flex flex-col items-center space-y-1.5">
                    <span className="text-[10px] font-black uppercase tracking-wider text-blue-300">
                      🧴 OXIDANT DEVELOPER
                    </span>
                    <div
                      className="w-10 h-3.5 rounded-t-md border border-white/30"
                      style={{ backgroundColor: devCap.capColor }}
                    />
                    <span className="text-xl font-mono font-black text-white">
                      {devVol} Vol{devPct ? ` (${Number(devPct).toFixed(1).replace(/\.0$/, "")}%)` : ""}
                    </span>
                    <div className="rounded-xl bg-blue-500 text-white px-3 py-1 font-mono font-black text-base w-full">
                      {scaledDevGrams}g
                    </div>
                  </div>

                  <span className={`inline-block rounded-lg px-2 py-1 text-[10px] font-black border ${devCap.bgClass}`}>
                    {devCap.label}
                  </span>
                  <span className="text-[10px] text-neutral-400 leading-snug">
                    {devCap.sublabel}
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="rounded-xl bg-neutral-950 px-3.5 py-2 border border-neutral-800 text-[11px] text-neutral-300 flex items-center gap-2">
            <span>⚖️</span>
            <span>
              {hasDev ? <>Put empty bowl on scale → press <strong>Zero (0.0g)</strong> → squeeze <strong>colour tube</strong> first → pour <strong>developer</strong> → stir smooth.</> : "No developer required. Follow the stage instructions."}
            </span>
          </div>
        </div>

        {/* CARD B: APPLY & TIMER */}
        <div className="lg:col-span-5 rounded-3xl border border-emerald-500/35 bg-neutral-900/90 p-4 sm:p-5 flex flex-col justify-between shadow-xl space-y-3">
          <div className="flex items-center justify-between border-b border-neutral-800 pb-2.5">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-neutral-950 text-xs font-black">
                B
              </span>
              <h2 className="text-sm sm:text-base font-black text-white">
                Apply &amp; Wait ({targetRegionName})
              </h2>
            </div>
            <span className="text-xs font-mono font-black text-emerald-400">
              {dwellMinutes} mins
            </span>
          </div>

          <div className="rounded-2xl bg-neutral-950/90 p-3 border border-neutral-800 text-xs text-neutral-200 leading-relaxed space-y-1">
            <span className="text-[11px] font-black text-amber-300 block">
              🖌️ Where to apply: {targetRegionName}
            </span>
            <p className="text-neutral-300">
              {primaryStage.application_instructions}
            </p>
          </div>

          <VisualKitchenTimer
            key={primaryStage.stage_number}
            initialMinutes={dwellMinutes}
            timer={timers[primaryStage.stage_number]}
            onTimerChange={timer => onTimerChange(primaryStage.stage_number, timer)}
          />
        </div>
      </div>

      {/* 3. Collapsed Out-of-Stock Alternatives */}
      {crossBrandCandidates.length > 0 && (
        <details className="rounded-2xl border border-neutral-800 bg-neutral-900/70 p-3.5 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-3 text-xs sm:text-sm font-black text-white select-none">
            <span className="flex items-center gap-2">
              <span>📦</span>
              <span>
                Out of this tube? Use a substitute from another brand ({crossBrandCandidates.length} matches)
              </span>
            </span>
            <span className="text-xs font-bold text-amber-400 group-open:rotate-180 transition-transform">
              ▼
            </span>
          </summary>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-3 pt-3 border-t border-neutral-800">
            {crossBrandCandidates.slice(0, 6).map((c, idx) => {
              const isMatch100 = (c.accuracy_percentage ?? 90) >= 95;
              return (
                <div
                  key={idx}
                  className="rounded-2xl border border-neutral-800 bg-neutral-950 p-3.5 flex flex-col justify-between gap-2.5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-lg bg-neutral-800 px-2 py-0.5 text-[10px] font-black text-white">
                        #{idx + 1} {c.manufacturer}
                      </span>
                      <span
                        className={`rounded-lg px-2 py-0.5 text-[10px] font-black border ${
                          isMatch100
                            ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                            : "bg-amber-500/20 text-amber-300 border-amber-500/40"
                        }`}
                      >
                        {c.accuracy_percentage ?? 90}% Match
                      </span>
                    </div>
                    <span className="text-lg font-mono font-black text-white block mt-2">
                      #{c.shade_code}
                    </span>
                    <span className="text-xs text-neutral-300 block line-clamp-1">
                      {c.shade_name}
                    </span>
                    <p className="text-[11px] text-neutral-400 mt-1.5">
                      Recalculate for this client before mixing.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectCandidate(c)}
                    className="w-full rounded-xl bg-amber-500 hover:bg-amber-400 text-neutral-950 font-black text-xs py-2 transition-all cursor-pointer"
                  >
                    Use This Alternative
                  </button>
                </div>
              );
            })}
          </div>
        </details>
      )}
    </div>
  );
}
