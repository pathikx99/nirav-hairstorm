"use client";

import { useState, useEffect } from "react";
import { readAssessment } from "../../services/consultationStorage";
import { useRouter } from "next/navigation";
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

export default function StartingHairPage() {
  const router = useRouter();
  const [saveFailed, setSaveFailed] = useState(false);
  const {
    lightingMode,
    setLightingMode,
    clearClientSession,
  } = useApp();
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [safetyExpanded, setSafetyExpanded] = useState(false);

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

  const [midLengths, setMidLengths] = useState<HairRegionInput>({
    region: "MID_LENGTHS",
    observed_level: 1,
    observed_undertone: "NATURAL",
    existing_artificial_colour: false,
    is_bleached: false,
    grey_percentage: 0,
    porosity: "NORMAL",
    condition: "HEALTHY",
    is_on_scalp: false,
    colourist_confirmed: true,
  });

  const [ends, setEnds] = useState<HairRegionInput>({
    region: "ENDS",
    observed_level: 1,
    observed_undertone: "NATURAL",
    existing_artificial_colour: false,
    is_bleached: false,
    grey_percentage: 0,
    porosity: "NORMAL",
    condition: "HEALTHY",
    is_on_scalp: false,
    colourist_confirmed: true,
  });

  const [editingZone, setEditingZone] = useState<HairRegionInput["region"]>("ROOTS");
  const [zonesCustomized, setZonesCustomized] = useState(false);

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

  // Safely load saved assessment data from localStorage on client mount
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const saved = readAssessment(localStorage.getItem("nh_hair_assessment"));
        if (!saved) return;
        setHair(saved.roots);
        setMidLengths(saved.mid_lengths);
        setEnds(saved.ends);
        setHistory(saved.history);
        const fields = ["observed_level", "observed_undertone", "grey_percentage", "porosity",
          "condition", "existing_artificial_colour", "is_bleached"] as const;
        setZonesCustomized([saved.mid_lengths, saved.ends].some(zone =>
          fields.some(field => zone[field] !== saved.roots[field])));
      } catch {
        // ignore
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
    const resolvedMid: HairRegionInput = zonesCustomized
      ? { ...midLengths, region: "MID_LENGTHS", is_on_scalp: false }
      : { ...hair, region: "MID_LENGTHS", is_on_scalp: false };
    const resolvedEnds: HairRegionInput = zonesCustomized
      ? { ...ends, region: "ENDS", is_on_scalp: false }
      : { ...hair, region: "ENDS", is_on_scalp: false };
    const assessment: HairAssessmentInput = {
      market: "IN",
      roots: { ...hair, region: "ROOTS", is_on_scalp: true },
      mid_lengths: resolvedMid,
      ends: resolvedEnds,
      history,
      colourist_confirmation_status: true,
    };
    try {
      localStorage.setItem("nh_hair_assessment", JSON.stringify(assessment));
    } catch {
      setSaveFailed(true);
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

  const handleApplyPhotoPredictions = (
    rootsPred: Partial<HairRegionInput>,
    midPred?: Partial<HairRegionInput>,
    endsPred?: Partial<HairRegionInput>,
  ) => {
    setHair((prev) => ({ ...prev, ...rootsPred, region: "ROOTS", is_on_scalp: true }));
    if (midPred) {
      setMidLengths((prev) => ({ ...prev, ...midPred, region: "MID_LENGTHS", is_on_scalp: false }));
    }
    if (endsPred) {
      setEnds((prev) => ({ ...prev, ...endsPred, region: "ENDS", is_on_scalp: false }));
    }
    setEditingZone("ROOTS");
    setZonesCustomized(Boolean(midPred || endsPred));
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
    setEditingZone("ROOTS");
    setHair(baseHair);
    setMidLengths({ ...baseHair, region: "MID_LENGTHS", is_on_scalp: false });
    setEnds({ ...baseHair, region: "ENDS", is_on_scalp: false });
    setZonesCustomized(false);
    setHistory({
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
  };

  const currentRegion = editingZone === "ROOTS" ? hair : editingZone === "MID_LENGTHS" ? midLengths : ends;
  const setCurrentRegion = editingZone === "ROOTS" ? setHair : editingZone === "MID_LENGTHS" ? setMidLengths : setEnds;

  function selectZone(zone: HairRegionInput["region"]) {
    if (!zonesCustomized && zone !== "ROOTS") {
      setMidLengths({ ...hair, region: "MID_LENGTHS", is_on_scalp: false });
      setEnds({ ...hair, region: "ENDS", is_on_scalp: false });
      setZonesCustomized(true);
    }
    setEditingZone(zone);
  }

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
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-6 pb-28 sm:pb-24">
      {saveFailed && (
        <p role="alert" className="rounded-xl border border-rose-500 p-3 text-rose-200">
          Could not save this consultation. Check browser storage and retry before continuing.
        </p>
      )}
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-neutral-800 pb-5">
        <div>
          <span className="text-xs font-black text-amber-400 uppercase tracking-widest">
            Step 1 of 3 • Hair Assessment
          </span>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight flex items-center gap-2">
            <span>👤</span> Step 1: Check Client&apos;s Hair
          </h1>
          <p className="text-xs text-neutral-400 mt-0.5">
            Pick their current shade, grey %, and whether hair was bleached or dyed before.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {zonesCustomized && (
            <button
              type="button"
              onClick={() => {
                setEditingZone("ROOTS");
                setZonesCustomized(false);
                setMidLengths({ ...hair, region: "MID_LENGTHS", is_on_scalp: false });
                setEnds({ ...hair, region: "ENDS", is_on_scalp: false });
              }}
              title={`Multi-Zone active: Roots L${hair.observed_level}, Mids L${midLengths.observed_level}, Ends L${ends.observed_level}`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] font-bold text-amber-300 hover:bg-amber-500/20 transition-all"
            >
              <span>R:{hair.observed_level} • M:{midLengths.observed_level} • E:{ends.observed_level}</span>
              <span className="text-neutral-400">↺ Sync</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleClearSession}
            className="inline-flex items-center gap-1.5 rounded-2xl border border-neutral-700 bg-neutral-900 hover:bg-neutral-800 px-3 py-2.5 text-xs font-bold text-neutral-300 hover:text-white transition-all"
          >
            <span>🧹</span> Clear Session
          </button>
          <button
            type="button"
            onClick={() => setPhotoModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-2xl bg-amber-500 hover:bg-amber-400 px-4 py-2.5 text-xs font-black text-neutral-950 shadow-lg shadow-amber-500/20 transition-all active:scale-95"
          >
            <span>📸</span> AUTO-SCAN WITH CAMERA
          </button>
        </div>
      </div>



        {/* Safety Warning Banner if Allergy Checked */}
        {history.has_allergy_history && (
          <div className="rounded-2xl border-2 border-rose-500 bg-rose-500/15 p-4 text-xs text-rose-200 flex items-center gap-3">
            <span className="text-2xl">🛑</span>
            <div>
              <strong className="block font-black text-sm text-rose-100">
                Allergy Safety Warning:
              </strong>
              Client has a history of chemical allergy. Do not apply chemical hair color.
            </div>
          </div>
        )}



        <section aria-label="Hair regions" className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {([["ROOTS", zonesCustomized ? "Roots" : "All hair"], ["MID_LENGTHS", "Mid-lengths"], ["ENDS", "Ends"]] as const).map(([zone, label]) => (
              <button key={zone} type="button" aria-pressed={editingZone === zone}
                onClick={() => selectZone(zone)}
                className="rounded-xl bg-neutral-800 px-4 py-2 text-sm font-bold aria-pressed:bg-amber-400 aria-pressed:text-black">
                {label}
              </button>
            ))}
          </div>
          <p className="text-xs text-neutral-400">
            {zonesCustomized ? "Edit each region separately. Sync copies the roots to all regions." :
              "Choose mid-lengths or ends to record a different colour or condition."}
          </p>
        </section>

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

        {/* Zone Level, Grey & Condition Picker */}
        <div className="space-y-6">
          <div className="rounded-3xl border border-neutral-800 bg-neutral-900/70 p-6 shadow-xl space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-800 pb-3">
              <div>
                <h2 className="text-base sm:text-lg font-black text-white">
                  Current Hair State
                </h2>
                <p className="text-[11px] text-neutral-400">
                  Set the client&apos;s starting hair level, grey %, dye history, and condition.
                </p>
              </div>
            </div>

            {/* Bleached / Pre-lightened Check */}
            <div className="rounded-2xl border border-neutral-800 bg-neutral-950/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-white block">
                    Is this hair bleached or pre-lightened?
                  </span>
                  {currentRegion.is_bleached && (
                    <span className="text-[10px] font-black bg-amber-500 text-neutral-950 px-2 py-0.5 rounded-full uppercase tracking-wider">
                      ⚡ Undertone Active
                    </span>
                  )}
                </div>
                <span className="text-xs text-neutral-400 block mt-0.5">
                  Helps adjust toner so hair doesn&apos;t turn brassy or muddy.
                </span>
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
                  className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all ${
                    currentRegion.is_bleached
                      ? "bg-amber-500 text-neutral-950 shadow-md ring-2 ring-amber-400"
                      : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                  }`}
                >
                  ⚡ YES (Bleached)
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
                  className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all ${
                    !currentRegion.is_bleached
                      ? "bg-neutral-700 text-white shadow-md ring-1 ring-neutral-400"
                      : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                  }`}
                >
                  🌿 NO (Natural / Unbleached)
                </button>
              </div>
            </div>

            {/* Realistic Hair Swatches (Levels 1 to 10) */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-neutral-300 block">
                  1. Current Hair Colour (1 Black → 10 Platinum):
                </label>
                {currentRegion.is_bleached && (
                  <span className="text-[10px] font-mono font-bold text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/30">
                    ⚡ Bleached base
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

            {/* Artificial Dye Check */}
            <div className="rounded-2xl border border-neutral-800 bg-neutral-950/70 p-4 flex items-center justify-between gap-4">
              <div>
                <span className="text-sm font-bold text-white block">
                  Has this hair been coloured before?
                </span>
                <span className="text-xs text-neutral-400 block mt-0.5">
                  Is there existing artificial hair colour on the hair?
                </span>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCurrentRegion({
                      ...currentRegion,
                      existing_artificial_colour: true,
                    });
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all ${
                    currentRegion.existing_artificial_colour
                      ? "bg-amber-500 text-neutral-950 shadow-md ring-2 ring-amber-400"
                      : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                  }`}
                >
                  YES (Coloured)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCurrentRegion({
                      ...currentRegion,
                      existing_artificial_colour: false,
                    });
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all ${
                    !currentRegion.existing_artificial_colour
                      ? "bg-neutral-700 text-white shadow-md ring-1 ring-neutral-400"
                      : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                  }`}
                >
                  NO (Virgin Hair)
                </button>
              </div>
            </div>

            {/* Chlorine / Green Cast Check */}
            <div className="rounded-2xl border border-neutral-800 bg-neutral-950/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span className="text-sm font-bold text-white block">
                  Visible Chlorine / Green Cast?
                </span>
                <span className="text-xs text-neutral-400 block mt-0.5">
                  Pool chlorine or copper buildup causing greenish tint on {editingZone === "ROOTS" ? "roots" : editingZone === "MID_LENGTHS" ? "mid-lengths" : "ends"}?
                </span>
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
                  className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                    currentRegion.observed_undertone === "GREEN"
                      ? "bg-emerald-500 text-neutral-950 shadow-md ring-2 ring-emerald-300"
                      : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                  }`}
                >
                  🏊 YES (Green Cast)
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
              <fieldset className="rounded-2xl border border-neutral-800 bg-neutral-950/70 p-4 space-y-2.5">
                <legend className="text-xs font-bold text-white flex items-center gap-2">
                  <span>🧽 Cuticle Porosity (Intake Speed)</span>
                </legend>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      { value: "LOW", label: "Low", desc: "Glass / Resistant" },
                      { value: "NORMAL", label: "Normal", desc: "Balanced" },
                      { value: "HIGH", label: "High", desc: "Porous / Bleached" },
                      { value: "EXTREME", label: "Extreme", desc: "Rapid grab risk" },
                    ] as const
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
                            : "border-neutral-800 bg-neutral-900 text-neutral-300 hover:bg-neutral-800"
                        }`}
                      >
                        <span className="block text-xs font-black">{opt.label}</span>
                        <span className="block text-[10px] text-neutral-400">{opt.desc}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <fieldset className="rounded-2xl border border-neutral-800 bg-neutral-950/70 p-4 space-y-2.5">
                <legend className="text-xs font-bold text-white flex items-center gap-2">
                  <span>🧬 Fiber Condition &amp; Elasticity</span>
                </legend>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      { value: "VIRGIN", label: "Virgin", desc: "Untreated" },
                      { value: "HEALTHY", label: "Healthy", desc: "Normal bounce" },
                      { value: "MODERATELY_DAMAGED", label: "Moderate", desc: "Dry / Heat stressed" },
                      { value: "SEVERELY_DAMAGED", label: "Severe", desc: "Blocks bleach lift" },
                    ] as const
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
                            : "border-neutral-800 bg-neutral-900 text-neutral-300 hover:bg-neutral-800"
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
        </div>

        {/* Collapsible Customer Safety & Chemical History Accordion */}
        <div className="rounded-3xl border border-neutral-800 bg-neutral-900/60 overflow-hidden shadow-lg transition-all">
          <button
            type="button"
            onClick={() => setSafetyExpanded(!safetyExpanded)}
            className="w-full p-4 sm:p-5 flex items-center justify-between gap-4 text-left hover:bg-neutral-900/90 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400 text-xl border border-rose-500/30">
                🛡️
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm sm:text-base font-black text-white">
                    Safety Check (Allergies, Henna &amp; Relaxer)
                  </h3>
                  {history.has_metallic_salts_or_henna && (
                    <span className="text-[10px] font-black bg-rose-500 text-white px-2 py-0.5 rounded-full">
                      ⚠️ Henna Active
                    </span>
                  )}
                  {history.has_allergy_history && (
                    <span className="text-[10px] font-black bg-rose-500 text-white px-2 py-0.5 rounded-full">
                      🛑 Allergy Active
                    </span>
                  )}
                </div>
                <p className="text-xs text-neutral-400 mt-0.5">
                  Henna: {history.has_metallic_salts_or_henna ? "⚠️ Yes" : "✓ None"} •
                  Allergy: {history.has_allergy_history ? "🛑 Yes" : "✓ None"} •
                  Scalp: {normalizedScalp === "normal" ? "✓ Healthy" : `⚠️ ${history.scalp_condition}`} •
                  Caliber: {history.hair_texture || "MEDIUM"}
                  {history.has_hard_water ? " • 💧 Hard Water" : ""}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-bold text-amber-400 hidden sm:inline">
                {safetyExpanded ? "Collapse Checkpoints ▲" : "Review All Checkpoints ▼"}
              </span>
              <span className="text-sm text-neutral-400">
                {safetyExpanded ? "▲" : "▼"}
              </span>
            </div>
          </button>

          {safetyExpanded && (
            <div className="p-4 sm:p-6 border-t border-neutral-800 bg-neutral-950/60">
              <VisualSafetyChecklist history={history} onChange={setHistory} />
            </div>
          )}
        </div>

        {/* Primary Action Button to Proceed (Inline) */}
        <div className="pt-2 border-t border-neutral-800 flex justify-end">
          <button
            type="button"
            onClick={handleSaveAndProceed}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-3 rounded-2xl bg-amber-500 hover:bg-amber-400 px-8 py-3.5 text-sm font-black text-neutral-950 shadow-xl shadow-amber-500/25 transition-all hover:scale-[1.02] active:scale-95"
          >
            <span>NEXT: CHOOSE TARGET LOOK</span>
            <span className="text-lg">➔</span>
          </button>
        </div>

        {/* Sticky Bottom Action Dock: Always visible on screen, zero scrolling required! */}
        <StickyBottomBar
          summary={
            <>
              <span className="text-[10px] font-mono text-neutral-400 uppercase font-bold mr-1 shrink-0">
                Hair State:
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-neutral-900 border border-neutral-800 text-xs font-black text-amber-300 whitespace-nowrap">
                Level {hair.observed_level} ({hair.grey_percentage}% grey)
              </span>
              {history.has_allergy_history ? (
                <span className="px-2.5 py-1 rounded-lg bg-rose-500/20 border border-rose-500/50 text-xs font-black text-rose-300 whitespace-nowrap">
                  🛑 Allergy Active
                </span>
              ) : history.has_sodium_hydroxide_relaxer ? (
                <span className="px-2.5 py-1 rounded-lg bg-rose-500/20 border border-rose-500/50 text-xs font-black text-rose-300 whitespace-nowrap">
                  🛑 Relaxer Flagged
                </span>
              ) : history.has_metallic_salts_or_henna ? (
                <span className="px-2.5 py-1 rounded-lg bg-rose-500/20 border border-rose-500/50 text-xs font-black text-rose-300 whitespace-nowrap">
                  ⚠️ Henna Flagged
                </span>
              ) : (
                <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-xs font-black text-emerald-300 whitespace-nowrap hidden sm:inline">
                  ✓ Safety OK
                </span>
              )}
            </>
          }
          nextAction={{
            label: "CHOOSE TARGET LOOK",
            onClick: handleSaveAndProceed,
            icon: "➔",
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
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/20 text-rose-400 text-2xl border border-rose-500/40">
                  🛑
                </span>
                <div>
                  <h3 className="text-base sm:text-lg font-black text-white">
                    Safety Warning: Hard Contraindication
                  </h3>
                  <p className="text-xs text-rose-300 font-medium">
                    Critical chemical contraindication detected in client history
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200 space-y-2">
                {history.has_allergy_history && (
                  <p>• <strong>Documented Allergy History:</strong> Oxidative hair dyes (PPD/PTD) carry severe risk of contact dermatitis or anaphylaxis without verified 48h patch testing.</p>
                )}
                {history.has_sodium_hydroxide_relaxer && (
                  <p>• <strong>Sodium Hydroxide / Lye Relaxer:</strong> Bleaching or oxidative high-lift over lye relaxers can cause severe structural dissolution and chemical breakage.</p>
                )}
                {hasScalpBlock && (
                  <p>• <strong>Compromised Scalp Barrier ({history.scalp_condition}):</strong> Chemical application directly onto abraded, irritated, or inflamed scalp is strictly prohibited.</p>
                )}
                <p className="text-neutral-400 text-[11px] pt-1">
                  You may proceed to preview colors and non-oxidative alternatives, but chemical mixing will remain strictly blocked.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setContraindicationWarningOpen(false)}
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-neutral-700 bg-neutral-900 text-xs font-bold text-neutral-300 hover:text-white hover:bg-neutral-800 transition-all cursor-pointer"
                >
                  Return to Assessment
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setContraindicationWarningOpen(false);
                    executeProceed();
                  }}
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-black text-white shadow-lg shadow-rose-600/30 transition-all cursor-pointer"
                >
                  Proceed with Safety Notice ➔
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
}
