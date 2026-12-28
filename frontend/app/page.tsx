"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Beaker,
  Flame,
  Palette,
  RotateCcw,
  ScrollText,
  ShieldCheck,
  Sparkles,
  UserRoundCheck,
  Wine,
  Zap,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import { HairAssessmentInput } from "../types/assessment";
import { TargetColourInput } from "../types/formulation";
import {
  ToneFamily,
  TONE_DETAILS,
  UNIVERSAL_LEVEL_DETAILS,
  UniversalLevel,
} from "../types/uhcr";
import { readAssessment, readTarget } from "../services/consultationStorage";
import {
  getDisplayedHairColor,
  getGreyFibreColor,
  getHairPreviewShade,
} from "../services/hairColorimetryService";
import { HeadingTooltip } from "../components/HeadingTooltip";

type PresetId = "CARAMEL" | "GREY" | "COPPER" | "BURGUNDY";

interface PresetDefinition {
  id: PresetId;
  title: string;
  chemistLabel: string;
  badge: string;
  toneLabel: string;
  tooltip: string;
  technique: "ALL_OVER" | "ROOT_TOUCH_UP";
  fromLevel: UniversalLevel;
  toLevel: UniversalLevel;
  primaryTone: ToneFamily;
  secondaryTone?: ToneFamily;
  greyPercentage?: number;
  Icon: typeof Sparkles;
  assessment: HairAssessmentInput;
  target: TargetColourInput;
}

interface SavedSessionPreview {
  href: "/target-colour" | "/formulation";
  label: string;
  fromHex: string;
  toHex?: string;
  fromLevel: UniversalLevel;
  toLevel?: UniversalLevel;
  targetTone?: string;
}

const SUPPORTED_BRANDS = [
  "Wella Professionals",
  "L'Oréal Professionnel",
  "Schwarzkopf Professional",
  "Alfaparf Milano",
  "Matrix",
  "Keune",
  "Goldwell",
  "Proads",
] as const;

const SWATCH_RIBBON_TONES: ToneFamily[] = ["NATURAL", "GOLD", "COPPER", "MAHOGANY", "ASH"];

function makeZone(
  region: "ROOTS" | "MID_LENGTHS" | "ENDS",
  observed_level: UniversalLevel,
  existing_artificial_colour: boolean,
  grey_percentage: number
) {
  return {
    region,
    observed_level,
    observed_undertone: "NATURAL" as const,
    existing_artificial_colour,
    grey_percentage,
    porosity: "NORMAL" as const,
    condition: "HEALTHY" as const,
    is_on_scalp: region === "ROOTS",
    colourist_confirmed: true,
  };
}

const CLEAN_HISTORY = {
  has_allergy_history: false,
  patch_test_completed_48h: true,
  scalp_condition: "normal",
  previous_chemical_services: [],
  has_metallic_salts_or_henna: false,
  has_sodium_hydroxide_relaxer: false,
};

const PRESETS: PresetDefinition[] = [
  {
    id: "CARAMEL",
    title: "Warm Caramel Glow",
    chemistLabel: "L4 → L7 Gold/Copper",
    badge: "L4 → L7",
    toneLabel: "Gold / Copper",
    tooltip: "Natural Level 4 → Sunlit Level 7 Caramel (All-over)",
    technique: "ALL_OVER",
    fromLevel: 4,
    toLevel: 7,
    primaryTone: "GOLD",
    secondaryTone: "COPPER",
    Icon: Sparkles,
    assessment: {
      market: "IN",
      roots: makeZone("ROOTS", 4, false, 0),
      mid_lengths: makeZone("MID_LENGTHS", 4, false, 0),
      ends: makeZone("ENDS", 4, false, 0),
      history: CLEAN_HISTORY,
    },
    target: {
      universal_level: 7,
      primary_tone: "GOLD",
      secondary_tone: "COPPER",
      tone_intensity: "STANDARD",
    },
  },
  {
    id: "GREY",
    title: "Grey Touch-Up",
    chemistLabel: "50% Grey L4 → L5 Nat/Gold",
    badge: "50% Grey → L5",
    toneLabel: "Natural / Gold",
    tooltip: "50% Grey Roots → Balanced Level 5 Warm Brown (Root touch-up)",
    technique: "ROOT_TOUCH_UP",
    fromLevel: 4,
    toLevel: 5,
    primaryTone: "NATURAL",
    secondaryTone: "GOLD",
    greyPercentage: 50,
    Icon: UserRoundCheck,
    assessment: {
      market: "IN",
      roots: makeZone("ROOTS", 4, false, 50),
      mid_lengths: makeZone("MID_LENGTHS", 5, true, 0),
      ends: makeZone("ENDS", 5, true, 0),
      history: CLEAN_HISTORY,
    },
    target: {
      universal_level: 5,
      primary_tone: "NATURAL",
      secondary_tone: "GOLD",
      tone_intensity: "STANDARD",
    },
  },
  {
    id: "COPPER",
    title: "Fiery Cinnamon Copper",
    chemistLabel: "L4 → L7 Copper/Gold",
    badge: "L4 → L7",
    toneLabel: "Copper / Gold",
    tooltip: "Level 4 → Bright Level 7 Auburn Copper (All-over)",
    technique: "ALL_OVER",
    fromLevel: 4,
    toLevel: 7,
    primaryTone: "COPPER",
    secondaryTone: "GOLD",
    Icon: Flame,
    assessment: {
      market: "IN",
      roots: makeZone("ROOTS", 4, false, 0),
      mid_lengths: makeZone("MID_LENGTHS", 4, false, 0),
      ends: makeZone("ENDS", 4, false, 0),
      history: CLEAN_HISTORY,
    },
    target: {
      universal_level: 7,
      primary_tone: "COPPER",
      secondary_tone: "GOLD",
      tone_intensity: "STANDARD",
    },
  },
  {
    id: "BURGUNDY",
    title: "Deep Wine Burgundy",
    chemistLabel: "L3 → L5 Red/Violet",
    badge: "L3 → L5",
    toneLabel: "Red / Violet",
    tooltip: "Level 3 Dark Brown → Deep Level 5 Wine Burgundy (All-over)",
    technique: "ALL_OVER",
    fromLevel: 3,
    toLevel: 5,
    primaryTone: "RED",
    secondaryTone: "VIOLET",
    Icon: Wine,
    assessment: {
      market: "IN",
      roots: makeZone("ROOTS", 3, false, 0),
      mid_lengths: makeZone("MID_LENGTHS", 3, false, 0),
      ends: makeZone("ENDS", 3, false, 0),
      history: CLEAN_HISTORY,
    },
    target: {
      universal_level: 5,
      primary_tone: "RED",
      secondary_tone: "VIOLET",
      tone_intensity: "STANDARD",
    },
  },
];

const PRINCIPLES = [
  {
    num: "01",
    title: "No Universal Shade Numbers",
    desc: "Manufacturer shade numbers are never treated as universal identifiers; original codes are preserved verbatim (e.g. 7/1 vs 7.1).",
  },
  {
    num: "04",
    title: "No Chemical Equivalence Assumption",
    desc: "Similar visual colour does not establish chemical equivalence across brands — separate clean bowls only.",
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

function getHairStrandGradient(
  level: UniversalLevel,
  primaryTone: ToneFamily,
  secondaryTone?: ToneFamily,
  greyPercentage = 0
): string {
  const shade = getHairPreviewShade({
    level,
    primaryTone,
    secondaryTone,
    intensity: "STANDARD",
  });
  const base = getDisplayedHairColor(shade.base, "DAYLIGHT", shade.referenceColour);
  const hi = getDisplayedHairColor(shade.highlight, "DAYLIGHT", shade.referenceColour);
  const sh = getDisplayedHairColor(shade.shadow, "DAYLIGHT", shade.referenceColour);

  if (greyPercentage >= 40) {
    const grey = getGreyFibreColor("DAYLIGHT");
    return [
      `linear-gradient(125deg, rgb(0 0 0 / 0.28) 0%, transparent 45%, rgb(255 255 255 / 0.14) 56%, transparent 72%, rgb(0 0 0 / 0.32) 100%)`,
      `repeating-linear-gradient(92deg, ${sh} 0px, ${base} 2px, ${grey} 3px, ${base} 5px, ${hi} 7px, ${base} 9px, ${grey} 10.5px, ${base} 12px, ${sh} 14px)`,
    ].join(", ");
  }
  return `linear-gradient(125deg, ${sh} 0%, ${base} 38%, ${hi} 56%, ${base} 74%, ${sh} 100%)`;
}

export default function HomePage() {
  const router = useRouter();
  const [saveFailed, setSaveFailed] = useState(false);
  const [savedSession, setSavedSession] = useState<SavedSessionPreview | null>(null);
  const { mode, clearClientSession } = useApp();

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const assessment = readAssessment(localStorage.getItem("nh_hair_assessment"));
        if (!assessment) return;
        const target = readTarget(localStorage.getItem("nh_target_colour"));
        const fromLevel = assessment.roots.observed_level;
        const fromShade = getHairPreviewShade({
          level: fromLevel,
          primaryTone: assessment.roots.observed_undertone ?? "NATURAL",
          intensity: "STANDARD",
        });
        const fromHex = getDisplayedHairColor(fromShade.base, "DAYLIGHT", fromShade.referenceColour);

        if (target) {
          const toShade = getHairPreviewShade({
            level: target.universal_level,
            primaryTone: target.primary_tone,
            secondaryTone: target.secondary_tone ?? undefined,
            intensity: target.tone_intensity,
          });
          const toHex = getDisplayedHairColor(toShade.base, "DAYLIGHT", toShade.referenceColour);
          const primaryName = TONE_DETAILS[target.primary_tone]?.name ?? target.primary_tone;
          const secondaryName = target.secondary_tone ? TONE_DETAILS[target.secondary_tone]?.name : undefined;
          setSavedSession({
            href: "/formulation",
            label: `${UNIVERSAL_LEVEL_DETAILS[fromLevel].name} (${fromLevel}) → L${target.universal_level} ${primaryName}${secondaryName ? ` / ${secondaryName}` : ""}`,
            fromHex,
            toHex,
            fromLevel,
            toLevel: target.universal_level,
            targetTone: `${primaryName}${secondaryName ? ` ${secondaryName}` : ""}`,
          });
        } else {
          setSavedSession({
            href: "/target-colour",
            label: `${UNIVERSAL_LEVEL_DETAILS[fromLevel].name} (${fromLevel}) saved — pick target colour`,
            fromHex,
            fromLevel,
          });
        }
      } catch {
        // ignore storage read errors
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const presetSwatches = useMemo(() => {
    const map: Record<PresetId, { fromBg: string; toBg: string }> = {} as Record<
      PresetId,
      { fromBg: string; toBg: string }
    >;
    for (const p of PRESETS) {
      map[p.id] = {
        fromBg: getHairStrandGradient(p.fromLevel, "NATURAL", undefined, p.greyPercentage ?? 0),
        toBg: getHairStrandGradient(p.toLevel, p.primaryTone, p.secondaryTone, 0),
      };
    }
    return map;
  }, []);

  const ribbonHexes = useMemo(
    () =>
      SWATCH_RIBBON_TONES.map((tone) => {
        const s = getHairPreviewShade({ level: 7, primaryTone: tone, intensity: "STANDARD" });
        return {
          tone,
          label: TONE_DETAILS[tone].name,
          hex: getDisplayedHairColor(s.base, "DAYLIGHT", s.referenceColour),
        };
      }),
    []
  );

  const handleStartNewClient = () => {
    clearClientSession();
    setSavedSession(null);
  };

  const handleLaunchPreset = (preset: PresetDefinition) => {
    try {
      clearClientSession();
      localStorage.setItem("nh_hair_assessment", JSON.stringify(preset.assessment));
      localStorage.setItem("nh_target_colour", JSON.stringify(preset.target));
      localStorage.setItem("nh_process_mode", "PREFERRED_MANUFACTURER");
      localStorage.setItem("nh_active_technique", preset.technique);
      localStorage.removeItem("nh_manufacturer_id");
    } catch {
      setSaveFailed(true);
      return;
    }
    router.push("/formulation");
  };

  const brandStrip = (
    <section
      aria-label="Supported brand catalogues"
      className="border-t border-neutral-800/80 pt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-neutral-400 shrink-0">
        <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
        <span>Official Brand Catalogues</span>
      </div>
      <ul className="flex flex-wrap items-center gap-1.5" role="list">
        {SUPPORTED_BRANDS.map((brand) => (
          <li
            key={brand}
            className="rounded-full border border-neutral-800 bg-neutral-900/70 px-2.5 py-0.5 text-[11px] font-semibold text-neutral-300"
          >
            {brand}
          </li>
        ))}
      </ul>
    </section>
  );

  const resumeBanner = savedSession && (
    <Link
      href={savedSession.href}
      className="group inline-flex items-center gap-2.5 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/15 hover:border-emerald-400/70 px-3.5 py-2 transition-colors min-h-[44px] max-w-full shrink-0"
    >
      <RotateCcw className="h-3.5 w-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
      <span className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
        <span
          className="h-4 w-4 rounded-full border border-white/25 shadow-inner"
          style={{ backgroundColor: savedSession.fromHex }}
        />
        {savedSession.toHex && (
          <>
            <ArrowRight className="h-3 w-3 text-neutral-400" />
            <span
              className="h-4 w-4 rounded-full border border-amber-400/60 shadow-inner"
              style={{ backgroundColor: savedSession.toHex }}
            />
          </>
        )}
      </span>
      <span className="text-xs font-bold text-emerald-200 truncate">
        Resume: <span className="text-white">{savedSession.label}</span>
      </span>
      <ArrowRight
        className="h-3.5 w-3.5 text-emerald-300 transition-transform group-hover:translate-x-0.5 shrink-0"
        aria-hidden="true"
      />
    </Link>
  );

  if (mode === "STYLIST") {
    const workflowSteps = [
      {
        num: "1",
        href: "/starting-hair",
        title: "Check Hair",
        tag: "Base & Safety",
        desc: "Pick colour today, white hair, and check safety.",
        badgeClass: "bg-amber-500/20 text-amber-300 border-amber-500/35",
        onClick: handleStartNewClient,
      },
      {
        num: "2",
        href: "/target-colour",
        title: "Pick Colour",
        tag: "Target Shade",
        desc: "Pick the shade the client wants.",
        badgeClass: "bg-sky-500/15 text-sky-300 border-sky-500/35",
      },
      {
        num: "3",
        href: "/formulation",
        title: "Mix & Apply",
        tag: "Weights & Timer",
        desc: "Weigh tube + cream, apply, and start the timer.",
        badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/35",
      },
    ];

    return (
      <div className="mx-auto max-w-7xl px-4 py-5 sm:py-7 sm:px-6 lg:px-8 space-y-6">
        {saveFailed && (
          <p
            role="alert"
            className="rounded-xl border border-rose-500/60 bg-rose-500/10 p-3 text-xs font-semibold text-rose-200"
          >
            Could not save this consultation. Check browser storage and retry before continuing.
          </p>
        )}

        {/* Salon Stylist Hero */}
        <section className="relative overflow-hidden rounded-3xl border border-amber-500/30 bg-gradient-to-b from-neutral-900 via-neutral-900 to-neutral-950 p-5 sm:p-7 shadow-2xl">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-amber-500/10 blur-3xl"
          />

          <div className="relative flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-300">
                <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Easy Salon Mode</span>
              </div>
              <HeadingTooltip
                as="h1"
                description="Check hair today, pick a new colour, and get exact tube and developer weights to mix."
                className="text-2xl sm:text-4xl font-black tracking-tight text-white leading-tight"
              >
                Start a Hair Colour
              </HeadingTooltip>
            </div>
            {resumeBanner}
          </div>

          {/* Primary Action Cards */}
          <div className="relative mt-5 grid grid-cols-1 md:grid-cols-2 gap-4">
            <Link
              href="/starting-hair"
              onClick={handleStartNewClient}
              className="group flex flex-col justify-between gap-4 rounded-2xl border border-amber-500/45 bg-gradient-to-br from-amber-500/15 via-neutral-900/90 to-neutral-950 p-5 shadow-lg transition-all hover:border-amber-400 hover:bg-neutral-900 active:scale-[0.99]"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500 text-neutral-950 shadow-md shadow-amber-500/25 shrink-0">
                    <UserRoundCheck className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                      Step 1
                    </span>
                    <HeadingTooltip
                      as="h2"
                      inInteractiveParent
                      description="Check starting level, white hair %, old colour, and safety."
                      className="text-lg sm:text-xl font-black text-white"
                    >
                      Check Client Hair
                    </HeadingTooltip>
                  </div>
                </div>
                <span className="inline-flex items-center justify-center gap-1 rounded-xl bg-amber-500 px-3.5 py-2 font-black text-xs text-neutral-950 group-hover:bg-amber-400 transition-colors shrink-0 min-h-[40px] sm:min-h-[36px] w-full sm:w-auto">
                  <span>{savedSession ? "NEW CLIENT" : "START"}</span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-amber-500/20">
                <span className="rounded-lg border border-neutral-800 bg-neutral-950/70 px-2.5 py-1 text-[11px] font-semibold text-neutral-300">
                  Level 1–10
                </span>
                <span className="rounded-lg border border-neutral-800 bg-neutral-950/70 px-2.5 py-1 text-[11px] font-semibold text-neutral-300">
                  White Hair %
                </span>
                <span className="rounded-lg border border-neutral-800 bg-neutral-950/70 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
                  48h Safety Check
                </span>
              </div>
            </Link>

            <Link
              href="/target-colour"
              className="group flex flex-col justify-between gap-4 rounded-2xl border border-sky-500/35 bg-gradient-to-br from-sky-500/12 via-neutral-900/90 to-neutral-950 p-5 shadow-lg transition-all hover:border-sky-400 hover:bg-neutral-900 active:scale-[0.99]"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-sky-500 text-neutral-950 shadow-md shadow-sky-500/25 shrink-0">
                    <Palette className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                      Step 2
                    </span>
                    <HeadingTooltip
                      as="h2"
                      inInteractiveParent
                      description="Pick target shade from the colour wheel, level chart, or salon palette."
                      className="text-lg sm:text-xl font-black text-white"
                    >
                      Pick New Colour
                    </HeadingTooltip>
                  </div>
                </div>
                <span className="inline-flex items-center justify-center gap-1 rounded-xl bg-sky-500 px-3.5 py-2 font-black text-xs text-neutral-950 group-hover:bg-sky-400 transition-colors shrink-0 min-h-[40px] sm:min-h-[36px] w-full sm:w-auto">
                  <span>CHOOSE</span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 pt-3 border-t border-sky-500/20">
                <div className="flex items-center gap-1.5" aria-hidden="true">
                  {ribbonHexes.map((sw) => (
                    <span
                      key={sw.tone}
                      title={sw.label}
                      className="h-6 w-8 rounded-md border border-white/15 shadow-inner"
                      style={{ backgroundColor: sw.hex }}
                    />
                  ))}
                </div>
                <span className="text-[11px] font-semibold text-sky-200 whitespace-nowrap">
                  Wheel &amp; Palette
                </span>
              </div>
            </Link>
          </div>
        </section>

        {/* 1-Tap Popular Salon Looks with Real Hair-Strand Swatches */}
        <section className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <HeadingTooltip
              as="h2"
              description="Tap any look to load starting hair and target colour straight into the mixer."
              className="text-lg font-black text-white flex items-center gap-2"
            >
              <Sparkles className="h-5 w-5 text-amber-400 shrink-0" aria-hidden="true" />
              <span>Popular Looks</span>
            </HeadingTooltip>
            <span className="text-xs font-semibold text-neutral-400">
              1-tap preset recipes
            </span>
          </div>

          <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" role="list">
            {PRESETS.map((preset) => {
              const swatches = presetSwatches[preset.id];
              return (
                <li key={preset.id} className="flex">
                  <button
                    type="button"
                    onClick={() => handleLaunchPreset(preset)}
                    className="group w-full text-left overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-900/75 hover:border-amber-400/80 hover:bg-neutral-900 active:scale-[0.99] transition-all flex flex-col cursor-pointer shadow-md"
                  >
                    {/* Before → After Hair Strand Preview */}
                    <div className="relative grid grid-cols-[1fr_1.6fr] h-20 w-full border-b border-neutral-800/80 overflow-hidden">
                      <div
                        aria-hidden="true"
                        className="h-full w-full border-r border-black/40"
                        style={{ background: swatches.fromBg }}
                      />
                      <div
                        aria-hidden="true"
                        className="h-full w-full"
                        style={{ background: swatches.toBg }}
                      />
                      <span className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-black/10 pointer-events-none" />
                      <span className="absolute left-2.5 bottom-2 inline-flex items-center gap-1 rounded-full bg-neutral-950/85 border border-white/15 px-2 py-0.5 text-[10px] font-bold text-neutral-100 backdrop-blur-sm font-mono">
                        {preset.badge}
                      </span>
                      <span className="absolute right-2.5 top-2 flex h-7 w-7 items-center justify-center rounded-lg bg-neutral-950/80 border border-white/15 text-amber-300">
                        <preset.Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                      <div className="space-y-1">
                        <HeadingTooltip
                          as="h3"
                          inInteractiveParent
                          description={preset.tooltip}
                          className="text-sm font-black text-white group-hover:text-amber-300 transition-colors"
                        >
                          {preset.title}
                        </HeadingTooltip>
                        <p className="text-[11px] font-semibold text-neutral-400">
                          {preset.toneLabel}
                          {preset.technique === "ROOT_TOUCH_UP" ? " · Root Touch-Up" : ""}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-400 group-hover:text-amber-300">
                        <span>Open recipe</span>
                        <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        {/* Compact Interactive 3-Step Workflow Strip */}
        <section className="space-y-3">
          <HeadingTooltip
            as="h2"
            description="Jump straight to any stage of the salon workflow."
            className="text-sm font-bold uppercase tracking-wider text-neutral-300 flex items-center gap-2"
          >
            <Zap className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span>Workflow</span>
          </HeadingTooltip>

          <ol className="grid grid-cols-1 md:grid-cols-3 gap-3" role="list">
            {workflowSteps.map((step) => (
              <li key={step.num}>
                <Link
                  href={step.href}
                  onClick={step.onClick}
                  className="group flex items-center justify-between gap-3 rounded-2xl border border-neutral-800 bg-neutral-900/55 hover:border-amber-500/45 hover:bg-neutral-900 px-4 py-3 transition-colors min-h-[56px]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-sm font-black font-mono ${step.badgeClass}`}
                    >
                      {step.num}
                    </span>
                    <div className="min-w-0">
                      <HeadingTooltip
                        as="h3"
                        inInteractiveParent
                        description={step.desc}
                        className="text-sm font-black text-white group-hover:text-amber-300 transition-colors"
                      >
                        {step.title}
                      </HeadingTooltip>
                      <p className="text-[11px] font-semibold text-neutral-400 truncate">
                        {step.tag}
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 text-neutral-500 group-hover:text-amber-400 transition-all group-hover:translate-x-0.5 shrink-0" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ol>
        </section>

        {brandStrip}
      </div>
    );
  }

  // Chemist / Technical Mode
  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:py-8 sm:px-6 lg:px-8 space-y-8">
      {saveFailed && (
        <p
          role="alert"
          className="rounded-xl border border-rose-500/60 bg-rose-500/10 p-3 text-xs font-semibold text-rose-200"
        >
          Could not save this consultation. Check browser storage and retry before continuing.
        </p>
      )}

      {/* Hero Header */}
      <section className="relative overflow-hidden rounded-3xl border border-sky-500/25 bg-gradient-to-b from-neutral-900 to-neutral-950 p-6 sm:p-9 shadow-2xl">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-sky-500/10 blur-3xl"
        />
        <div className="relative flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div className="max-w-2xl space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/35 bg-sky-500/10 px-3 py-1 text-xs font-semibold text-sky-300">
              <Beaker className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Technical Chemist View · Market: India (IN)</span>
            </div>
            <HeadingTooltip
              as="h1"
              description="Nirav Hairstorm bridges manufacturer-independent colour science (UHCR v1) with manufacturer-specific technical systems. Evaluate starting hair conditions, predict chemical feasibility, and generate deterministic, constraint-based formulations."
              className="text-2xl sm:text-4xl font-black tracking-tight text-white leading-tight"
            >
              Universal Hair Colour Intelligence Platform
            </HeadingTooltip>

            <div className="pt-2 flex flex-wrap gap-3">
              <Link
                href="/starting-hair"
                onClick={handleStartNewClient}
                className="group inline-flex items-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 px-5 py-2.5 text-sm font-bold text-neutral-950 shadow-lg shadow-amber-500/20 transition-colors active:scale-[0.99] min-h-[44px]"
              >
                <span>Start Hair Assessment</span>
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </Link>
              <Link
                href="/target-colour"
                className="inline-flex items-center gap-2 rounded-xl border border-neutral-700 bg-neutral-900 hover:bg-neutral-800 hover:border-sky-400/60 px-5 py-2.5 text-sm font-bold text-white transition-colors min-h-[44px]"
              >
                <Palette className="h-4 w-4 text-sky-300 shrink-0" aria-hidden="true" />
                <span>Select Target Look</span>
              </Link>
            </div>
          </div>
          {resumeBanner}
        </div>
      </section>

      {/* Quick Evaluation Benchmarks */}
      <section className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <HeadingTooltip
            as="h2"
            description="Launch standardized starting-hair and target-colour scenarios straight into the formulation engine."
            className="text-base font-bold text-white tracking-tight flex items-center gap-2"
          >
            <Sparkles className="h-4 w-4 text-sky-300 shrink-0" aria-hidden="true" />
            <span>Quick Evaluation Cases</span>
          </HeadingTooltip>
          <span className="text-[11px] font-semibold text-neutral-400 font-mono">
            Kubelka-Munk · CIEDE2000
          </span>
        </div>
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5" role="list">
          {PRESETS.map((preset) => {
            const swatches = presetSwatches[preset.id];
            return (
              <li key={preset.id} className="flex">
                <button
                  type="button"
                  onClick={() => handleLaunchPreset(preset)}
                  className="group w-full text-left overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-900/60 hover:border-sky-400/70 hover:bg-neutral-900 active:scale-[0.99] transition-all flex flex-col cursor-pointer"
                >
                  <div className="grid grid-cols-[1fr_1.6fr] h-12 w-full border-b border-neutral-800">
                    <div aria-hidden="true" style={{ background: swatches.fromBg }} />
                    <div aria-hidden="true" style={{ background: swatches.toBg }} />
                  </div>
                  <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
                    <div>
                      <HeadingTooltip
                        as="h3"
                        inInteractiveParent
                        description={preset.tooltip}
                        className="text-sm font-bold text-white group-hover:text-sky-300 transition-colors"
                      >
                        {preset.chemistLabel}
                      </HeadingTooltip>
                      <p className="text-[11px] text-neutral-400 font-mono mt-0.5">
                        {preset.technique}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-300">
                      <span>Evaluate</span>
                      <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Foundational Chemical Invariants */}
      <section className="space-y-3.5">
        <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2">
          <ScrollText className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
          <span>Foundational Chemical Invariants</span>
        </h2>
        <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5" role="list">
          {PRINCIPLES.map((p) => (
            <li
              key={p.num}
              className="rounded-2xl border border-neutral-800 bg-neutral-900/45 p-4 space-y-1.5"
            >
              <span className="font-mono text-[11px] text-amber-400 font-bold uppercase tracking-wider">
                Principle {p.num}
              </span>
              <HeadingTooltip
                as="h3"
                description={p.desc}
                className="font-bold text-white text-sm leading-snug"
              >
                {p.title}
              </HeadingTooltip>
            </li>
          ))}
        </ol>
      </section>

      {brandStrip}
    </div>
  );
}
