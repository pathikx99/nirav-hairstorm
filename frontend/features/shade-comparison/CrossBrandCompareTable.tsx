"use client";

import React from "react";
import { ArrowLeftRight, Beaker, Check, Search, Target } from "lucide-react";
import { CandidateShadeMatch } from "../../types/manufacturer";
import { HeadingTooltip } from "../../components/HeadingTooltip";
import { getMatchAccuracyInfo } from "../../services/matchAccuracy";

interface CrossBrandCompareTableProps {
  candidates: CandidateShadeMatch[];
  selectedManufacturerId?: string | null;
  activeProductIds?: string[];
  activeShadeIds?: string[];
  activeShadeCodes?: string[];
  onSelectCandidate?: (candidate: CandidateShadeMatch) => void;
  /** Plain-language view for Easy Mode; Chemist Mode keeps full distances & UHCR metadata. */
  simple?: boolean;
}

export function CrossBrandCompareTable({
  candidates,
  selectedManufacturerId,
  activeProductIds,
  activeShadeIds,
  activeShadeCodes,
  onSelectCandidate,
  simple = false,
}: CrossBrandCompareTableProps) {
  if (!candidates || candidates.length === 0) {
    return (
      <div className="rounded-2xl border border-neutral-800 bg-neutral-900/50 p-8 text-center text-neutral-400 space-y-2">
        <Search className="mx-auto h-6 w-6 text-neutral-400" aria-hidden="true" />
        <p className="text-sm font-semibold text-white">No cross-brand candidate matches found.</p>
        <p className="text-xs text-neutral-500">Ensure manufacturer catalogues are published in market IN.</p>
      </div>
    );
  }

  // Display top 10
  const top10 = candidates.slice(0, 10);

  const getBrandBadge = (mfg: string, isCurrent: boolean) => {
    const lower = mfg.toLowerCase();
    const label = lower.includes("wella")
      ? "Wella"
      : lower.includes("l'oréal") || lower.includes("loreal")
        ? "L'Oréal"
        : lower.includes("schwarzkopf")
          ? "Schwarzkopf"
          : lower.includes("alfaparf")
            ? "Alfaparf Milano"
            : lower.includes("proads")
              ? "Proads"
              : mfg;
    return {
      label,
      className: isCurrent
        ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
        : "bg-neutral-800 text-neutral-200 border-neutral-700",
    };
  };

  return (
    <div className="w-full max-w-full min-w-0 overflow-hidden rounded-3xl border border-neutral-800 bg-neutral-900/90 shadow-2xl space-y-4">
      {/* Header */}
      <div className="border-b border-neutral-800 bg-neutral-950/80 px-4 sm:px-6 py-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
        <div>
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
            <HeadingTooltip
              as="h3"
              description={
                simple
                  ? "Tap Use This to switch the recipe to that brand."
                  : "Choose Use Formula to recalculate the recipe for this client with the selected brand."
              }
              className="text-base font-black text-white tracking-tight"
            >
              {simple ? "Same Colour in Other Brands" : "Top 10 Cross-Brand Shade Matches"}
            </HeadingTooltip>
            <span className="rounded-full bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 text-[10px] font-bold text-amber-400">
              {top10.length} {simple ? "brands" : "Available"}
            </span>
          </div>
        </div>

        {!simple && (
          <span className="rounded-xl bg-neutral-900 border border-neutral-800 px-3 py-1 text-[11px] font-mono text-neutral-300">
            UHCR Standard v1.0
          </span>
        )}
      </div>

      {/* Desktop & Tablet Table View */}
      <div
        tabIndex={0}
        role="region"
        aria-label={simple ? "Same Colour in Other Brands" : "Top 10 Cross-Brand Shade Matches"}
        className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded-b-3xl"
      >
        <table className="w-full min-w-[640px] text-left text-xs text-neutral-300">
          <thead className="border-b border-neutral-800 bg-neutral-950 text-[11px] uppercase tracking-wider text-neutral-400 font-mono">
            <tr>
              <th scope="col" className="px-4 py-3">{simple ? "#" : "# Rank"}</th>
              <th scope="col" className="px-4 py-3">{simple ? "Brand" : "Brand & Line"}</th>
              <th scope="col" className="px-4 py-3">{simple ? "Number" : "Shade Code"}</th>
              <th scope="col" className="px-4 py-3">{simple ? "Name" : "Shade Name"}</th>
              <th scope="col" className="px-4 py-3">{simple ? "Match" : "Accuracy Level"}</th>
              <th scope="col" className="px-4 py-3 text-right">{simple ? "Pick" : "Action"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-800/60">
            {top10.map((c, idx) => {
              const accuracy = c.accuracy_percentage ?? Math.max(50, Math.min(100, Math.round((1.0 - 1.25 * c.composite_distance) * 100)));
              const accStyle = getMatchAccuracyInfo(accuracy, simple);
              const matchesManufacturer = selectedManufacturerId === c.manufacturer_id;
              const brand = getBrandBadge(c.manufacturer, matchesManufacturer);
              const matchesExactShade =
                activeShadeIds && activeShadeIds.length > 0
                  ? Boolean(c.shade_id) && activeShadeIds.includes(c.shade_id!)
                  : activeShadeCodes && activeShadeCodes.length > 0
                  ? activeShadeCodes.includes((c.shade_code || "").trim().toUpperCase())
                  : !activeProductIds ||
                    activeProductIds.length === 0 ||
                    (Boolean(c.product_id) && activeProductIds.includes(c.product_id!));
              const isSelected = matchesManufacturer && matchesExactShade;

              return (
                <tr
                  key={idx}
                  className={`hover:bg-neutral-800/40 transition-colors ${
                    isSelected ? "bg-amber-500/10 border-l-2 border-l-amber-500" : ""
                  }`}
                >
                  {/* Rank */}
                  <td className="px-4 py-3.5 font-mono text-neutral-400 font-bold">
                    #{idx + 1}
                  </td>

                  {/* Brand & Line */}
                  <td className="px-4 py-3.5">
                    <span
                      className={`inline-block rounded-lg px-2.5 py-0.5 text-[11px] font-bold border ${brand.className}`}
                    >
                      {brand.label}
                    </span>
                    <span className="block text-[10px] text-neutral-400 mt-1 truncate max-w-[140px]">
                      {c.product_line}
                    </span>
                  </td>

                  {/* Verbatim Code */}
                  <td className="px-4 py-3.5 font-mono font-black text-white text-sm">
                    {c.shade_code}
                  </td>

                  {/* Shade Name & Mapping */}
                  <td className="px-4 py-3.5">
                    <span className="font-semibold text-neutral-200 block text-xs">
                      {c.shade_name}
                    </span>
                    <span className="text-[10px] text-neutral-500 font-mono">
                      Level {c.universal_mapping.level} {c.universal_mapping.primary_tone}
                      {c.universal_mapping.secondary_tone ? `/${c.universal_mapping.secondary_tone}` : ""}
                    </span>
                  </td>

                  {/* Accuracy Badge */}
                  <td className="px-4 py-3.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold ${accStyle.badgeClass}`}
                    >
                      <Target className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{accStyle.badgeText}</span>
                    </span>
                    {!simple && (
                      <span className="block text-[10px] text-neutral-400 mt-1 font-mono">
                        D = {c.composite_distance.toFixed(3)}
                        {(c.measured_delta_e00 ?? c.estimated_delta_e00) != null && (
                          <span className="ml-1.5 text-sky-400">
                            • ΔE₀₀ = {(c.measured_delta_e00 ?? c.estimated_delta_e00)!.toFixed(1)}
                            {c.measured_delta_e00 != null ? " (Measured)" : " (KM)"}
                          </span>
                        )}
                      </span>
                    )}
                  </td>

                  {/* Action */}
                  <td className="px-4 py-3.5 text-right">
                    {onSelectCandidate ? (
                      <button
                        type="button"
                        onClick={() => onSelectCandidate(c)}
                        className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-black transition-all cursor-pointer ${
                          isSelected
                            ? "bg-emerald-500 text-neutral-950 shadow-md"
                            : "bg-amber-500 hover:bg-amber-400 text-neutral-950 hover:scale-105 active:scale-95"
                        }`}
                      >
                        {isSelected ? (
                          <>
                            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{simple ? "Selected" : "Active"}</span>
                          </>
                        ) : simple ? (
                          "Use This"
                        ) : (
                          <>
                            <Beaker className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Use Formula</span>
                          </>
                        )}
                      </button>
                    ) : (
                      <span className="text-[10px] text-neutral-500 font-mono">Verified</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
