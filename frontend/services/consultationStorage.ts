import type { HairAssessmentInput } from "../types/assessment";
import type { WheelBlendSelection } from "./wheelBlendService";
import type { ApplicationTechnique, ProcessMode, TargetColourInput } from "../types/formulation";
import { TONE_DETAILS } from "../types/uhcr";

function parse(raw: string | null) {
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function validLevel(value: number) {
  return Number.isInteger(value) && value >= 1 && value <= 10;
}

function validTone(value: unknown) {
  return typeof value === "string" && Object.hasOwn(TONE_DETAILS, value);
}

export function readAssessment(raw: string | null): HairAssessmentInput | null {
  const assessment = parse(raw);
  const history = assessment?.history;
  if (!history || assessment.market !== "IN" ||
      (history.has_hard_water != null && typeof history.has_hard_water !== "boolean") ||
      (history.client_age != null && (!Number.isInteger(history.client_age) || history.client_age < 0 || history.client_age > 120)) ||
      (history.eye_area_application != null && typeof history.eye_area_application !== "boolean") ||
      (history.hair_texture != null && !["FINE", "MEDIUM", "COARSE_RESISTANT"].includes(history.hair_texture)) ||
      (history.allergy_details != null && typeof history.allergy_details !== "string") ||
      typeof history.has_allergy_history !== "boolean" ||
      typeof history.patch_test_completed_48h !== "boolean" ||
      typeof history.has_metallic_salts_or_henna !== "boolean" ||
      typeof history.has_sodium_hydroxide_relaxer !== "boolean" ||
      typeof history.scalp_condition !== "string" || !history.scalp_condition.trim() ||
      !Array.isArray(history.previous_chemical_services) ||
      !history.previous_chemical_services.every((item: unknown) => typeof item === "string")) return null;

  for (const key of ["roots", "mid_lengths", "ends"]) {
    const zone = assessment[key];
    if (!zone || zone.region !== key.toUpperCase() || !validLevel(zone.observed_level) ||
        (zone.observed_undertone != null && !validTone(zone.observed_undertone)) ||
        typeof zone.existing_artificial_colour !== "boolean" ||
        (zone.is_bleached != null && typeof zone.is_bleached !== "boolean") ||
        zone.is_on_scalp !== (key === "roots") ||
        !Number.isInteger(zone.grey_percentage) || zone.grey_percentage < 0 || zone.grey_percentage > 100 ||
        !["LOW", "NORMAL", "HIGH", "EXTREME", "UNKNOWN"].includes(zone.porosity) ||
        !["VIRGIN", "HEALTHY", "MODERATELY_DAMAGED", "SEVERELY_DAMAGED", "UNKNOWN"].includes(zone.condition)) return null;
  }
  return assessment;
}

export function readTarget(raw: string | null): TargetColourInput | null {
  const target = parse(raw);
  if (!target || (target.notes != null && typeof target.notes !== "string") || !validLevel(target.universal_level) || !validTone(target.primary_tone) ||
      (target.secondary_tone != null && !validTone(target.secondary_tone)) ||
      !["UNKNOWN", "SOFT", "STANDARD", "INTENSE", "EXTRA_INTENSE"].includes(target.tone_intensity)) return null;
  return target;
}

export function readBlend(raw: string | null): WheelBlendSelection[] {
  const items = parse(raw);
  if (!Array.isArray(items) || items.length < 2 || items.length > 3 ||
      !items.every(item => typeof item?.id === "string" && item.id.trim() &&
        (item.sectorId === undefined || typeof item.sectorId === "string") &&
        validLevel(item.level) && validTone(item.tone) &&
        (item.secondaryTone == null || validTone(item.secondaryTone)) &&
        Number.isInteger(item.percentage) && item.percentage >= 10) ||
      new Set(items.map(item => item.id)).size !== items.length ||
      items.reduce((sum, item) => sum + item.percentage, 0) !== 100) return [];
  return items;
}

export function readTechnique(raw: string | null): ApplicationTechnique | null {
  switch (raw) {
    case "ALL_OVER": case "ROOT_TOUCH_UP": case "DUAL_APPLICATION":
    case "SHADOW_ROOT": case "COLOR_MELT": case "GLOSS_TONING": case "BALAYAGE":
      return raw;
    default:
      return null;
  }
}

export function readProcessMode(raw: string | null): ProcessMode {
  return raw === "CROSS_BRAND_COMPARISON" ? raw : "PREFERRED_MANUFACTURER";
}
