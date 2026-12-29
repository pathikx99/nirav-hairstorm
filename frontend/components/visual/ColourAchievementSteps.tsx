"use client";

import React, { useMemo } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeftRight,
  Beaker,
  ClipboardList,
  Clock,
  FlaskConical,
  Info,
  ListOrdered,
  Scale,
  Zap,
} from "lucide-react";
import { HairAssessmentInput } from "../../types/assessment";
import { AppIcon } from "../AppIcon";
import { FormulationResultResponse, TargetColourInput } from "../../types/formulation";
import {
  buildPlanFromFormulation,
} from "../../services/hairStepsService";
import {
  formatRegionsLabel,
  formatStepTitle,
  humanizeWarningText,
  parseApplicationInstructions,
  simplifyTimingText,
} from "../../services/instructionFormatter";
import { HeadingTooltip } from "../HeadingTooltip";

interface ColourAchievementStepsProps {
  assessment: HairAssessmentInput | null;
  targetColour: TargetColourInput;
  formulation?: FormulationResultResponse | null;
  onProceedToFormulation?: () => void;
  className?: string;
  /** Plain-language view for Easy Mode; Chemist Mode keeps technical terminology. */
  simple?: boolean;
  /** Hide Starting -> Target bar when the page header already displays it. */
  showHeaderSummary?: boolean;
  /** Hide duplicate metamerism alert when a top advisory chip already covers it. */
  hideMetamerismAlert?: boolean;
}

export function ColourAchievementSteps({
  assessment,
  targetColour,
  formulation = null,
  onProceedToFormulation,
  className = "",
  simple = false,
  showHeaderSummary = true,
  hideMetamerismAlert = false,
}: ColourAchievementStepsProps) {
  const plan = useMemo(() => {
    if (!formulation?.stages.length || formulation.status === "BLOCKED") return null;
    return buildPlanFromFormulation(assessment, targetColour, formulation);
  }, [assessment, targetColour, formulation]);

  if (!plan) {
    return (
      <section className={`rounded-3xl border border-neutral-800 bg-neutral-900 p-5 space-y-4 ${className}`}>
        <h3 className="text-xl font-bold">Review your colour selection</h3>
        {assessment && (
          <div className="rounded-xl bg-neutral-950 p-3 text-sm">
            <strong>Starting Hair</strong>
            <p>Level {assessment.roots.observed_level} · {assessment.roots.grey_percentage}% grey</p>
            <p className="text-neutral-400">{assessment.roots.condition.replaceAll("_", " ")}</p>
          </div>
        )}
        <p>Target level {targetColour.universal_level} · {targetColour.primary_tone}</p>
        <p className="text-sm text-neutral-300">
          {formulation ? "No application steps are available. Review the safety checks." :
            "Complete Hair Check and evaluate the selected brand to see any permitted application steps."}
        </p>
        {onProceedToFormulation && !formulation && (
          <button type="button" onClick={onProceedToFormulation}
            className="rounded-xl bg-amber-500 px-5 py-3 text-sm font-bold text-black">
            {assessment ? "Evaluate colour and safety" : "Complete Hair Check"}
          </button>
        )}
      </section>
    );
  }

  const startingLevel = plan.startingLevel;
  const targetLevel = plan.targetLevel;
  const delta = plan.levelDelta;

  return (
    <div
      className={`rounded-3xl border border-neutral-800 bg-neutral-900/90 p-5 sm:p-8 shadow-2xl space-y-6 ${className}`}
    >
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-neutral-800 pb-5">
        <div>
          <span className="text-xs font-black text-amber-400 uppercase tracking-widest flex items-center gap-1.5">
            <ClipboardList className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {simple ? "Simple Step-by-Step Plan" : "Technical Service Roadmap • Step-by-Step Guide"}
          </span>
          <HeadingTooltip
            as="h3"
            description={
              simple
                ? "Simple plan from the client's hair today to the final colour."
                : "Scientific chemical pathway from client starting hair to target shade"
            }
            className="text-2xl sm:text-3xl font-black text-white tracking-tight flex items-center gap-2 mt-1"
          >
            {simple ? "How to Do This Colour" : "Steps to Achieve This Colour"}
          </HeadingTooltip>
        </div>

        <div className="flex items-center gap-2.5">
          
        </div>
      </div>

      {/* Starting Hair vs Target Colour Transformation Bar (hidden when shown above tabs) */}
      {showHeaderSummary ? (
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 rounded-2xl border border-neutral-800 bg-neutral-950/80 items-center" suppressHydrationWarning>
        {/* Starting Hair Box */}
        <div className="flex items-center gap-3" suppressHydrationWarning>
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-neutral-800 border border-neutral-700 text-white font-black text-lg" suppressHydrationWarning>
            <span suppressHydrationWarning>{startingLevel}</span>
          </div>
          <div suppressHydrationWarning>
            <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider block">
              {simple ? "Hair Today" : "Starting Base"}
            </span>
            <span className="text-sm font-black text-white block" suppressHydrationWarning>
              {simple ? `Shade ${startingLevel}` : `Level ${startingLevel}`} {plan.hasArtificialColor ? (simple ? "(Old colour)" : "(Coloured)") : (simple ? "(Natural)" : "(Virgin)")}
            </span>
            <span className="text-[11px] text-neutral-400" suppressHydrationWarning>
              {simple ? `${plan.greyPercentage}% white hair` : `Grey: ${plan.greyPercentage}%`}
            </span>
          </div>
        </div>

        {/* Center Shift Badge */}
        <div className="flex flex-col items-center justify-center text-center py-2 px-3 rounded-xl bg-neutral-900 border border-neutral-800" suppressHydrationWarning>
          <span className="text-xs font-black text-amber-400 flex items-center gap-1" suppressHydrationWarning>
            {delta > 0 ? (
              <span className="inline-flex items-center gap-1">
                <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {simple ? `${delta} shades lighter` : `+${delta} Levels Lift`}
              </span>
            ) : delta < 0 ? (
              <span className="inline-flex items-center gap-1">
                <ArrowDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {simple ? `${Math.abs(delta)} shades darker` : `${delta} Levels Darken`}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1">
                <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {simple ? "Same darkness (change colour)" : "Same Level (Tone Deposit)"}
              </span>
            )}
          </span>
          <span className="text-[10px] text-neutral-300 font-medium mt-0.5" suppressHydrationWarning>
            {plan.actionSummaryEn}
          </span>
        </div>

        {/* Target Colour Box */}
        <div className="flex items-center justify-end gap-3 text-right">
          <div>
            <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider block">
              {simple ? "Final Colour" : "Target Look"}
            </span>
            <span className="text-sm font-black text-amber-400 block font-mono">
              {simple ? `Shade ${targetLevel}` : `Level ${targetLevel}`} {targetColour.primary_tone}
              {targetColour.secondary_tone ? ` / ${targetColour.secondary_tone}` : ""}
            </span>
            <span className="text-[11px] text-neutral-400">
              {simple ? `Strength: ${targetColour.tone_intensity === "SOFT" ? "Light" : targetColour.tone_intensity === "STANDARD" ? "Normal" : "Strong"}` : `Intensity: ${targetColour.tone_intensity || "STANDARD"}`}
            </span>
          </div>
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500 text-neutral-950 font-black text-lg shadow-lg shadow-amber-500/20">
            {targetLevel}
          </div>
        </div>
      </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 font-black text-amber-300" suppressHydrationWarning>
            {delta > 0 ? (
              <>
                <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{simple ? `${delta} shades lighter` : `+${delta} Levels Lift`}</span>
              </>
            ) : delta < 0 ? (
              <>
                <ArrowDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{simple ? `${Math.abs(delta)} shades darker` : `${delta} Levels Darken`}</span>
              </>
            ) : (
              <>
                <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{simple ? "Same darkness" : "Same Level"}</span>
              </>
            )}
          </span>
        </div>
      )}

      {/* Exposed Melanin Undertone Banner (Colour Wheel Science) */}
      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div
            className="h-10 w-10 rounded-full border-2 border-white/60 shadow-md shrink-0"
            style={{ backgroundColor: plan.exposedPigment.colorHex }}
          />
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-amber-400 uppercase tracking-wider">
                {simple ? "Warm colour inside hair:" : `Exposed Undertone at Level ${targetLevel}:`}
              </span>
              <span className="text-xs font-black text-white font-mono">
                {plan.exposedPigment.pigmentNameEn}
              </span>
            </div>
            <p className="text-xs text-neutral-300 mt-0.5 leading-relaxed">
              {plan.exposedPigment.reasonEn}
            </p>
          </div>
        </div>

        <div className="sm:text-right shrink-0">
          <span className="text-[10px] text-neutral-400 uppercase font-bold block">
            {simple ? "Balances it out:" : "Colour Wheel Counteractant:"}
          </span>
          <span className="text-xs font-black text-amber-300 font-mono">
            {plan.exposedPigment.neutralizingNameEn} ({plan.exposedPigment.neutralizingShadeCode})
          </span>
        </div>
      </div>

      {/* Safety Alerts if any (skip metamerism alert if already shown above tabs) */}
      {(() => {
        const visibleAlerts = hideMetamerismAlert
          ? plan.safetyAlerts.filter((a) => !a.en.startsWith("Metamerism Advisory:"))
          : plan.safetyAlerts;
        if (visibleAlerts.length === 0) return null;
        return (
          <div className="space-y-2">
            {visibleAlerts.map((alert, idx) => (
              <div
                key={idx}
                className={`rounded-2xl border p-4 flex items-start gap-3 ${
                  alert.severity === "BLOCKED"
                    ? "border-rose-500/60 bg-rose-950/40 text-rose-200"
                    : alert.severity === "INFO"
                      ? "border-sky-500/40 bg-sky-950/25 text-sky-100"
                      : "border-amber-500/60 bg-amber-950/40 text-amber-200"
                }`}
              >
                {alert.severity === "INFO" ? (
                  <Info className="h-5 w-5 shrink-0 text-sky-300" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
                )}
                <div className="text-xs">
                  <strong className="block font-bold leading-relaxed">
                    {humanizeWarningText(alert.en, simple)}
                  </strong>
                </div>
              </div>
            ))}
          </div>
        );
      })()}

      {/* Step by Step Action Cards */}
      <div className="space-y-4">
        <h4 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
          <ListOrdered className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" /> {simple ? "Follow these steps:" : "Step-by-Step Chemical Procedure:"}
        </h4>

        {plan.steps.map((step) => {
          const parsed = parseApplicationInstructions(step.instructionEn || "");
          const isInternalRules = /^Rules:\s*/i.test(step.chemicalActionEn || "");
          const title = formatStepTitle(step.titleEn, simple);
          const timing = simplifyTimingText(step.timing, simple);
          const cleanStepLabel = (rawLabel: string) => {
            if (!simple) return rawLabel;
            const l = rawLabel.toLowerCase();
            if (l.includes("preparation")) return "Prep";
            if (l.includes("digital scale")) return "Mix";
            if (l.includes("application")) return "Apply";
            if (l.includes("processing")) return "Wait";
            if (l.includes("emulsify") || l.includes("rinse")) return "Rinse";
            return rawLabel;
          };
          const cleanStepBody = (rawBody: string) =>
            rawBody.replace(/(\d+)\.0+g\b/g, "$1g");
          const stepItems = parsed.steps.map((s) => ({
            num: s.num,
            label: cleanStepLabel(s.title),
            text: cleanStepBody(s.body),
          }));

          return (
            <div
              key={step.stepNumber}
              className={`rounded-2xl border p-4 sm:p-5 transition-all space-y-3 ${
                step.isCrucial
                  ? "border-amber-500/70 bg-neutral-950/90 ring-1 ring-amber-500/30"
                  : "border-neutral-800 bg-neutral-950/60 hover:border-neutral-700"
              }`}
            >
              {/* Step Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral-800/80 pb-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500 text-neutral-950 font-black text-sm shadow-md shrink-0">
                    {step.stepNumber}
                  </span>
                  <h5 className="text-base font-black text-white flex items-center gap-2">
                    <AppIcon name={step.icon} className="h-4 w-4 text-amber-400 shrink-0" />
                    <span>{title}</span>
                  </h5>
                </div>

                {step.isCrucial && (
                  <span className="self-start sm:self-auto px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-400 text-[10px] font-bold uppercase tracking-wider">
                    {simple ? "Important" : "Crucial Technique"}
                  </span>
                )}
              </div>

              {/* Mix / Area Pills extracted from trailing [...] metadata (omit redundant single-stage Mix shown on Recipe tab) */}
              {((!simple || plan.steps.length > 1) && parsed.mixSummary) || parsed.regionsSummary ? (
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  {(!simple || plan.steps.length > 1) && parsed.mixSummary && (
                    <span className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-amber-200 font-semibold">
                      <strong className="text-amber-400 mr-1">Mix:</strong>
                      {parsed.mixSummary}
                    </span>
                  )}
                  {parsed.regionsSummary && (
                    <span className="rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1 text-neutral-200 font-semibold">
                      <strong className="text-neutral-400 mr-1">{simple ? "Area:" : "Regions:"}</strong>
                      {formatRegionsLabel(parsed.regionsSummary)}
                    </span>
                  )}
                </div>
              ) : null}

              {/* Structured Step Checklist (full easy-to-follow details inline, no separate More details box) */}
              <div className="space-y-3 text-xs">
                {stepItems.length > 0 ? (
                  <ol className="divide-y divide-neutral-800/80 overflow-hidden rounded-2xl border border-neutral-800/90 bg-neutral-900/45">
                    {stepItems.map((item) => (
                      <li
                        key={item.num}
                        className="flex items-start gap-3 px-3.5 py-3 sm:px-4"
                      >
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 border border-emerald-500/40 text-xs font-black text-emerald-300">
                          {item.num}
                        </span>
                        <div className="min-w-0 space-y-0.5">
                          <span className="block text-xs sm:text-sm font-black text-white">
                            {item.label}
                          </span>
                          <p className="text-xs sm:text-[13px] text-neutral-300 leading-relaxed">
                            {item.text}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="rounded-xl border border-neutral-800/80 bg-neutral-900/45 px-3.5 py-3 text-neutral-200 font-medium text-sm leading-relaxed">
                    {cleanStepBody(parsed.cleanedText)}
                  </p>
                )}

                {/* Technical / Chemical Note (hide raw rule IDs in simple mode) */}
                {step.chemicalActionEn && !(simple && isInternalRules) && (
                  <div className="rounded-xl bg-neutral-900 border border-neutral-800/80 p-2.5 flex items-start gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1 text-amber-400 font-bold shrink-0">
                      {simple ? (
                        "Why:"
                      ) : (
                        <>
                          <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Chemical Action:</span>
                        </>
                      )}
                    </span>
                    <span className="text-neutral-300 leading-relaxed">{step.chemicalActionEn}</span>
                  </div>
                )}
              </div>

              {/* Step Metrics Footer: omit single-stage weights already shown on Recipe tab */}
              {(!simple || plan.steps.length > 1) && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-neutral-900 text-[11px]">
                  {step.developerRequired && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-sky-500/10 border border-sky-500/30 px-2.5 py-1 text-sky-300 font-bold font-mono">
                      <Beaker className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {simple ? "Cream:" : "Developer:"} {step.developerRequired}
                    </span>
                  )}
                  {step.mixingRatio && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/10 border border-amber-500/30 px-2.5 py-1 text-amber-300 font-bold font-mono">
                      <Scale className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {simple ? "Mix:" : "Ratio:"} {step.mixingRatio}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 rounded-lg bg-neutral-800 border border-neutral-700 px-2.5 py-1 text-neutral-300 font-bold font-mono sm:ml-auto">
                    <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {simple ? "Wait:" : "Time:"} {timing}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>

    </div>
  );
}
