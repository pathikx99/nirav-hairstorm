import { ToneFamily, ToneIntensity, UniversalLevel } from "../types/uhcr";
import { BlendShadeSpec, getHairPreviewShade } from "./hairColorimetryService";

export interface WheelBlendSelection {
  id: string;
  sectorId?: string;
  level: UniversalLevel;
  tone: ToneFamily;
  secondaryTone: ToneFamily | null;
  percentage: number;
}

export function getSelectionSectorId(
  item: Pick<WheelBlendSelection, "id" | "sectorId">
): string {
  return item.sectorId ?? item.id.split("@L")[0].split("#")[0];
}

export function makeBlendSelectionId(
  sectorId: string,
  level: UniversalLevel
): string {
  return `${sectorId}@L${level}`;
}

export function setWheelBlendSlotLevel(
  items: WheelBlendSelection[],
  targetIndex: number,
  newLevel: UniversalLevel
): WheelBlendSelection[] {
  if (targetIndex < 0 || targetIndex >= items.length) return items;
  const target = items[targetIndex];
  const secId = getSelectionSectorId(target);
  const baseId = makeBlendSelectionId(secId, newLevel);
  const collision = items.some((item, idx) => idx !== targetIndex && item.id === baseId);
  const nextId = collision ? `${baseId}#${targetIndex + 1}` : baseId;

  return items.map((item, idx) =>
    idx === targetIndex
      ? { ...item, id: nextId, sectorId: secId, level: newLevel }
      : item
  );
}

export function distributeEqualPercentages(count: number): number[] {
  if (count <= 1) return [100];
  if (count === 2) return [50, 50];
  return [34, 33, 33];
}

export function rebalanceProportionally(items: WheelBlendSelection[]): WheelBlendSelection[] {
  if (items.length === 0) return [];
  if (items.length === 1) return [{ ...items[0], percentage: 100 }];

  const minEach = 10;
  const sanitizedPcts = items.map((item) =>
    Number.isFinite(item.percentage) ? Math.max(0, item.percentage) : 0
  );
  const total = sanitizedPcts.reduce((sum, p) => sum + p, 0);
  if (total <= 0) {
    const equal = distributeEqualPercentages(items.length);
    return items.map((item, idx) => ({ ...item, percentage: equal[idx] ?? 0 }));
  }

  const maxSingle = 100 - (items.length - 1) * minEach;
  const allocated: number[] = [];
  let running = 0;

  for (let i = 0; i < items.length - 1; i++) {
    const remainingSlots = items.length - 1 - i;
    const maxHere = Math.min(maxSingle, 100 - running - remainingSlots * minEach);
    const raw = Math.round((sanitizedPcts[i] / total) * 100);
    const clamped = Math.max(minEach, Math.min(maxHere, raw));
    allocated.push(clamped);
    running += clamped;
  }

  allocated.push(100 - running);
  return items.map((item, idx) => ({ ...item, percentage: allocated[idx] }));
}

export function toggleWheelBlendSelection(
  current: WheelBlendSelection[],
  candidate: Omit<WheelBlendSelection, "percentage">,
  maxItems = 3
): WheelBlendSelection[] {
  const existingIdx = current.findIndex((item) => item.id === candidate.id);

  if (existingIdx !== -1) {
    if (current.length <= 1) {
      return current;
    }
    const remaining = current.filter((_, idx) => idx !== existingIdx);
    return rebalanceProportionally(remaining);
  }

  if (current.length < maxItems) {
    const nextList = [...current, { ...candidate, percentage: 0 }];
    const equal = distributeEqualPercentages(nextList.length);
    return nextList.map((item, idx) => ({ ...item, percentage: equal[idx] ?? 0 }));
  }

  // When already at max (3), swap the 3rd slot while keeping existing ratios
  return current.map((item, idx) =>
    idx === maxItems - 1 ? { ...candidate, percentage: item.percentage } : item
  );
}

export function replaceWheelBlendSlot(
  items: WheelBlendSelection[],
  targetIndex: number,
  candidate: Omit<WheelBlendSelection, "percentage">
): WheelBlendSelection[] {
  if (targetIndex < 0 || targetIndex >= items.length) {
    return items;
  }
  const secId = getSelectionSectorId(candidate);
  const baseId = candidate.id || makeBlendSelectionId(secId, candidate.level);
  const collision = items.some((item, idx) => idx !== targetIndex && item.id === baseId);
  const nextId = collision ? `${baseId}#${targetIndex + 1}` : baseId;

  return items.map((item, idx) =>
    idx === targetIndex
      ? {
          id: nextId,
          sectorId: secId,
          level: candidate.level,
          tone: candidate.tone,
          secondaryTone: candidate.secondaryTone,
          percentage: item.percentage,
        }
      : item
  );
}

export function areWheelBlendsEqual(
  a: WheelBlendSelection[],
  b: WheelBlendSelection[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      getSelectionSectorId(x) !== getSelectionSectorId(y) ||
      x.level !== y.level ||
      x.tone !== y.tone ||
      (x.secondaryTone ?? null) !== (y.secondaryTone ?? null) ||
      x.percentage !== y.percentage
    ) {
      return false;
    }
  }
  return true;
}

export function setWheelBlendSlotPercentage(
  items: WheelBlendSelection[],
  targetIndex: number,
  requestedPct: number
): WheelBlendSelection[] {
  if (items.length <= 1) {
    return items.map((item) => ({ ...item, percentage: 100 }));
  }
  if (targetIndex < 0 || targetIndex >= items.length) {
    return items;
  }

  const minEach = 10;
  const maxTarget = 100 - (items.length - 1) * minEach;
  const safeRequested = Number.isFinite(requestedPct)
    ? requestedPct
    : Number.isFinite(items[targetIndex].percentage)
      ? items[targetIndex].percentage
      : Math.round(100 / items.length);
  const targetPct = Math.max(minEach, Math.min(maxTarget, Math.round(safeRequested)));
  const remaining = 100 - targetPct;

  const otherIndices = items
    .map((_, idx) => idx)
    .filter((idx) => idx !== targetIndex);

  if (otherIndices.length === 1) {
    const otherIdx = otherIndices[0];
    return items.map((item, idx) =>
      idx === targetIndex
        ? { ...item, percentage: targetPct }
        : idx === otherIdx
          ? { ...item, percentage: remaining }
          : item
    );
  }

  const [idxA, idxB] = otherIndices;
  const sumOthers = items[idxA].percentage + items[idxB].percentage;
  const rawA =
    sumOthers > 0
      ? Math.round((items[idxA].percentage / sumOthers) * remaining)
      : Math.round(remaining / 2);
  const pctA = Math.max(minEach, Math.min(remaining - minEach, rawA));
  const pctB = remaining - pctA;

  return items.map((item, idx) => {
    if (idx === targetIndex) return { ...item, percentage: targetPct };
    if (idx === idxA) return { ...item, percentage: pctA };
    if (idx === idxB) return { ...item, percentage: pctB };
    return item;
  });
}

export function applyBlendRatioPreset(
  items: WheelBlendSelection[],
  preset: number[]
): WheelBlendSelection[] {
  if (items.length !== preset.length) return items;
  const mapped = items.map((item, idx) => ({ ...item, percentage: preset[idx] }));
  return rebalanceProportionally(mapped);
}

export function computeWheelBlendVector(
  items: WheelBlendSelection[],
  angleLookup: Record<string, number> = {}
): {
  ux: number;
  uy: number;
  magnitude: number;
  resultantAngleDeg: number;
  oppositeAngleDeg: number;
  isNeutralized: boolean;
} {
  let ux = 0;
  let uy = 0;

  for (const item of items) {
    const w = item.percentage / 100;
    const secId = getSelectionSectorId(item);
    const isNatural = secId === "sector-natural" || (item.tone === "NATURAL" && !item.secondaryTone);
    if (isNatural) continue;

    const angle = angleLookup?.[secId] ?? 0;
    const rad = ((angle - 90) * Math.PI) / 180;
    ux += w * Math.cos(rad);
    uy += w * Math.sin(rad);
  }

  const magnitude = Math.hypot(ux, uy);
  const isNeutralized = magnitude < 0.12;
  const rawDeg = (Math.atan2(uy, ux) * 180) / Math.PI + 90;
  const resultantAngleDeg = isNeutralized ? 0 : ((Math.round(rawDeg) % 360) + 360) % 360;
  const oppositeAngleDeg = (resultantAngleDeg + 180) % 360;

  return {
    ux,
    uy,
    magnitude,
    resultantAngleDeg,
    oppositeAngleDeg,
    isNeutralized,
  };
}

export function toBlendShadeSpecs(
  items: WheelBlendSelection[],
  intensity: ToneIntensity = "STANDARD"
): BlendShadeSpec[] {
  return items.map((item) => ({
    level: item.level,
    primaryTone: item.tone,
    secondaryTone: item.secondaryTone,
    intensity,
    weight: item.percentage / 100,
  }));
}

export function computeGramsBreakdown(
  items: WheelBlendSelection[],
  totalBowlGrams = 60
): number[] {
  if (items.length === 0) return [];
  if (items.length === 1) return [totalBowlGrams];

  const grams: number[] = [];
  let used = 0;
  for (let i = 0; i < items.length - 1; i++) {
    const g = Math.round((items[i].percentage / 100) * totalBowlGrams);
    grams.push(g);
    used += g;
  }
  grams.push(Math.max(0, totalBowlGrams - used));
  return grams;
}

export interface WheelBlendSummary {
  level: UniversalLevel;
  primaryTone: ToneFamily;
  secondaryTone: ToneFamily | null;
  intensity: ToneIntensity;
  customColor: string;
  notes: string;
  grams: number[];
  isMultiBlend: boolean;
}

export function summarizeWheelBlend(
  items: WheelBlendSelection[],
  intensity: ToneIntensity = "STANDARD",
  totalBowlGrams = 60
): WheelBlendSummary {
  if (items.length === 0) {
    const fallbackShade = getHairPreviewShade({ level: 7, primaryTone: "NATURAL", intensity });
    return {
      level: 7,
      primaryTone: "NATURAL",
      secondaryTone: null,
      intensity,
      customColor: fallbackShade.base,
      notes: "",
      grams: [totalBowlGrams],
      isMultiBlend: false,
    };
  }

  const grams = computeGramsBreakdown(items, totalBowlGrams);

  if (items.length === 1) {
    const only = items[0];
    const shade = getHairPreviewShade({
      level: only.level,
      primaryTone: only.tone,
      secondaryTone: only.secondaryTone,
      intensity,
    });
    return {
      level: only.level,
      primaryTone: only.tone,
      secondaryTone: only.secondaryTone,
      intensity,
      customColor: shade.base,
      notes: "",
      grams,
      isMultiBlend: false,
    };
  }

  const sorted = [...items].sort((a, b) => b.percentage - a.percentage);
  const dominant = sorted[0];
  const distinctSecond = sorted.find((entry) => entry.tone !== dominant.tone) ?? null;

  const avgLevelRaw = items.reduce(
    (sum, item) => sum + item.level * (item.percentage / 100),
    0
  );
  const level = Math.max(1, Math.min(10, Math.round(avgLevelRaw))) as UniversalLevel;

  const blendedShade = getHairPreviewShade({
    level,
    primaryTone: dominant.tone,
    secondaryTone: distinctSecond ? distinctSecond.tone : dominant.secondaryTone,
    intensity,
    blendShades: toBlendShadeSpecs(items, intensity),
  });

  const partsText = items
    .map((item, idx) => `${item.percentage}% L${item.level} ${item.tone}${item.secondaryTone ? `/${item.secondaryTone}` : ""} (${grams[idx]}g)`)
    .join(" + ");

  return {
    level,
    primaryTone: dominant.tone,
    secondaryTone: distinctSecond ? distinctSecond.tone : dominant.secondaryTone,
    intensity,
    customColor: blendedShade.base,
    notes: `Custom Wheel Mix (${totalBowlGrams}g): ${partsText}`,
    grams,
    isMultiBlend: true,
  };
}
