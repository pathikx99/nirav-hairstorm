"use client";

import { useState, useEffect, useRef } from "react";
import { readAssessment } from "../../services/consultationStorage";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Camera,
  Check,
  Dna,
  Droplets,
  Leaf,
  OctagonAlert,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  UserRound,
  Waves,
  Zap,
} from "lucide-react";
import {
  ClientHistoryInput,
  HairAssessmentInput,
  HairRegionInput,
} from "../../types/assessment";
import { ToneFamily, UniversalLevel } from "../../types/uhcr";
import { useApp } from "../../context/AppContext";
import { StrandColourView } from "../../components/visual/StrandColourView";
import { getUndertoneColor } from "../../services/hairColorimetryService";
import { RealisticHairSwatch } from "../../components/visual/RealisticHairSwatch";
import { VisualGreySelector } from "../../components/visual/VisualGreySelector";
import { VisualSafetyChecklist } from "../../components/visual/VisualSafetyChecklist";
import { VisualCameraScanModal } from "../../components/visual/VisualCameraScanModal";
import { StickyBottomBar } from "../../components/StickyBottomBar";
import { HeadingTooltip } from "../../components/HeadingTooltip";

export default function StartingHairPage() {
  const router = useRouter();
  const [saveFailed, setSaveFailed] = useState(false);
  const {
    mode,
    lightingMode,
    setLightingMode,
    clearClientSession,
  } = useApp();
  const isChemist = mode === "CHEMIST";
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [safetyExpanded, setSafetyExpanded] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);

  const [hair, setHair] = useState<HairRegionInput>({
    region: "ROOTS",
    observed_level: 1,
    observed_undertone: "NATURAL",
    existing_artificial_colour: false,
    is_bleached: false,
    grey_percentage: 0,
    porosity: "NORMAL",
    condition: "HEALTHY",
    is_on_scalp: true,
    colourist_confirmed: true,
  });

  const [history, setHistory] = useState<ClientHistoryInput>({
    has_allergy_history: false,
    allergy_details: null,
    patch_test_completed_48h: true,
    scalp_condition: "normal",
    previous_chemical_services: [],
    has_metallic_salts_or_henna: false,
    has_sodium_hydroxide_relaxer: false,
    hair_texture: "MEDIUM",
    has_hard_water: false,
  });

  const hairRef = useRef(hair);
  const historyRef = useRef(history);

  const persistAssessment = (nextHair: HairRegionInput, nextHistory: ClientHistoryInput): boolean => {
    const assessment: HairAssessmentInput = {
      market: "IN",
      roots: { ...nextHair, region: "ROOTS", is_on_scalp: true },
      mid_lengths: { ...nextHair, region: "MID_LENGTHS", is_on_scalp: false },
      ends: { ...nextHair, region: "ENDS", is_on_scalp: false },
      history: nextHistory,
      colourist_confirmation_status: true,
    };
    try {
      localStorage.setItem("nh_hair_assessment", JSON.stringify(assessment));
      setSaveFailed(false);
      return true;
    } catch {
      setSaveFailed(true);
      return false;
    }
  };

  const updateHair = (
    next: HairRegionInput | ((prev: HairRegionInput) => HairRegionInput)
  ) => {
    const resolved = typeof next === "function" ? next(hairRef.current) : next;
    hairRef.current = resolved;
    setHair(resolved);
    persistAssessment(resolved, historyRef.current);
  };

  const updateHistory = (nextHistory: ClientHistoryInput) => {
    historyRef.current = nextHistory;
    setHistory(nextHistory);
    persistAssessment(hairRef.current, nextHistory);
  };

  // Safely load saved assessment data from localStorage on client mount
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const saved = readAssessment(localStorage.getItem("nh_hair_assessment"));
        if (saved) {
          hairRef.current = saved.roots;
          historyRef.current = saved.history;
          setHair(saved.roots);
          setHistory(saved.history);
        }
      } catch {
        // ignore
      } finally {
        if (!cancelled) setIsHydrated(true);
      }
    });
    return () => { cancelled = true; };
  }, []);

  const [contraindicationWarningOpen, setContraindicationWarningOpen] = useState(false);

  const allowedScalpConditions = new Set([
    "normal",
    "healthy",
    "intact",
    "sensitive",
    "oily",
    "dry",
  ]);
  const normalizedScalp = (history.scalp_condition || "").trim().toLowerCase();
  const hasScalpBlock = !allowedScalpConditions.has(normalizedScalp);

  const hasHardContraindication =
    history.has_allergy_history ||
    history.has_sodium_hydroxide_relaxer ||
    hasScalpBlock;

  const executeProceed = () => {
    if (!persistAssessment(hairRef.current, historyRef.current)) {
      return;
    }
    router.push("/target-colour");
  };

  const handleSaveAndProceed = () => {
    if (hasHardContraindication) {
      setContraindicationWarningOpen(true);
      return;
    }
    executeProceed();
  };

  const handleApplyPhotoPredictions = (pred: Partial<HairRegionInput>) => {
    updateHair((prev) => ({ ...prev, ...pred, region: "ROOTS", is_on_scalp: true }));
  };

  const handleClearSession = () => {
    clearClientSession();
    const baseHair: HairRegionInput = {
      region: "ROOTS",
      observed_level: 1,
      observed_undertone: "NATURAL",
      existing_artificial_colour: false,
      is_bleached: false,
      grey_percentage: 0,
      porosity: "NORMAL",
      condition: "HEALTHY",
      is_on_scalp: true,
      colourist_confirmed: true,
    };
    const baseHistory: ClientHistoryInput = {
      has_allergy_history: false,
      allergy_details: null,
      patch_test_completed_48h: true,
      scalp_condition: "normal",
      previous_chemical_services: [],
      has_metallic_salts_or_henna: false,
      has_sodium_hydroxide_relaxer: false,
      hair_texture: "MEDIUM",
      has_hard_water: false,
    };
    hairRef.current = baseHair;
    historyRef.current = baseHistory;
    setSaveFailed(false);
    setHair(baseHair);
    setHistory(baseHistory);
  };

  const currentRegion = hair;
  const setCurrentRegion = updateHair;

  const handleHairLevelChange = (level: UniversalLevel) => {
    setCurrentRegion({
      ...currentRegion,
      observed_level: level,
      observed_undertone: currentRegion.is_bleached
        ? getUndertoneColor(level).toneFamily
        : currentRegion.observed_undertone,
    });
  };



  const levels: UniversalLevel[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 space-y-5 pb-8">
      {saveFailed && (
        <p role="alert" className="rounded-xl border border-rose-500 p-3 text-rose-200">
          Could not save this consultation. Check browser storage and retry before continuing.
        </p>
      )}
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-neutral-800 pb-5">
        <div>
          <span className="text-xs font-black text-amber-400 uppercase tracking-widest">
            {isChemist ? "Step 1 of 3 • Hair Assessment" : "Step 1 of 3"}
          </span>
          <HeadingTooltip
            as="h1"
            description={
              isChemist
                ? "Pick their current shade, grey %, and whether hair was bleached or dyed before."
                : "Pick hair colour today, white hair, and past dye."
            }
            className="text-2xl sm:text-3xl font-black text-white tracking-tight"
          >
            <UserRound className="mr-1.5 inline-block h-6 w-6 align-text-bottom text-amber-400 shrink-0" aria-hidden="true" />
            {isChemist ? "Check Client's Hair" : "Check Hair Today"}
          </HeadingTooltip>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleClearSession}
            className="inline-flex items-center gap-1.5 rounded-2xl border border-neutral-700 bg-neutral-900 hover:bg-neutral-800 px-3 py-2.5 text-xs font-bold text-neutral-300 hover:text-white transition-all cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {isChemist ? "Clear Session" : "Reset"}
          </button>
          <button
            type="button"
            onClick={() => setPhotoModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-2xl bg-amber-500 hover:bg-amber-400 px-4 py-2.5 text-xs font-black text-neutral-950 shadow-lg shadow-amber-500/20 transition-all active:scale-95 cursor-pointer"
          >
            <Camera className="h-4 w-4 shrink-0" aria-hidden="true" /> {isChemist ? "AUTO-SCAN WITH CAMERA" : "SCAN WITH CAMERA"}
          </button>
        </div>
      </div>



        {/* Safety Warning Banner if Allergy Checked */}
        {history.has_allergy_history && (
          <div className="rounded-2xl border-2 border-rose-500 bg-rose-500/15 p-4 text-xs text-rose-200 flex items-center gap-3">
            <OctagonAlert className="h-6 w-6 text-rose-400 shrink-0" aria-hidden="true" />
            <div>
              <strong className="block font-black text-sm text-rose-100">
                Allergy Safety Warning:
              </strong>
              Client has a history of chemical allergy. Do not apply chemical hair color.
            </div>
          </div>
        )}



        {isHydrated ? (
          <StrandColourView
            shade={{
              level: (currentRegion.observed_level || 1) as UniversalLevel,
              primaryTone: (currentRegion.observed_undertone as ToneFamily) || "NATURAL",
              greyPercentage: currentRegion.grey_percentage || 0,
              isBleached: currentRegion.is_bleached,
            }}
            lightingMode={lightingMode}
            onLightingModeChange={setLightingMode}
            onLevelChange={handleHairLevelChange}
          />
        ) : (
          <div
            aria-busy="true"
            aria-label="Loading saved hair shade"
            className="h-[340px] w-full rounded-3xl border border-neutral-800 bg-neutral-900/60 animate-pulse"
          />
        )}

        {/* Zone Level, Grey & Condition Picker */}
        <div className="space-y-6">
          <div className="rounded-3xl border border-neutral-800 bg-neutral-900/70 p-6 shadow-xl space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-800 pb-3">
              <div>
                <HeadingTooltip
                  as="h2"
                  description={
                    isChemist
                      ? "Set the client's starting hair level, grey %, dye history, and condition."
                      : "Pick colour, bleach, and white hair."
                  }
                  className="text-base sm:text-lg font-black text-white"
                >
                  {isChemist ? "Current Hair State" : "Hair Today"}
                </HeadingTooltip>
              </div>
            </div>

            {/* Bleached / Pre-lightened Check */}
            <div className="rounded-2xl border border-neutral-800 bg-neutral-950/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-white block">
                    {isChemist ? "Is this hair bleached or pre-lightened?" : "Bleached before?"}
                  </span>
                  {currentRegion.is_bleached && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-black bg-amber-500 text-neutral-950 px-2 py-0.5 rounded-full uppercase tracking-wider">
                      {isChemist ? (
                        <>
                          <Zap className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>Undertone Active</span>
                        </>
                      ) : (
                        "Bleached"
                      )}
                    </span>
                  )}
                </div>
                {isChemist && (
                  <span className="text-xs text-neutral-400 block mt-0.5">
                    Helps adjust toner so hair doesn&apos;t turn brassy or muddy.
                  </span>
                )}
              </div>
              <div className="flex gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const lvl = currentRegion.observed_level || 5;
                    setCurrentRegion({
                      ...currentRegion,
                      is_bleached: true,
                      existing_artificial_colour: true,
                      observed_undertone: getUndertoneColor(lvl).toneFamily,
                      porosity: "HIGH",
                      condition: currentRegion.condition === "HEALTHY" ? "MODERATELY_DAMAGED" : currentRegion.condition,
                    });
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition-all ${
                    currentRegion.is_bleached
                      ? "bg-amber-500 text-neutral-950 shadow-md ring-2 ring-amber-400"
                      : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                  }`}
                >
                  {isChemist ? (
                    <>
                      <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>YES (Bleached)</span>
                    </>
                  ) : (
                    "YES"
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCurrentRegion({
                      ...currentRegion,
                      is_bleached: false,
                      observed_undertone: currentRegion.is_bleached ? "NATURAL" : currentRegion.observed_undertone,
                    });
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition-all ${
                    !currentRegion.is_bleached
                      ? "bg-neutral-700 text-white shadow-md ring-1 ring-neutral-400"
                      : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                  }`}
                >
                  {isChemist ? (
                    <>
                      <Leaf className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>NO (Natural / Unbleached)</span>
                    </>
                  ) : (
                    "NO"
                  )}
                </button>
              </div>
            </div>

            {/* Realistic Hair Swatches (Levels 1 to 10) */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-neutral-300 block">
                  {isChemist ? "1. Current Hair Colour (1 Black → 10 Platinum):" : "Colour today (1 Dark → 10 Light):"}
                </label>
                {currentRegion.is_bleached && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/30">
                    <Zap className="h-3 w-3 shrink-0" aria-hidden="true" /> Bleached base
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {levels.map((lvl) => (
                  <RealisticHairSwatch
                    key={lvl}
                    level={lvl}
                    isBleached={currentRegion.is_bleached}
                    selected={currentRegion.observed_level === lvl}
                    onClick={handleHairLevelChange}
                  />
                ))}
              </div>
            </div>

            {/* Grey Percentage Visual Selector */}
            <VisualGreySelector
              hair={{
                level: currentRegion.observed_level,
                primaryTone: currentRegion.observed_undertone ?? "NATURAL",
                isBleached: currentRegion.is_bleached,
              }}
              value={currentRegion.grey_percentage || 0}
              onChange={(pct) =>
                setCurrentRegion({ ...currentRegion, grey_percentage: pct })
              }
            />
          </div>
        </div>

        {/* Collapsible Customer Safety & Chemical History Accordion */}
        <div className="rounded-3xl border border-neutral-800 bg-neutral-900/60 overflow-hidden shadow-lg transition-all">
          <button
            type="button"
            onClick={() => setSafetyExpanded(!safetyExpanded)}
            className="w-full p-4 sm:p-5 flex items-center justify-between gap-4 text-left hover:bg-neutral-900/90 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400 border border-rose-500/30 shrink-0">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm sm:text-base font-black text-white">
                    {isChemist ? "Safety & Hair Condition Checkpoints" : "Safety & History"}
                  </h3>
                  {history.has_metallic_salts_or_henna && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-black bg-rose-500 text-white px-2 py-0.5 rounded-full">
                      <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" /> {isChemist ? "Henna Active" : "Henna"}
                    </span>
                  )}
                  {history.has_allergy_history && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-black bg-rose-500 text-white px-2 py-0.5 rounded-full">
                      <OctagonAlert className="h-3 w-3 shrink-0" aria-hidden="true" /> {isChemist ? "Allergy Active" : "Allergy"}
                    </span>
                  )}
                  {currentRegion.observed_undertone === "GREEN" && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-black bg-emerald-500 text-neutral-950 px-2 py-0.5 rounded-full">
                      <Waves className="h-3 w-3 shrink-0" aria-hidden="true" /> {isChemist ? "Green Cast" : "Green tint"}
                    </span>
                  )}
                  {currentRegion.condition === "SEVERELY_DAMAGED" && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-black bg-rose-500 text-white px-2 py-0.5 rounded-full">
                      <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" /> {isChemist ? "Severe Damage" : "Very weak"}
                    </span>
                  )}
                </div>
                <p className="text-xs text-neutral-400 mt-0.5">
                  {isChemist
                    ? `${currentRegion.existing_artificial_colour ? "Coloured Before" : "Virgin Hair"} • Porosity: ${currentRegion.porosity} • Condition: ${currentRegion.condition.replace(/_/g, " ")} • Henna: ${history.has_metallic_salts_or_henna ? "Yes" : "None"} • Allergy: ${history.has_allergy_history ? "Yes" : "None"} • Scalp: ${normalizedScalp === "normal" ? "Healthy" : history.scalp_condition} • Caliber: ${history.hair_texture || "MEDIUM"}${history.has_hard_water ? " • Hard Water" : ""}`
                    : `${currentRegion.existing_artificial_colour ? "Old colour" : "No old colour"} · ${currentRegion.condition === "HEALTHY" || currentRegion.condition === "VIRGIN" ? "Good" : currentRegion.condition === "MODERATELY_DAMAGED" ? "Weak" : "Very weak"} · ${history.has_metallic_salts_or_henna ? "Henna" : "No henna"} · ${history.has_allergy_history ? "Allergy" : "No allergy"} · ${normalizedScalp === "normal" ? "Scalp OK" : history.scalp_condition}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-bold text-amber-400 hidden sm:inline">
                {safetyExpanded ? (isChemist ? "Collapse Checkpoints ▲" : "Hide ▲") : (isChemist ? "Review All Checkpoints ▼" : "Open ▼")}
              </span>
              <span className="text-sm text-neutral-400">
                {safetyExpanded ? "▲" : "▼"}
              </span>
            </div>
          </button>

          {safetyExpanded && (
            <div className="p-4 sm:p-6 border-t border-neutral-800 bg-neutral-950/60 space-y-6">
              {/* Hair History, Chlorine, Porosity & Condition (moved into Review Checkpoints) */}
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-neutral-800 pb-2.5">
                  <div>
                    <HeadingTooltip
                      as="h4"
                      description={
                        isChemist
                          ? "Review dye history, chlorine cast, porosity, and elasticity before proceeding."
                          : "Past dye, pool tint, dryness, and strength."
                      }
                      className="text-sm sm:text-base font-black text-white"
                    >
                      {isChemist ? "Hair History & Condition" : "Past Colour & Health"}
                    </HeadingTooltip>
                  </div>
                </div>

                {/* Artificial Dye Check */}
                <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <span className="text-sm font-bold text-white block">
                      {isChemist ? "Has this hair been coloured before?" : "Coloured before?"}
                    </span>
                    {isChemist && (
                      <span className="text-xs text-neutral-400 block mt-0.5">
                        Is there existing artificial hair colour on the hair?
                      </span>
                    )}
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentRegion({
                          ...currentRegion,
                          existing_artificial_colour: true,
                        });
                      }}
                      className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                        currentRegion.existing_artificial_colour
                          ? "bg-amber-500 text-neutral-950 shadow-md ring-2 ring-amber-400"
                          : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                      }`}
                    >
                      {isChemist ? "YES (Coloured)" : "YES"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentRegion({
                          ...currentRegion,
                          existing_artificial_colour: false,
                        });
                      }}
                      className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                        !currentRegion.existing_artificial_colour
                          ? "bg-neutral-700 text-white shadow-md ring-1 ring-neutral-400"
                          : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                      }`}
                    >
                      {isChemist ? "NO (Virgin Hair)" : "NO"}
                    </button>
                  </div>
                </div>

                {/* Chlorine / Green Cast Check */}
                <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="text-sm font-bold text-white block">
                      {isChemist ? "Visible Chlorine / Green Cast?" : "Green tint (pool)?"}
                    </span>
                    {isChemist && (
                      <span className="text-xs text-neutral-400 block mt-0.5">
                        Pool chlorine or copper buildup causing greenish tint on the hair?
                      </span>
                    )}
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      aria-pressed={currentRegion.observed_undertone === "GREEN"}
                      onClick={() =>
                        setCurrentRegion({
                          ...currentRegion,
                          observed_undertone: "GREEN",
                        })
                      }
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                        currentRegion.observed_undertone === "GREEN"
                          ? "bg-emerald-500 text-neutral-950 shadow-md ring-2 ring-emerald-300"
                          : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                      }`}
                    >
                      {isChemist ? (
                        <>
                          <Waves className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>YES (Green Cast)</span>
                        </>
                      ) : (
                        "YES"
                      )}
                    </button>
                    <button
                      type="button"
                      aria-pressed={currentRegion.observed_undertone !== "GREEN"}
                      onClick={() =>
                        setCurrentRegion({
                          ...currentRegion,
                          observed_undertone:
                            currentRegion.observed_undertone === "GREEN"
                              ? getUndertoneColor(currentRegion.observed_level).toneFamily
                              : currentRegion.observed_undertone,
                        })
                      }
                      className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                        currentRegion.observed_undertone !== "GREEN"
                          ? "bg-neutral-700 text-white shadow-md ring-1 ring-neutral-400"
                          : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                      }`}
                    >
                      ✓ NO
                    </button>
                  </div>
                </div>

                {/* Porosity & Fiber Condition (Per Zone) */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <fieldset className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-4 space-y-2.5">
                    <legend className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Droplets className="h-3.5 w-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                      <span>{isChemist ? "Cuticle Porosity (Intake Speed)" : "How dry is the hair?"}</span>
                    </legend>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(isChemist
                        ? ([
                            { value: "LOW", label: "Low", desc: "Glass / Resistant" },
                            { value: "NORMAL", label: "Normal", desc: "Balanced" },
                            { value: "HIGH", label: "High", desc: "Porous / Bleached" },
                            { value: "EXTREME", label: "Extreme", desc: "Rapid grab risk" },
                          ] as const)
                        : ([
                            { value: "LOW", label: "Smooth", desc: "Hard to colour" },
                            { value: "NORMAL", label: "Normal", desc: "Even" },
                            { value: "HIGH", label: "Dry", desc: "Drinks colour" },
                            { value: "EXTREME", label: "Very dry", desc: "Be careful" },
                          ] as const)
                      ).map((opt) => {
                        const selected = currentRegion.porosity === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setCurrentRegion({ ...currentRegion, porosity: opt.value })}
                            className={`rounded-xl px-2.5 py-2 text-left border transition-all cursor-pointer ${
                              selected
                                ? "border-amber-400 bg-amber-500/20 text-amber-200 ring-1 ring-amber-400"
                                : "border-neutral-800 bg-neutral-950 text-neutral-300 hover:bg-neutral-800"
                            }`}
                          >
                            <span className="block text-xs font-black">{opt.label}</span>
                            <span className="block text-[10px] text-neutral-400">{opt.desc}</span>
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>

                  <fieldset className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-4 space-y-2.5">
                    <legend className="text-xs font-bold text-white flex items-center gap-1.5">
                      {isChemist ? (
                        <Dna className="h-3.5 w-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                      ) : (
                        <Activity className="h-3.5 w-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                      )}
                      <span>{isChemist ? "Fiber Condition & Elasticity" : "Hair strength"}</span>
                    </legend>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(isChemist
                        ? ([
                            { value: "VIRGIN", label: "Virgin", desc: "Untreated" },
                            { value: "HEALTHY", label: "Healthy", desc: "Normal bounce" },
                            { value: "MODERATELY_DAMAGED", label: "Moderate", desc: "Dry / Heat stressed" },
                            { value: "SEVERELY_DAMAGED", label: "Severe", desc: "Blocks bleach lift" },
                          ] as const)
                        : ([
                            { value: "VIRGIN", label: "Natural", desc: "Untouched" },
                            { value: "HEALTHY", label: "Strong", desc: "Good" },
                            { value: "MODERATELY_DAMAGED", label: "Weak", desc: "Dry / heat" },
                            { value: "SEVERELY_DAMAGED", label: "Very weak", desc: "No bleach" },
                          ] as const)
                      ).map((opt) => {
                        const selected = currentRegion.condition === opt.value;
                        const isDanger = opt.value === "SEVERELY_DAMAGED";
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setCurrentRegion({ ...currentRegion, condition: opt.value })}
                            className={`rounded-xl px-2.5 py-2 text-left border transition-all cursor-pointer ${
                              selected
                                ? isDanger
                                  ? "border-rose-400 bg-rose-500/25 text-rose-200 ring-1 ring-rose-400"
                                  : "border-emerald-400 bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400"
                                : "border-neutral-800 bg-neutral-950 text-neutral-300 hover:bg-neutral-800"
                            }`}
                          >
                            <span className="block text-xs font-black">{opt.label}</span>
                            <span className="block text-[10px] text-neutral-400">{opt.desc}</span>
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                </div>
              </div>

              <VisualSafetyChecklist history={history} onChange={updateHistory} />
            </div>
          )}
        </div>

        {/* Sticky Bottom Action Dock: Always visible on screen, zero scrolling required! */}
        <StickyBottomBar
          summary={
            <>
              <span className="text-[10px] font-mono text-neutral-400 uppercase font-bold mr-1 shrink-0">
                {isChemist ? "Hair State:" : "Today:"}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-neutral-900 border border-neutral-800 text-xs font-black text-amber-300 whitespace-nowrap">
                {isChemist ? `Level ${hair.observed_level} (${hair.grey_percentage}% grey)` : `${hair.observed_level} · ${hair.grey_percentage}% white`}
              </span>
              {history.has_allergy_history ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/20 border border-rose-500/50 text-xs font-black text-rose-300 whitespace-nowrap">
                  <OctagonAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {isChemist ? "Allergy Active" : "Allergy"}
                </span>
              ) : history.has_sodium_hydroxide_relaxer ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/20 border border-rose-500/50 text-xs font-black text-rose-300 whitespace-nowrap">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {isChemist ? "Relaxer Flagged" : "Straightened"}
                </span>
              ) : history.has_metallic_salts_or_henna ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/20 border border-rose-500/50 text-xs font-black text-rose-300 whitespace-nowrap">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {isChemist ? "Henna Flagged" : "Henna"}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-xs font-black text-emerald-300 whitespace-nowrap hidden sm:inline-flex">
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {isChemist ? "Safety OK" : "OK"}
                </span>
              )}
            </>
          }
          nextAction={{
            label: isChemist ? "CHOOSE TARGET LOOK" : "PICK COLOUR",
            onClick: handleSaveAndProceed,
            disabled: !isHydrated,
          }}
        />

        {/* Visual Camera Scan Modal */}
        <VisualCameraScanModal
          isOpen={photoModalOpen}
          onClose={() => setPhotoModalOpen(false)}
          onApply={handleApplyPhotoPredictions}
        />

        {/* Hard Contraindication Pre-Flight Warning Modal */}
        {contraindicationWarningOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in duration-200">
            <div className="max-w-lg w-full rounded-3xl border border-rose-500/50 bg-neutral-950 p-6 sm:p-8 shadow-2xl space-y-5 text-left">
              <div className="flex items-center gap-3">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/20 text-rose-400 border border-rose-500/40 shrink-0">
                  <OctagonAlert className="h-6 w-6" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-base sm:text-lg font-black text-white">
                    {isChemist ? "Safety Warning: Hard Contraindication" : "STOP: Not Safe to Colour"}
                  </h3>
                  <p className="text-xs text-rose-300 font-medium">
                    {isChemist ? "Critical chemical contraindication detected in client history" : "Safety issue found in hair history"}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200 space-y-2">
                {history.has_allergy_history && (
                  <p>• {isChemist
                    ? <><strong>Documented Allergy History:</strong> Oxidative hair dyes (PPD/PTD) carry severe risk of contact dermatitis or anaphylaxis without verified 48h patch testing.</>
                    : <><strong>Hair dye allergy:</strong> Do not use regular hair colour.</>}</p>
                )}
                {history.has_sodium_hydroxide_relaxer && (
                  <p>• {isChemist
                    ? <><strong>Sodium Hydroxide / Lye Relaxer:</strong> Bleaching or oxidative high-lift over lye relaxers can cause severe structural dissolution and chemical breakage.</>
                    : <><strong>Chemical straightener:</strong> Bleach can break the hair.</>}</p>
                )}
                {hasScalpBlock && (
                  <p>• {isChemist
                    ? <><strong>Compromised Scalp Barrier ({history.scalp_condition}):</strong> Chemical application directly onto abraded, irritated, or inflamed scalp is strictly prohibited.</>
                    : <><strong>Sore scalp ({history.scalp_condition}):</strong> Do not put colour on the skin.</>}</p>
                )}
                <p className="text-neutral-400 text-[11px] pt-1">
                  {isChemist
                    ? "You may proceed to preview colors and non-oxidative alternatives, but chemical mixing will remain strictly blocked."
                    : "You can still look at colours, but mixing stays blocked."}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setContraindicationWarningOpen(false)}
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-neutral-700 bg-neutral-900 text-xs font-bold text-neutral-300 hover:text-white hover:bg-neutral-800 transition-all cursor-pointer"
                >
                  {isChemist ? "Return to Assessment" : "Go Back"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setContraindicationWarningOpen(false);
                    executeProceed();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 w-full sm:w-auto px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-black text-white shadow-lg shadow-rose-600/30 transition-all cursor-pointer"
                >
                  <span>{isChemist ? "Proceed with Safety Notice" : "Look at Colours Only"}</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
}
