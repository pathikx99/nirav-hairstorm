"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Camera,
  Flame,
  Palette,
  ScrollText,
  Sparkles,
  UserRoundCheck,
  Wine,
  Zap,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import { HairAssessmentInput } from "../types/assessment";
import { TargetColourInput } from "../types/formulation";
import { HeadingTooltip } from "../components/HeadingTooltip";

export default function HomePage() {
  const router = useRouter();
  const [saveFailed, setSaveFailed] = useState(false);
  const { mode, clearClientSession } = useApp();

  const handleLaunchPreset = (type: "CARAMEL" | "GREY" | "COPPER" | "BURGUNDY") => {
        let startingAssessment: HairAssessmentInput;
    let targetColour: TargetColourInput;

    if (type === "CARAMEL") {
            startingAssessment = {
        market: "IN",
        roots: { region: "ROOTS", observed_level: 4, observed_undertone: "NATURAL", existing_artificial_colour: false, grey_percentage: 0, porosity: "NORMAL", condition: "HEALTHY", is_on_scalp: true, colourist_confirmed: true },
        mid_lengths: { region: "MID_LENGTHS", observed_level: 4, observed_undertone: "NATURAL", existing_artificial_colour: false, grey_percentage: 0, porosity: "NORMAL", condition: "HEALTHY", is_on_scalp: false, colourist_confirmed: true },
        ends: { region: "ENDS", observed_level: 4, observed_undertone: "NATURAL", existing_artificial_colour: false, grey_percentage: 0, porosity: "NORMAL", condition: "HEALTHY", is_on_scalp: false, colourist_confirmed: true },
        history: { has_allergy_history: false, patch_test_completed_48h: true, scalp_condition: "normal", previous_chemical_services: [], has_metallic_salts_or_henna: false, has_sodium_hydroxide_relaxer: false },
      };
      targetColour = { universal_level: 7, primary_tone: "GOLD", secondary_tone: "COPPER", tone_intensity: "STANDARD" };
    } else if (type === "GREY") {
            startingAssessment = {
        market: "IN",
        roots: { region: "ROOTS", observed_level: 4, observed_undertone: "NATURAL", existing_artificial_colour: false, grey_percentage: 50, porosity: "NORMAL", condition: "HEALTHY", is_on_scalp: true, colourist_confirmed: true },
        mid_lengths: { region: "MID_LENGTHS", observed_level: 5, observed_undertone: "NATURAL", existing_artificial_colour: true, grey_percentage: 0, porosity: "NORMAL", condition: "HEALTHY", is_on_scalp: false, colourist_confirmed: true },
        ends: { region: "ENDS", observed_level: 5, observed_undertone: "NATURAL", existing_artificial_colour: true, grey_percentage: 0, porosity: "NORMAL", condition: "HEALTHY", is_on_scalp: false, colourist_confirmed: true },
        history: { has_allergy_history: false, patch_test_completed_48h: true, scalp_condition: "normal", previous_chemical_services: [], has_metallic_salts_or_henna: false, has_sodium_hydroxide_relaxer: false },
      };
      targetColour = { universal_level: 5, primary_tone: "NATURAL", secondary_tone: "GOLD", tone_intensity: "STANDARD" };
    } else if (type === "COPPER") {
            startingAssessment = {
        market: "IN",
        roots: { region: "ROOTS", observed_level: 4, observed_undertone: "NATURAL", existing_artificial_colour: false, grey_percentage: 0, porosity: "NORMAL", condition: "HEALTHY", is_on_scalp: true, colourist_confirmed: true },
        mid_lengths: { region: "MID_LENGTHS", observed_level: 4, observed_undertone: "NATURAL", existing_artificial_colour: false, grey_percentage: 0, porosity: "NORMAL", condition: "HEALTHY", is_on_scalp: false, colourist_confirmed: true },
        ends: { region: "ENDS", observed_level: 4, observed_undertone: "NATURAL", existing_artificial_colour: false, grey_percentage: 0, porosity: "NORMAL", condition: "HEALTHY", is_on_scalp: false, colourist_confirmed: true },
        history: { has_allergy_history: false, patch_test_completed_48h: true, scalp_condition: "normal", previous_chemical_services: [], has_metallic_salts_or_henna: false, has_sodium_hydroxide_relaxer: false },
      };
      targetColour = { universal_level: 7, primary_tone: "COPPER", secondary_tone: "GOLD", tone_intensity: "STANDARD" };
    } else {
            startingAssessment = {
        market: "IN",
        roots: { region: "ROOTS", observed_level: 3, observed_undertone: "NATURAL", existing_artificial_colour: false, grey_percentage: 0, porosity: "NORMAL", condition: "HEALTHY", is_on_scalp: true, colourist_confirmed: true },
        mid_lengths: { region: "MID_LENGTHS", observed_level: 3, observed_undertone: "NATURAL", existing_artificial_colour: false, grey_percentage: 0, porosity: "NORMAL", condition: "HEALTHY", is_on_scalp: false, colourist_confirmed: true },
        ends: { region: "ENDS", observed_level: 3, observed_undertone: "NATURAL", existing_artificial_colour: false, grey_percentage: 0, porosity: "NORMAL", condition: "HEALTHY", is_on_scalp: false, colourist_confirmed: true },
        history: { has_allergy_history: false, patch_test_completed_48h: true, scalp_condition: "normal", previous_chemical_services: [], has_metallic_salts_or_henna: false, has_sodium_hydroxide_relaxer: false },
      };
      targetColour = { universal_level: 5, primary_tone: "RED", secondary_tone: "VIOLET", tone_intensity: "STANDARD" };
    }

    try {
      clearClientSession();
      localStorage.setItem("nh_hair_assessment", JSON.stringify(startingAssessment));
      localStorage.setItem("nh_target_colour", JSON.stringify(targetColour));
      localStorage.setItem("nh_process_mode", "PREFERRED_MANUFACTURER");
      localStorage.setItem("nh_active_technique", type === "GREY" ? "ROOT_TOUCH_UP" : "ALL_OVER");
      localStorage.removeItem("nh_manufacturer_id");
    } catch {
      setSaveFailed(true);
      return;
    }
    router.push("/formulation");
  };

  const principles = [
    {
      num: "01",
      title: "No Universal Shade Numbers",
      desc: "Manufacturer shade numbers are never treated as universal identifiers; original codes are preserved verbatim (e.g. 7/1 vs 7.1).",
    },
    {
      num: "04",
      title: "No Chemical Equivalence Assumption",
      desc: "Similar visual colour does not establish chemical or formulation equivalence across different manufacturers.",
    },
    {
      num: "06",
      title: "Unverified Data Invariant",
      desc: "Unverified data must never generate executable formulations. Missing information remains explicitly unknown.",
    },
    {
      num: "08",
      title: "Unified Hair Assessment",
      desc: "Assesses starting level, grey percentage, undertone, porosity, and condition in one streamlined step.",
    },
  ];

  if (mode === "STYLIST") {
    return (
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
        {saveFailed && (
          <p role="alert" className="rounded-xl border border-rose-500 p-3 text-rose-200">
            Could not save this consultation. Check browser storage and retry before continuing.
          </p>
        )}
        {/* Salon Stylist Hero */}
        <section className="relative overflow-hidden rounded-3xl border border-amber-500/30 bg-gradient-to-b from-neutral-900 via-neutral-900 to-neutral-950 p-5 sm:p-8 shadow-2xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-xs font-black text-amber-300">
                <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Easy Salon Mode
              </div>
              <HeadingTooltip
                as="h1"
                description="Check hair today, pick a new colour, and get exact weights to mix."
                className="text-2xl sm:text-4xl font-black tracking-tight text-white leading-tight"
              >
                Start a Hair Colour
              </HeadingTooltip>
            </div>
          </div>

          {/* Giant Primary Action Cards */}
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Link
              href="/starting-hair"
              onClick={clearClientSession}
              className="group flex flex-col justify-between rounded-3xl border-2 border-amber-500/50 bg-gradient-to-br from-amber-500/20 to-neutral-900/80 p-6 shadow-xl hover:border-amber-400 hover:scale-[1.02] transition-all"
            >
              <div className="flex items-center gap-4">
                <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-500 text-neutral-950 shadow-lg shadow-amber-500/30 group-hover:rotate-6 transition-transform shrink-0">
                  <Camera className="h-8 w-8" aria-hidden="true" />
                </span>
                <div>
                  <span className="text-xs font-black uppercase tracking-wider text-amber-400">
                    Step 1
                  </span>
                  <HeadingTooltip
                    as="h2"
                    inInteractiveParent
                    description="Check colour, white hair, and safety."
                    className="text-xl sm:text-2xl font-black text-white"
                  >
                    Check Client Hair
                  </HeadingTooltip>
                </div>
              </div>

              <div className="mt-6 flex items-center justify-end pt-4 border-t border-amber-500/20">
                <span className="inline-flex items-center gap-1 rounded-xl bg-amber-500 px-4 py-2 font-black text-xs text-neutral-950 group-hover:bg-amber-400 transition-colors">
                  <span>START</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </div>
            </Link>

            <Link
              href="/target-colour"
              className="group flex flex-col justify-between rounded-3xl border-2 border-neutral-700 bg-gradient-to-br from-sky-500/10 to-neutral-900/90 p-6 shadow-xl hover:border-sky-400 hover:scale-[1.02] transition-all"
            >
              <div className="flex items-center gap-4">
                <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-sky-500 text-neutral-950 shadow-lg shadow-sky-500/20 group-hover:rotate-6 transition-transform shrink-0">
                  <Palette className="h-8 w-8" aria-hidden="true" />
                </span>
                <div>
                  <span className="text-xs font-black uppercase tracking-wider text-sky-300">
                    Step 2
                  </span>
                  <HeadingTooltip
                    as="h2"
                    inInteractiveParent
                    description="Pick from wheel or photo looks."
                    className="text-xl sm:text-2xl font-black text-white"
                  >
                    Pick New Colour
                  </HeadingTooltip>
                </div>
              </div>

              <div className="mt-6 flex items-center justify-end pt-4 border-t border-sky-500/20">
                <span className="inline-flex items-center gap-1 rounded-xl bg-sky-500 px-4 py-2 font-black text-xs text-neutral-950 group-hover:bg-sky-400 transition-colors">
                  <span>CHOOSE</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </div>
            </Link>
          </div>
        </section>

        {/* 1-Click Popular Salon Transformations */}
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <HeadingTooltip
              as="h2"
              description="Tap a look to open its recipe right away."
              className="text-lg font-black text-white flex items-center gap-2"
            >
              <Sparkles className="h-5 w-5 text-amber-400 shrink-0" aria-hidden="true" /> Popular Looks
            </HeadingTooltip>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* 1. Caramel Balayage */}
            <button
              type="button"
              onClick={() => handleLaunchPreset("CARAMEL")}
              className="group text-left p-4.5 rounded-3xl border border-neutral-800 bg-neutral-900/70 hover:border-amber-400 hover:bg-neutral-800 transition-all flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="h-8 w-8 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center">
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="text-[10px] font-mono text-amber-400 font-bold bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/30">
                    7/34 Caramel
                  </span>
                </div>
                <HeadingTooltip
                  as="h4"
                  inInteractiveParent
                  description="Natural Level 4 → Sunlit Level 7 Caramel"
                  className="text-sm font-black text-white group-hover:text-amber-400 transition-colors"
                >
                  Warm Caramel Glow
                </HeadingTooltip>
              </div>
              <span className="mt-3 inline-flex items-center gap-1 text-[10px] font-black uppercase text-amber-400 group-hover:underline">
                <span>Use</span>
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </span>
            </button>

            {/* 2. Grey regrowth only */}
            <button
              type="button"
              onClick={() => handleLaunchPreset("GREY")}
              className="group text-left p-4.5 rounded-3xl border border-neutral-800 bg-neutral-900/70 hover:border-amber-400 hover:bg-neutral-800 transition-all flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="h-8 w-8 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center">
                    <UserRoundCheck className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="text-[10px] font-mono text-amber-400 font-bold bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/30">
                    5/7 + 5/0
                  </span>
                </div>
                <HeadingTooltip
                  as="h4"
                  inInteractiveParent
                  description="50% Grey Roots → Rich Chocolate Mocha"
                  className="text-sm font-black text-white group-hover:text-amber-400 transition-colors"
                >
                  Grey Touch-Up
                </HeadingTooltip>
              </div>
              <span className="mt-3 inline-flex items-center gap-1 text-[10px] font-black uppercase text-amber-400 group-hover:underline">
                <span>Use</span>
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </span>
            </button>

            {/* 3. Fiery Copper */}
            <button
              type="button"
              onClick={() => handleLaunchPreset("COPPER")}
              className="group text-left p-4.5 rounded-3xl border border-neutral-800 bg-neutral-900/70 hover:border-amber-400 hover:bg-neutral-800 transition-all flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="h-8 w-8 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center">
                    <Flame className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="text-[10px] font-mono text-amber-400 font-bold bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/30">
                    7/43 Copper
                  </span>
                </div>
                <HeadingTooltip
                  as="h4"
                  inInteractiveParent
                  description="Level 4 → Bright Auburn Copper"
                  className="text-sm font-black text-white group-hover:text-amber-400 transition-colors"
                >
                  Fiery Cinnamon Copper
                </HeadingTooltip>
              </div>
              <span className="mt-3 inline-flex items-center gap-1 text-[10px] font-black uppercase text-amber-400 group-hover:underline">
                <span>Use</span>
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </span>
            </button>

            {/* 4. Deep Burgundy Wine */}
            <button
              type="button"
              onClick={() => handleLaunchPreset("BURGUNDY")}
              className="group text-left p-4.5 rounded-3xl border border-neutral-800 bg-neutral-900/70 hover:border-amber-400 hover:bg-neutral-800 transition-all flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="h-8 w-8 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center">
                    <Wine className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="text-[10px] font-mono text-amber-400 font-bold bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/30">
                    5/46 Burgundy
                  </span>
                </div>
                <HeadingTooltip
                  as="h4"
                  inInteractiveParent
                  description="Level 3 Natural Black → Festive Wine Red"
                  className="text-sm font-black text-white group-hover:text-amber-400 transition-colors"
                >
                  Deep Wine Burgundy
                </HeadingTooltip>
              </div>
              <span className="mt-3 inline-flex items-center gap-1 text-[10px] font-black uppercase text-amber-400 group-hover:underline">
                <span>Use</span>
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </span>
            </button>
          </div>
        </section>

        {/* 3 Simple Visual Steps */}
        <section className="space-y-4">
          <h2 className="text-lg font-black text-white flex items-center gap-2">
            <Zap className="h-5 w-5 text-amber-400 shrink-0" aria-hidden="true" /> Three Easy Steps
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="rounded-3xl border border-neutral-800 bg-neutral-900/60 p-6 space-y-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/20 text-xl font-black text-amber-400 border border-amber-500/30">
                1
              </span>
              <HeadingTooltip
                as="h3"
                description="Pick colour today, white hair, and check safety."
                className="text-base font-black text-white"
              >
                1. Check Hair
              </HeadingTooltip>
            </div>

            <div className="rounded-3xl border border-neutral-800 bg-neutral-900/60 p-6 space-y-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-500/15 text-xl font-black text-sky-300 border border-sky-500/30">
                2
              </span>
              <HeadingTooltip
                as="h3"
                description="Pick the shade the client wants."
                className="text-base font-black text-white"
              >
                2. Pick Colour
              </HeadingTooltip>
            </div>

            <div className="rounded-3xl border border-neutral-800 bg-neutral-900/60 p-6 space-y-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-xl font-black text-emerald-300 border border-emerald-500/30">
                3
              </span>
              <HeadingTooltip
                as="h3"
                description="Weigh tube + cream, apply, and start the timer."
                className="text-base font-black text-white"
              >
                3. Mix &amp; Apply
              </HeadingTooltip>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // Chemist / Technical Mode (Preserves 100% of the scientific specification)
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 space-y-12">
      {/* Hero Header */}
      <section className="relative overflow-hidden rounded-3xl border border-neutral-800 bg-gradient-to-b from-neutral-900 to-neutral-950 p-8 sm:p-12 shadow-2xl">
        <div className="max-w-3xl space-y-4">
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-400">
            <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Technical Chemist View — Market: India
          </div>
          <HeadingTooltip
            as="h1"
            description="Nirav Hairstorm bridges manufacturer-independent colour science (UHCR v1) with manufacturer-specific technical systems. Evaluate starting hair conditions, predict chemical feasibility, and generate deterministic, constraint-based formulations."
            className="text-3xl sm:text-5xl font-black tracking-tight text-white leading-tight"
          >
            Universal Hair Colour Intelligence Platform
          </HeadingTooltip>

          <div className="pt-4 flex flex-wrap gap-4">
            <Link
              href="/starting-hair"
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 px-5 py-3 text-sm font-bold text-neutral-950 shadow-lg shadow-amber-500/20 transition-all hover:scale-[1.02]"
            >
              Start Hair Assessment <span>→</span>
            </Link>
            <Link
              href="/target-colour"
              className="inline-flex items-center gap-2 rounded-xl border border-neutral-700 bg-neutral-900 hover:bg-neutral-800 px-5 py-3 text-sm font-bold text-white transition-all"
            >
              Select Target Look
            </Link>
          </div>
        </div>
      </section>

      {/* Principles */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
          <ScrollText className="h-5 w-5 text-amber-400 shrink-0" aria-hidden="true" /> Foundational Chemical Invariants
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {principles.map((p) => (
            <div
              key={p.num}
              className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 space-y-2"
            >
              <span className="font-mono text-xs text-amber-400 font-bold">
                Principle {p.num}
              </span>
              <HeadingTooltip
                as="h3"
                description={p.desc}
                className="font-bold text-white text-sm"
              >
                {p.title}
              </HeadingTooltip>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
