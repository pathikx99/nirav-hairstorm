"use client";

import { readAssessment, readBlend, readTarget, readTechnique, readProcessMode } from "../../services/consultationStorage";
import { toBlendShadeSpecs, type WheelBlendSelection } from "../../services/wheelBlendService";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Ban,
  Beaker,
  Check,
  ClipboardList,
  Copy,
  FlaskConical,
  Info,
  Lightbulb,
  ListChecks,
  ListOrdered,
  Microscope,
  Pencil,
  Printer,
  Scissors,
  Share2,
  ShieldCheck,
  Sparkles,
  Target,
} from "lucide-react";
import { HairAssessmentInput } from "../../types/assessment";
import {
  ApplicationTechnique,
  FormulationEvaluateRequest,
  FormulationResultResponse,
  TargetColourInput,
} from "../../types/formulation";
import { CandidateShadeMatch, Manufacturer, ManufacturerAudit } from "../../types/manufacturer";
import { useApp } from "../../context/AppContext";
import { StageTimeline } from "../../components/StageTimeline";
import { SafetyBadge } from "../../components/SafetyBadge";
import { SafetyAuditList } from "../../features/formulation-results/SafetyAuditList";
import { CrossBrandCompareTable } from "../../features/shade-comparison/CrossBrandCompareTable";
import { VisualHazardModal } from "../../components/visual/VisualHazardModal";
import { ColourAchievementSteps } from "../../components/visual/ColourAchievementSteps";
import { StrandColourView } from "../../components/visual/StrandColourView";
import { StickyBottomBar } from "../../components/StickyBottomBar";
import { HeadingTooltip } from "../../components/HeadingTooltip";
import type { BowlTimer } from "../../components/visual/VisualKitchenTimer";
import { EasyStylistRecipeView } from "../../features/formulation-results/EasyStylistRecipeView";
import { LogStrandTestModal } from "../../features/formulation-results/LogStrandTestModal";
import {
  evaluateFormulation,
  getManufacturerAudit,
  getManufacturers,
  getSalonStock,
  saveSalonStock,
} from "../../services/formulationService";
import { compareShades } from "../../services/shadeMappingService";
import { cielabD65ToHex, getHairPreviewShade, getSalonShadeCode } from "../../services/hairColorimetryService";
import { lightPhotoShade } from "../../services/hairPhotoPreview";
import { deltaEToMatchPercent, getMatchAccuracyInfo } from "../../services/matchAccuracy";
import { ToneFamily, UNIVERSAL_LEVEL_DETAILS, UniversalLevel } from "../../types/uhcr";

function reviewNotices(result: FormulationResultResponse) {
  return result.safety_checks
    .filter(check => check.status === "WARNING" || check.status === "NEEDS_ASSESSMENT")
    .map(check => check.check_code === "SAFETY_ALLERGY_48H_PATCH_TEST"
      ? "48-hour patch test pending. Do not apply colour until the test has been completed and reviewed."
      : `${check.title} — ${check.detail}`);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(val?: string): boolean {
  return Boolean(val && UUID_RE.test(val));
}

function readPersistedStageBrands(primaryMfgId?: string): Record<number, string> {
  if (!primaryMfgId) return {};
  try {
    const raw = localStorage.getItem("nh_stage_brands");
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const rec = parsed as { primaryManufacturerId?: unknown; stages?: unknown };
    if (
      rec.primaryManufacturerId !== primaryMfgId ||
      !rec.stages ||
      typeof rec.stages !== "object" ||
      Array.isArray(rec.stages)
    ) {
      return {};
    }
    const clean: Record<number, string> = {};
    for (const [k, v] of Object.entries(rec.stages as Record<string, unknown>)) {
      const num = Number(k);
      if (Number.isInteger(num) && num >= 1 && num <= 10 && typeof v === "string" && isUuid(v)) {
        clean[num] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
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
  const [batchSize, setBatchSize] = useState<30 | 60 | 120>(60);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);

  const humanTechnique = (tech?: string) => {
    const map: Record<string, string> = {
      ALL_OVER: "Full Hair",
      ROOT_TOUCH_UP: "Roots Only",
      DUAL_APPLICATION: "Roots + Ends",
      SHADOW_ROOT: "Dark Roots",
      COLOR_MELT: "Blended Look",
      GLOSS_TONING: "Shine / Tone",
      BALAYAGE: "Highlights",
    };
    return map[tech || "ALL_OVER"] || (tech || "Full Hair").replace(/_/g, " ");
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
  const [manufacturers, setManufacturers] = useState<Manufacturer[]>([]);
  const [manufacturerAudit, setManufacturerAudit] = useState<ManufacturerAudit | null>(null);
  const [stageBrands, setStageBrands] = useState<Record<number, string>>({});
  const [excludedBrands, setExcludedBrands] = useState<string[]>([]);
  const [excludedShadesByBrand, setExcludedShadesByBrand] = useState<Record<string, string[]>>({});
  const [showStockPanel, setShowStockPanel] = useState(false);
  const [stockSyncStatus, setStockSyncStatus] = useState<"SHARED" | "LOCAL">("LOCAL");
  const [updatingStock, setUpdatingStock] = useState(false);
  const [preFailoverBrandId, setPreFailoverBrandId] = useState<string | null>(null);
  const [stockNotice, setStockNotice] = useState<{
    message: string;
    undoBrands?: string[];
    undoShades?: Record<string, string[]>;
    undoBrandId?: string | null;
  } | null>(null);
  const [showStrandTestModal, setShowStrandTestModal] = useState(false);

  const readExcludedBrands = (): string[] => {
    try {
      const raw = localStorage.getItem("nh_excluded_brands");
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string" && isUuid(x)) : [];
    } catch {
      return [];
    }
  };

  const readExcludedShades = (): Record<string, string[]> => {
    try {
      const raw = localStorage.getItem("nh_excluded_shades");
      const parsed: unknown = raw ? JSON.parse(raw) : {};
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
      const clean: Record<string, string[]> = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (isUuid(k) && Array.isArray(v)) {
          clean[k] = v.filter((c): c is string => typeof c === "string" && Boolean(c.trim()));
        }
      }
      return clean;
    } catch {
      return {};
    }
  };

  const persistStageBrands = (primaryMfgId: string, next: Record<number, string>) => {
    setStageBrands(next);
    try {
      if (Object.keys(next).length > 0) {
        localStorage.setItem(
          "nh_stage_brands",
          JSON.stringify({ primaryManufacturerId: primaryMfgId, stages: next })
        );
      } else {
        localStorage.removeItem("nh_stage_brands");
      }
    } catch {
      // ignore storage errors
    }
  };

  const fmtGrams = (g?: number | string | null): string => {
    const n = Number(g ?? 0);
    if (!Number.isFinite(n)) return "0g";
    return `${n.toFixed(1).replace(/\.0$/, "")}g`;
  };

  const roleLabel = (role?: string | null): string => {
    if (role === "CLEAR") return "Clear";
    if (role === "CORRECTOR") return "Corrector";
    if (role === "LIGHTENER") return "Lightener";
    if (role === "BASE") return "Base";
    return "Colour";
  };

  const formatRecipeText = () => {
    if (!result || !result.stages || result.stages.length === 0) return "";
    const mfg = result.manufacturer_name || "Salon Professional";
    const techName = result.technique || activeTechnique || "ALL_OVER";
    const matchPct =
      result.predicted_result?.match_percentage ??
      deltaEToMatchPercent(result.predicted_result?.predicted_delta_e00);
    const matchInfo = matchPct != null ? getMatchAccuracyInfo(matchPct, !isChemist) : null;

    const notices = reviewNotices(result);
    let hasMicroDose = false;
    let stagesText = "";
    result.stages.forEach((stg) => {
      const bowlBrand = stg.manufacturer_name || mfg;
      const dyeTotal = stg.products.reduce((acc, p) => acc + Number(p.weight_grams || 0), 0);
      const isMulti = stg.products.length >= 2;
      const prodText = stg.products
        .map((p) => {
          const wg = Number(p.weight_grams || 0);
          if (Math.abs(wg - Math.round(wg)) >= 0.05) hasMicroDose = true;
          const pctTxt = isMulti && dyeTotal > 0 ? ` [${Math.round((wg / dyeTotal) * 100)}%]` : "";
          return `• ${roleLabel(p.component_role)}: ${p.shade_code || p.product_name} (${fmtGrams(wg)})${pctTxt} - ${p.product_name}`;
        })
        .join("\n");
      const dev = stg.developer;
      const devWeight = Number(dev?.weight_grams || 0);
      const devText = dev
        ? `• Developer: ${dev.developer_name || `${dev.volume_in_vol} Vol`} (${fmtGrams(devWeight)})`
        : "• No developer (Treatment)";
      const bowlTotal = dyeTotal + devWeight;
      const mixHeading = isMulti ? ` (${stg.products.length}-tube mix)` : " (1 tube)";
      stagesText += `
BOWL / STAGE ${stg.stage_number} [${bowlBrand}]${mixHeading}: ${stg.stage_description}
${prodText}
${devText}
• Total bowl: ${fmtGrams(bowlTotal)} | Ratio: ${stg.mixing_ratio_text || "See stage instructions"} | Time: ${stg.development_time_minutes} min
• Brush Target: ${stg.target_regions.join(" + ")}
${stg.application_instructions}
`;
    });

    const multiBrandNote = result.is_cross_brand_multi_bowl
      ? "*Separate-Bowl Cross-Brand Workflow (Principle 4):* Rinse/separate bowls & tools between brands. Never mix two brands in the same bowl.\n"
      : "";
    const microNote = hasMicroDose
      ? "*Scale:* Use 0.5g digital scale precision for corrector/micro-dose weights.\n"
      : "";

    return `*NIRAV HAIRSTORM SALON RECIPE*
━━━━━━━━━━━━━━━━━━━━
${multiBrandNote}${notices.length ? "WARNING: Professional review required\n" + notices.join("\n") + "\n" : ""}*Target:* Level ${targetData.universal_level} ${targetData.primary_tone}${
      targetData.secondary_tone ? ` / ${targetData.secondary_tone}` : ""
    }
${matchInfo ? `*Match:* ${matchInfo.badgeText}\n` : ""}*Technique:* ${techName}
*Brand:* ${mfg}
${microNote}${result.exposed_underlying_pigment ? `*Exposed Pigment (NRP):* ${result.exposed_underlying_pigment}\n` : ""}${
      result.counter_toner_recommendation ? `*Counter-Toner:* ${result.counter_toner_recommendation}\n` : ""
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
    setCopyError(null);
    const text = formatRecipeText();
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard API unavailable");
      }
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      setCopied(false);
      setCopyError("Copy unavailable in this browser/connection. Use Print or select text manually.");
      setTimeout(() => setCopyError(null), 5000);
    }
  };

  const refreshCrossBrandCandidates = async (target: TargetColourInput) => {
    setCompareError(null);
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
      setCompareError("Could not load other-brand matches right now.");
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

        let mfgId = isUuid(savedMfgId) ? savedMfgId : undefined;
        try {
          const mfgs = await getManufacturers();
          if (mfgs.length > 0) {
            if (!cancelled) setManufacturers(mfgs);
            if (savedMode === "PREFERRED_MANUFACTURER" && (!mfgId || !mfgs.some((m) => m.id === mfgId))) {
              mfgId = mfgs[0].id;
            }
          }
        } catch {
          // Let the backend resolve its active default manufacturer when offline/unlisted
        }

        const rawTechnique = localStorage.getItem("nh_active_technique");
        const savedTechnique = readTechnique(rawTechnique ?? "ALL_OVER");
        if (!savedTechnique) throw new Error("Please review the application technique in Choose Look.");

        const savedStageBrands = savedMode === "PREFERRED_MANUFACTURER" ? readPersistedStageBrands(mfgId) : {};
        setStageBrands(savedStageBrands);
        let savedExclBrands = readExcludedBrands();
        let savedExclShades = readExcludedShades();
        try {
          const sharedStock = await getSalonStock();
          if (!cancelled) {
            setStockSyncStatus("SHARED");
            savedExclBrands = sharedStock.excluded_manufacturer_ids.filter((id) => isUuid(id));
            savedExclShades = sharedStock.excluded_shade_codes_by_brand || {};
            localStorage.setItem("nh_excluded_brands", JSON.stringify(savedExclBrands));
            localStorage.setItem("nh_excluded_shades", JSON.stringify(savedExclShades));
          }
        } catch {
          if (!cancelled) setStockSyncStatus("LOCAL");
        }
        setExcludedBrands(savedExclBrands);
        setExcludedShadesByBrand(savedExclShades);

        const evaluatePayload: FormulationEvaluateRequest = {
          assessment,
          target_colour: target,
          mode: savedMode,
          manufacturer_id: mfgId,
          market: "IN",
          technique: savedTechnique,
          stage_manufacturer_ids: Object.keys(savedStageBrands).length > 0 ? savedStageBrands : undefined,
          mix_strategy: "AUTO",
          optimize_multi_tube: true,
          excluded_manufacturer_ids: savedExclBrands.length > 0 ? savedExclBrands : undefined,
          excluded_shade_codes_by_brand: Object.keys(savedExclShades).length > 0 ? savedExclShades : undefined,
        };

        const formResult = await evaluateFormulation(evaluatePayload);
        if (cancelled) return;
        setResult(formResult);
        if (formResult.status === "BLOCKED") return;
        if (!formResult.stages.length && !formResult.fallback_recommendation) return;

        await refreshCrossBrandCandidates(target);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Failed to generate formulation.");
      } finally {
        setLoading(false);
      }
    }

    queueMicrotask(runFormulation);
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (appMode !== "CHEMIST" || !result?.manufacturer_id) return;
    let cancelled = false;
    const mfgId = result.manufacturer_id;
    getManufacturerAudit(mfgId)
      .then((audit) => {
        if (!cancelled) setManufacturerAudit(audit);
      })
      .catch(() => {
        if (!cancelled) setManufacturerAudit(null);
      });
    return () => {
      cancelled = true;
    };
  }, [appMode, result?.manufacturer_id]);

  const handleSelectAlternativeCandidate = async (candidate: CandidateShadeMatch) => {
    if (!candidate.manufacturer_id || !assessmentData || !result || result.status === "BLOCKED") return;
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
        mix_strategy: "AUTO",
        optimize_multi_tube: true,
        excluded_manufacturer_ids: excludedBrands.length > 0 ? excludedBrands : undefined,
        excluded_shade_codes_by_brand: Object.keys(excludedShadesByBrand).length > 0 ? excludedShadesByBrand : undefined,
      };

      const formResult = await evaluateFormulation(evaluatePayload);
      localStorage.setItem("nh_manufacturer_id", candidate.manufacturer_id);
      persistStageBrands(candidate.manufacturer_id, {});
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
    const totalOff = Object.values(excludedShadesByBrand).reduce((s, arr) => s + arr.length, 0);
    return (
      <div className="mx-auto max-w-7xl px-4 py-12 space-y-6">
        <div className="rounded-3xl border border-rose-500/40 bg-rose-950/20 p-8 text-center space-y-4">
          <AlertTriangle className="mx-auto h-10 w-10 text-amber-400" aria-hidden="true" />
          <h2 className="text-xl font-black text-white">Formulation Evaluation Failed</h2>
          <p className="text-sm text-rose-300 max-w-xl mx-auto">{error || result?.missing_information?.join(" ") || "No executable stages are available. Review Hair Check and the target."}</p>
          <div className="pt-2 flex flex-wrap justify-center gap-3">
            {(excludedBrands.length > 0 || totalOff > 0) && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  void reevaluateWithInventory([], {}, { noticeLabel: "All excluded brands and tubes restored." });
                }}
                className="rounded-xl border border-sky-400/50 bg-sky-950/50 px-5 py-2.5 text-xs font-black text-sky-200 hover:bg-sky-900/60 cursor-pointer"
              >
                Restore All Salon Stock ({excludedBrands.length} brand, {totalOff} tube)
              </button>
            )}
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
  const activeShadeIds = Array.from(
    new Set(
      result.stages.flatMap((s) =>
        s.products.map((p) => p.shade_id).filter((id): id is string => Boolean(id))
      )
    )
  );
  const activeShadeCodes = Array.from(
    new Set(
      result.stages.flatMap((s) =>
        s.products
          .map((p) => (p.shade_code || "").trim().toUpperCase())
          .filter((code) => Boolean(code))
      )
    )
  );
  const isChemist = appMode === "CHEMIST";
  const recipeDeltaE =
    result.fallback_recommendation?.same_brand_delta_e00 ??
    result.predicted_result?.predicted_delta_e00 ??
    null;
  const recipeMatchPct = !isBlocked
    ? (result.predicted_result?.match_percentage ?? deltaEToMatchPercent(recipeDeltaE))
    : null;
  const recipeMatchInfo =
    recipeMatchPct != null ? getMatchAccuracyInfo(recipeMatchPct, !isChemist) : null;
  const showFallbackRec = Boolean(!isBlocked && result.fallback_recommendation && result.fallback_recommendation.tier !== "EXACT");
  const formulaAdvisories = !isBlocked
    ? Array.from(
        new Set(
          (result.warnings || []).filter(
            (w) =>
              w &&
              !w.startsWith("Metamerism Advisory:") &&
              !notices.some((n) => n.includes(w)) &&
              !(showFallbackRec && /^Tier\s+\d/i.test(w))
          )
        )
      )
    : [];
  const reviewBanner = (notices.length > 0 || formulaAdvisories.length > 0) && !isBlocked && (
    <section role="alert" className="rounded-2xl border border-amber-500/60 bg-amber-950/40 p-3.5 text-amber-100 space-y-1">
      <h2 className="text-sm font-black">
        {notices.length > 0
          ? isChemist
            ? "Professional review required before application"
            : "Check before you start"
          : isChemist
            ? "Important formula advisories"
            : "Note"}
      </h2>
      {notices.map((notice) => (
        <p key={notice} className="text-xs sm:text-sm leading-relaxed">{notice}</p>
      ))}
      {formulaAdvisories.map((warn) => (
        <p key={warn} className="text-xs sm:text-sm leading-relaxed text-amber-200">
          • {warn}
        </p>
      ))}
    </section>
  );

  const handleSwitchBrandWholeBowl = async (manufacturerId: string) => {
    if (!manufacturerId || !assessmentData || !result || result.status === "BLOCKED") return;
    try {
      setLoading(true);
      const evaluatePayload: FormulationEvaluateRequest = {
        assessment: assessmentData,
        target_colour: targetData,
        mode: "PREFERRED_MANUFACTURER",
        manufacturer_id: manufacturerId,
        market: "IN",
        technique: (result.technique as ApplicationTechnique) || activeTechnique || "ALL_OVER",
        mix_strategy: "AUTO",
        optimize_multi_tube: true,
        excluded_manufacturer_ids: excludedBrands.length > 0 ? excludedBrands : undefined,
        excluded_shade_codes_by_brand: Object.keys(excludedShadesByBrand).length > 0 ? excludedShadesByBrand : undefined,
      };
      const formResult = await evaluateFormulation(evaluatePayload);
      localStorage.setItem("nh_manufacturer_id", manufacturerId);
      persistStageBrands(manufacturerId, {});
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

  const handleStageBrandChange = async (stageNumber: number, manufacturerId: string) => {
    const primaryMfgId = result?.manufacturer_id;
    if (!primaryMfgId || !manufacturerId || !assessmentData || !result || result.status === "BLOCKED") return;
    const nextStageBrands: Record<number, string> = { ...stageBrands };
    if (manufacturerId === primaryMfgId) {
      delete nextStageBrands[stageNumber];
    } else {
      nextStageBrands[stageNumber] = manufacturerId;
    }
    try {
      setLoading(true);
      const formResult = await evaluateFormulation({
        assessment: assessmentData,
        target_colour: targetData,
        mode: "PREFERRED_MANUFACTURER",
        manufacturer_id: primaryMfgId,
        market: "IN",
        technique: (result.technique as ApplicationTechnique) || activeTechnique || "ALL_OVER",
        stage_manufacturer_ids: Object.keys(nextStageBrands).length > 0 ? nextStageBrands : undefined,
        mix_strategy: "AUTO",
        optimize_multi_tube: true,
        excluded_manufacturer_ids: excludedBrands.length > 0 ? excludedBrands : undefined,
        excluded_shade_codes_by_brand: Object.keys(excludedShadesByBrand).length > 0 ? excludedShadesByBrand : undefined,
      });
      persistStageBrands(primaryMfgId, nextStageBrands);
      setTimers((prev) => {
        const next = { ...prev };
        delete next[stageNumber];
        return next;
      });
      setResult(formResult);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to switch bowl brand.");
    } finally {
      setLoading(false);
    }
  };

  const reevaluateWithInventory = async (
    nextExclBrands: string[],
    nextExclShades: Record<string, string[]>,
    opts?: {
      preferredBrandId?: string | null;
      noticeLabel?: string;
      allowUndo?: boolean;
      nextPreFailover?: string | null;
    }
  ) => {
    if (!assessmentData || result?.status === "BLOCKED") return;
    const prevBrands = excludedBrands;
    const prevShades = excludedShadesByBrand;
    const prevActiveBrandId = result?.manufacturer_id || null;
    const requestedMfgId = opts?.preferredBrandId ?? (prevActiveBrandId || undefined);
    try {
      setUpdatingStock(true);
      const formResult = await evaluateFormulation({
        assessment: assessmentData,
        target_colour: targetData,
        mode: requestedMfgId ? "PREFERRED_MANUFACTURER" : "CROSS_BRAND_COMPARISON",
        manufacturer_id: requestedMfgId,
        market: "IN",
        technique: (result?.technique as ApplicationTechnique) || activeTechnique || "ALL_OVER",
        stage_manufacturer_ids: Object.keys(stageBrands).length > 0 ? stageBrands : undefined,
        mix_strategy: "AUTO",
        optimize_multi_tube: true,
        excluded_manufacturer_ids: nextExclBrands.length > 0 ? nextExclBrands : undefined,
        excluded_shade_codes_by_brand: Object.keys(nextExclShades).length > 0 ? nextExclShades : undefined,
      });
      setExcludedBrands(nextExclBrands);
      setExcludedShadesByBrand(nextExclShades);
      if (opts && "nextPreFailover" in opts) {
        setPreFailoverBrandId(opts.nextPreFailover ?? null);
      }
      try {
        localStorage.setItem("nh_excluded_brands", JSON.stringify(nextExclBrands));
        localStorage.setItem("nh_excluded_shades", JSON.stringify(nextExclShades));
      } catch {
        // ignore storage errors
      }
      saveSalonStock({
        excluded_manufacturer_ids: nextExclBrands,
        excluded_shade_codes_by_brand: nextExclShades,
      })
        .then(() => setStockSyncStatus("SHARED"))
        .catch(() => setStockSyncStatus("LOCAL"));
      if (formResult.manufacturer_id) {
        localStorage.setItem("nh_manufacturer_id", formResult.manufacturer_id);
      }
      setTimers({});
      setActiveEasyStageIdx(0);
      setResult(formResult);
      void refreshCrossBrandCandidates(targetData);

      if (opts?.noticeLabel) {
        const primaryStage =
          formResult.stages.find((st) => st.service_type !== "LIGHTENING") ?? formResult.stages[0];
        const summaryCodes = primaryStage
          ? primaryStage.products.map((p) => `#${p.shade_code || p.product_name}`).join(" + ")
          : "";
        const matchPct =
          formResult.predicted_result?.match_percentage ??
          deltaEToMatchPercent(formResult.predicted_result?.predicted_delta_e00);
        const recipeHint = summaryCodes
          ? ` → Suggested: ${summaryCodes}${matchPct != null ? ` (${matchPct}%)` : ""}`
          : "";
        setStockNotice({
          message: `${opts.noticeLabel}${recipeHint}`,
          undoBrands: opts.allowUndo ? prevBrands : undefined,
          undoShades: opts.allowUndo ? prevShades : undefined,
          undoBrandId: opts.allowUndo ? prevActiveBrandId : undefined,
        });
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to re-optimize formulation.");
    } finally {
      setUpdatingStock(false);
    }
  };

  const handleToggleBrandAvailability = (mfgId: string) => {
    const isCurrentlyExcluded = excludedBrands.includes(mfgId);
    const brandName = manufacturers.find((m) => m.id === mfgId)?.name.split(" ")[0] || "Brand";
    const nextExcl = isCurrentlyExcluded
      ? excludedBrands.filter((id) => id !== mfgId)
      : [...excludedBrands, mfgId];
    if (manufacturers.length > 0 && nextExcl.length >= manufacturers.length) {
      setStockNotice({ message: "Keep at least one brand available." });
      return;
    }
    const isDisablingActive = !isCurrentlyExcluded && result?.manufacturer_id === mfgId;
    const isRestoringPrior = isCurrentlyExcluded && preFailoverBrandId === mfgId;
    void reevaluateWithInventory(nextExcl, excludedShadesByBrand, {
      preferredBrandId: isRestoringPrior ? mfgId : undefined,
      nextPreFailover: isDisablingActive
        ? mfgId
        : isRestoringPrior
          ? null
          : preFailoverBrandId,
      noticeLabel: isDisablingActive
        ? `${brandName} marked unavailable (auto-switched)`
        : isRestoringPrior
          ? `${brandName} restored — switched back`
          : isCurrentlyExcluded
            ? `${brandName} marked available`
            : `${brandName} marked unavailable`,
      allowUndo: true,
    });
  };

  const handleExcludeShade = (mfgId: string, shadeCode: string) => {
    const codeUp = shadeCode.trim().toUpperCase();
    const cur = excludedShadesByBrand[mfgId] || [];
    if (cur.includes(codeUp)) return;
    const brandName = manufacturers.find((m) => m.id === mfgId)?.name.split(" ")[0] || "Brand";
    const next = { ...excludedShadesByBrand, [mfgId]: [...cur, codeUp] };
    void reevaluateWithInventory(excludedBrands, next, {
      noticeLabel: `${brandName} #${codeUp} marked unavailable`,
      allowUndo: true,
    });
  };

  const handleRestoreShade = (mfgId: string, shadeCode: string) => {
    const cur = excludedShadesByBrand[mfgId] || [];
    const filtered = cur.filter((c) => c !== shadeCode);
    const brandName = manufacturers.find((m) => m.id === mfgId)?.name.split(" ")[0] || "Brand";
    const next = { ...excludedShadesByBrand };
    if (filtered.length > 0) next[mfgId] = filtered;
    else delete next[mfgId];
    void reevaluateWithInventory(excludedBrands, next, {
      noticeLabel: `${brandName} #${shadeCode} restored`,
      allowUndo: true,
    });
  };

  const handleRestoreAllStock = () => {
    const targetBack = preFailoverBrandId || result?.manufacturer_id || undefined;
    void reevaluateWithInventory([], {}, {
      preferredBrandId: targetBack,
      nextPreFailover: null,
      noticeLabel: "All excluded brands and tubes restored",
      allowUndo: false,
    });
  };

  const handleResetAllBowls = async () => {
    const primaryMfgId = result?.manufacturer_id;
    if (!primaryMfgId || !assessmentData || !result) return;
    try {
      setLoading(true);
      const formResult = await evaluateFormulation({
        assessment: assessmentData,
        target_colour: targetData,
        mode: "PREFERRED_MANUFACTURER",
        manufacturer_id: primaryMfgId,
        market: "IN",
        technique: (result.technique as ApplicationTechnique) || activeTechnique || "ALL_OVER",
        mix_strategy: "AUTO",
        optimize_multi_tube: true,
        excluded_manufacturer_ids: excludedBrands.length > 0 ? excludedBrands : undefined,
        excluded_shade_codes_by_brand: Object.keys(excludedShadesByBrand).length > 0 ? excludedShadesByBrand : undefined,
      });
      persistStageBrands(primaryMfgId, {});
      setTimers({});
      setResult(formResult);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to reset bowls to primary brand.");
    } finally {
      setLoading(false);
    }
  };

  const renderFallbackBanner = () => {
    const rec = result.fallback_recommendation;
    const highMeta = result.predicted_result?.metamerism_risk === "HIGH";
    const isLabCalibrated = Boolean(result.predicted_result?.swatch_lab_calibrated);
    const closeMatchOnly =
      (rec?.tier === "BRAND_SWITCH_RECOMMENDED" && (rec.recommended_delta_e00 ?? 0) > 4.0) ||
      (rec?.tier !== "BRAND_SWITCH_RECOMMENDED" && (result.predicted_result?.predicted_delta_e00 ?? 0) > 4.0);

    if (isBlocked) return null;

    const showRec = Boolean(rec && rec.tier !== "EXACT");

    const isSwitch = rec?.tier === "BRAND_SWITCH_RECOMMENDED" && Boolean(rec.recommended_manufacturer_id);
    const isBlend = (rec?.blend_components.length ?? 0) >= 2;
    const separateDyeStage =
      result.stages.length > 1
        ? (rec?.recommended_stage_number != null
            ? result.stages.find((st) => st.stage_number === rec.recommended_stage_number)
            : undefined) ??
          result.stages.find(
            (st) =>
              st.service_type !== "LIGHTENING" &&
              !st.products.some((p) => p.product_type === "CHELATING_TREATMENT")
          )
        : undefined;

    return (
      <div className="space-y-2.5">
        {result.is_cross_brand_multi_bowl && (
          <section
            aria-label="Separate-bowl cross-brand workflow"
            className="rounded-2xl border border-sky-400/50 bg-sky-950/35 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-sky-100"
          >
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 font-black uppercase tracking-wider text-sky-200">
                  <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Separate-Bowl Cross-Brand Workflow Active
                </span>
                {result.stages.map((st) => (
                  <span
                    key={st.stage_number}
                    className="rounded-md border border-sky-400/40 bg-black/40 px-2 py-0.5 font-mono text-[10px] font-bold text-sky-100"
                  >
                    Bowl {st.stage_number}: {(st.manufacturer_name || result.manufacturer_name || "").split(" ")[0]}
                  </span>
                ))}
              </div>
              <p className="text-[11px] text-sky-200/90">
                Principle 4 Safety: Each bowl uses strictly its own brand&apos;s products and developer. Rinse thoroughly or use a fresh clean bowl &amp; whisk between brands — never mix two brands in one bowl.
              </p>
            </div>
            <button
              type="button"
              onClick={handleResetAllBowls}
              className="shrink-0 rounded-xl border border-sky-400/50 bg-sky-500/20 hover:bg-sky-500/30 px-3 py-1.5 text-[11px] font-black text-sky-100 cursor-pointer whitespace-nowrap"
            >
              Use {result.manufacturer_name?.split(" ")[0]} for All Bowls
            </button>
          </section>
        )}
        {(result.predicted_result || highMeta) && (
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            {result.predicted_result && (
              <span
                title={
                  appMode === "CHEMIST"
                    ? isLabCalibrated
                      ? "Colorimetry calibrated against spectrophotometer measurements."
                      : "Estimated with provisional Kubelka-Munk model — strand test mandatory."
                    : isLabCalibrated
                      ? "Checked on real hair swatches."
                      : "Always test on a small hidden strand before colouring all hair."
                }
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-bold shrink-0 cursor-help ${
                  isLabCalibrated
                    ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
                    : "border-neutral-700 bg-neutral-900/80 text-neutral-300"
                }`}
              >
                {isLabCalibrated ? (
                  <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                ) : (
                  <Info className="h-3 w-3 shrink-0" aria-hidden="true" />
                )}
                {appMode === "CHEMIST"
                  ? isLabCalibrated
                    ? "Lab-Calibrated Swatch"
                    : "Estimated (Provisional — Strand Test Mandatory)"
                  : isLabCalibrated
                    ? "Checked shade"
                    : "Test 1 small strand first"}
              </span>
            )}
            {highMeta && (
              <span
                title={
                  appMode === "CHEMIST"
                    ? "High metamerism shift predicted between D65 daylight and 3000K warm salon lighting."
                    : "Indoor yellow bulbs can make this colour look warmer than sunlight. Check in both lights."
                }
                className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-950/35 px-2.5 py-0.5 font-bold text-amber-200 cursor-help"
              >
                <Lightbulb className="h-3 w-3 shrink-0" aria-hidden="true" />
                {appMode === "CHEMIST" ? "Metamerism: HIGH (3000K shift)" : "Looks warmer indoors"}
              </span>
            )}
          </div>
        )}

        {showRec && rec && (() => {
          const currentBrandShort = (result.manufacturer_name || "this brand").split(" ")[0];
          const nextBrandShort = (rec.recommended_manufacturer_name || "other brand").split(" ")[0];
          const sameBrandDeltaE = rec.same_brand_delta_e00 ?? result.predicted_result?.predicted_delta_e00 ?? null;
          const sameBrandPct = deltaEToMatchPercent(sameBrandDeltaE);
          const recBrandPct = deltaEToMatchPercent(rec.recommended_delta_e00);
          const sameBrandInfo = sameBrandPct != null ? getMatchAccuracyInfo(sameBrandPct, !isChemist) : null;
          const recBrandInfo = recBrandPct != null ? getMatchAccuracyInfo(recBrandPct, !isChemist) : null;
          const sameTierHigher =
            sameBrandInfo != null &&
            recBrandInfo != null &&
            recBrandInfo.pct > sameBrandInfo.pct &&
            recBrandInfo.tier === sameBrandInfo.tier;
          const switchHeading = isChemist
            ? sameTierHigher
              ? `Higher-Accuracy Match in ${rec.recommended_manufacturer_name}`
              : recBrandInfo
                ? recBrandInfo.brandHeading(rec.recommended_manufacturer_name || nextBrandShort)
                : `Better Whole-Bowl Match in ${rec.recommended_manufacturer_name}`
            : sameTierHigher
              ? `Higher Match in ${nextBrandShort}`
              : recBrandInfo
                ? recBrandInfo.brandHeading(nextBrandShort)
                : `Stronger Option in ${nextBrandShort}`;
          const isSingleTubeAlt =
            rec.same_brand_delta_e00 != null &&
            rec.same_brand_delta_e00 <= 0.5 &&
            rec.recommended_delta_e00 != null &&
            rec.recommended_delta_e00 >= rec.same_brand_delta_e00;
          const nonLighteningStages = (result.stages ?? []).filter(
            (st) => st.service_type !== "LIGHTENING"
          );
          const primaryCountStage = nonLighteningStages.reduce(
            (best, cur) =>
              (cur.products?.length ?? 0) > (best?.products?.length ?? 0) ? cur : best,
            nonLighteningStages[0] ?? result.stages?.[0]
          );
          const actualTubeCount =
            primaryCountStage?.products?.length ||
            rec.blend_components?.length ||
            2;
          const simpleRecMessage = isSwitch
            ? isBlend
              ? `Using ${actualTubeCount} ${currentBrandShort} ${actualTubeCount === 1 ? "tube" : "tubes"} below. Or switch all to ${nextBrandShort} — never mix 2 brands in one bowl.`
              : `No exact ${currentBrandShort} tube. Switch all to ${nextBrandShort} — never mix 2 brands in one bowl.`
            : isBlend
              ? `No single ${currentBrandShort} tube matches. Use this ${actualTubeCount}-tube mix.`
              : `No exact ${currentBrandShort} tube found. Test 1 small strand first.`;

          return (
            <section
              aria-label="Brand fallback recommendation"
              className={`rounded-2xl border px-4 py-3 ${
                isSwitch
                  ? "border-sky-500/50 bg-sky-950/30 text-sky-100"
                  : isBlend
                    ? "border-emerald-500/40 bg-emerald-950/25 text-emerald-100"
                    : "border-amber-500/40 bg-amber-950/25 text-amber-100"
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider">
                      {isSwitch ? (
                        <>
                          <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            {isChemist
                              ? isSingleTubeAlt
                                ? `Single-Tube Alternative in ${rec.recommended_manufacturer_name}`
                                : switchHeading
                              : isSingleTubeAlt
                                ? `1-Tube Option in ${nextBrandShort}`
                                : switchHeading}
                          </span>
                        </>
                      ) : isBlend ? (
                        <>
                          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            {isChemist
                              ? `Same-Brand Auto-Blend (${result.manufacturer_name})`
                              : `${actualTubeCount}-Tube Mix (${currentBrandShort})`}
                          </span>
                        </>
                      ) : (
                        <>
                          <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            {isChemist
                              ? sameBrandInfo
                                ? `${sameBrandInfo.label} in ${result.manufacturer_name}`
                                : `Closest Available Shade in ${result.manufacturer_name}`
                              : sameBrandInfo
                                ? `${sameBrandInfo.label} (${currentBrandShort})`
                                : `Nearest Shade (${currentBrandShort})`}
                          </span>
                        </>
                      )}
                    </span>
                    {(sameBrandPct != null || (isSwitch && recBrandPct != null)) && (
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        {sameBrandPct != null && (
                          <span className="rounded-full border border-white/20 bg-black/40 px-2 py-0.5 font-mono text-[10px] font-bold whitespace-nowrap">
                            {currentBrandShort}: {sameBrandPct}%
                            {isChemist && rec.same_brand_delta_e00 != null
                              ? ` · ΔE₀₀ ${rec.same_brand_delta_e00.toFixed(1)}`
                              : ""}
                          </span>
                        )}
                        {isSwitch && recBrandPct != null && (
                          <span
                            className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold whitespace-nowrap ${
                              recBrandInfo?.badgeClass || "border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
                            }`}
                          >
                            {nextBrandShort}: {recBrandPct}%
                            {isChemist && rec.recommended_delta_e00 != null
                              ? ` · ΔE₀₀ ${rec.recommended_delta_e00.toFixed(1)}`
                              : ""}
                          </span>
                        )}
                      </span>
                    )}
                    {closeMatchOnly && (
                      <span className="rounded-full border border-rose-400/50 bg-rose-500/20 px-2 py-0.5 text-[10px] font-black text-rose-200">
                        {isChemist ? "Strand Test Required" : "Test strand first"}
                      </span>
                    )}
                  </div>

                  <p className="text-xs leading-relaxed text-neutral-200">
                    {isChemist ? rec.reason : simpleRecMessage}
                  </p>

                  {isChemist && isBlend && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="text-[10px] font-bold uppercase text-neutral-300">
                        {isChemist ? "Same-Brand Bowl:" : "Mix:"}
                      </span>
                      {rec.blend_components.map((comp) => (
                        <span
                          key={`${comp.shade_code}-${comp.percentage}`}
                          className="rounded-lg border border-emerald-400/40 bg-black/40 px-2 py-0.5 font-mono text-[11px] font-black text-emerald-200"
                        >
                          {comp.percentage}% {comp.shade_code} ({Number(comp.weight_grams).toFixed(1).replace(/\.0$/, "")}g)
                        </span>
                      ))}
                    </div>
                  )}

                  {isChemist && isSwitch && (
                    <p className="text-[11px] font-bold text-sky-200/90">
                      Safety Rule (Principle 4): Switching replaces the <strong>entire bowl</strong> with{" "}
                      {rec.recommended_manufacturer_name} and its matched developer — never mix two brands in one bowl.
                    </p>
                  )}
                </div>

                {isSwitch && rec.recommended_manufacturer_id && (
                  <div className="flex flex-col gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleSwitchBrandWholeBowl(rec.recommended_manufacturer_id!)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-400 hover:bg-sky-300 px-4 py-2 text-xs font-black text-neutral-950 shadow-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span>{isChemist ? `Switch Whole Bowl to ${nextBrandShort}` : `Use ${nextBrandShort}`}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </button>
                    {separateDyeStage && (
                      <button
                        type="button"
                        onClick={() =>
                          handleStageBrandChange(
                            separateDyeStage.stage_number,
                            rec.recommended_manufacturer_id!
                          )
                        }
                        className="rounded-xl border border-sky-400/60 bg-sky-500/15 hover:bg-sky-500/25 px-4 py-2 text-[11px] font-black text-sky-100 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {isChemist
                          ? `Use ${nextBrandShort} for Bowl ${separateDyeStage.stage_number} Only`
                          : `${nextBrandShort} for Bowl ${separateDyeStage.stage_number}`}
                      </button>
                    )}
                  </div>
                )}
              </div>
              {(rec.recommended_multi_bowl_pairs?.length ?? 0) > 1 && !result.is_cross_brand_multi_bowl && (
                <div className="mt-2.5 pt-2.5 border-t border-sky-500/25 flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-sky-200 mr-1">
                    {isChemist ? "Separate-Bowl Pairs (Principle 4):" : "Or use 2 clean bowls:"}
                  </span>
                  {rec.recommended_multi_bowl_pairs!.map((pair) => {
                    const pShort = pair.primary_manufacturer_name.split(" ")[0];
                    const sShort = pair.secondary_manufacturer_name.split(" ")[0];
                    const pct = deltaEToMatchPercent(pair.predicted_delta_e00);
                    return (
                      <button
                        key={`${pair.secondary_manufacturer_id}-${pair.secondary_stage_number}`}
                        type="button"
                        onClick={() =>
                          handleStageBrandChange(
                            pair.secondary_stage_number,
                            pair.secondary_manufacturer_id
                          )
                        }
                        title={`Keep ${pair.primary_manufacturer_name} for Bowl ${pair.primary_stage_number}, rinse, then use ${pair.secondary_manufacturer_name} (${pair.secondary_shades.join(", ")}) in a fresh clean bowl for Bowl ${pair.secondary_stage_number}.`}
                        className="rounded-lg border border-sky-400/40 bg-black/35 hover:bg-sky-500/25 px-2.5 py-1 text-[10px] font-bold text-sky-100 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        B{pair.primary_stage_number} {pShort} + B{pair.secondary_stage_number} {sShort}
                        {pct != null ? ` (${pct}%${isChemist ? ` · ΔE₀₀ ${pair.predicted_delta_e00.toFixed(1)}` : ""})` : ""}
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })()}
      </div>
    );
  };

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
    const porosityLabels: Record<string, string> = {
      LOW: "Hard to colour",
      NORMAL: "Normal",
      HIGH: "Dry",
      EXTREME: "Very dry",
    };
    const conditionLabels: Record<string, string> = {
      VIRGIN: "Good",
      HEALTHY: "Good",
      MODERATELY_DAMAGED: "A bit damaged",
      SEVERELY_DAMAGED: "Very damaged",
    };
    const textureLabels: Record<string, string> = {
      FINE: "Thin hair",
      MEDIUM: "Normal hair",
      COARSE_RESISTANT: "Thick hair",
    };

    const isChemist = appMode === "CHEMIST";
    const titleCase = (s: string) =>
      s
        .toLowerCase()
        .replace(/_/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase());

    const targetShade = getSalonShadeCode(
      targetData.universal_level,
      targetData.primary_tone,
      targetData.secondary_tone
    );
    const targetHex = lightPhotoShade(
      getHairPreviewShade({
        level: targetData.universal_level,
        primaryTone: targetData.primary_tone,
        secondaryTone: targetData.secondary_tone ?? null,
        intensity: targetData.tone_intensity,
        blendShades:
          targetBlend.length >= 2
            ? toBlendShadeSpecs(targetBlend, targetData.tone_intensity)
            : undefined,
      }),
      lightingMode
    ).base;
    const levelShift = targetData.universal_level - lvl;
    const shiftText =
      levelShift > 0
        ? isChemist
          ? `+${levelShift} Lift`
          : `+${levelShift} lighter`
        : levelShift < 0
          ? isChemist
            ? `${levelShift} Darken`
            : `${Math.abs(levelShift)} darker`
          : isChemist
            ? "Same Level"
            : "Same darkness";
    const strengthLabels: Record<string, string> = {
      SOFT: "Light",
      STANDARD: "Normal",
      INTENSE: "Strong",
      EXTRA_INTENSE: "Very strong",
    };
    const targetToneText = targetData.secondary_tone
      ? `${titleCase(targetData.primary_tone)} / ${titleCase(targetData.secondary_tone)}`
      : titleCase(targetData.primary_tone);

    return (
      <section
        aria-label={isChemist ? "Starting hair to target colour summary" : "Selected colour to target colour"}
        className="rounded-2xl border border-neutral-800 bg-neutral-900/70 px-3.5 py-3 flex flex-col lg:flex-row lg:items-center gap-3"
      >
        {/* Starting Hair Colour + Characteristics */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div
            className="h-9 w-9 rounded-xl border border-white/20 shrink-0 shadow-inner"
            style={{ backgroundColor: swatchHex, forcedColorAdjust: "none" }}
            title={isChemist ? `Starting Hair: L${lvl} ${levelName} (${swatchHex.toUpperCase()})` : `${levelName} (${lvl})`}
          />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-black text-white">
                {isChemist ? `L${lvl} ${levelName}` : `${levelName} (${lvl})`}
              </span>
              {isChemist && (
                <span className="text-[11px] text-neutral-400">· {titleCase(tone)}</span>
              )}
              <Link
                href="/starting-hair"
                aria-label="Change starting hair"
                className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-400 hover:text-amber-300 hover:underline ml-auto lg:ml-0"
              >
                <Pencil className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                <span>{isChemist ? "Edit" : "Change"}</span>
              </Link>
            </div>
            <div className="flex flex-wrap items-center gap-1 text-[10px] font-bold">
              <span className="rounded-md border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-neutral-200">
                {isChemist ? `Grey: ${hair.grey_percentage || 0}%` : `${hair.grey_percentage || 0}% white`}
              </span>
              <span className="rounded-md border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-neutral-200">
                {isChemist
                  ? hair.existing_artificial_colour ? "Coloured" : "Virgin"
                  : hair.existing_artificial_colour ? "Old colour" : "No old colour"}
              </span>
              {hair.is_bleached && (
                <span className="rounded-md border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                  Bleached
                </span>
              )}
              {isGreen && (
                <span className="rounded-md border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
                  {isChemist ? "Green Cast" : "Green tint"}
                </span>
              )}
              {(isChemist || hair.porosity !== "NORMAL") && (
                <span className="rounded-md border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-amber-200">
                  {isChemist ? `Porosity: ${titleCase(hair.porosity)}` : (porosityLabels[hair.porosity] || hair.porosity)}
                </span>
              )}
              <span
                className={`rounded-md border px-1.5 py-0.5 ${
                  isSevere
                    ? "border-rose-500/50 bg-rose-500/20 text-rose-200"
                    : "border-neutral-700 bg-neutral-950 text-emerald-200"
                }`}
              >
                {isChemist ? titleCase(hair.condition) : (conditionLabels[hair.condition] || hair.condition)}
              </span>
              {history.hair_texture && (isChemist || history.hair_texture !== "MEDIUM") && (
                <span className="rounded-md border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-neutral-300">
                  {isChemist ? `Caliber: ${titleCase(history.hair_texture)}` : (textureLabels[history.hair_texture] || history.hair_texture)}
                </span>
              )}
              {history.has_hard_water && (
                <span className="rounded-md border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.5 text-sky-300">
                  {isChemist ? "Hard Water" : "Hard water"}
                </span>
              )}
              {history.has_metallic_salts_or_henna && (
                <span className="rounded-md border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-rose-300">
                  Henna
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Arrow Divider */}
        <div className="flex items-center justify-center shrink-0">
          <span className="flex h-8 w-8 items-center justify-center rounded-full border border-amber-500/35 bg-amber-500/10 text-amber-400">
            <ArrowRight className="h-4 w-4 rotate-90 lg:rotate-0" aria-hidden="true" />
          </span>
        </div>

        {/* Target Colour + Characteristics */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div
            className="h-9 w-9 rounded-xl border border-amber-400/50 shrink-0 shadow-inner"
            style={{ backgroundColor: targetHex, forcedColorAdjust: "none" }}
            title={isChemist ? `Target: ${targetShade.code} ${targetShade.name} (${targetHex.toUpperCase()})` : `${targetShade.code} ${targetShade.name}`}
          />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-black text-amber-300">
                {targetBlend.length >= 2
                  ? `${targetBlend.length}-Colour Mix (${targetData.universal_level})`
                  : `${targetShade.code} ${targetShade.name}`}
              </span>
              <Link
                href="/target-colour"
                aria-label="Change target colour"
                className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-400 hover:text-amber-300 hover:underline ml-auto lg:ml-0"
              >
                <Pencil className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                <span>{isChemist ? "Edit" : "Change"}</span>
              </Link>
            </div>
            <div className="flex flex-wrap items-center gap-1 text-[10px] font-bold">
              <span className="rounded-md border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-neutral-200">
                {isChemist ? `L${targetData.universal_level} ${targetToneText}` : targetToneText}
              </span>
              <span className="rounded-md border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 text-amber-300">
                {shiftText}
              </span>
              {(isChemist || targetData.tone_intensity !== "STANDARD") && (
                <span className="rounded-md border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-neutral-300">
                  {isChemist ? titleCase(targetData.tone_intensity) : (strengthLabels[targetData.tone_intensity] || targetData.tone_intensity)}
                </span>
              )}
              {recipeMatchInfo && (
                <span
                  data-testid="recipe-match-badge"
                  title={
                    isChemist && recipeDeltaE != null
                      ? `Predicted match accuracy (ΔE₀₀ ${recipeDeltaE.toFixed(2)})`
                      : "How accurately this recipe hits the selected target colour"
                  }
                  className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 ${recipeMatchInfo.badgeClass}`}
                >
                  <Target className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                  <span>{recipeMatchInfo.badgeText}</span>
                  {isChemist && recipeDeltaE != null && (
                    <span className="font-mono opacity-85">· ΔE₀₀ {recipeDeltaE.toFixed(1)}</span>
                  )}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Active Brand */}
        <div
          data-testid="summary-brand"
          className="border-t border-neutral-800 pt-2.5 flex items-center justify-between gap-2 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-4 lg:flex-col lg:items-end lg:justify-center lg:gap-0.5 shrink-0"
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
            Brand
          </span>
          <span className="text-xs font-black text-white whitespace-nowrap">
            {result.manufacturer_name || (isChemist ? "Cross-Brand" : "Salon Professional")}
          </span>
        </div>
      </section>
    );
  };

  const renderViewSwitcher = () => (
    <div className="rounded-2xl border border-neutral-800 bg-neutral-900/80 px-4 py-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
      <div className="flex items-center gap-2.5">
        {appMode === "STYLIST" ? (
          <Scissors className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
        ) : (
          <Microscope className="h-4 w-4 text-sky-400 shrink-0" aria-hidden="true" />
        )}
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
          <Scissors className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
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
          <Microscope className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Chemist Pro</span>
        </button>
      </div>
    </div>
  );

  const renderMixAndStockControls = () => {
    const totalExcludedShades = Object.values(excludedShadesByBrand).reduce((s, arr) => s + arr.length, 0);
    const nonLightening = (result?.stages ?? []).filter((st) => st.service_type !== "LIGHTENING");
    const firstDyeStage =
      nonLightening.reduce(
        (best, cur) =>
          (cur.products?.length ?? 0) > (best?.products?.length ?? 0) ? cur : best,
        nonLightening[0] ?? result?.stages?.[0]
      ) ?? null;
    const autoTubeCount = firstDyeStage?.products?.length ?? 0;
    const firstProduct = firstDyeStage?.products?.[0];
    const devPct =
      firstDyeStage?.developer?.concentration_percent != null
        ? Number(firstDyeStage.developer.concentration_percent)
        : 6.0;
    const activePlan = result?.cross_brand_alternatives?.find(
      (p) => p.manufacturer_id === result.manufacturer_id
    );
    const autoMixLift =
      autoTubeCount >= 2 &&
      activePlan?.match_percentage != null &&
      activePlan?.single_tube_match_percentage != null &&
      activePlan.match_percentage > activePlan.single_tube_match_percentage
        ? activePlan.match_percentage - activePlan.single_tube_match_percentage
        : 0;
    return (
      <div className="space-y-2 print:hidden">
        <div className="flex flex-wrap items-center gap-1.5">
          {autoTubeCount > 0 && result?.status !== "BLOCKED" && (
            <span
              data-testid="auto-suggestion-badge"
              title="Automatically selects 1 tube when tied or best, or mixes multiple tubes when that improves match accuracy"
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-black text-amber-200 whitespace-nowrap"
            >
              <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>
                {autoTubeCount === 1
                  ? "Auto-Suggested: 1 Tube"
                  : `Auto-Suggested: ${autoTubeCount}-Tube Mix`}
              </span>
              {autoMixLift > 0 && (
                <span className="text-emerald-300 font-bold">
                  (+{autoMixLift}% vs 1 tube)
                </span>
              )}
            </span>
          )}
          <button
            type="button"
            aria-expanded={showStockPanel}
            onClick={() => setShowStockPanel((v) => !v)}
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
              excludedBrands.length > 0 || totalExcludedShades > 0
                ? "border-sky-400/60 bg-sky-950/50 text-sky-200"
                : "border-neutral-700 bg-neutral-900 text-neutral-300 hover:bg-neutral-800"
            }`}
          >
            Salon Stock
            {excludedBrands.length > 0 || totalExcludedShades > 0
              ? ` (${excludedBrands.length} brand off, ${totalExcludedShades} tube off)`
              : ""}
          </button>
          {result && result.status !== "BLOCKED" && (
            <button
              type="button"
              onClick={() => setShowStrandTestModal(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-950/30 px-2.5 py-1 text-[11px] font-bold text-sky-200 hover:bg-sky-950/60 transition-colors cursor-pointer whitespace-nowrap"
            >
              <FlaskConical className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Log Strand Test</span>
            </button>
          )}
          {updatingStock && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-950/30 px-2.5 py-1 text-[11px] font-bold text-amber-200">
              Updating recipe…
            </span>
          )}
        </div>

        {stockNotice && (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-500/40 bg-sky-950/35 px-3 py-2 text-xs text-sky-100"
          >
            <span className="min-w-0 flex-1">{stockNotice.message}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              {stockNotice.undoBrands && stockNotice.undoShades && (
                <button
                  type="button"
                  onClick={() => {
                    const ub = stockNotice.undoBrands!;
                    const us = stockNotice.undoShades!;
                    const uId = stockNotice.undoBrandId ?? undefined;
                    setStockNotice(null);
                    void reevaluateWithInventory(ub, us, { preferredBrandId: uId });
                  }}
                  className="rounded-lg border border-sky-400/50 bg-sky-500/20 px-2.5 py-0.5 text-[11px] font-black text-sky-100 hover:bg-sky-500/30 cursor-pointer"
                >
                  Undo
                </button>
              )}
              <button
                type="button"
                aria-label="Dismiss stock update notice"
                onClick={() => setStockNotice(null)}
                className="rounded-lg border border-neutral-700 bg-neutral-900 px-2 py-0.5 text-[11px] font-bold text-neutral-300 hover:text-white cursor-pointer"
              >
                ×
              </button>
            </div>
          </div>
        )}

        {showStockPanel && (
          <div className="rounded-2xl border border-neutral-800 bg-neutral-950/90 p-3 space-y-2.5 text-xs">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">
                  Available Brands (uncheck any brand you don&apos;t stock — auto-switches to next best)
                </span>
                <div className="flex items-center gap-1.5">
                  {(excludedBrands.length > 0 || totalExcludedShades > 0) && (
                    <button
                      type="button"
                      onClick={handleRestoreAllStock}
                      className="rounded-full border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 text-[9px] font-black text-amber-200 hover:bg-amber-500/25 cursor-pointer"
                    >
                      Restore All
                    </button>
                  )}
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[9px] font-bold ${
                      stockSyncStatus === "SHARED"
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                        : "border-neutral-700 bg-neutral-900 text-neutral-400"
                    }`}
                  >
                    {stockSyncStatus === "SHARED" ? "Shared across salon" : "Saved locally"}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {manufacturers.map((m) => {
                  const isAvailable = !excludedBrands.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      aria-pressed={isAvailable}
                      onClick={() => handleToggleBrandAvailability(m.id)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer transition-colors ${
                        isAvailable
                          ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                          : "border-neutral-700 bg-neutral-900 text-neutral-500 line-through"
                      }`}
                    >
                      {m.name.split(" ")[0]}
                    </button>
                  );
                })}
              </div>
            </div>
            {totalExcludedShades > 0 && (
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 block mb-1.5">
                  Out-of-Stock Tubes (click to restore)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(excludedShadesByBrand).flatMap(([mfgId, codes]) => {
                    const mName = manufacturers.find((m) => m.id === mfgId)?.name.split(" ")[0] || "Brand";
                    return codes.map((code) => (
                      <button
                        key={`${mfgId}-${code}`}
                        type="button"
                        onClick={() => handleRestoreShade(mfgId, code)}
                        className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-2 py-0.5 text-[10px] font-mono text-rose-200 hover:bg-rose-900/60 cursor-pointer"
                      >
                        {mName} #{code} ×
                      </button>
                    ));
                  })}
                </div>
              </div>
            )}
          </div>
        )}
        <LogStrandTestModal
          open={showStrandTestModal}
          onClose={() => setShowStrandTestModal(false)}
          manufacturerId={result?.manufacturer_id}
          manufacturerName={result?.manufacturer_name}
          productLine={firstProduct?.product_name?.split(" (")[0] || ""}
          shadeCode={
            firstDyeStage && firstDyeStage.products.length > 1
              ? firstDyeStage.products.map((p) => p.shade_code || p.product_name).join("+")
              : firstProduct?.shade_code || ""
          }
          shadeName={firstProduct?.shade_name || ""}
          uhcrLevel={Number(targetData.universal_level) || 7}
          primaryTone={targetData.primary_tone}
          secondaryTone={targetData.secondary_tone ?? null}
          startLevel={Number(assessmentData?.roots?.observed_level) || 7}
          developerPct={Number.isFinite(devPct) ? devPct : 6.0}
          greyPercentage={Number(assessmentData?.roots?.grey_percentage) || 0}
        />
      </div>
    );
  };

  // Visual Stylist Mode (Zero-Text & High-Visual Kitchen Workstation)
  if (appMode === "STYLIST") {
    return (
      <div className="mx-auto w-full max-w-7xl min-w-0 overflow-x-hidden px-4 py-4 sm:px-6 lg:px-8 space-y-3 pb-8">
        {/* If Blocked: Full Screen Zero-Text Hazard Stoppage */}
        {isBlocked ? (
          <>
            {renderViewSwitcher()}
            <VisualHazardModal reasons={result.warnings} />
          </>
        ) : (
          <>
            {/* Compact Unified Header: Recipe Context + Actions */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-neutral-800 pb-2.5">
              <div>
                <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2">
                  <Beaker className="h-5 w-5 text-amber-400 shrink-0" aria-hidden="true" />
                  <span>What to Mix &amp; Apply</span>
                </h1>
                <p className="text-xs text-neutral-400 mt-0.5">
                  {humanTechnique(result.technique)}
                </p>
                {targetData.notes && (
                  <p className="text-[11px] font-mono text-amber-300/90 mt-1 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-0.5 inline-block">
                    {targetData.notes}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 print:hidden">
                <button
                  type="button"
                  onClick={handleShareToWhatsApp}
                  title="Opens WhatsApp with the recipe and any safety/review warnings"
                  aria-label="Share recipe and review warnings on WhatsApp"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-3 py-1.5 text-xs font-black text-emerald-300 transition-all cursor-pointer"
                >
                  <Share2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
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
                  {copied ? (
                    <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>{copied ? "Copied!" : "Copy"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-700 bg-neutral-800 hover:bg-neutral-700 px-3 py-1.5 text-xs font-bold text-neutral-300 transition-all cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Print</span>
                </button>
              </div>
            </div>

            {copyError && (
              <p role="alert" className="rounded-xl border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
                {copyError}
              </p>
            )}

            {renderStepOneSummary()}

            {renderMixAndStockControls()}

            {renderFallbackBanner()}

            {reviewBanner}

            {/* Formulation View Tabs: Scrollable on mobile, wrapped on desktop */}
            <div
              role="tablist"
              aria-label="Formulation Workspace Views"
              className="flex w-full max-w-full min-w-0 items-center gap-1.5 sm:gap-2 border-b border-neutral-800 pb-2.5 flex-wrap"
            >
              {[
                { id: "RECIPE" as const, Icon: Beaker, label: "Recipe" },
                { id: "STEPS" as const, Icon: ListChecks, label: "Steps" },
                { id: "PROOF" as const, Icon: Sparkles, label: "Preview" },
                { id: "SUBSTITUTES" as const, Icon: ArrowLeftRight, label: "Other Brands" },
                { id: "SAFETY" as const, Icon: ShieldCheck, label: "Safety" },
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
                    <tab.Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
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
                onViewSteps={() => setFormulationTab("STEPS")}
                activeStageIdx={activeEasyStageIdx}
                batchSize={batchSize}
                onBatchSizeChange={setBatchSize}
                timers={timers}
                onTimerChange={(stage, timer) => setTimers(prev => ({ ...prev, [stage]: timer }))}
                notices={notices}
                onActiveStageChange={setActiveEasyStageIdx}
                manufacturers={manufacturers.filter((m) => !excludedBrands.includes(m.id))}
                onStageBrandChange={handleStageBrandChange}
                onExcludeShade={handleExcludeShade}
              />
            )}

            {/* Tab 2: Microscopic Hair Fiber & Strand Proof for Client */}
            {formulationTab === "PROOF" && (
              <div className="rounded-3xl border border-neutral-800 bg-neutral-900/60 p-5 sm:p-6 shadow-xl space-y-6">
                <div className="flex items-center gap-2.5 border-b border-neutral-800 pb-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30 shrink-0">
                    <Sparkles className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <HeadingTooltip
                    as="h3"
                    description="See how this colour looks in sunlight, yellow salon light, and white indoor light."
                    className="text-base sm:text-lg font-black text-white"
                  >
                    See How It Will Look
                  </HeadingTooltip>
                </div>

                <StrandColourView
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
                  predictedResult={result.predicted_result}
                  showLightingComparison
                />
              </div>
            )}

            {/* Tab 3: Other Brands */}
            {formulationTab === "SUBSTITUTES" && !isBlocked && result.stages.length > 0 && (
              <div className="w-full min-w-0 overflow-hidden space-y-2">
                {compareError && (
                  <p role="alert" className="rounded-xl border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
                    {compareError}
                  </p>
                )}
                <CrossBrandCompareTable
                  candidates={crossBrandCandidates}
                  planSummaries={result.cross_brand_alternatives}
                  targetSwatchHex={lightPhotoShade(
                    getHairPreviewShade({
                      level: targetData.universal_level,
                      primaryTone: targetData.primary_tone,
                      secondaryTone: targetData.secondary_tone ?? null,
                      intensity: targetData.tone_intensity,
                    }),
                    "DAYLIGHT"
                  ).base}
                  selectedManufacturerId={result.manufacturer_id}
                  activeProductIds={activeProductIds}
                  activeShadeIds={activeShadeIds}
                  activeShadeCodes={activeShadeCodes}
                  onSelectCandidate={handleSelectAlternativeCandidate}
                  onSelectBrandPlan={handleSwitchBrandWholeBowl}
                  simple
                />
              </div>
            )}

            {/* Tab 4: Step-by-Step Instructions & Colour Tip */}
            {formulationTab === "STEPS" && (
              <ColourAchievementSteps
                assessment={assessmentData}
                targetColour={targetData}
                formulation={result}
                simple
                showHeaderSummary={false}
                hideMetamerismAlert={result.predicted_result?.metamerism_risk === "HIGH"}
              />
            )}

            {/* Tab 5: Safety Check */}
            {formulationTab === "SAFETY" && (
              <SafetyAuditList safetyChecks={result.safety_checks} simple />
            )}

            {/* Bottom Action Dock: synced to active bowl & batch scale */}
            {(() => {
              const safeIdx = Math.min(activeEasyStageIdx, Math.max(0, result.stages.length - 1));
              const dockStage = result.stages[safeIdx] || result.stages[0];
              const scale = batchSize / 60;
              const fmtG = (g: number) => `${Math.round(g * scale * 10) / 10}g`;
              const dockShadeSummary = dockStage?.products?.length
                ? dockStage.products
                    .map((p) => `${p.shade_code || p.product_name} (${fmtG(Number(p.weight_grams) || 0)})`)
                    .join(" + ")
                : "No in-stock tube";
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
                          +{dockStage.developer.volume_in_vol}V ({fmtG(Number(dockStage.developer.weight_grams) || 0)})
                        </span>
                      )}
                      {dockStage?.development_time_minutes != null && (
                        <span className="px-2.5 py-1 rounded-lg bg-neutral-900 border border-neutral-800 text-xs font-black text-emerald-400 whitespace-nowrap hidden sm:inline">
                          Wait: {dockStage.development_time_minutes}m
                        </span>
                      )}
                    </>
                  }
                  backAction={{
                    label: "Back",
                    href: "/target-colour",
                  }}
                  nextAction={{
                    label: "Next Client",
                    href: "/starting-hair",
                  }}
                />
              );
            })()}
          </>
        )}
      </div>
    );
  }

  // Chemist Technical Mode (Clean summary + collapsible audit sections)
  const safetyPassCount = result.safety_checks.filter((c) => c.status === "PASS").length;
  const safetyHasIssues = result.safety_checks.some((c) => c.status === "BLOCKED" || c.status === "WARNING");

  return (
    <div className="mx-auto w-full max-w-7xl min-w-0 overflow-x-hidden px-4 py-4 sm:px-6 lg:px-8 space-y-3 pb-8">
      {/* Unified Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 border-b border-neutral-800 pb-2.5">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
            Technical Formulation Intelligence
          </h1>
          <p className="text-xs text-neutral-400 mt-0.5">
            Market: {result.market} · Engine v{result.engine_version}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SafetyBadge status={isBlocked ? "BLOCKED" : result.status === "ELIGIBLE_FOR_REVIEW" ? "PASS" : "WARNING"} />
          {!isBlocked && (
            <span className="rounded-lg border border-neutral-800 bg-neutral-900 px-2.5 py-1 font-mono text-[11px] text-neutral-300">
              {result.status.replace(/_/g, " ")}
            </span>
          )}
        </div>
      </div>

      {renderStepOneSummary()}

      {renderMixAndStockControls()}

      {renderFallbackBanner()}

      {reviewBanner}

      {/* Service Classification Banner */}
      <div
        className={`rounded-2xl border p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
          isBlocked
            ? "border-rose-500/50 bg-rose-950/20 text-rose-200"
            : result.service_classification === "MULTI_STAGE_PROCESS"
            ? "border-sky-500/40 bg-sky-950/20 text-sky-200"
            : "border-amber-500/40 bg-amber-950/20 text-amber-200"
        }`}
      >
        <div>
          <span className="text-[10px] uppercase font-bold tracking-wider block opacity-75">
            Service Classification
          </span>
          <HeadingTooltip
            as="h2"
            description={
              result.service_classification === "LIFTING"
                ? result.stages.length > 1 || result.technique === "BALAYAGE"
                  ? "Multi-stage lifting service combining controlled pre-lightening with tonal glazing or pre-treatment."
                  : "Single-stage oxidative depth lift on virgin hair using permanent colour and developer."
                : result.service_classification === "MULTI_STAGE_PROCESS"
                  ? "Multi-stage sequencing required: pre-lightening stage followed by tonal glazing, or divergent regional formulas."
                  : result.service_classification === "COLOUR_REMOVAL"
                    ? "Chemical colour cleansing required: existing artificial pigment cannot be lifted with permanent colour tint alone."
                    : result.service_classification === "DARKENING"
                      ? "Depth reduction service: depositing tone deeper than starting level with low developer."
                      : result.service_classification === "SAME_LEVEL_COLOURING"
                        ? "Tone enhancement or grey coverage at existing natural depth level."
                        : result.service_classification === "TONING"
                          ? "Deposit-only tonal refinement or glazing with gentle low-volume activator."
                          : result.service_classification === "NEUTRALISATION"
                            ? "Corrective counter-pigment service to cancel unwanted underlying or environmental casts."
                            : result.service_classification === "DEPOSIT"
                              ? "Gentle colour deposit service without significant natural melanin lift."
                              : result.service_classification === "UNSUPPORTED"
                                ? "Requested service falls outside supported automated rules and requires manual colourist design."
                                : result.service_classification === "INSUFFICIENT_INFORMATION"
                                  ? "Additional assessment details are needed before generating an executable formula."
                                  : ""
            }
            className="text-xl sm:text-2xl font-black text-white mt-0.5"
          >
            {result.service_classification.replace(/_/g, " ")}
          </HeadingTooltip>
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
            <Ban className="h-6 w-6 text-rose-400 shrink-0" aria-hidden="true" />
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

      {/* Safety Audit List (collapsible; auto-open on warning/block) */}
      <details open={safetyHasIssues} className="group rounded-2xl border border-neutral-800 bg-neutral-900/60 overflow-hidden">
        <summary className="cursor-pointer list-none px-4 py-3 flex items-center justify-between gap-2 text-xs sm:text-sm font-black text-white select-none hover:bg-neutral-900/90">
          <span className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>Safety Audit</span>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold border ${
              isBlocked
                ? "bg-rose-500/20 text-rose-200 border-rose-500/40"
                : safetyHasIssues
                  ? "bg-amber-500/20 text-amber-200 border-amber-500/40"
                  : "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
            }`}>
              {safetyPassCount}/{result.safety_checks.length} Pass
            </span>
          </span>
          <span className="text-[11px] text-neutral-400 group-open:rotate-180 transition-transform">▼</span>
        </summary>
        <div className="p-3 pt-0">
          <SafetyAuditList safetyChecks={result.safety_checks} />
        </div>
      </details>

      {/* Colorimetric NRP & Counter-Toner Audit (collapsible) */}
      {(result.exposed_underlying_pigment || result.counter_toner_recommendation) && (
        <details className="group rounded-2xl border border-sky-500/35 bg-sky-950/15 overflow-hidden">
          <summary className="cursor-pointer list-none px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-black text-sky-200 select-none hover:bg-sky-950/30">
            <span className="flex items-center gap-2">
              <Microscope className="h-4 w-4 text-sky-300 shrink-0" aria-hidden="true" />
              <span>Colorimetric Audit</span>
              {result.exposed_underlying_pigment && (
                <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-sky-900/60 text-sky-100 border border-sky-700/50">
                  NRP: {result.exposed_underlying_pigment}
                </span>
              )}
            </span>
            <span className="text-[11px] text-sky-300/80 group-open:rotate-180 transition-transform">▼</span>
          </summary>
          <div className="px-4 pb-3.5 text-xs text-neutral-300 leading-relaxed space-y-1">
            {result.technique && (
              <span className="block text-[11px] font-mono text-sky-200">
                Technique: {result.technique}
              </span>
            )}
            {result.exposed_underlying_pigment && (
              <span className="block">
                <strong>Natural Contributing Pigment (NRP):</strong> {result.exposed_underlying_pigment}
              </span>
            )}
            {result.counter_toner_recommendation && (
              <span className="block">
                <strong>Neutralization Protocol:</strong> {result.counter_toner_recommendation}
              </span>
            )}
          </div>
        </details>
      )}

      {/* Kubelka-Munk 38-Band Spectral & Metamerism Telemetry (collapsible) */}
      {result.predicted_result?.lab_measurement && (
        <details className="group rounded-2xl border border-sky-500/30 bg-sky-950/15 overflow-hidden">
          <summary className="cursor-pointer list-none px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-black text-sky-200 select-none hover:bg-sky-950/30">
            <span className="flex flex-wrap items-center gap-2">
              <Activity className="h-4 w-4 text-sky-300 shrink-0" aria-hidden="true" />
              <span>Spectral Audit (KM)</span>
              {result.predicted_result.predicted_delta_e00 != null && (
                <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-sky-900/60 text-sky-200 border border-sky-700/50">
                  ΔE₀₀ {result.predicted_result.predicted_delta_e00.toFixed(2)}
                </span>
              )}
              {result.predicted_result.metamerism_risk && (
                <span
                  className={`font-mono text-[10px] font-black px-2 py-0.5 rounded-full border ${
                    result.predicted_result.metamerism_risk === "HIGH"
                      ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
                      : result.predicted_result.metamerism_risk === "MODERATE"
                        ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                        : "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                  }`}
                >
                  Metamerism: {result.predicted_result.metamerism_risk}
                </span>
              )}
              {manufacturerAudit && manufacturerAudit.manufacturer_id === result.manufacturer_id && (
                <span
                  data-testid="chemist-calibration-badge"
                  title={`${manufacturerAudit.manufacturer_name}: ${manufacturerAudit.calibrated_shades} of ${manufacturerAudit.total_shades} shades calibrated against physical spectrophotometer measurements (${manufacturerAudit.product_lines_count} lines, ${manufacturerAudit.missing_core_count} missing core tones)`}
                  className={`font-mono text-[10px] font-black px-2 py-0.5 rounded-full border ${
                    manufacturerAudit.calibrated_shades === 0
                      ? "bg-amber-500/15 text-amber-200 border-amber-500/40"
                      : manufacturerAudit.calibration_coverage_pct >= 50
                        ? "bg-emerald-500/20 text-emerald-200 border-emerald-500/40"
                        : "bg-sky-500/20 text-sky-200 border-sky-500/40"
                  }`}
                >
                  {manufacturerAudit.calibrated_shades === 0
                    ? `0% Calibrated — Provisional (0/${manufacturerAudit.total_shades})`
                    : `Calibration: ${manufacturerAudit.calibrated_shades}/${manufacturerAudit.total_shades} (${manufacturerAudit.calibration_coverage_pct.toFixed(1)}%)`}
                </span>
              )}
            </span>
            <span className="text-[11px] text-sky-300/80 group-open:rotate-180 transition-transform">▼</span>
          </summary>

          <div className="px-4 pb-4 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs bg-neutral-950/60 p-3.5 rounded-lg border border-neutral-800">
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
                  Component Deltas
                </span>
                <span className="font-mono font-bold text-neutral-200">
                  {result.predicted_result.delta_l_star != null &&
                  result.predicted_result.delta_c_star != null &&
                  result.predicted_result.delta_h_star != null
                    ? `ΔL* ${result.predicted_result.delta_l_star >= 0 ? "+" : ""}${result.predicted_result.delta_l_star.toFixed(1)} · ΔC* ${result.predicted_result.delta_c_star >= 0 ? "+" : ""}${result.predicted_result.delta_c_star.toFixed(1)} · ΔH* ${result.predicted_result.delta_h_star >= 0 ? "+" : ""}${result.predicted_result.delta_h_star.toFixed(1)}`
                    : "—"}
                </span>
              </div>
              <div>
                <span className="text-neutral-500 block text-[10px] uppercase font-bold">
                  Bowl Calibration
                </span>
                <span className="font-mono font-bold text-neutral-200">
                  {result.predicted_result.calibration_coverage != null
                    ? `${Math.round(result.predicted_result.calibration_coverage * 100)}% Lab-calibrated`
                    : "0% Lab-calibrated"}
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
                <span className="font-mono font-bold text-sky-200">
                  {result.predicted_result.metamerism_d65_to_led != null
                    ? `ΔE₀₀ ${result.predicted_result.metamerism_d65_to_led.toFixed(2)}`
                    : "—"}
                </span>
              </div>
            </div>
            {result.predicted_result.illuminant_labs && (
              <div className="rounded-xl bg-black p-2.5 border border-neutral-800">
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { key: "D65", label: "D65 Daylight" },
                      { key: "A", label: "2856K Warm (A)" },
                      { key: "SALON_LED", label: "4000K Salon LED" },
                    ] as const
                  ).map(({ key, label }) => {
                    const lab = result.predicted_result.illuminant_labs?.[key];
                    if (!lab || lab.l_star == null || lab.a_star == null || lab.b_star == null) {
                      return null;
                    }
                    const hex = cielabD65ToHex(
                      Number(lab.l_star),
                      Number(lab.a_star),
                      Number(lab.b_star)
                    );
                    return (
                      <div key={key} className="space-y-1 text-center">
                        <div
                          className="h-9 w-full rounded-lg border border-white/20 shadow-sm"
                          style={{ backgroundColor: hex }}
                        />
                        <span className="block text-[10px] font-bold text-neutral-200 leading-tight">
                          {label}
                        </span>
                        <span className="block font-mono text-[9px] text-neutral-400">
                          {hex.toUpperCase()}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            <p className="text-[11px] text-neutral-400">
              Saunderson surface-corrected 380–750 nm simulation (Status:{" "}
              <span className="font-mono text-neutral-300">
                {result.predicted_result.lab_measurement.status || "PROVISIONAL"}
              </span>
              ). {result.predicted_result.guarantee_disclaimer}
            </p>
          </div>
        </details>
      )}

      {/* Executable Stages (open by default so formula is immediate) */}
      {!isBlocked && (
        <section className="space-y-3">
          <div className="flex justify-between items-center">
            <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2">
              <ClipboardList className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" /> Technical Stages
            </h2>
            <span className="text-xs font-mono text-neutral-400">
              {result.stages.length} {result.stages.length === 1 ? "Stage" : "Stages"}
            </span>
          </div>

          <StageTimeline
            stages={result.stages}
            manufacturers={manufacturers}
            onStageBrandChange={handleStageBrandChange}
            primaryManufacturerId={result.manufacturer_id}
            onExcludeShade={handleExcludeShade}
          />

          {/* Chemical Steps Roadmap (collapsible) */}
          <details className="group rounded-2xl border border-neutral-800 bg-neutral-900/60 overflow-hidden">
            <summary className="cursor-pointer list-none px-4 py-3 flex items-center justify-between gap-2 text-xs sm:text-sm font-black text-white select-none hover:bg-neutral-900/90">
              <span className="inline-flex items-center gap-2">
                <ListOrdered className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
                <span>Chemical Steps Roadmap</span>
              </span>
              <span className="text-[11px] text-neutral-400 group-open:rotate-180 transition-transform">▼</span>
            </summary>
            <div className="p-3 pt-0">
              <ColourAchievementSteps
                assessment={assessmentData}
                targetColour={targetData}
                formulation={result}
              />
            </div>
          </details>
        </section>
      )}

      {!isBlocked && result.stages.length > 0 && (
        <details className="group rounded-2xl border border-neutral-800 bg-neutral-900/60 overflow-hidden">
          <summary className="cursor-pointer list-none px-4 py-3 flex items-center justify-between gap-2 text-xs sm:text-sm font-black text-white select-none hover:bg-neutral-900/90">
            <span className="inline-flex items-center gap-2">
              <ArrowLeftRight className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
              <span>Swap Brand ({Math.min(10, crossBrandCandidates.length)} matches)</span>
            </span>
            <span className="text-[11px] text-neutral-400 group-open:rotate-180 transition-transform">▼</span>
          </summary>
          <div className="w-full min-w-0 overflow-hidden p-3 pt-0">
            <CrossBrandCompareTable
              candidates={crossBrandCandidates}
              planSummaries={result.cross_brand_alternatives}
              targetSwatchHex={lightPhotoShade(
                getHairPreviewShade({
                  level: targetData.universal_level,
                  primaryTone: targetData.primary_tone,
                  secondaryTone: targetData.secondary_tone ?? null,
                  intensity: targetData.tone_intensity,
                }),
                "DAYLIGHT"
              ).base}
              selectedManufacturerId={result.manufacturer_id}
              activeProductIds={activeProductIds}
              activeShadeIds={activeShadeIds}
              activeShadeCodes={activeShadeCodes}
              onSelectCandidate={handleSelectAlternativeCandidate}
              onSelectBrandPlan={handleSwitchBrandWholeBowl}
            />
          </div>
        </details>
      )}

      {/* Principle 4 Chemical Equivalence Boundary Warning (collapsible) */}
      <details className="rounded-xl border border-neutral-800 bg-neutral-900/40 px-4 py-2.5 text-xs text-neutral-400 group">
        <summary className="cursor-pointer list-none flex items-center justify-between text-neutral-300 font-semibold select-none">
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span>Never mix rules across brands (Principle 4)</span>
          </span>
          <span className="text-[11px] text-neutral-500 group-open:rotate-180 transition-transform">▼</span>
        </summary>
        <p className="mt-2 text-[11px] leading-relaxed">
          Similar visual colour does not establish chemical or formulation equivalence. Wella Koleston Perfect ME+ and L&apos;Oréal Majirel utilize distinct alkaline bases, developer ratios, and pigment precursors. Never combine or cross-substitute technical rules between manufacturers.
        </p>
      </details>

      {/* Bottom Action Dock */}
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
        }}
        nextAction={{
          label: "New Client Assessment",
          href: "/starting-hair",
        }}
      />
    </div>
  );
}
