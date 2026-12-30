"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight,
  Blend,
  CircleDot,
  Gem,
  Palette,
  Scale,
  SlidersHorizontal,
  Sparkles,
  Sprout,
  Sun,
  Waves,
} from "lucide-react";
import { readAssessment, readTarget, readBlend, readTechnique, readProcessMode } from "../../services/consultationStorage";
import { useRouter } from "next/navigation";
import { ApplicationTechnique, ProcessMode, TargetColourInput } from "../../types/formulation";
import { Manufacturer } from "../../types/manufacturer";
import { ToneFamily, ToneIntensity, UniversalLevel } from "../../types/uhcr";
import { HairAssessmentInput } from "../../types/assessment";
import { useApp } from "../../context/AppContext";
import { LevelSelector } from "../../features/colour-selection/LevelSelector";
import { ToneSelector } from "../../features/colour-selection/ToneSelector";
import { ModeSelector } from "../../features/colour-selection/ModeSelector";
import { lightPhotoShade } from "../../services/hairPhotoPreview";
import { VisualLookbook } from "../../components/visual/VisualLookbook";
import { HairColourWheel, type WheelLivePreview } from "../../components/visual/HairColourWheel";
import { StrandColourView } from "../../components/visual/StrandColourView";
import {
  getSalonShadeCode,
  getHairPreviewShade,
} from "../../services/hairColorimetryService";
import {
  summarizeWheelBlend,
  toBlendShadeSpecs,
  type WheelBlendSelection,
  type WheelBlendSummary,
} from "../../services/wheelBlendService";
import { getManufacturers } from "../../services/formulationService";
import { StickyBottomBar } from "../../components/StickyBottomBar";

type SelectionTab = "WHEEL" | "LOOKBOOK" | "SLIDERS";

export default function TargetColourPage() {
  const router = useRouter();
  const [brandError, setBrandError] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const {
    mode: appMode,
    lightingMode,
    setLightingMode,
    activeTechnique,
    setActiveTechnique,
  } = useApp();
  const isChemist = appMode === "CHEMIST";

  const [activeTab, setActiveTab] = useState<SelectionTab>(() => {
    return appMode === "CHEMIST" ? "SLIDERS" : "WHEEL";
  });

  const [level, setLevel] = useState<UniversalLevel>(7);
  const [primaryTone, setPrimaryTone] = useState<ToneFamily>("COPPER");
  const [secondaryTone, setSecondaryTone] = useState<ToneFamily | null>("GOLD");
  const [toneIntensity, setToneIntensity] = useState<ToneIntensity>("STANDARD");
  const [selectedTechnique, setSelectedTechnique] = useState<ApplicationTechnique>(
    activeTechnique || "ALL_OVER"
  );
  const [processMode, setProcessMode] = useState<ProcessMode>("PREFERRED_MANUFACTURER");
  const [manufacturers, setManufacturers] = useState<Manufacturer[]>([]);
  const [selectedManufacturerId, setSelectedManufacturerId] = useState<string>("");
  const [assessmentData, setAssessmentData] = useState<HairAssessmentInput | null>(null);
  const [wheelBlend, setWheelBlend] = useState<WheelBlendSelection[]>([]);
  const [liveWheelPreview, setLiveWheelPreview] = useState<WheelLivePreview | null>(null);

  // Load client-stored assessment and target preferences safely after hydration
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        setAssessmentData(readAssessment(localStorage.getItem("nh_hair_assessment")));
        const target = readTarget(localStorage.getItem("nh_target_colour"));
        if (target) {
          setLevel(target.universal_level);
          setPrimaryTone(target.primary_tone);
          setSecondaryTone(target.secondary_tone ?? null);
          setToneIntensity(target.tone_intensity);
        }
        if (target) setWheelBlend(readBlend(localStorage.getItem("nh_target_blend")));
        setProcessMode(readProcessMode(localStorage.getItem("nh_process_mode")));
        const savedTech = readTechnique(localStorage.getItem("nh_active_technique"));
        if (savedTech) setSelectedTechnique(savedTech);
        const savedMfg = localStorage.getItem("nh_manufacturer_id");
        if (savedMfg && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(savedMfg)) {
          setSelectedManufacturerId(savedMfg);
        }
      } catch {
        // ignore
      }
    });
    return () => { cancelled = true; };
  }, []);

  const startingLevel = (assessmentData?.roots?.observed_level || 1) as UniversalLevel;

  useEffect(() => {
    let cancelled = false;
    async function loadMfgs() {
      if (cancelled) return;
      try {
        const list = await getManufacturers();
        if (list.length > 0) {
          setBrandError(false);
          setManufacturers(list);
          setSelectedManufacturerId((prev) => {
            if (prev && list.some((m) => m.id === prev)) return prev;
            return list[0].id;
          });
        }
      } catch {
        setBrandError(true);
        setManufacturers([]);
        setSelectedManufacturerId("");
      }
    }
    queueMicrotask(loadMfgs);
    return () => { cancelled = true; };
  }, []);

  const isMultiBlend = wheelBlend.length >= 2;
  const blendSummary = isMultiBlend ? summarizeWheelBlend(wheelBlend, toneIntensity, 60) : null;

  const handleProceedToFormulation = () => {
    if (!assessmentData) {
      router.push("/starting-hair");
      return;
    }
    if (!manufacturers.some(m => m.id === selectedManufacturerId)) {
      setBrandError(true);
      return;
    }
    const target: TargetColourInput = {
      universal_level: level,
      primary_tone: primaryTone,
      secondary_tone: secondaryTone,
      tone_intensity: toneIntensity,
      notes: blendSummary?.notes || undefined,
    };

    try {
      setActiveTechnique(selectedTechnique);
      localStorage.setItem("nh_target_colour", JSON.stringify(target));
      if (isMultiBlend) {
        localStorage.setItem("nh_target_blend", JSON.stringify(wheelBlend));
      } else {
        localStorage.removeItem("nh_target_blend");
      }
      localStorage.setItem("nh_process_mode", processMode);
      localStorage.setItem("nh_manufacturer_id", selectedManufacturerId);
      localStorage.setItem("nh_active_technique", selectedTechnique);
      localStorage.setItem("nh_lighting_mode", lightingMode);
      localStorage.removeItem("nh_stage_brands");
      localStorage.removeItem("nh_custom_roots");
      localStorage.removeItem("nh_custom_mid");
      localStorage.removeItem("nh_custom_ends");
    } catch {
      setSaveFailed(true);
      return;
    }
    router.push("/formulation");
  };

  const handleLevelChange = (newLvl: UniversalLevel) => {
    setWheelBlend([]);
    setLiveWheelPreview(null);
    setLevel(newLvl);
  };

  const handleToneChange = (newTone: ToneFamily) => {
    setWheelBlend([]);
    setLiveWheelPreview(null);
    setPrimaryTone(newTone);
  };

  const handleSelectFromLookbook = (
    lvl: UniversalLevel,
    primary: ToneFamily,
    secondary: ToneFamily | null
  ) => {
    setWheelBlend([]);
    setLiveWheelPreview(null);
    setLevel(lvl);
    setPrimaryTone(primary);
    setSecondaryTone(secondary);
  };

  const handleSelectFromWheel = (
    lvl: UniversalLevel,
    primary: ToneFamily,
    secondary: ToneFamily | null,
    intensity: ToneIntensity
  ) => {
    setWheelBlend([]);
    setLiveWheelPreview(null);
    setLevel(lvl);
    setPrimaryTone(primary);
    setSecondaryTone(secondary);
    setToneIntensity(intensity);
  };

  const handleWheelBlendChange = (
    selections: WheelBlendSelection[],
    summary: WheelBlendSummary
  ) => {
    setWheelBlend(selections.length >= 2 ? selections : []);
    setLiveWheelPreview(null);
    setLevel(summary.level);
    setPrimaryTone(summary.primaryTone);
    setSecondaryTone(summary.secondaryTone);
    setToneIntensity(summary.intensity);
  };

  const blendShades = isMultiBlend ? toBlendShadeSpecs(wheelBlend, toneIntensity) : undefined;

  const targetShade = getSalonShadeCode(level, primaryTone, secondaryTone);
  const targetPreviewShade = getHairPreviewShade({
    level,
    primaryTone,
    secondaryTone,
    intensity: toneIntensity,
    blendShades,
  });

  return (
    <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8 space-y-4 pb-8">
      {brandError && (
        <p role="alert" className="rounded-xl border border-amber-500 p-3 text-amber-200">
          No salon brand is available. Check your connection and reload to try again.
        </p>
      )}
      {saveFailed && (
        <p role="alert" className="rounded-xl border border-rose-500 p-3 text-rose-200">
          Could not save this consultation. Check browser storage and retry before continuing.
        </p>
      )}
      {/* 1. Compact Header + Start -> Target Summary */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-neutral-800 pb-3.5" suppressHydrationWarning>
        <div>
          <span className="text-[11px] font-black text-amber-400 uppercase tracking-widest">
            {isChemist ? "Step 2 of 3 • Target Colour" : "Step 2 of 3"}
          </span>
          <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
            {isChemist ? "Pick Desired Colour" : "Pick New Colour"}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5" suppressHydrationWarning>
          <div className="flex items-center gap-2 rounded-xl border border-neutral-800 bg-neutral-900/80 px-3 py-1.5" suppressHydrationWarning>
            <span className="text-[10px] font-bold text-neutral-400 uppercase" suppressHydrationWarning>
              Start L{startingLevel}
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-black text-amber-400" suppressHydrationWarning>
              <span>{level - startingLevel > 0 ? `+${level - startingLevel} Lift` : level - startingLevel < 0 ? `${level - startingLevel} Dark` : "Same"}</span>
              <ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
            </span>
            <span className="inline-flex rounded-lg bg-[#767676] p-0.5 border border-neutral-500/60 shrink-0" aria-hidden="true">
              <span
                className="h-6 w-6 rounded-md border border-black/25 block"
                style={{
                  backgroundColor: lightPhotoShade(targetPreviewShade, lightingMode).base,
                  forcedColorAdjust: "none",
                }}
              />
            </span>
            <span className="text-xs font-black text-white truncate max-w-[180px] sm:max-w-[240px]">
              {isMultiBlend
                ? `${wheelBlend.length}-Colour Mix (L${level})`
                : `${targetShade.code} ${targetShade.name}`}
            </span>
          </div>
        </div>
      </div>

      {/* 2. Clean View Tabs */}
      <div className="border-b border-neutral-800 pb-3">
        <div
          role="tablist"
          aria-label="Colour Selection Views"
          className="grid grid-cols-3 sm:flex items-center gap-1.5"
        >
          {[
            { id: "WHEEL" as const, Icon: CircleDot, label: "Colour Wheel", shortLabel: "Wheel" },
            { id: "LOOKBOOK" as const, Icon: Palette, label: "160+ Swatches", shortLabel: "Swatches" },
            { id: "SLIDERS" as const, Icon: SlidersHorizontal, label: "Custom Sliders", shortLabel: "Sliders" },
          ].map((tab) => {
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => {
                  setActiveTab(tab.id);
                  if (tab.id !== "WHEEL") setLiveWheelPreview(null);
                }}
                className={`min-h-[38px] shrink-0 flex items-center justify-center gap-1.5 px-2.5 sm:px-4 py-2 rounded-xl text-xs font-black transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-amber-400 text-neutral-950 shadow-xs"
                    : "bg-neutral-900/70 text-neutral-300 border border-neutral-800 hover:bg-neutral-800 hover:text-white"
                }`}
              >
                <tab.Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="sm:hidden">{tab.shortLabel}</span>
                <span className="hidden sm:inline">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Active Shade Picker Workspace (Front & Center) */}
      <div className="space-y-4">
        {activeTab === "WHEEL" && (
          <HairColourWheel
            selectedLevel={level}
            selectedPrimaryTone={primaryTone}
            selectedSecondaryTone={secondaryTone}
            intensity={toneIntensity}
            onSelect={handleSelectFromWheel}
            blendSelections={wheelBlend.length > 0 ? wheelBlend : undefined}
            onBlendChange={handleWheelBlendChange}
            onPreviewChange={setLiveWheelPreview}
          />
        )}

        {activeTab === "LOOKBOOK" && (
          <VisualLookbook
            selectedLevel={level}
            selectedPrimaryTone={primaryTone}
            selectedSecondaryTone={secondaryTone}
            onSelectLook={handleSelectFromLookbook}
            startingLevel={startingLevel}
          />
        )}

        {activeTab === "SLIDERS" && (
          <div className="space-y-6">
            <LevelSelector selectedLevel={level} onChange={handleLevelChange} />
            <ToneSelector
              primaryTone={primaryTone}
              secondaryTone={secondaryTone}
              toneIntensity={toneIntensity}
              onPrimaryToneChange={handleToneChange}
              onSecondaryToneChange={(tn) => {
                setWheelBlend([]);
                setSecondaryTone(tn);
              }}
              onToneIntensityChange={setToneIntensity}
            />
            <ModeSelector
              mode={processMode}
              selectedManufacturerId={selectedManufacturerId}
              manufacturers={manufacturers}
              onModeChange={setProcessMode}
              onManufacturerChange={setSelectedManufacturerId}
            />
          </div>
        )}
      </div>

      {/* 4. Organized Service Options (Technique + Brand) */}
      <div className="rounded-3xl border border-neutral-800 bg-neutral-900/80 p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto] gap-4 items-center">
        <div className="space-y-2" role="radiogroup" aria-label={isChemist ? "Application Technique" : "Where to Colour"}>
          <span className="text-[11px] font-black text-neutral-400 uppercase tracking-wider block">
            {isChemist ? "Application Technique" : "Where to Colour"}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {(isChemist
              ? [
                  { id: "ALL_OVER" as ApplicationTechnique, Icon: Sparkles, label: "Full Head" },
                  { id: "ROOT_TOUCH_UP" as ApplicationTechnique, Icon: Sprout, label: "Roots" },
                  { id: "DUAL_APPLICATION" as ApplicationTechnique, Icon: Scale, label: "Dual Zone" },
                  { id: "SHADOW_ROOT" as ApplicationTechnique, Icon: Blend, label: "Shadow Root" },
                  { id: "COLOR_MELT" as ApplicationTechnique, Icon: Waves, label: "Melt" },
                  { id: "GLOSS_TONING" as ApplicationTechnique, Icon: Gem, label: "Gloss" },
                  { id: "BALAYAGE" as ApplicationTechnique, Icon: Sun, label: "Balayage" },
                ]
              : [
                  { id: "ALL_OVER" as ApplicationTechnique, Icon: Sparkles, label: "Full Hair" },
                  { id: "ROOT_TOUCH_UP" as ApplicationTechnique, Icon: Sprout, label: "Roots" },
                  { id: "DUAL_APPLICATION" as ApplicationTechnique, Icon: Scale, label: "Roots + Ends" },
                  { id: "SHADOW_ROOT" as ApplicationTechnique, Icon: Blend, label: "Dark Roots" },
                  { id: "COLOR_MELT" as ApplicationTechnique, Icon: Waves, label: "Blend" },
                  { id: "GLOSS_TONING" as ApplicationTechnique, Icon: Gem, label: "Shine" },
                  { id: "BALAYAGE" as ApplicationTechnique, Icon: Sun, label: "Highlights" },
                ]
            ).map((t) => {
              const active = selectedTechnique === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    setSelectedTechnique(t.id);
                    setActiveTechnique(t.id);
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer border ${
                    active
                      ? "bg-amber-400 text-neutral-950 border-amber-300"
                      : "bg-neutral-950 text-neutral-300 border-neutral-800 hover:border-neutral-600 hover:text-white"
                  }`}
                >
                  <t.Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 shrink-0 lg:min-w-[360px]">
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-black text-neutral-400 uppercase tracking-wider">
              {isChemist ? "Brand Mode" : "Brands"}
            </span>
            <div className="flex items-center gap-1 bg-neutral-950 p-1 rounded-xl border border-neutral-800">
              <button
                type="button"
                aria-pressed={processMode === "PREFERRED_MANUFACTURER"}
                onClick={() => setProcessMode("PREFERRED_MANUFACTURER")}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-black transition-colors cursor-pointer whitespace-nowrap ${
                  processMode === "PREFERRED_MANUFACTURER"
                    ? "bg-amber-400 text-neutral-950"
                    : "text-neutral-300 hover:text-white hover:bg-neutral-800"
                }`}
              >
                {isChemist ? "Single Brand" : "1 Brand"}
              </button>
              <button
                type="button"
                aria-pressed={processMode === "CROSS_BRAND_COMPARISON"}
                onClick={() => setProcessMode("CROSS_BRAND_COMPARISON")}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-black transition-colors cursor-pointer whitespace-nowrap ${
                  processMode === "CROSS_BRAND_COMPARISON"
                    ? "bg-sky-500 text-neutral-950"
                    : "text-neutral-300 hover:text-white hover:bg-neutral-800"
                }`}
              >
                {isChemist ? `Compare All (${manufacturers.length || 8})` : "All"}
              </button>
            </div>
          </div>

          <label className="flex flex-col gap-1.5 flex-1 min-w-[180px]">
            <span className="text-[11px] font-black text-neutral-400 uppercase tracking-wider">
              {isChemist ? "Salon Brand" : "Brand"}
            </span>
            <select
              aria-label="Salon Brand"
              disabled={processMode === "CROSS_BRAND_COMPARISON"}
              value={selectedManufacturerId}
              onChange={(e) => setSelectedManufacturerId(e.target.value)}
              className="rounded-xl border border-neutral-700 bg-neutral-950 px-3.5 py-2 text-xs font-bold text-white focus:border-amber-400 focus:outline-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {processMode === "CROSS_BRAND_COMPARISON" ? (
                <option value={selectedManufacturerId}>
                  Auto-Rank All {manufacturers.length || 8} Brands
                </option>
              ) : (
                manufacturers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))
              )}
            </select>
          </label>
        </div>
      </div>

      {/* 5. Live Hair Strand & Lighting Preview */}
      <StrandColourView
        isLivePreview={activeTab === "WHEEL" && liveWheelPreview !== null}
        shade={
          activeTab === "WHEEL" && liveWheelPreview
            ? {
                level: liveWheelPreview.level,
                primaryTone: liveWheelPreview.primaryTone,
                secondaryTone: liveWheelPreview.secondaryTone,
                intensity: liveWheelPreview.intensity,
                blendShades: liveWheelPreview.blendShades,
              }
            : { level, primaryTone, secondaryTone, intensity: toneIntensity, blendShades }
        }
        lightingMode={lightingMode}
        onLightingModeChange={setLightingMode}
        technique={selectedTechnique}
        onShadeChange={(depth, primary, secondary) => {
          setWheelBlend([]);
          setLiveWheelPreview(null);
          setLevel(depth);
          setPrimaryTone(primary);
          setSecondaryTone(secondary);
        }}
      />

      {/* Sticky Bottom Action Dock */}
      <StickyBottomBar
        summary={
          <>
            <span className="text-[10px] font-mono text-neutral-400 uppercase font-bold mr-1">
              Target:
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-neutral-900 border border-neutral-800 text-xs font-black text-amber-300 whitespace-nowrap">
              {isMultiBlend
                ? `${wheelBlend.length}-Colour Mix: ${wheelBlend.map((b) => `${b.percentage}% L${b.level} ${b.tone}`).join(" + ")}`
                : `${targetShade.code} ${targetShade.name}`}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-neutral-900 border border-neutral-800 text-xs font-black text-neutral-400 whitespace-nowrap hidden sm:inline">
              {manufacturers.find((m) => m.id === selectedManufacturerId)?.name.split(" ")[0] || "Brand unavailable"}
            </span>
          </>
        }
        backAction={{
          label: isChemist ? "Hair Check" : "Back",
          href: "/starting-hair",
        }}
        nextAction={{
          label: isChemist
            ? assessmentData ? "MAKE MIXING RECIPE" : "COMPLETE HAIR CHECK"
            : assessmentData ? "GET RECIPE" : "CHECK HAIR FIRST",
          onClick: handleProceedToFormulation,
        }}
      />
    </div>
  );
}
