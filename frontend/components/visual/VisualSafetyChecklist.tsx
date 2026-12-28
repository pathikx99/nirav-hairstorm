"use client";

import React from "react";
import {
  AlertTriangle,
  Ban,
  Check,
  Clock,
  Droplets,
  EyeOff,
  FlaskConical,
  Leaf,
  Microscope,
  OctagonAlert,
  Palette,
  Scissors,
  ShieldCheck,
  Stethoscope,
  TestTube2,
  Waves,
  Zap,
} from "lucide-react";
import { ClientHistoryInput } from "../../types/assessment";
import { HeadingTooltip } from "../HeadingTooltip";
import { useApp } from "../../context/AppContext";

interface VisualSafetyChecklistProps {
  history: ClientHistoryInput;
  onChange: (updated: ClientHistoryInput) => void;
}

export function VisualSafetyChecklist({
  history,
  onChange,
}: VisualSafetyChecklistProps) {
  const { mode } = useApp();
  const isChemist = mode === "CHEMIST";
  const handleToggleHenna = (val: boolean) => {
    onChange({ ...history, has_metallic_salts_or_henna: val });
  };

  const handleToggleAllergy = (val: boolean) => {
    onChange({ ...history, has_allergy_history: val });
  };

  const handleTogglePatchTest = (val: boolean) => {
    onChange({ ...history, patch_test_completed_48h: val });
  };

  const handleToggleBleach = (val: boolean) => {
    const current = history.previous_chemical_services;
    const exists = current.includes("bleach");
    const updated = val
      ? exists
        ? current
        : [...current, "bleach"]
      : current.filter((s) => s !== "bleach");
    onChange({ ...history, previous_chemical_services: updated });
  };

  const handleToggleRelaxer = (val: boolean) => {
    onChange({ ...history, has_sodium_hydroxide_relaxer: val });
  };

  const handleToggleService = (serviceKey: string, val: boolean) => {
    const current = history.previous_chemical_services;
    const exists = current.includes(serviceKey);
    const updated = val
      ? exists
        ? current
        : [...current, serviceKey]
      : current.filter((s) => s !== serviceKey);
    onChange({ ...history, previous_chemical_services: updated });
  };

  const handleScalpCondition = (condition: string) => {
    onChange({ ...history, scalp_condition: condition });
  };

  const handleHairTexture = (texture: "FINE" | "MEDIUM" | "COARSE_RESISTANT") => {
    onChange({ ...history, hair_texture: texture });
  };

  const handleToggleHardWater = (val: boolean) => {
    onChange({ ...history, has_hard_water: val });
  };

  const handleToggleUnder16 = (val: boolean) => {
    onChange({ ...history, client_age: val ? 15 : null });
  };

  const handleToggleEyeArea = (val: boolean) => {
    onChange({ ...history, eye_area_application: val });
  };

  const isUnder16 = history.client_age != null && history.client_age < 16;
  const isEyeArea = Boolean(history.eye_area_application);

  const isBleached = history.previous_chemical_services.includes("bleach");
  const isPermed = history.previous_chemical_services.includes("perm");
  const hasDirectDye = history.previous_chemical_services.includes("direct_dye");
  const hasThioStraightening = history.previous_chemical_services.includes("thio_straightening");
  const managedServiceKeys = new Set(["bleach", "perm", "direct_dye", "thio_straightening"]);
  const otherServicesText = history.previous_chemical_services
    .filter((s) => !managedServiceKeys.has(s))
    .join(", ");
  const handleOtherServicesChange = (raw: string) => {
    const kept = history.previous_chemical_services.filter((s) => managedServiceKeys.has(s));
    const extras = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    onChange({ ...history, previous_chemical_services: [...kept, ...extras] });
  };
  const activeScalp = (history.scalp_condition || "normal").toLowerCase();
  const activeTexture = history.hair_texture || "MEDIUM";
  const hasHardWater = Boolean(history.has_hard_water);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
        <div>
          <HeadingTooltip
            as="h3"
            description={isChemist ? "Select YES or NO for each client safety checkpoint" : "Tap YES or NO for each question."}
            className="text-base sm:text-lg font-black text-white flex items-center gap-2"
          >
            <ShieldCheck className="h-5 w-5 text-rose-500 shrink-0" aria-hidden="true" /> {isChemist ? "Customer Safety & Chemical History" : "Safety Questions"}
          </HeadingTooltip>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* 1. MEHENDI / HENNA CHECK */}
        <div
          className={`rounded-2xl border p-4.5 transition-all flex flex-col justify-between ${
            history.has_metallic_salts_or_henna
              ? "border-rose-500 bg-rose-500/15 ring-2 ring-rose-500"
              : "border-neutral-800 bg-neutral-900/60"
          }`}
        >
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-900/40 border border-amber-600/40 text-amber-300 shadow-inner shrink-0">
                <Leaf className="h-6 w-6" aria-hidden="true" />
              </span>
              <div>
                <span className="text-sm font-bold text-white block">
                  {isChemist ? "Henna / Herbal Colour?" : "Henna or mehendi?"}
                </span>
                {isChemist && (
                  <span className="text-xs text-amber-300 font-medium block">
                    Has the client used Henna, Mehendi, or metallic salt dyes?
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 mt-2">
            <button
              type="button"
              onClick={() => handleToggleHenna(true)}
              className={`py-3 px-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all ${
                history.has_metallic_salts_or_henna
                  ? "bg-rose-600 text-white shadow-lg ring-2 ring-rose-300 scale-[1.02]"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" /> {isChemist ? "YES (Henna Used)" : "YES"}
            </button>
            <button
              type="button"
              onClick={() => handleToggleHenna(false)}
              className={`py-3 px-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all ${
                !history.has_metallic_salts_or_henna
                  ? "bg-emerald-600 text-white shadow-lg ring-2 ring-emerald-300 scale-[1.02]"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <span>✓</span> {isChemist ? "NO (Clean Hair)" : "NO"}
            </button>
          </div>
        </div>

        {/* 2. DYE ALLERGY / ITCHING */}
        <div
          className={`rounded-2xl border p-4.5 transition-all flex flex-col justify-between ${
            history.has_allergy_history
              ? "border-rose-600 bg-rose-600/20 ring-2 ring-rose-600"
              : "border-neutral-800 bg-neutral-900/60"
          }`}
        >
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-900/40 border border-rose-600/40 text-rose-400 shadow-inner shrink-0">
                <OctagonAlert className="h-6 w-6" aria-hidden="true" />
              </span>
              <div>
                <span className="text-sm font-bold text-white block">
                  {isChemist ? "Dye Reaction / Allergy?" : "Hair dye allergy?"}
                </span>
                {isChemist && (
                  <span className="text-xs text-rose-300 font-medium block">
                    Has the client ever experienced itching, swelling, or dye allergy?
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 mt-2">
            <button
              type="button"
              onClick={() => handleToggleAllergy(true)}
              className={`py-3 px-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all ${
                history.has_allergy_history
                  ? "bg-rose-600 text-white shadow-lg ring-2 ring-rose-300 scale-[1.02]"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <OctagonAlert className="h-4 w-4 shrink-0" aria-hidden="true" /> {isChemist ? "YES (Allergy History)" : "YES"}
            </button>
            <button
              type="button"
              onClick={() => handleToggleAllergy(false)}
              className={`py-3 px-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all ${
                !history.has_allergy_history
                  ? "bg-emerald-600 text-white shadow-lg ring-2 ring-emerald-300 scale-[1.02]"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <span>✓</span> {isChemist ? "NO (No Allergy)" : "NO"}
            </button>
          </div>
        </div>

        {/* 3. PREVIOUS BLEACH / BLONDE */}
        <div
          className={`rounded-2xl border p-4.5 transition-all flex flex-col justify-between ${
            isBleached
              ? "border-amber-500 bg-amber-500/15 ring-2 ring-amber-500"
              : "border-neutral-800 bg-neutral-900/60"
          }`}
        >
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-900/40 border border-amber-600/40 text-amber-300 shadow-inner shrink-0">
                <Scissors className="h-6 w-6" aria-hidden="true" />
              </span>
              <div>
                <span className="text-sm font-bold text-white block">
                  {isChemist ? "Previous Bleach / Lightener?" : "Bleached before?"}
                </span>
                {isChemist && (
                  <span className="text-xs text-amber-300 font-medium block">
                    Has the hair been previously bleached, pre-lightened, or highlighted?
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 mt-2">
            <button
              type="button"
              onClick={() => handleToggleBleach(true)}
              className={`py-3 px-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all ${
                isBleached
                  ? "bg-amber-500 text-neutral-950 shadow-lg ring-2 ring-amber-300 scale-[1.02]"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <Scissors className="h-4 w-4 shrink-0" aria-hidden="true" /> {isChemist ? "YES (Bleached)" : "YES"}
            </button>
            <button
              type="button"
              onClick={() => handleToggleBleach(false)}
              className={`py-3 px-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all ${
                !isBleached
                  ? "bg-neutral-700 text-white shadow-lg scale-[1.02]"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <span>✓</span> {isChemist ? "NO (Unbleached)" : "NO"}
            </button>
          </div>
        </div>

        {/* 4. CHEMICAL RELAXER / REBONDING */}
        <div
          className={`rounded-2xl border p-4.5 transition-all flex flex-col justify-between ${
            history.has_sodium_hydroxide_relaxer
              ? "border-sky-500 bg-sky-500/15 ring-2 ring-sky-500"
              : "border-neutral-800 bg-neutral-900/60"
          }`}
        >
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-900/40 border border-sky-500/40 text-sky-300 shadow-inner shrink-0">
                <FlaskConical className="h-6 w-6" aria-hidden="true" />
              </span>
              <div>
                <span className="text-sm font-bold text-white block">
                  {isChemist ? "Rebonding / Chemical Relaxer?" : "Straightened / rebonded?"}
                </span>
                {isChemist && (
                  <span className="text-xs text-sky-300 font-medium block">
                    Has the client had chemical straightening, relaxing, or rebonding?
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 mt-2">
            <button
              type="button"
              onClick={() => handleToggleRelaxer(true)}
              className={`py-3 px-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all ${
                history.has_sodium_hydroxide_relaxer
                  ? "bg-sky-500 text-neutral-950 shadow-lg ring-2 ring-sky-300 scale-[1.02]"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <FlaskConical className="h-4 w-4 shrink-0" aria-hidden="true" /> {isChemist ? "YES (Relaxed / Rebonded)" : "YES"}
            </button>
            <button
              type="button"
              onClick={() => handleToggleRelaxer(false)}
              className={`py-3 px-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all ${
                !history.has_sodium_hydroxide_relaxer
                  ? "bg-neutral-700 text-white shadow-lg scale-[1.02]"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <span>✓</span> {isChemist ? "NO (Natural Texture)" : "NO"}
            </button>
          </div>
          {history.has_sodium_hydroxide_relaxer && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-sky-200 font-bold">Type:</span>
              <button
                type="button"
                aria-pressed={!hasThioStraightening}
                onClick={() => handleToggleService("thio_straightening", false)}
                className={`px-2.5 py-1 rounded-lg font-bold border transition-colors cursor-pointer ${
                  !hasThioStraightening
                    ? "bg-sky-500 text-neutral-950 border-sky-300"
                    : "bg-neutral-900 text-neutral-300 border-neutral-700"
                }`}
              >
                Lye / Guanidine (NaOH)
              </button>
              <button
                type="button"
                aria-pressed={hasThioStraightening}
                onClick={() => handleToggleService("thio_straightening", true)}
                className={`px-2.5 py-1 rounded-lg font-bold border transition-colors cursor-pointer ${
                  hasThioStraightening
                    ? "bg-sky-500 text-neutral-950 border-sky-300"
                    : "bg-neutral-900 text-neutral-300 border-neutral-700"
                }`}
              >
                Thio / Japanese Rebond
              </button>
            </div>
          )}
        </div>

        {/* 5. 48-HOUR PATCH TEST (ALLERGY ALERT TEST) */}
        <div
          className={`rounded-2xl border p-4.5 transition-all flex flex-col justify-between ${
            history.patch_test_completed_48h
              ? "border-emerald-500 bg-emerald-500/10"
              : "border-neutral-800 bg-neutral-900/60"
          }`}
        >
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-900/40 border border-emerald-600/40 text-emerald-300 shadow-inner shrink-0">
                <TestTube2 className="h-6 w-6" aria-hidden="true" />
              </span>
              <div>
                <span className="text-sm font-bold text-white block">
                  {isChemist ? "48-Hour Patch Test Done?" : "Skin test done?"}
                </span>
                {isChemist && (
                  <span className="text-xs text-emerald-300 font-medium block">
                    Has a 48-hour patch / skin allergy test been completed?
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 mt-2">
            <button
              type="button"
              onClick={() => handleTogglePatchTest(true)}
              className={`py-3 px-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all ${
                history.patch_test_completed_48h
                  ? "bg-emerald-600 text-white shadow-lg ring-2 ring-emerald-300 scale-[1.02]"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <span>✓</span> {isChemist ? "YES (Test Passed)" : "YES"}
            </button>
            <button
              type="button"
              onClick={() => handleTogglePatchTest(false)}
              className={`py-3 px-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all ${
                !history.patch_test_completed_48h
                  ? "bg-amber-600 text-white shadow-lg ring-2 ring-amber-300 scale-[1.02]"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <Clock className="h-4 w-4 shrink-0" aria-hidden="true" /> {isChemist ? "NO (Pending Test)" : "NO"}
            </button>
          </div>
        </div>

        {/* 6. SCALP CONDITION ASSESSMENT */}
        <fieldset
          className={`rounded-2xl border p-4.5 transition-all flex flex-col justify-between ${
            activeScalp === "irritated" || activeScalp === "broken_skin" || activeScalp === "abraded" || activeScalp === "inflamed"
              ? "border-rose-500 bg-rose-500/15 ring-2 ring-rose-500"
              : activeScalp === "sensitive"
                ? "border-amber-500 bg-amber-500/10"
                : "border-neutral-800 bg-neutral-900/60"
          }`}
        >
          <legend className="sr-only">Scalp Condition</legend>
          <div className="flex items-start gap-3 mb-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-900/40 border border-rose-600/40 text-rose-300 shadow-inner shrink-0">
              <Stethoscope className="h-6 w-6" aria-hidden="true" />
            </span>
            <div>
              <span className="text-sm font-bold text-white block">
                {isChemist ? "Scalp Barrier Condition" : "Skin on head"}
              </span>
              {isChemist && (
                <span className="text-xs text-neutral-300 font-medium block">
                  Compromised or broken scalp blocks on-scalp oxidative chemistry.
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 mt-2">
            {[
              { id: "normal", label: isChemist ? "Healthy" : "Good", Icon: Check, tone: "emerald" },
              { id: "sensitive", label: "Sensitive", Icon: Zap, tone: "amber" },
              { id: "irritated", label: isChemist ? "Irritated" : "Red / itchy", Icon: AlertTriangle, tone: "rose" },
              { id: "broken_skin", label: isChemist ? "Broken / Sores" : "Cut / sore", Icon: OctagonAlert, tone: "rose" },
            ].map((opt) => {
              const selected = activeScalp === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => handleScalpCondition(opt.id)}
                  className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl font-black text-xs transition-all cursor-pointer ${
                    selected
                      ? opt.tone === "rose"
                        ? "bg-rose-600 text-white shadow-lg ring-2 ring-rose-300"
                        : opt.tone === "amber"
                          ? "bg-amber-500 text-neutral-950 shadow-lg ring-2 ring-amber-300"
                          : "bg-emerald-600 text-white shadow-lg ring-2 ring-emerald-300"
                      : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                  }`}
                >
                  <opt.Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* 7. HAIR FIBER TEXTURE / CALIBER */}
        <fieldset className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-4.5 transition-all flex flex-col justify-between">
          <legend className="sr-only">Hair Fiber Caliber</legend>
          <div className="flex items-start gap-3 mb-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-900/40 border border-sky-600/40 text-sky-300 shadow-inner shrink-0">
              <Microscope className="h-6 w-6" aria-hidden="true" />
            </span>
            <div>
              <span className="text-sm font-bold text-white block">
                {isChemist ? "Strand Caliber & Resistance" : "Hair thickness"}
              </span>
              {isChemist && (
                <span className="text-xs text-sky-300 font-medium block">
                  Fine hair grabs cool ash fast; coarse hair resists lift &amp; grey coverage.
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 mt-2">
            {[
              { id: "FINE" as const, label: isChemist ? "Fine" : "Thin", hint: isChemist ? "-25% time risk" : "Fast" },
              { id: "MEDIUM" as const, label: isChemist ? "Medium" : "Normal", hint: "Standard" },
              { id: "COARSE_RESISTANT" as const, label: isChemist ? "Coarse / Resistant" : "Thick", hint: isChemist ? "Extra penetration" : "Needs more time" },
            ].map((tex) => {
              const selected = activeTexture === tex.id;
              return (
                <button
                  key={tex.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => handleHairTexture(tex.id)}
                  className={`py-2.5 px-2.5 rounded-xl font-black text-xs transition-all cursor-pointer flex flex-col items-center ${
                    selected
                      ? "bg-sky-500 text-neutral-950 shadow-lg ring-2 ring-sky-300"
                      : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                  }`}
                >
                  <span>{tex.label}</span>
                  <span className={`text-[10px] font-medium ${selected ? "text-neutral-900" : "text-neutral-400"}`}>
                    {tex.hint}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* 8. HARD WATER / MINERAL BUILDUP */}
        <fieldset
          className={`rounded-2xl border p-4.5 transition-all flex flex-col justify-between ${
            hasHardWater
              ? "border-sky-500 bg-sky-500/15 ring-1 ring-sky-400"
              : "border-neutral-800 bg-neutral-900/60"
          }`}
        >
          <legend className="sr-only">Hard Water Mineral Exposure</legend>
          <div className="flex items-start gap-3 mb-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-900/40 border border-sky-500/40 text-sky-300 shadow-inner shrink-0">
              <Droplets className="h-6 w-6" aria-hidden="true" />
            </span>
            <div>
              <span className="text-sm font-bold text-white block">
                {isChemist ? "Hard Water / Borewell Exposure?" : "Hard / borewell water?"}
              </span>
              {isChemist && (
                <span className="text-xs text-sky-300 font-medium block">
                  Triggers copper/iron metal chelation warning before bleach or lift.
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 mt-2">
            <button
              type="button"
              aria-pressed={hasHardWater}
              onClick={() => handleToggleHardWater(true)}
              className={`py-3 px-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                hasHardWater
                  ? "bg-sky-500 text-neutral-950 shadow-lg ring-2 ring-sky-300 scale-[1.02]"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <Droplets className="h-4 w-4 shrink-0" aria-hidden="true" /> {isChemist ? "YES (Hard Water)" : "YES"}
            </button>
            <button
              type="button"
              aria-pressed={!hasHardWater}
              onClick={() => handleToggleHardWater(false)}
              className={`py-3 px-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                !hasHardWater
                  ? "bg-neutral-700 text-white shadow-lg scale-[1.02]"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <span>✓</span> {isChemist ? "NO (Filtered / Soft)" : "NO"}
            </button>
          </div>
        </fieldset>

        {/* 9. CLIENT UNDER 16 CHECK */}
        <fieldset
          className={`rounded-2xl border p-4.5 transition-all flex flex-col justify-between ${
            isUnder16
              ? "border-rose-600 bg-rose-600/20 ring-2 ring-rose-600"
              : "border-neutral-800 bg-neutral-900/60"
          }`}
        >
          <legend className="sr-only">Client Age Under 16 Check</legend>
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-900/40 border border-rose-600/40 text-rose-400 shadow-inner shrink-0">
                <Ban className="h-6 w-6" aria-hidden="true" />
              </span>
              <div>
                <span className="text-sm font-bold text-white block">
                  {isChemist ? "Client Under 16 Years?" : "Under 16?"}
                </span>
                {isChemist && (
                  <span className="text-xs text-rose-300 font-medium block">
                    EU/BIS safety guidelines prohibit oxidative hair dyes under age 16.
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 mt-2">
            <button
              type="button"
              aria-pressed={isUnder16}
              onClick={() => handleToggleUnder16(true)}
              className={`py-3 px-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                isUnder16
                  ? "bg-rose-600 text-white shadow-lg ring-2 ring-rose-300 scale-[1.02]"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <Ban className="h-4 w-4 shrink-0" aria-hidden="true" /> {isChemist ? "YES (Under 16)" : "YES"}
            </button>
            <button
              type="button"
              aria-pressed={!isUnder16}
              onClick={() => handleToggleUnder16(false)}
              className={`py-3 px-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                !isUnder16
                  ? "bg-emerald-600 text-white shadow-lg ring-2 ring-emerald-300 scale-[1.02]"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <span>✓</span> {isChemist ? "NO (16+)" : "NO"}
            </button>
          </div>
        </fieldset>

        {/* 10. EYEBROWS / EYELASHES APPLICATION CHECK */}
        <fieldset
          className={`rounded-2xl border p-4.5 transition-all flex flex-col justify-between ${
            isEyeArea
              ? "border-rose-600 bg-rose-600/20 ring-2 ring-rose-600"
              : "border-neutral-800 bg-neutral-900/60"
          }`}
        >
          <legend className="sr-only">Eyebrow or Eyelash Application Check</legend>
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-900/40 border border-rose-600/40 text-rose-400 shadow-inner shrink-0">
                <EyeOff className="h-6 w-6" aria-hidden="true" />
              </span>
              <div>
                <span className="text-sm font-bold text-white block">
                  {isChemist ? "Eyebrow / Eyelash Use?" : "Eyebrows / eyelashes?"}
                </span>
                {isChemist && (
                  <span className="text-xs text-rose-300 font-medium block">
                    Oxidative hair dyes are strictly contraindicated around the eyes.
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 mt-2">
            <button
              type="button"
              aria-pressed={isEyeArea}
              onClick={() => handleToggleEyeArea(true)}
              className={`py-3 px-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                isEyeArea
                  ? "bg-rose-600 text-white shadow-lg ring-2 ring-rose-300 scale-[1.02]"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <EyeOff className="h-4 w-4 shrink-0" aria-hidden="true" /> {isChemist ? "YES (Eye Area)" : "YES"}
            </button>
            <button
              type="button"
              aria-pressed={!isEyeArea}
              onClick={() => handleToggleEyeArea(false)}
              className={`py-3 px-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                !isEyeArea
                  ? "bg-emerald-600 text-white shadow-lg ring-2 ring-emerald-300 scale-[1.02]"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <span>✓</span> {isChemist ? "NO (Scalp Hair Only)" : "NO"}
            </button>
          </div>
        </fieldset>

        {/* 11. OTHER PRIOR CHEMICAL SERVICES (PERM / DIRECT DYE) */}
        <fieldset className="md:col-span-2 rounded-2xl border border-neutral-800 bg-neutral-900/60 p-4.5 transition-all flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <legend className="sr-only">Other Chemical History</legend>
          <div className="flex items-start gap-3 md:min-w-[260px]">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-900/35 border border-amber-500/40 text-amber-300 shadow-inner shrink-0">
              <FlaskConical className="h-6 w-6" aria-hidden="true" />
            </span>
            <div>
              <span className="text-sm font-bold text-white block">
                {isChemist ? "Prior Perm or Direct Fashion Dye?" : "Perm or box dye?"}
              </span>
              {isChemist && (
                <span className="text-xs text-amber-300 font-medium block">
                  Perm hair cannot take 3+ level bleach lift; direct dyes resist standard bleach.
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 md:max-w-xl">
            <div className="grid grid-cols-2 gap-2 sm:w-56 shrink-0">
              <button
                type="button"
                aria-pressed={isPermed}
                onClick={() => handleToggleService("perm", !isPermed)}
                className={`py-2.5 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  isPermed
                    ? "bg-amber-500 text-neutral-950 shadow-lg ring-2 ring-amber-300"
                    : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                }`}
              >
                <Waves className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {isChemist ? "Cold Perm / Wave" : "Perm"}
              </button>
              <button
                type="button"
                aria-pressed={hasDirectDye}
                onClick={() => handleToggleService("direct_dye", !hasDirectDye)}
                className={`py-2.5 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  hasDirectDye
                    ? "bg-rose-500 text-white shadow-lg ring-2 ring-rose-300"
                    : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                }`}
              >
                <Palette className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {isChemist ? "Semi / Box Direct Dye" : "Box dye"}
              </button>
            </div>

            <div className="flex-1 space-y-1">
              <label
                htmlFor="other-chemical-services"
                className="text-[11px] font-bold text-neutral-300 block"
              >
                {isChemist ? "Other prior treatments (comma-separated, optional)" : "Anything else? (optional)"}
              </label>
              <input
                id="other-chemical-services"
                type="text"
                value={otherServicesText}
                onChange={(e) => handleOtherServicesChange(e.target.value)}
                placeholder="e.g. indigo, black henna, keratin, box dye"
                className="w-full rounded-xl border border-neutral-700 bg-neutral-950 px-3 py-2 text-xs text-white placeholder:text-neutral-500 focus:border-amber-400 focus:outline-none"
              />
            </div>
          </div>
        </fieldset>
      </div>
    </div>
  );
}
