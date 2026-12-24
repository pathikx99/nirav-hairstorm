"use client";

import React from "react";
import { ClientHistoryInput } from "../../types/assessment";

interface VisualSafetyChecklistProps {
  history: ClientHistoryInput;
  onChange: (updated: ClientHistoryInput) => void;
}

export function VisualSafetyChecklist({
  history,
  onChange,
}: VisualSafetyChecklistProps) {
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
          <h3 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
            <span className="text-rose-500">🛡️</span> Customer Safety & Chemical History
          </h3>
          <p className="text-xs text-neutral-400 mt-0.5">
            Select YES or NO for each client safety checkpoint
          </p>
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
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-900/40 border border-amber-600/40 text-2xl shadow-inner">
                🌿
              </span>
              <div>
                <span className="text-sm font-bold text-white block">
                  Henna / Herbal Colour?
                </span>
                <span className="text-xs text-amber-300 font-medium block">
                  Has the client used Henna, Mehendi, or metallic salt dyes?
                </span>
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
              <span>⚠️</span> YES (Henna Used)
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
              <span>✓</span> NO (Clean Hair)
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
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-900/40 border border-rose-600/40 text-2xl shadow-inner">
                🛑
              </span>
              <div>
                <span className="text-sm font-bold text-white block">
                  Dye Reaction / Allergy?
                </span>
                <span className="text-xs text-rose-300 font-medium block">
                  Has the client ever experienced itching, swelling, or dye allergy?
                </span>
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
              <span>🛑</span> YES (Allergy History)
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
              <span>✓</span> NO (No Allergy)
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
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-900/40 border border-amber-600/40 text-2xl shadow-inner">
                ✂️
              </span>
              <div>
                <span className="text-sm font-bold text-white block">
                  Previous Bleach / Lightener?
                </span>
                <span className="text-xs text-amber-300 font-medium block">
                  Has the hair been previously bleached, pre-lightened, or highlighted?
                </span>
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
              <span>✂️</span> YES (Bleached)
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
              <span>✓</span> NO (Unbleached)
            </button>
          </div>
        </div>

        {/* 4. CHEMICAL RELAXER / REBONDING */}
        <div
          className={`rounded-2xl border p-4.5 transition-all flex flex-col justify-between ${
            history.has_sodium_hydroxide_relaxer
              ? "border-indigo-500 bg-indigo-500/15 ring-2 ring-indigo-500"
              : "border-neutral-800 bg-neutral-900/60"
          }`}
        >
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-900/40 border border-indigo-600/40 text-2xl shadow-inner">
                🧴
              </span>
              <div>
                <span className="text-sm font-bold text-white block">
                  Rebonding / Chemical Relaxer?
                </span>
                <span className="text-xs text-indigo-300 font-medium block">
                  Has the client had chemical straightening, relaxing, or rebonding?
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 mt-2">
            <button
              type="button"
              onClick={() => handleToggleRelaxer(true)}
              className={`py-3 px-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all ${
                history.has_sodium_hydroxide_relaxer
                  ? "bg-indigo-600 text-white shadow-lg ring-2 ring-indigo-300 scale-[1.02]"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <span>🧴</span> YES (Relaxed / Rebonded)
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
              <span>✓</span> NO (Natural Texture)
            </button>
          </div>
          {history.has_sodium_hydroxide_relaxer && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-indigo-200 font-bold">Type:</span>
              <button
                type="button"
                aria-pressed={!hasThioStraightening}
                onClick={() => handleToggleService("thio_straightening", false)}
                className={`px-2.5 py-1 rounded-lg font-bold border transition-colors cursor-pointer ${
                  !hasThioStraightening
                    ? "bg-indigo-500 text-white border-indigo-300"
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
                    ? "bg-indigo-500 text-white border-indigo-300"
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
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-900/40 border border-emerald-600/40 text-2xl shadow-inner">
                👂
              </span>
              <div>
                <span className="text-sm font-bold text-white block">
                  48-Hour Patch Test Done?
                </span>
                <span className="text-xs text-emerald-300 font-medium block">
                  Has a 48-hour patch / skin allergy test been completed?
                </span>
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
              <span>✓</span> YES (Test Passed)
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
              <span>⏳</span> NO (Pending Test)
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
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-900/40 border border-rose-600/40 text-2xl shadow-inner shrink-0">
              🩺
            </span>
            <div>
              <span className="text-sm font-bold text-white block">
                Scalp Barrier Condition
              </span>
              <span className="text-xs text-neutral-300 font-medium block">
                Compromised or broken scalp blocks on-scalp oxidative chemistry.
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 mt-2">
            {[
              { id: "normal", label: "✓ Healthy", tone: "emerald" },
              { id: "sensitive", label: "⚡ Sensitive", tone: "amber" },
              { id: "irritated", label: "⚠️ Irritated", tone: "rose" },
              { id: "broken_skin", label: "🛑 Broken / Sores", tone: "rose" },
            ].map((opt) => {
              const selected = activeScalp === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => handleScalpCondition(opt.id)}
                  className={`py-2.5 px-3 rounded-xl font-black text-xs transition-all cursor-pointer ${
                    selected
                      ? opt.tone === "rose"
                        ? "bg-rose-600 text-white shadow-lg ring-2 ring-rose-300"
                        : opt.tone === "amber"
                          ? "bg-amber-500 text-neutral-950 shadow-lg ring-2 ring-amber-300"
                          : "bg-emerald-600 text-white shadow-lg ring-2 ring-emerald-300"
                      : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* 7. HAIR FIBER TEXTURE / CALIBER */}
        <fieldset className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-4.5 transition-all flex flex-col justify-between">
          <legend className="sr-only">Hair Fiber Caliber</legend>
          <div className="flex items-start gap-3 mb-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-900/40 border border-sky-600/40 text-2xl shadow-inner shrink-0">
              🔬
            </span>
            <div>
              <span className="text-sm font-bold text-white block">
                Strand Caliber &amp; Resistance
              </span>
              <span className="text-xs text-sky-300 font-medium block">
                Fine hair grabs cool ash fast; coarse hair resists lift &amp; grey coverage.
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 mt-2">
            {[
              { id: "FINE" as const, label: "Fine", hint: "-25% time risk" },
              { id: "MEDIUM" as const, label: "Medium", hint: "Standard" },
              { id: "COARSE_RESISTANT" as const, label: "Coarse / Resistant", hint: "Extra penetration" },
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
              ? "border-cyan-500 bg-cyan-500/15 ring-1 ring-cyan-400"
              : "border-neutral-800 bg-neutral-900/60"
          }`}
        >
          <legend className="sr-only">Hard Water Mineral Exposure</legend>
          <div className="flex items-start gap-3 mb-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-900/40 border border-cyan-600/40 text-2xl shadow-inner shrink-0">
              💧
            </span>
            <div>
              <span className="text-sm font-bold text-white block">
                Hard Water / Borewell Exposure?
              </span>
              <span className="text-xs text-cyan-300 font-medium block">
                Triggers copper/iron metal chelation warning before bleach or lift.
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 mt-2">
            <button
              type="button"
              aria-pressed={hasHardWater}
              onClick={() => handleToggleHardWater(true)}
              className={`py-3 px-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                hasHardWater
                  ? "bg-cyan-500 text-neutral-950 shadow-lg ring-2 ring-cyan-300 scale-[1.02]"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <span>💧</span> YES (Hard Water)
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
              <span>✓</span> NO (Filtered / Soft)
            </button>
          </div>
        </fieldset>

        {/* 9. OTHER PRIOR CHEMICAL SERVICES (PERM / DIRECT DYE) */}
        <fieldset className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-4.5 transition-all flex flex-col justify-between">
          <legend className="sr-only">Other Chemical History</legend>
          <div className="flex items-start gap-3 mb-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-purple-900/40 border border-purple-600/40 text-2xl shadow-inner shrink-0">
              🧪
            </span>
            <div>
              <span className="text-sm font-bold text-white block">
                Prior Perm or Direct Fashion Dye?
              </span>
              <span className="text-xs text-purple-300 font-medium block">
                Perm hair cannot take 3+ level bleach lift; direct dyes resist standard bleach.
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 mt-2">
            <button
              type="button"
              aria-pressed={isPermed}
              onClick={() => handleToggleService("perm", !isPermed)}
              className={`py-2.5 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                isPermed
                  ? "bg-purple-600 text-white shadow-lg ring-2 ring-purple-300"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <span>🌀</span> {isPermed ? "✓ Cold Perm / Wave" : "Cold Perm / Wave"}
            </button>
            <button
              type="button"
              aria-pressed={hasDirectDye}
              onClick={() => handleToggleService("direct_dye", !hasDirectDye)}
              className={`py-2.5 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                hasDirectDye
                  ? "bg-fuchsia-600 text-white shadow-lg ring-2 ring-fuchsia-300"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              <span>🎨</span> {hasDirectDye ? "✓ Semi / Box Direct Dye" : "Semi / Box Direct Dye"}
            </button>
          </div>

          <div className="mt-3 pt-2.5 border-t border-neutral-800 space-y-1">
            <label
              htmlFor="other-chemical-services"
              className="text-[11px] font-bold text-neutral-300 block"
            >
              Other prior treatments (comma-separated, optional)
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
        </fieldset>
      </div>
    </div>
  );
}
