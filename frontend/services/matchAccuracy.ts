export type MatchAccuracyTier =
  | "EXACT"
  | "NEAR_EXACT"
  | "STRONG"
  | "GOOD"
  | "FAIR"
  | "SLIGHT_SHIFT"
  | "OFF_TONE";

export interface MatchAccuracyInfo {
  tier: MatchAccuracyTier;
  pct: number;
  label: string;
  badgeText: string;
  badgeClass: string;
  brandHeading: (brandName: string) => string;
}

/**
 * Converts a CIEDE2000 ΔE₀₀ value into the canonical smooth perceptual Match %
 * matching backend `delta_e00_to_match_int` exactly:
 *   `100 / (1 + (ΔE₀₀ / 7.8) ^ 1.6)`
 * Reserves 100% strictly for ΔE₀₀ <= 0.05 (no artificial exact-code override).
 */
export function deltaEToMatchPercent(
  deltaE: number | null | undefined,
  options?: { exact?: boolean }
): number | null {
  void options;
  if (deltaE == null || !Number.isFinite(deltaE)) {
    return null;
  }
  const safeDeltaE = Math.max(0, deltaE);
  if (safeDeltaE <= 0.05) {
    return 100;
  }
  const pct = 100 / (1 + Math.pow(safeDeltaE / 7.8, 1.6));
  return Math.max(0, Math.min(99, Math.round(pct)));
}

export function getMatchAccuracyTier(pct: number): MatchAccuracyTier {
  if (pct >= 100) return "EXACT";
  if (pct >= 95) return "NEAR_EXACT";
  if (pct >= 88) return "STRONG";
  if (pct >= 78) return "GOOD";
  if (pct >= 65) return "FAIR";
  if (pct >= 50) return "SLIGHT_SHIFT";
  return "OFF_TONE";
}

export function getMatchAccuracyInfo(
  rawPct: number,
  simple = false
): MatchAccuracyInfo {
  const pct = Math.max(0, Math.min(100, Math.round(rawPct)));
  const tier = getMatchAccuracyTier(pct);

  switch (tier) {
    case "EXACT": {
      const label = simple ? "Exact match" : "Exact Match";
      return {
        tier,
        pct,
        label,
        badgeText: `${pct}% ${label}`,
        badgeClass: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
        brandHeading: (brand) => `${label} in ${brand}`,
      };
    }
    case "NEAR_EXACT": {
      const label = simple ? "Nearly exact" : "Near-Exact";
      return {
        tier,
        pct,
        label,
        badgeText: `${pct}% ${label}`,
        badgeClass: "bg-emerald-500/15 text-emerald-200 border-emerald-500/35",
        brandHeading: (brand) =>
          simple ? `Nearly exact in ${brand}` : `Near-Exact Match in ${brand}`,
      };
    }
    case "STRONG": {
      const label = simple ? "Strong match" : "High Accuracy";
      return {
        tier,
        pct,
        label,
        badgeText: `${pct}% ${label}`,
        badgeClass: "bg-sky-500/20 text-sky-300 border-sky-500/40",
        brandHeading: (brand) =>
          simple ? `Strong match in ${brand}` : `High-Accuracy Match in ${brand}`,
      };
    }
    case "GOOD": {
      const label = simple ? "Good match" : "Compatible";
      return {
        tier,
        pct,
        label,
        badgeText: `${pct}% ${label}`,
        badgeClass: "bg-sky-500/10 text-sky-200 border-sky-500/30",
        brandHeading: (brand) =>
          simple ? `Good match in ${brand}` : `Compatible Match in ${brand}`,
      };
    }
    case "FAIR": {
      const label = simple ? "Fair match" : "Approximate";
      return {
        tier,
        pct,
        label,
        badgeText: `${pct}% ${label}`,
        badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/35",
        brandHeading: (brand) =>
          simple ? `Fair match in ${brand}` : `Approximate Match in ${brand}`,
      };
    }
    case "SLIGHT_SHIFT": {
      const label = simple ? "Slight shift" : "Nuanced Match";
      return {
        tier,
        pct,
        label,
        badgeText: `${pct}% ${label}`,
        badgeClass: "bg-neutral-800 text-neutral-300 border-neutral-700",
        brandHeading: (brand) =>
          simple ? `Slight shift in ${brand}` : `Nuanced Match in ${brand}`,
      };
    }
    case "OFF_TONE":
    default: {
      const label = simple ? "Off-tone" : "Low Accuracy";
      return {
        tier,
        pct,
        label,
        badgeText: `${pct}% ${label}`,
        badgeClass: "bg-rose-500/15 text-rose-300 border-rose-500/40",
        brandHeading: (brand) =>
          simple ? `Different option in ${brand}` : `Low-Accuracy Option in ${brand}`,
      };
    }
  }
}
