"use client";

import { readAssessment, readBlend, readTarget, readTechnique, readProcessMode } from "../../services/consultationStorage";
import { toBlendShadeSpecs, type WheelBlendSelection } from "../../services/wheelBlendService";
import { useEffect, useState } from "react";
import Link from "next/link";
import { HairAssessmentInput } from "../../types/assessment";
import {
  ApplicationTechnique,
  FormulationEvaluateRequest,
  FormulationResultResponse,
  TargetColourInput,
} from "../../types/formulation";
import { CandidateShadeMatch } from "../../types/manufacturer";
import { useApp } from "../../context/AppContext";
import { StageTimeline } from "../../components/StageTimeline";
import { SafetyBadge } from "../../components/SafetyBadge";
import { SafetyAuditList } from "../../features/formulation-results/SafetyAuditList";
import { CrossBrandCompareTable } from "../../features/shade-comparison/CrossBrandCompareTable";
import { VisualHazardModal } from "../../components/visual/VisualHazardModal";
import { ColourAchievementSteps } from "../../components/visual/ColourAchievementSteps";
import { StrandColourView } from "../../components/visual/StrandColourView";
import { StickyBottomBar } from "../../components/StickyBottomBar";
import type { BowlTimer } from "../../components/visual/VisualKitchenTimer";
import { EasyStylistRecipeView } from "../../features/formulation-results/EasyStylistRecipeView";
import { evaluateFormulation, getManufacturers } from "../../services/formulationService";
import { compareShades } from "../../services/shadeMappingService";
import { getHairPreviewShade } from "../../services/hairColorimetryService";
import { lightPhotoShade } from "../../services/hairPhotoPreview";
import { ToneFamily, UNIVERSAL_LEVEL_DETAILS, UniversalLevel } from "../../types/uhcr";

function reviewNotices(result: FormulationResultResponse) {
  return result.safety_checks
    .filter(check => check.status === "WARNING" || check.status === "NEEDS_ASSESSMENT")
    .map(check => check.check_code === "SAFETY_ALLERGY_48H_PATCH_TEST"
      ? "48-hour patch test pending. Do not apply colour until the test has been completed and reviewed."
      : `${check.title} — ${check.detail}`);
}

export default function FormulationPage() {
  const { mode: appMode, setMode, activeTechnique, lightingMode, setLightingMode } = useApp();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<FormulationResultResponse | null>(null);
  const [crossBrandCandidates, setCrossBrandCandidates] = useState<CandidateShadeMatch[]>([]);
  const [formulationTab, setFormulationTab] = useState<"RECIPE" | "WORKSTATION" | "PROOF" | "SUBSTITUTES" | "STEPS" | "SAFETY">("RECIPE");
  const [activeEasyStageIdx, setActiveEasyStageIdx] = useState(0);
  const [timers, setTimers] = useState<Record<number, BowlTimer>>({});
  const [copied, setCopied] = useState(false);

  const humanTechnique = (tech?: string) => {
    const map: Record<string, string> = {
      ALL_OVER: "Full Head",
      ROOT_TOUCH_UP: "Roots Touch-Up",
      DUAL_APPLICATION: "Dual Zone",
      SHADOW_ROOT: "Root Shadow",
      COLOR_MELT: "Colour Melt",
      GLOSS_TONING: "Gloss / Toning",
      BALAYAGE: "Balayage",
    };
    return map[tech || "ALL_OVER"] || (tech || "Full Head").replace(/_/g, " ");
  };

  // Client assessment state to check specific hazard reasons
  const [assessmentData, setAssessmentData] = useState<HairAssessmentInput | null>(null);
  const [targetData, setTargetData] = useState<TargetColourInput>({
    universal_level: 7,
    primary_tone: "COPPER",
    secondary_tone: "GOLD",
    tone_intensity: "STANDARD",
  });
  const [targetBlend, setTargetBlend] = useState<WheelBlendSelection[]>([]);

  const formatRecipeText = () => {
    if (!result || !result.stages || result.stages.length === 0) return "";
    const mfg = result.manufacturer_name || "Salon Professional";
    const techName = result.technique || activeTechnique || "ALL_OVER";

    const notices = reviewNotices(result);
    let stagesText = "";
    result.stages.forEach((stg) => {
      const prodText = stg.products
        .map((p) => `• Colour: ${p.shade_code} (${p.weight_grams}g) - ${p.product_name}`)
        .join("\n");
      const dev = stg.developer;
      const devText = dev
        ? `• Developer: ${dev.developer_name || `${dev.volume_in_vol} Vol`} (${dev.weight_grams}g)`
        : "• No developer (Treatment)";
      stagesText += `
🥣 BOWL / STAGE ${stg.stage_number}: ${stg.stage_description}
${prodText}
${devText}
• Ratio: ${stg.mixing_ratio_text || "See stage instructions"} | Time: ${stg.development_time_minutes} min
• Brush Target: ${stg.target_regions.join(" + ")}
${stg.application_instructions}
`;
    });

    return `💈 *NIRAV HAIRSTORM SALON RECIPE*
━━━━━━━━━━━━━━━━━━━━
${notices.length ? "⚠ Professional review required\n" + notices.join("\n") + "\n" : ""}🎯 *Target:* Level ${targetData.universal_level} ${targetData.primary_tone}${
      targetData.secondary_tone ? ` / ${targetData.secondary_tone}` : ""
    }
🪄 *Technique:* ${techName}
🏷️ *Brand:* ${mfg}
${result.exposed_underlying_pigment ? `🎨 *Exposed Pigment (NRP):* ${result.exposed_underlying_pigment}\n` : ""}${
      result.counter_toner_recommendation ? `🛡️ *Counter-Toner:* ${result.counter_toner_recommendation}\n` : ""
    }━━━━━━━━━━━━━━━━━━━━
${stagesText.trim()}
━━━━━━━━━━━━━━━━━━━━
Generated by Nirav Hairstorm Platform`;
  };

  const handleShareToWhatsApp = () => {
        const text = encodeURIComponent(formatRecipeText());
    window.open(`https://api.whatsapp.com/send?text=${text}`, "_blank", "noopener,noreferrer");
  };

  const handleCopyToClipboard = async () => {
        try {
      await navigator.clipboard.writeText(formatRecipeText());
      setCopied(true);
            setTimeout(() => setCopied(false), 3000);
    } catch {
      // fallback
    }
  };

  
  useEffect(() => {
    let cancelled = false;
    async function runFormulation() {
      if (cancelled) return;
      setLoading(true);
      setError(null);

      try {
        const savedAssessment = localStorage.getItem("nh_hair_assessment");
        const savedTarget = localStorage.getItem("nh_target_colour");
        const savedMode = readProcessMode(localStorage.getItem("nh_process_mode"));
        const savedMfgId = localStorage.getItem("nh_manufacturer_id") || undefined;

        const assessment = readAssessment(savedAssessment);
        const target = readTarget(savedTarget);
        if (!assessment) throw new Error("Please complete Hair Check again. The saved assessment is missing or invalid.");
        if (!target) throw new Error("Please choose a target colour again. The saved target is missing or invalid.");
        setAssessmentData(assessment);
        setTargetData(target);
        setTargetBlend(readBlend(localStorage.getItem("nh_target_blend")));

        const isUuid = (val?: string) =>
          Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val));

        let mfgId = isUuid(savedMfgId) ? savedMfgId : undefined;
        if (savedMode === "PREFERRED_MANUFACTURER") {
          try {
            const mfgs = await getManufacturers();
            if (mfgs.length > 0) {
              if (!mfgId || !mfgs.some((m) => m.id === mfgId)) {
                mfgId = mfgs[0].id;
              }
            }
          } catch {
            // Let the backend resolve its active default manufacturer when offline/unlisted
          }
        }

        const rawTechnique = localStorage.getItem("nh_active_technique");
        const savedTechnique = readTechnique(rawTechnique ?? "ALL_OVER");
        if (!savedTechnique) throw new Error("Please review the application technique in Choose Look.");

        const evaluatePayload: FormulationEvaluateRequest = {
          assessment,
          target_colour: target,
          mode: savedMode,
          manufacturer_id: mfgId,
          market: "IN",
          technique: savedTechnique,
        };

        const formResult = await evaluateFormulation(evaluatePayload);
        if (cancelled) return;
        setResult(formResult);
        if (formResult.status === "BLOCKED" || !formResult.stages.length) return;

        try {
          const compResult = await compareShades({
            market: "IN",
            target: {
              level: target.universal_level,
              primary_tone: target.primary_tone,
              secondary_tone: target.secondary_tone,
              tone_intensity: target.tone_intensity,
            },
            max_level_difference: 1,
            limit: 10,
          });
          setCrossBrandCandidates(compResult.results || []);
        } catch {
          // ignore compare failure
        }
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Failed to generate formulation.");
      } finally {
        setLoading(false);
      }
    }

    queueMicrotask(runFormulation);
    return () => { cancelled = true; };
  }, []);

  const handleSelectAlternativeCandidate = async (candidate: CandidateShadeMatch) => {
    if (!candidate.manufacturer_id || !assessmentData || !result?.stages.length || result.status === "BLOCKED") return;
    try {
      setLoading(true);
      const assessment = assessmentData;
      const evaluatePayload: FormulationEvaluateRequest = {
        assessment,
        target_colour: targetData,
        mode: "PREFERRED_MANUFACTURER",
        manufacturer_id: candidate.manufacturer_id,
        market: "IN",
        technique: (result?.technique as ApplicationTechnique) || activeTechnique || "ALL_OVER",
      };

      const formResult = await evaluateFormulation(evaluatePayload);
      localStorage.setItem("nh_manufacturer_id", candidate.manufacturer_id);
      setTimers({});
      setActiveEasyStageIdx(0);
      setFormulationTab("RECIPE");
      setResult(formResult);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to switch manufacturer formula.");
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-20 text-center space-y-4">
        <div className="inline-block h-12 w-12 animate-spin rounded-full border-4 border-amber-500 border-t-transparent" />
        <h2 className="text-xl sm:text-2xl font-black text-white">
          Generating Hair Color Recipe...
        </h2>
        <p className="text-xs text-neutral-400">
          Loading Recipe • Checking chemical safety & measurements...
        </p>
      </div>
    );
  }

  const unavailable = result && result.status !== "BLOCKED" && (
    !["REQUIRES_PROFESSIONAL_REVIEW", "ELIGIBLE_FOR_REVIEW", "APPROVED_BY_COLOURIST"].includes(result.status) ||
    !result.stages.length
  );
  if (error || !result || unavailable) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-12 space-y-6">
        <div className="rounded-3xl border border-rose-500/40 bg-rose-950/20 p-8 text-center space-y-4">
          <span className="text-4xl">⚠️</span>
          <h2 className="text-xl font-black text-white">Formulation Evaluation Failed</h2>
          <p className="text-sm text-rose-300 max-w-xl mx-auto">{error || result?.missing_information?.join(" ") || "No executable stages are available. Review Hair Check and the target."}</p>
          <div className="pt-2 flex justify-center gap-3">
            <Link
              href="/starting-hair"
              className="rounded-xl border border-neutral-700 bg-neutral-900 px-5 py-2.5 text-xs font-bold text-white"
            >
              ← Review Starting Hair
            </Link>
            <Link
              href="/target-colour"
              className="rounded-xl bg-amber-500 px-5 py-2.5 text-xs font-black text-neutral-950"
            >
              Review Target Look
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isBlocked = result.status === "BLOCKED";
  const notices = reviewNotices(result);
  const activeProductIds = Array.from(
    new Set(
      result.stages.flatMap((s) =>
        s.products.map((p) => p.product_id).filter((id): id is string => Boolean(id))
      )
    )
  );
  const formulaAdvisories = !isBlocked
    ? Array.from(
        new Set(
          (result.warnings || []).filter(
            (w) =>
              w &&
              !w.startsWith("Metamerism Advisory:") &&
              !notices.some((n) => n.includes(w))
          )
        )
      )
    : [];
  const reviewBanner = (notices.length > 0 || formulaAdvisories.length > 0) && !isBlocked && (
    <section role="alert" className="rounded-2xl border border-amber-500/60 bg-amber-950/40 p-4 text-amber-100 space-y-1.5">
      <h2 className="text-sm font-black">
        {notices.length > 0
          ? "Professional review required before application"
          : "Important formula advisories"}
      </h2>
      {notices.map((notice) => (
        <p key={notice} className="text-sm leading-relaxed">{notice}</p>
      ))}
      {formulaAdvisories.map((warn) => (
        <p key={warn} className="text-xs sm:text-sm leading-relaxed text-amber-200">
          • {warn}
        </p>
      ))}
    </section>
  );

  const renderStepOneSummary = () => {
    if (!assessmentData) return null;
    const { roots: hair, history } = assessmentData;
    const lvl = (hair.observed_level || 1) as UniversalLevel;
    const tone = (hair.observed_undertone as ToneFamily) || "NATURAL";
    const swatchHex = lightPhotoShade(
      getHairPreviewShade({
        level: lvl,
        primaryTone: tone,
        isBleached: hair.is_bleached,
      }),
      lightingMode
    ).base;
    const levelName = UNIVERSAL_LEVEL_DETAILS[lvl]?.name || `Level ${lvl}`;
    const isSevere = hair.condition === "SEVERELY_DAMAGED";
    const isGreen = hair.observed_undertone === "GREEN";

    return (
      <section
        aria-label="Step 1 starting hair summary"
        className="rounded-2xl border border-neutral-800 bg-neutral-900/75 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-black text-amber-400 uppercase tracking-wider">
              Step 1 · Starting Hair
            </span>
            {history.hair_texture && (
              <span className="rounded-md border border-neutral-700 bg-neutral-950 px-2 py-0.5 text-[10px] font-bold text-neutral-300">
                Caliber: {history.hair_texture.replace(/_/g, " ")}
              </span>
            )}
            {history.has_hard_water && (
              <span className="rounded-md border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                💧 Hard Water
              </span>
            )}
            {history.has_metallic_salts_or_henna && (
              <span className="rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-300">
                ⚠️ Henna
              </span>
            )}
          </div>
          <Link
            href="/starting-hair"
            className="text-[11px] font-bold text-amber-400 hover:text-amber-300 underline-offset-2 hover:underline"
          >
            Edit Step 1 ✎
          </Link>
        </div>

        <div className="flex items-start gap-3 rounded-xl border border-neutral-800 bg-neutral-950/75 p-3">
          <div
            className="h-11 w-11 rounded-xl border border-white/20 shrink-0 shadow-inner"
            style={{ backgroundColor: swatchHex, forcedColorAdjust: "none" }}
            title={`Starting Hair: L${lvl} ${levelName} (${swatchHex.toUpperCase()})`}
          />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-black text-white">
                L{lvl} {levelName}
              </span>
              <span className="text-[11px] text-neutral-400">
                · {tone[0] + tone.slice(1).toLowerCase()}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
              <span className="rounded-md border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-neutral-200">
                Grey: {hair.grey_percentage || 0}%
              </span>
              <span className="rounded-md border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-neutral-200">
                {hair.existing_artificial_colour ? "Coloured Before" : "Virgin Hair"}
              </span>
              {hair.is_bleached && (
                <span className="rounded-md border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                  ⚡ Bleached
                </span>
              )}
              {isGreen && (
                <span className="rounded-md border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
                  🏊 Green Cast
                </span>
              )}
              <span className="rounded-md border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-amber-200">
                Porosity: {hair.porosity[0] + hair.porosity.slice(1).toLowerCase()}
              </span>
              <span
                className={`rounded-md border px-1.5 py-0.5 ${
                  isSevere
                    ? "border-rose-500/50 bg-rose-500/20 text-rose-200"
                    : "border-neutral-700 bg-neutral-900 text-emerald-200"
                }`}
              >
                Condition: {hair.condition.replace(/_/g, " ")}
              </span>
            </div>
          </div>
        </div>
      </section>
    );
  };

  const renderViewSwitcher = () => (
    <div className="rounded-2xl border border-neutral-800 bg-neutral-900/80 px-4 py-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
      <div className="flex items-center gap-2.5">
        <span className="text-lg">{appMode === "STYLIST" ? "✂️" : "🔬"}</span>
        <div>
          <span className="text-xs font-black text-white">
            {appMode === "STYLIST"
              ? "Easy Stylist View — Step-by-step scale & cap guide"
              : "Pro Chemist View — Full technical chemistry & distances"}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1.5 bg-neutral-950 p-1 rounded-xl border border-neutral-800 w-full sm:w-auto shrink-0">
        <button
          type="button"
          aria-pressed={appMode === "STYLIST"}
          onClick={() => setMode("STYLIST")}
          className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
            appMode === "STYLIST"
              ? "bg-amber-400 text-neutral-950 shadow-sm"
              : "text-neutral-300 hover:text-white hover:bg-neutral-800"
          }`}
        >
          <span>✂️</span>
          <span>Easy Mode</span>
        </button>

        <button
          type="button"
          aria-pressed={appMode === "CHEMIST"}
          onClick={() => setMode("CHEMIST")}
          className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
            appMode === "CHEMIST"
              ? "bg-amber-400 text-neutral-950 shadow-sm"
              : "text-neutral-300 hover:text-white hover:bg-neutral-800"
          }`}
        >
          <span>🔬</span>
          <span>Chemist Pro</span>
        </button>
      </div>
    </div>
  );

  // Visual Stylist Mode (Zero-Text & High-Visual Kitchen Workstation)
  if (appMode === "STYLIST") {
    return (
      <div className="mx-auto w-full max-w-7xl min-w-0 overflow-x-hidden px-4 py-4 sm:px-6 lg:px-8 space-y-4 pb-24 sm:pb-20">
        {/* If Blocked: Full Screen Zero-Text Hazard Stoppage */}
        {isBlocked ? (
          <>
            {renderViewSwitcher()}
            <VisualHazardModal reasons={result.warnings} />
          </>
        ) : (
          <>
            {/* Compact Unified Header: Recipe Context + Mode Toggle + Actions */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-neutral-800 pb-3">
              <div>
                <span className="text-[11px] font-black text-emerald-400 uppercase tracking-widest flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  Step 3 of 3 • Mix &amp; Apply
                </span>
                <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2">
                  <span>🥣</span> What to Mix &amp; Apply
                </h1>
                <p className="text-xs text-neutral-400 mt-0.5">
                  Brand: <strong className="text-neutral-200">{result.manufacturer_name || "Salon Professional"}</strong> •{" "}
                  <strong className="text-neutral-200">{humanTechnique(result.technique)}</strong> •{" "}
                  Target: <strong className="text-amber-300">Level {targetData.universal_level} {targetData.primary_tone}{targetData.secondary_tone ? `/${targetData.secondary_tone}` : ""}</strong>
                </p>
                {targetData.notes && (
                  <p className="text-[11px] font-mono text-amber-300/90 mt-1 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1 inline-block">
                    🧪 {targetData.notes}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 bg-neutral-950 p-1 rounded-xl border border-neutral-800">
                  <button
                    type="button"
                    aria-pressed={true}
                    onClick={() => setMode("STYLIST")}
                    className="px-3 py-1.5 rounded-lg text-xs font-black bg-amber-400 text-neutral-950 cursor-pointer"
                  >
                    ✂️ Easy Mode
                  </button>
                  <button
                    type="button"
                    aria-pressed={false}
                    onClick={() => setMode("CHEMIST")}
                    className="px-3 py-1.5 rounded-lg text-xs font-black text-neutral-300 hover:text-white hover:bg-neutral-800 cursor-pointer"
                  >
                    🔬 Chemist Pro
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleShareToWhatsApp}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-3 py-1.5 text-xs font-black text-emerald-300 transition-all cursor-pointer"
                >
                  <span>📲</span>
                  <span>WhatsApp</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyToClipboard}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-black transition-all cursor-pointer ${
                    copied
                      ? "border-emerald-500 bg-emerald-500 text-neutral-950"
                      : "border-neutral-700 bg-neutral-800 text-white hover:bg-neutral-700"
                  }`}
                >
                  <span>{copied ? "✓" : "📋"}</span>
                  <span>{copied ? "Copied!" : "Copy"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-700 bg-neutral-800 hover:bg-neutral-700 px-3 py-1.5 text-xs font-bold text-neutral-300 transition-all cursor-pointer"
                >
                  <span>🖨️</span>
                  <span>Print</span>
                </button>
              </div>
            </div>

            {renderStepOneSummary()}

            {reviewBanner}

            {/* Formulation View Tabs: Scrollable on mobile, wrapped on desktop */}
            <div
              role="tablist"
              aria-label="Formulation Workspace Views"
              className="flex w-full max-w-full min-w-0 items-center gap-1.5 sm:gap-2 border-b border-neutral-800 pb-2.5 overflow-x-auto flex-nowrap sm:flex-wrap"
            >
              {[
                { id: "RECIPE" as const, icon: "🥣", label: "Mixing Recipe" },
                { id: "PROOF" as const, icon: "✨", label: "Hair Preview" },
                { id: "SUBSTITUTES" as const, icon: "🔄", label: "Other Brands (Top 10)" },
                { id: "STEPS" as const, icon: "📋", label: "Step-by-Step" },
                { id: "SAFETY" as const, icon: "🛡️", label: "Safety Check" },
              ].map((tab) => {
                const isActiveTab = formulationTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActiveTab}
                    onClick={() => setFormulationTab(tab.id)}
                    className={`relative shrink-0 flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs font-black transition-colors cursor-pointer border-b-2 ${
                      isActiveTab
                        ? "bg-amber-500/15 text-amber-300 border-amber-400"
                        : "bg-neutral-900/70 text-neutral-300 border-transparent hover:bg-neutral-800 hover:text-white"
                    }`}
                  >
                    <span>{tab.icon}</span>
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Tab 1: Easy Stylist Recipe View (Tare scale, color tube grams, developer cap color, timer, 1-tap substitute) */}
            {formulationTab === "RECIPE" && (
              <EasyStylistRecipeView
                result={result}
                targetData={targetData}
                crossBrandCandidates={crossBrandCandidates}
                onSelectCandidate={handleSelectAlternativeCandidate}
                onSwitchToChemistView={() => setMode("CHEMIST")}
                activeStageIdx={activeEasyStageIdx}
                timers={timers}
                onTimerChange={(stage, timer) => setTimers(prev => ({ ...prev, [stage]: timer }))}
                notices={notices}
                onActiveStageChange={setActiveEasyStageIdx}
              />
            )}

            {/* Tab 2: Microscopic Hair Fiber & Strand Proof for Client */}
            {formulationTab === "PROOF" && (
              <div className="rounded-3xl border border-neutral-800 bg-neutral-900/60 p-5 sm:p-6 shadow-xl space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-800 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-500/20 text-xl border border-amber-500/30">
                      ✨
                    </span>
                    <div>
                      <h3 className="text-base sm:text-lg font-black text-white">
                        Client Hair Colour Preview
                      </h3>
                      <p className="text-xs text-neutral-400">
                        Preview the target shade on photographed hair in daylight, warm salon light and cool indoor light.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-mono font-bold text-amber-400 bg-amber-500/10 px-3 py-1 rounded-xl border border-amber-500/30">
                      Target: Level {targetData.universal_level} {targetData.primary_tone}{targetData.secondary_tone ? `/${targetData.secondary_tone}` : ""}
                    </span>
                    {result.predicted_result?.predicted_delta_e00 != null && (
                      <span className="text-xs font-mono font-bold text-sky-300 bg-sky-500/10 px-3 py-1 rounded-xl border border-sky-500/30">
                        KM ΔE₀₀: {result.predicted_result.predicted_delta_e00.toFixed(2)} • Risk: {result.predicted_result.metamerism_risk || "LOW"}
                      </span>
                    )}
                  </div>
                </div>

                <StrandColourView
                  showPaletteReference
                  shade={{
                    level: targetData.universal_level,
                    primaryTone: targetData.primary_tone,
                    secondaryTone: targetData.secondary_tone ?? null,
                    intensity: targetData.tone_intensity,
                    blendShades:
                      targetBlend.length >= 2
                        ? toBlendShadeSpecs(targetBlend, targetData.tone_intensity)
                        : undefined,
                  }}
                  lightingMode={lightingMode}
                  onLightingModeChange={setLightingMode}
                  technique={(result.technique as ApplicationTechnique) || activeTechnique || "ALL_OVER"}
                  showLightingComparison
                />
              </div>
            )}

            {/* Tab 3: Top 10 Cross-Brand Substitutes */}
            {formulationTab === "SUBSTITUTES" && !isBlocked && result.stages.length > 0 && (
              <div className="w-full min-w-0 overflow-hidden">
                <CrossBrandCompareTable
                  candidates={crossBrandCandidates}
                  selectedManufacturerId={result.manufacturer_id}
                  activeProductIds={activeProductIds}
                  onSelectCandidate={handleSelectAlternativeCandidate}
                />
              </div>
            )}

            {/* Tab 4: Step-by-Step Instructions & Roadmap */}
            {formulationTab === "STEPS" && (
              <ColourAchievementSteps
                assessment={assessmentData}
                targetColour={targetData}
                formulation={result}
              />
            )}

            {/* Tab 5: Safety & Chemical Invariants Audit */}
            {formulationTab === "SAFETY" && (
              <SafetyAuditList safetyChecks={result.safety_checks} />
            )}

            {/* Inline Bottom Actions */}
            <div className="flex flex-col sm:flex-row justify-between items-center gap-4 pt-4 border-t border-neutral-800">
              <Link
                href="/target-colour"
                className="w-full sm:w-auto rounded-2xl border border-neutral-800 px-6 py-3 text-xs font-bold text-neutral-300 hover:bg-neutral-900 transition-colors text-center cursor-pointer"
              >
                ← Change Target Color
              </Link>

              <Link
                href="/starting-hair"
                className="w-full sm:w-auto rounded-2xl bg-amber-500 hover:bg-amber-400 px-8 py-3 text-xs font-black text-neutral-950 shadow-lg shadow-amber-500/20 transition-all text-center cursor-pointer"
              >
                Start New Client Assessment
              </Link>
            </div>

            {/* Sticky Bottom Action Dock: synced to active bowl */}
            {(() => {
              const safeIdx = Math.min(activeEasyStageIdx, Math.max(0, result.stages.length - 1));
              const dockStage = result.stages[safeIdx] || result.stages[0];
              const dockShadeSummary = dockStage?.products?.map((p) => `${p.shade_code} (${p.weight_grams}g)`).join(" + ") || "Formula";
              return (
                <StickyBottomBar
                  summary={
                    <>
                      <span className="text-[10px] font-mono text-neutral-400 uppercase font-bold mr-1 shrink-0">
                        {result.stages.length > 1 ? `Bowl ${safeIdx + 1} of ${result.stages.length}:` : "Mix:"}
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-neutral-900 border border-neutral-800 text-xs font-black text-amber-300 whitespace-nowrap">
                        {dockShadeSummary}
                      </span>
                      {dockStage?.developer && (
                      <span className="px-2.5 py-1 rounded-lg bg-neutral-900 border border-neutral-800 text-xs font-black text-neutral-300 whitespace-nowrap">
                        +{dockStage.developer.volume_in_vol}V ({dockStage.developer.weight_grams}g)
                      </span>
                      )}
                      <span className="px-2.5 py-1 rounded-lg bg-neutral-900 border border-neutral-800 text-xs font-black text-emerald-400 whitespace-nowrap hidden sm:inline">
                        Timer: {dockStage?.development_time_minutes}m
                      </span>
                    </>
                  }
                  backAction={{
                    label: "Target Color",
                    href: "/target-colour",
                    icon: "←",
                  }}
                  nextAction={{
                    label: "New Client Check",
                    href: "/starting-hair",
                    icon: "➔",
                  }}
                  secondaryActions={
                    <button
                      type="button"
                      onClick={handleCopyToClipboard}
                      className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-neutral-800 bg-neutral-900/90 hover:bg-neutral-800 px-3.5 py-2.5 text-xs font-bold text-neutral-300 transition-all hover:text-white cursor-pointer"
                    >
                      <span>{copied ? "✓" : "📋"}</span>
                      <span>{copied ? "Copied!" : "Copy Recipe"}</span>
                    </button>
                  }
                />
              );
            })()}
          </>
        )}
      </div>
    );
  }

  // Chemist Technical Mode (Full scientific data & charts)
  return (
    <div className="mx-auto w-full max-w-7xl min-w-0 overflow-x-hidden px-4 py-6 sm:px-6 lg:px-8 space-y-6 pb-28 sm:pb-24">
      {/* View Switcher Banner */}
      {renderViewSwitcher()}

      {renderStepOneSummary()}

      {reviewBanner}

      {/* Top Header & Audit Summary */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-neutral-800 pb-5">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs font-bold text-indigo-400 uppercase tracking-widest">
              Formulation Result
            </span>
            <span className="text-neutral-600">•</span>
            <span className="font-mono text-xs text-neutral-400">
              Engine v{result.engine_version}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
            Technical Formulation Intelligence
          </h1>
          <p className="text-xs sm:text-sm text-neutral-400 mt-0.5">
            Manufacturer: <strong>{result.manufacturer_name || "Cross-Brand"}</strong> ({result.market})
          </p>
        </div>

        <div className="flex items-center gap-3">
          <SafetyBadge status={isBlocked ? "BLOCKED" : result.status === "ELIGIBLE_FOR_REVIEW" ? "PASS" : "WARNING"} />
          <span className="rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-1.5 font-mono text-xs text-neutral-300">
            Status: <strong>{result.status}</strong>
          </span>
        </div>
      </div>

      {/* Service Classification Banner */}
      <div
        className={`rounded-2xl border p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
          isBlocked
            ? "border-rose-500/50 bg-rose-950/20 text-rose-200"
            : result.service_classification === "MULTI_STAGE_PROCESS"
            ? "border-indigo-500/40 bg-indigo-950/20 text-indigo-200"
            : "border-amber-500/40 bg-amber-950/20 text-amber-200"
        }`}
      >
        <div>
          <span className="text-[10px] uppercase font-bold tracking-wider block opacity-75">
            Service Classification
          </span>
          <h2 className="text-xl sm:text-2xl font-black text-white mt-0.5">
            {result.service_classification.replace(/_/g, " ")}
          </h2>
          <p className="text-xs text-neutral-300 mt-1 max-w-2xl leading-relaxed">
            {result.service_classification === "LIFTING" &&
              (result.stages.length > 1 || result.technique === "BALAYAGE"
                ? "Multi-stage lifting service combining controlled pre-lightening with tonal glazing or pre-treatment."
                : "Single-stage oxidative depth lift on virgin hair using permanent colour and developer.")}
            {result.service_classification === "MULTI_STAGE_PROCESS" &&
              "Multi-stage sequencing required: pre-lightening stage followed by tonal glazing, or divergent regional formulas."}
            {result.service_classification === "COLOUR_REMOVAL" &&
              "Chemical colour cleansing required: existing artificial pigment cannot be lifted with permanent colour tint alone."}
            {result.service_classification === "DARKENING" &&
              "Depth reduction service: depositing tone deeper than starting level with low developer."}
            {result.service_classification === "SAME_LEVEL_COLOURING" &&
              "Tone enhancement or grey coverage at existing natural depth level."}
            {result.service_classification === "TONING" &&
              "Deposit-only tonal refinement or glazing with gentle low-volume activator."}
            {result.service_classification === "NEUTRALISATION" &&
              "Corrective counter-pigment service to cancel unwanted underlying or environmental casts."}
            {result.service_classification === "DEPOSIT" &&
              "Gentle colour deposit service without significant natural melanin lift."}
            {result.service_classification === "UNSUPPORTED" &&
              "Requested service falls outside supported automated rules and requires manual colourist design."}
            {result.service_classification === "INSUFFICIENT_INFORMATION" &&
              "Additional assessment details are needed before generating an executable formula."}
          </p>
        </div>

        <div className="shrink-0 text-right">
          <span className="block text-[10px] text-neutral-400 uppercase font-bold">
            Regional Plan
          </span>
          <span className="text-xs font-mono font-semibold text-white">
            {result.shared_regional_formulation
              ? "Shared Uniform Formula"
              : "Separate Regional Formulas"}
          </span>
        </div>
      </div>

      {/* Hard Block Warning (Principle 6) */}
      {isBlocked && (
        <div className="rounded-2xl border-2 border-rose-500 bg-rose-950/40 p-6 shadow-xl space-y-3">
          <div className="flex items-center gap-3">
            <span className="text-2xl">⛔</span>
            <h3 className="text-base font-bold text-white">
              Executable Formulation Prohibited by Safety Invariant
            </h3>
          </div>
          <p className="text-xs text-rose-200 leading-relaxed">
            In strict compliance with <strong>Architectural Principle 6</strong> (<em>&quot;Unverified data and safety contraindications must never generate executable formulations&quot;</em>), no mixing ratios, developer formulas, or application instructions can be generated for this consultation.
          </p>
          <ul className="list-disc list-inside text-xs text-rose-300 space-y-1">
            {result.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Safety Audit List */}
      <SafetyAuditList safetyChecks={result.safety_checks} />

      {/* Colorimetric NRP & Counter-Toner Audit */}
      {(result.exposed_underlying_pigment || result.counter_toner_recommendation) && (
        <div className="rounded-xl border border-sky-500/40 bg-sky-950/20 p-5 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-sky-300 uppercase tracking-wider flex items-center gap-2">
              <span>🔬</span> Colorimetric Lift & Neutralization Audit
            </h3>
            {result.technique && (
              <span className="font-mono text-xs px-2 py-0.5 rounded bg-sky-900/50 text-sky-200 border border-sky-700/50">
                Technique: {result.technique}
              </span>
            )}
          </div>
          <div className="text-xs text-neutral-300 leading-relaxed">
            {result.exposed_underlying_pigment && (
              <span className="block">
                <strong>Natural Contributing Pigment (NRP):</strong> {result.exposed_underlying_pigment}
              </span>
            )}
            {result.counter_toner_recommendation && (
              <span className="block mt-1">
                <strong>Neutralization Protocol:</strong> {result.counter_toner_recommendation}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Kubelka-Munk 38-Band Spectral & Metamerism Telemetry */}
      {result.predicted_result?.lab_measurement && (
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-indigo-300 uppercase tracking-wider flex items-center gap-2">
              <span>🌈</span> Kubelka-Munk 38-Band Spectral &amp; Illuminant Audit
            </h3>
            {result.predicted_result.metamerism_risk && (
              <span
                className={`font-mono text-[11px] font-black px-2.5 py-0.5 rounded-full border ${
                  result.predicted_result.metamerism_risk === "HIGH"
                    ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
                    : result.predicted_result.metamerism_risk === "MODERATE"
                      ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                      : "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                }`}
              >
                Metamerism Risk: {result.predicted_result.metamerism_risk}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-neutral-950/60 p-3.5 rounded-lg border border-neutral-800">
            <div>
              <span className="text-neutral-500 block text-[10px] uppercase font-bold">
                Predicted CIELAB (D65)
              </span>
              <span className="font-mono font-bold text-white">
                L* {Number(result.predicted_result.lab_measurement.l_star ?? 0).toFixed(1)} / a*{" "}
                {Number(result.predicted_result.lab_measurement.a_star ?? 0).toFixed(1)} / b*{" "}
                {Number(result.predicted_result.lab_measurement.b_star ?? 0).toFixed(1)}
              </span>
            </div>
            <div>
              <span className="text-neutral-500 block text-[10px] uppercase font-bold">
                Target Accuracy (ΔE₀₀)
              </span>
              <span className="font-mono font-bold text-sky-300">
                {result.predicted_result.predicted_delta_e00 != null
                  ? `ΔE₀₀ ${result.predicted_result.predicted_delta_e00.toFixed(2)}`
                  : "—"}
              </span>
            </div>
            <div>
              <span className="text-neutral-500 block text-[10px] uppercase font-bold">
                Shift D65 → 3000K Warm
              </span>
              <span className="font-mono font-bold text-amber-300">
                {result.predicted_result.metamerism_d65_to_a != null
                  ? `ΔE₀₀ ${result.predicted_result.metamerism_d65_to_a.toFixed(2)}`
                  : "—"}
              </span>
            </div>
            <div>
              <span className="text-neutral-500 block text-[10px] uppercase font-bold">
                Shift D65 → 4000K LED
              </span>
              <span className="font-mono font-bold text-cyan-300">
                {result.predicted_result.metamerism_d65_to_led != null
                  ? `ΔE₀₀ ${result.predicted_result.metamerism_d65_to_led.toFixed(2)}`
                  : "—"}
              </span>
            </div>
          </div>
          <p className="text-[11px] text-neutral-400">
            Saunderson surface-corrected 380–750 nm simulation (Status:{" "}
            <span className="font-mono text-neutral-300">
              {result.predicted_result.lab_measurement.status || "PROVISIONAL"}
            </span>
            ). {result.predicted_result.guarantee_disclaimer}
          </p>
        </div>
      )}

      {/* Executable Stages (if not blocked) */}
      {!isBlocked && (
        <section className="space-y-4">
          <div className="flex justify-between items-center">
            <h2 className="text-lg font-bold text-white tracking-tight flex items-center gap-2">
              <span>📋</span> Sequenced Technical Stages
            </h2>
            <span className="text-xs font-mono text-neutral-400">
              {result.stages.length} {result.stages.length === 1 ? "Stage" : "Stages"}
            </span>
          </div>

          <StageTimeline stages={result.stages} />

          {/* Chemical Steps Roadmap */}
          <ColourAchievementSteps
            assessment={assessmentData}
            targetColour={targetData}
            formulation={result}
          />
        </section>
      )}

      {!isBlocked && result.stages.length > 0 && (
        <div className="w-full min-w-0 overflow-hidden">
          <CrossBrandCompareTable
            candidates={crossBrandCandidates}
            selectedManufacturerId={result.manufacturer_id}
            activeProductIds={activeProductIds}
            onSelectCandidate={handleSelectAlternativeCandidate}
          />
        </div>
      )}

      {/* Principle 4 Chemical Equivalence Boundary Warning */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-4 text-xs text-neutral-400 space-y-1">
        <div className="flex items-center gap-2 text-neutral-200 font-semibold">
          <span>⚠️</span> Non-Negotiable Chemical Equivalence Boundary (Principle 4)
        </div>
        <p className="text-[11px] leading-relaxed">
          Similar visual colour does not establish chemical or formulation equivalence. Wella Koleston Perfect ME+ and L&apos;Oréal Majirel utilize distinct alkaline bases, developer ratios, and pigment precursors. Never combine or cross-substitute technical rules between manufacturers.
        </p>
      </div>

      {/* Navigation Footer */}
      <div className="flex justify-between items-center pt-4 border-t border-neutral-800">
        <Link
          href="/target-colour"
          className="rounded-xl border border-neutral-800 px-5 py-2.5 text-xs font-semibold text-neutral-300 hover:bg-neutral-900 transition-colors"
        >
          ← Adjust Target Look
        </Link>
        <Link
          href="/starting-hair"
          className="rounded-xl bg-amber-500 hover:bg-amber-400 px-5 py-2.5 text-xs font-bold text-neutral-950 transition-colors"
        >
          New Client Assessment
        </Link>
      </div>

      {/* Sticky Bottom Action Dock */}
      <StickyBottomBar
        summary={
          <>
            <span className="text-[10px] font-mono text-neutral-400 uppercase font-bold mr-1">
              Chemist Audit:
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-neutral-900 border border-neutral-800 text-xs font-black text-amber-300">
              Classification: {result.service_classification.replace(/_/g, " ")}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-neutral-900 border border-neutral-800 text-xs font-black text-neutral-300">
              Status: {result.status}
            </span>
          </>
        }
        backAction={{
          label: "Adjust Target",
          href: "/target-colour",
          icon: "←",
        }}
        nextAction={{
          label: "New Client Assessment",
          href: "/starting-hair",
          icon: "➔",
        }}
      />
    </div>
  );
}
