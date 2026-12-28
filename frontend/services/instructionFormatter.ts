export interface ParsedInstructionStep {
  num: string;
  title: string;
  body: string;
}

export interface ParsedInstructions {
  steps: ParsedInstructionStep[];
  mixSummary: string | null;
  regionsSummary: string | null;
  cleanedText: string;
}

const STEP_REGEX = /Step\s+(\d+)\s*[•·:-]\s*([A-Z0-9 &/()-]+):\s*/g;
const BRACKET_META_REGEX = /\s*\[([^\]]+)\]\s*$/;

export function parseApplicationInstructions(raw: string): ParsedInstructions {
  const input = (raw || "").trim();
  let mainText = input;
  let mixSummary: string | null = null;
  let regionsSummary: string | null = null;

  const metaMatch = input.match(BRACKET_META_REGEX);
  if (metaMatch) {
    mainText = input.slice(0, metaMatch.index).trim();
    const parts = metaMatch[1].split(/\s*[•·|]\s*/);
    for (const part of parts) {
      const trimmed = part.trim();
      if (/^mix:/i.test(trimmed)) {
        mixSummary = trimmed.replace(/^mix:\s*/i, "").trim();
      } else if (/^regions?:/i.test(trimmed)) {
        regionsSummary = trimmed.replace(/^regions?:\s*/i, "").trim();
      }
    }
  }

  const matches = [...mainText.matchAll(STEP_REGEX)];
  if (matches.length < 2) {
    return { steps: [], mixSummary, regionsSummary, cleanedText: mainText };
  }

  const steps = matches.map((m, i) => {
    const start = (m.index ?? 0) + m[0].length;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? mainText.length) : mainText.length;
    const title = m[2]
      .trim()
      .toLowerCase()
      .replace(/\b\w/g, (c) => c.toUpperCase());
    return { num: m[1], title, body: mainText.slice(start, end).trim() };
  });

  return { steps, mixSummary, regionsSummary, cleanedText: mainText };
}

export function conciseStepCopy(
  step: ParsedInstructionStep,
  fallbackMinutes?: number
): { label: string; text: string; shortened: boolean } {
  const lowerTitle = step.title.toLowerCase();
  const lowerBody = step.body.toLowerCase();

  if (lowerTitle.includes("preparation") && lowerBody.includes("4 equal quadrants") && lowerBody.includes("barrier cream")) {
    return { label: "Prep", text: "Dry hair. 4 parts. Cream near ears.", shortened: true };
  }
  if (lowerTitle.includes("digital scale") && lowerBody.includes("tare to 0.0g")) {
    return { label: "Mix", text: "Scale to 0. Stir tube + cream.", shortened: true };
  }
  if (lowerTitle.includes("application") && lowerBody.includes("0.5 cm") && lowerBody.includes("10–15 minutes")) {
    return { label: "Apply", text: "Roots first. Ends last 10–15 min.", shortened: true };
  }
  if (lowerTitle.includes("processing") && lowerBody.includes("room temperature")) {
    const minMatch = step.body.match(/(\d+(?:\s*[–-]\s*\d+)?)\s*min/i);
    const minsText = minMatch ? `${minMatch[1].replace(/\s*-\s*/, "–")} min` : fallbackMinutes ? `${fallbackMinutes} min` : "";
    const noHeat = lowerBody.includes("do not apply artificial heat") ? " No heat." : "";
    return { label: "Wait", text: `${minsText}.${noHeat}`.trim(), shortened: Boolean(minsText) };
  }
  if (lowerTitle.includes("emulsify") && lowerBody.includes("ph-neutralizing")) {
    return { label: "Rinse", text: "Rub 2 min, wash clear.", shortened: true };
  }
  return { label: step.title, text: step.body, shortened: false };
}

export function formatStepTitle(rawTitle: string, simple: boolean): string {
  const trimmed = (rawTitle || "").trim().replace(/\.$/, "");
  if (!simple) return trimmed;
  const stageMatch = trimmed.match(/^Stage\s+\d+:\s*(.+?)(?:\s+application)?$/i);
  const core = (stageMatch ? stageMatch[1] : trimmed).trim();
  const map: Record<string, string> = {
    LIFTING: "Lighten Hair",
    DARKENING: "Go Darker",
    SAME_LEVEL_COLOURING: "Change Shade",
    TONING: "Tone & Shine",
    NEUTRALISATION: "Remove Brass / Tint",
    COLOUR_REMOVAL: "Remove Old Colour",
    DEPOSIT: "Add Colour",
    LIGHTENING: "Lighten Hair",
    PRE_TREATMENT: "Prep Wash",
    REPIGMENTATION: "Add Warm Base",
    FILLER: "Add Warm Base",
  };
  const upper = core.toUpperCase().replace(/\s+/g, "_");
  return map[upper] || core.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

export function simplifyTimingText(rawTiming: string, simple: boolean): string {
  const trimmed = (rawTiming || "").trim();
  if (!simple) return trimmed;
  const noParen = trimmed.replace(/\s*\([^)]*\)\s*/g, " ").trim();
  return noParen.replace(/without heat/i, "no heat").replace(/(\d)-(\d)/g, "$1–$2");
}

export function formatRegionsLabel(rawRegions: string): string {
  const map: Record<string, string> = {
    ROOTS: "Roots",
    MID_LENGTHS: "Middle",
    ENDS: "Ends",
  };
  return rawRegions
    .split(",")
    .map((r) => {
      const k = r.trim().toUpperCase().replace(/\s+/g, "_");
      return map[k] || r.trim().toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    })
    .join(" · ");
}
