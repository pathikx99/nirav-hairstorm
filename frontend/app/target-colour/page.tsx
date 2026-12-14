"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ApplicationTechnique, ProcessMode, TargetColourInput } from "../../types/formulation";
import { Manufacturer } from "../../types/manufacturer";
import { ToneFamily, ToneIntensity, UniversalLevel } from "../../types/uhcr";
import { HairAssessmentInput } from "../../types/assessment";
import { useApp } from "../../context/AppContext";
import { LevelSelector } from "../../features/colour-selection/LevelSelector";
import { ToneSelector } from "../../features/colour-selection/ToneSelector";
import { ModeSelector } from "../../features/colour-selection/ModeSelector";
import { HairPhotoSwatch } from "../../components/visual/HairPhotoSwatch";
import { lightPhotoShade } from "../../services/hairPhotoPreview";
import { VisualLookbook } from "../../components/visual/VisualLookbook";
import { HairColourWheel } from "../../components/visual/HairColourWheel";
import { ColourAchievementSteps } from "../../components/visual/ColourAchievementSteps";
import { StrandColourView } from "../../components/visual/StrandColourView";
import {
  getSalonShadeCode,
  getHairPreviewShade,
} from "../../services/hairColorimetryService";
import { getManufacturers } from "../../services/formulationService";
import { StickyBottomBar } from "../../components/StickyBottomBar";

type SelectionTab = "WHEEL" | "LOOKBOOK" | "SLIDERS" | "STEPS";

export default function TargetColourPage() {
  const router = useRouter();
  const {
    mode: appMode,
    lightingMode,
    setLightingMode,
    activeTechnique,
    setActiveTechnique,
  } = useApp();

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

  // Load client-stored assessment and target preferences safely after hydration
  useEffect(() => {
    try {
      const savedAssessment = localStorage.getItem("nh_hair_assessment");
      if (savedAssessment) {
        setAssessmentData(JSON.parse(savedAssessment) as HairAssessmentInput);
      }
      const savedTarget = localStorage.getItem("nh_target_colour");
      if (savedTarget) {
        const parsed: TargetColourInput = JSON.parse(savedTarget);
        if (parsed.universal_level) setLevel(parsed.universal_level);
        if (parsed.primary_tone) setPrimaryTone(parsed.primary_tone);
        if (parsed.secondary_tone !== undefined) setSecondaryTone(parsed.secondary_tone);
        if (parsed.tone_intensity) setToneIntensity(parsed.tone_intensity);
      }
      const savedMode = localStorage.getItem("nh_process_mode");
      if (savedMode) setProcessMode(savedMode as ProcessMode);
      const savedTech = localStorage.getItem("nh_active_technique") as ApplicationTechnique | null;
      if (savedTech) setSelectedTechnique(savedTech);
      const savedMfg = localStorage.getItem("nh_manufacturer_id");
      if (savedMfg && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(savedMfg)) {
        setSelectedManufacturerId(savedMfg);
      }
    } catch {
      // ignore
    }
  }, []);

  const startingLevel = (assessmentData?.roots?.observed_level || 1) as UniversalLevel;

  useEffect(() => {
    async function loadMfgs() {
      try {
        const list = await getManufacturers();
        if (list.length > 0) {
          setManufacturers(list);
          setSelectedManufacturerId((prev) => {
            if (prev && list.some((m) => m.id === prev)) return prev;
            return list[0].id;
          });
        }
      } catch {
        const mock: Manufacturer[] = [
          {
            id: "40d83d91-01cd-5c47-b781-d098354bb65b",
            name: "Wella Professionals",
            slug: "wella-india",
            supported_markets: ["IN"],
            status: "ACTIVE",
          },
          {
            id: "44066682-ed96-551f-8668-2809b68c762b",
            name: "L'Oréal Professionnel",
            slug: "loreal-india",
            supported_markets: ["IN"],
            status: "ACTIVE",
          },
          {
            id: "d0f86d26-b161-5f03-ac91-eaad9093b6cc",
            name: "Schwarzkopf Professional",
            slug: "schwarzkopf-india",
            supported_markets: ["IN"],
            status: "ACTIVE",
          },
          {
            id: "5b866158-87a5-5eb9-9470-ec25b7aae1b7",
            name: "Alfaparf Milano Professional",
            slug: "alfaparf-milano-india",
            supported_markets: ["IN"],
            status: "ACTIVE",
          },
          {
            id: "25596dd3-e075-5b4c-9319-b33e17ec3150",
            name: "Proads Professional",
            slug: "proads-professional-india",
            supported_markets: ["IN"],
            status: "ACTIVE",
          },
          {
            id: "5781bbb7-52f4-54c4-a687-d553e1be9239",
            name: "Keune Haircosmetics",
            slug: "keune-india",
            supported_markets: ["IN"],
            status: "ACTIVE",
          },
          {
            id: "bb905296-e72d-5a77-93f8-61bae46e5066",
            name: "Goldwell Professional",
            slug: "goldwell-india",
            supported_markets: ["IN"],
            status: "ACTIVE",
          },
          {
            id: "75a02097-c356-52f9-88a4-731b5e552779",
            name: "Matrix Professional",
            slug: "matrix-india",
            supported_markets: ["IN"],
            status: "ACTIVE",
          },
        ];
        setManufacturers(mock);
        setSelectedManufacturerId((prev) => (prev && mock.some((m) => m.id === prev) ? prev : mock[0].id));
      }
    }
    loadMfgs();
  }, []);

  const handleProceedToFormulation = () => {
    const target: TargetColourInput = {
      universal_level: level,
      primary_tone: primaryTone,
      secondary_tone: secondaryTone,
      tone_intensity: toneIntensity,
    };

    try {
      setActiveTechnique(selectedTechnique);
      localStorage.setItem("nh_target_colour", JSON.stringify(target));
      localStorage.setItem("nh_process_mode", processMode);
      localStorage.setItem("nh_manufacturer_id", selectedManufacturerId);
      localStorage.setItem("nh_active_technique", selectedTechnique);
      localStorage.setItem("nh_lighting_mode", lightingMode);
      localStorage.removeItem("nh_custom_roots");
      localStorage.removeItem("nh_custom_mid");
      localStorage.removeItem("nh_custom_ends");
    } catch {
      // ignore
    }

    router.push("/formulation");
  };

  const handleLevelChange = (newLvl: UniversalLevel) => {
    setLevel(newLvl);
  };

  const handleToneChange = (newTone: ToneFamily) => {
    setPrimaryTone(newTone);
  };

  const handleSelectFromLookbook = (
    lvl: UniversalLevel,
    primary: ToneFamily,
    secondary: ToneFamily | null
  ) => {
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
    setLevel(lvl);
    setPrimaryTone(primary);
    setSecondaryTone(secondary);
    setToneIntensity(intensity);
  };

  const targetColourObj: TargetColourInput = {
    universal_level: level,
    primary_tone: primaryTone,
    secondary_tone: secondaryTone,
    tone_intensity: toneIntensity,
  };

  const targetShade = getSalonShadeCode(level, primaryTone, secondaryTone);
  const targetPreviewShade = getHairPreviewShade({
    level, primaryTone, secondaryTone, intensity: toneIntensity,
  });

  const TOP_TRENDING_LOOKS = [
    {
      id: "quick-choco",
      level: 5 as UniversalLevel,
      primaryTone: "NATURAL" as ToneFamily,
      secondaryTone: "GOLD" as ToneFamily,
      name: "Chocolate 5/7",
      color: "#4a2818",
    },
    {
      id: "quick-honey",
      level: 8 as UniversalLevel,
      primaryTone: "GOLD" as ToneFamily,
      secondaryTone: "NATURAL" as ToneFamily,
      name: "Honey Blonde 8/3",
      color: "#d4a46a",
    },
    {
      id: "quick-copper",
      level: 7 as UniversalLevel,
      primaryTone: "COPPER" as ToneFamily,
      secondaryTone: "GOLD" as ToneFamily,
      name: "Fiery Copper 7/43",
      color: "#aa4320",
    },
    {
      id: "quick-ash",
      level: 7 as UniversalLevel,
      primaryTone: "ASH" as ToneFamily,
      secondaryTone: "PEARL" as ToneFamily,
      name: "Smoky Ash 7/1",
      color: "#5e5e63",
    },
    {
      id: "quick-wine",
      level: 5 as UniversalLevel,
      primaryTone: "RED" as ToneFamily,
      secondaryTone: "VIOLET" as ToneFamily,
      name: "Deep Burgundy 5/46",
      color: "#691733",
    },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 space-y-5 pb-28 sm:pb-24">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-neutral-800 pb-3">
        <div>
          <span className="text-xs font-black text-rose-400 uppercase tracking-widest">
            Step 2 of 3 • Choose Target Look
          </span>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight flex items-center gap-2">
            <span>🎨</span> Step 2: Pick Desired Colour
          </h1>
          <p className="text-xs text-neutral-400 mt-0.5">
            Tap any look from the wheel or 40+ swatches — we calculate the exact formula next.
          </p>
        </div>
      </div>

      {/* Streamlined Live Control Hub: Compact Before & After, Target Look and Quick Looks */}
      <div className="rounded-3xl border border-neutral-800 bg-neutral-900/70 p-4 shadow-xl space-y-3" suppressHydrationWarning>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3" suppressHydrationWarning>
          {/* Left: Live Before & After Transformation Badge */}
          <div className="flex items-center gap-3" suppressHydrationWarning>
            <div className="flex items-center gap-2" suppressHydrationWarning>
              <div className="h-10 w-10 rounded-xl bg-neutral-800 border border-neutral-700 flex flex-col items-center justify-center font-black text-white text-xs shadow-inner" suppressHydrationWarning>
                <span suppressHydrationWarning>{startingLevel}</span>
                <span className="text-[8px] text-neutral-400 font-normal">START</span>
              </div>
              <div suppressHydrationWarning>
                <span className="text-[9px] font-bold text-neutral-400 uppercase tracking-wider block">
                  Starting
                </span>
                <span className="text-xs font-black text-white" suppressHydrationWarning>
                  L{startingLevel} {assessmentData?.roots?.existing_artificial_colour ? "Coloured" : "Virgin"}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-neutral-950 border border-neutral-800 text-[11px] font-black text-amber-400" suppressHydrationWarning>
              <span suppressHydrationWarning>{level - startingLevel > 0 ? `+${level - startingLevel} Lift` : level - startingLevel < 0 ? `${level - startingLevel} Dark` : `Same Level`}</span>
              <span className="text-neutral-500">➔</span>
            </div>

            <div className="flex items-center gap-2">
              <div
                className="relative h-10 w-10 rounded-xl flex flex-col items-center justify-center font-black text-xs text-white shadow-lg border border-white/25 overflow-hidden shrink-0"
              >
                <HairPhotoSwatch
                  shade={lightPhotoShade(targetPreviewShade, lightingMode)}
                  glossy={selectedTechnique === "GLOSS_TONING"}
                  className="absolute inset-0 h-full w-full object-cover"
                />
                <span className="relative z-10 leading-none drop-shadow-[0_1px_2px_black]">{level}</span>
                <span className="relative z-10 text-[7px] tracking-wider uppercase font-black drop-shadow-[0_1px_2px_black]">{targetShade.code}</span>
              </div>
              <div>
                <span className="text-[9px] font-bold text-amber-400 uppercase tracking-wider block">
                  Target Look
                </span>
                <span className="text-xs font-black text-white block truncate max-w-[150px] sm:max-w-[200px]">
                  {targetShade.name}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* 1-Tap Top 5 Salon Picks Strip */}
        <div className="pt-2 border-t border-neutral-800/80 flex items-center justify-between gap-2 overflow-x-auto scrollbar-none">
          <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider shrink-0 flex items-center gap-1">
            <span>🔥</span> Top Picks:
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {TOP_TRENDING_LOOKS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setLevel(item.level);
                  setPrimaryTone(item.primaryTone);
                  setSecondaryTone(item.secondaryTone);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-black bg-neutral-950 hover:bg-neutral-800 text-neutral-300 border border-neutral-800 hover:border-neutral-700 transition-all active:scale-95 cursor-pointer"
              >
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{
                    backgroundColor: lightPhotoShade(getHairPreviewShade({
                      level: item.level,
                      primaryTone: item.primaryTone,
                      secondaryTone: item.secondaryTone,
                      intensity: toneIntensity,
                    }), lightingMode).base,
                  }}
                />
                <span>{item.name}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* View Selector Tabs */}
      <div
        role="tablist"
        aria-label="Colour Selection Views"
        className="flex items-center gap-2 border-b border-neutral-800 pb-2 overflow-x-auto"
      >
        {[
          { id: "WHEEL" as const, icon: "🎡", label: "Colour Wheel" },
          { id: "LOOKBOOK" as const, icon: "🎨", label: "40+ Shade Lookbook" },
          { id: "SLIDERS" as const, icon: "🎚️", label: "Custom Level & Tone" },
          { id: "STEPS" as const, icon: "📋", label: "How We Get There" },
        ].map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveTab(tab.id)}
              className={`shrink-0 flex items-center gap-2 px-4 py-2 rounded-t-xl text-xs font-black transition-colors cursor-pointer border-b-2 ${
                isSelected
                  ? "bg-amber-500/15 text-amber-300 border-amber-400"
                  : "bg-neutral-900/70 border-transparent text-neutral-300 hover:bg-neutral-800 hover:text-white"
              }`}
            >
              <span>{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <StrandColourView
        shade={{ level, primaryTone, secondaryTone, intensity: toneIntensity }}
        lightingMode={lightingMode}
        onLightingModeChange={setLightingMode}
        technique={selectedTechnique}
        onShadeChange={(depth, primary, secondary) => {
          setLevel(depth);
          setPrimaryTone(primary);
          setSecondaryTone(secondary);
        }}
      />

      {/* Step 2 Service Technique & Brand Picker Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-2xl border border-neutral-800 bg-neutral-900/70 p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-black text-white flex items-center gap-1.5">
              <span>🪄</span> Application Technique
            </span>
            <span className="text-[11px] text-neutral-400">
              Changes how colour is mixed &amp; applied
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Application Technique">
            {[
              { id: "ALL_OVER" as ApplicationTechnique, icon: "✨", label: "Full Head" },
              { id: "ROOT_TOUCH_UP" as ApplicationTechnique, icon: "🌱", label: "Roots Touch-Up" },
              { id: "SHADOW_ROOT" as ApplicationTechnique, icon: "🌑", label: "Root Shadow" },
              { id: "COLOR_MELT" as ApplicationTechnique, icon: "🌊", label: "Colour Melt" },
              { id: "GLOSS_TONING" as ApplicationTechnique, icon: "💎", label: "Gloss / Toner" },
              { id: "BALAYAGE" as ApplicationTechnique, icon: "☀️", label: "Balayage" },
            ].map((t) => {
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
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer border ${
                    active
                      ? "bg-amber-400 text-neutral-950 border-amber-300 shadow-sm"
                      : "bg-neutral-950 text-neutral-300 border-neutral-800 hover:border-neutral-600 hover:text-white"
                  }`}
                >
                  <span>{t.icon}</span>
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl border border-neutral-800 bg-neutral-900/70 p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-black text-white flex items-center gap-1.5">
              <span>🏷️</span> Salon Brand ({manufacturers.length})
            </span>
            <span className="text-[11px] text-neutral-400">
              All alternatives shown on Step 3
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {manufacturers.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setSelectedManufacturerId(m.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  selectedManufacturerId === m.id
                    ? "bg-amber-500 text-neutral-950 shadow-md ring-1 ring-amber-400"
                    : "bg-neutral-950 border border-neutral-800 text-neutral-300 hover:text-white hover:border-neutral-600"
                }`}
              >
                {m.name.split(" ")[0]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Interactive Shade Picker Workspace */}
      <div className="space-y-4">
          {activeTab === "WHEEL" && (
            <div className="space-y-4">
              <HairColourWheel
                selectedLevel={level}
                selectedPrimaryTone={primaryTone}
                selectedSecondaryTone={secondaryTone}
                intensity={toneIntensity}
                onSelect={handleSelectFromWheel}
              />
            </div>
          )}

          {activeTab === "LOOKBOOK" && (
            <div className="space-y-4">
              <VisualLookbook
                selectedLevel={level}
                selectedPrimaryTone={primaryTone}
                onSelectLook={handleSelectFromLookbook}
                startingLevel={startingLevel}
              />
            </div>
          )}

          {activeTab === "SLIDERS" && (
            <div className="space-y-6">
              <LevelSelector selectedLevel={level} onChange={handleLevelChange} />
              <ToneSelector
                primaryTone={primaryTone}
                secondaryTone={secondaryTone}
                toneIntensity={toneIntensity}
                onPrimaryToneChange={handleToneChange}
                onSecondaryToneChange={setSecondaryTone}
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

          {activeTab === "STEPS" && (
            <div className="space-y-4">
              <ColourAchievementSteps
                assessment={assessmentData}
                targetColour={targetColourObj}
                onProceedToFormulation={handleProceedToFormulation}
              />
            </div>
          )}
      </div>

      {/* Inline Bottom Action Controls */}
      <div className="flex flex-col sm:flex-row justify-between items-center gap-4 pt-4 border-t border-neutral-800">
        <button
          type="button"
          onClick={() => router.push("/starting-hair")}
          className="w-full sm:w-auto rounded-2xl border border-neutral-800 px-6 py-3 text-xs font-bold text-neutral-300 hover:bg-neutral-900 transition-colors cursor-pointer"
        >
          ← Back to Hair Check
        </button>

        <button
          type="button"
          onClick={handleProceedToFormulation}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-3 rounded-2xl bg-amber-500 hover:bg-amber-400 px-8 py-3.5 text-sm font-black text-neutral-950 shadow-xl shadow-amber-500/25 transition-all hover:scale-[1.02] active:scale-95 cursor-pointer"
        >
          <span>MAKE MIXING RECIPE</span>
          <span className="text-lg">➔</span>
        </button>
      </div>

      {/* Sticky Bottom Action Dock: Always visible on screen, zero scrolling required! */}
      <StickyBottomBar
        summary={
          <>
            <span className="text-[10px] font-mono text-neutral-400 uppercase font-bold mr-1">
              Target Look:
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-neutral-900 border border-neutral-800 text-xs font-black text-amber-300 whitespace-nowrap">
              {targetShade.code} {targetShade.name}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-neutral-900 border border-neutral-800 text-xs font-black text-neutral-300 whitespace-nowrap">
              Level {level} {primaryTone}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-neutral-900 border border-neutral-800 text-xs font-black text-neutral-400 whitespace-nowrap hidden sm:inline">
              {manufacturers.find((m) => m.id === selectedManufacturerId)?.name.split(" ")[0] || "Wella"}
            </span>
          </>
        }
        backAction={{
          label: "Hair Check",
          href: "/starting-hair",
          icon: "←",
        }}
        nextAction={{
          label: "MAKE MIXING RECIPE",
          onClick: handleProceedToFormulation,
          icon: "➔",
        }}
      />
    </div>
  );
}
