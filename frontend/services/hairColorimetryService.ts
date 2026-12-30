import { ToneFamily, ToneIntensity, UniversalLevel } from "../types/uhcr";

export interface HairColorimetryResult {
  level: UniversalLevel;
  primaryTone: ToneFamily;
  secondaryTone: ToneFamily | null;
  baseHex: string;
  shadowHex: string;
  highlightHex: string;
  gradient: string;
  sheenIntensity: number; // 0 to 1
  undertoneSummaryEn: string;
  undertoneSummaryHi: string;
  reactionSpeechEn: string;
  reactionSpeechHi: string;
}

// Universal Melanin Depth Lightness & Desaturation Curves
// At low levels (1-3), melanin absorbs ~80-90% of light, dampening tone vibrancy.
// At mid levels (4-6), rich tones emerge.
// At level 7-8, maximum chromatic reflect is visible.
// At level 9-10, high lightness dilutes tones into pastel/translucent pigments.

interface ToneColorCurve {
  hueDeg: number;
  // Per-level (1 to 10) RGB calibration (base, shadow, highlight)
  levels: Record<UniversalLevel, { base: string; shadow: string; highlight: string }>;
}

export const TONE_CURVES: Record<ToneFamily, ToneColorCurve> = {
  NATURAL: {
    hueDeg: 30,
    levels: {
      // L1 anchored to neutral jet black (no Wella 1/0 lab reading yet); L2-L10 base kept on CM-26dG lab anchors.
      1: { base: "#1f1e1d", shadow: "#101010", highlight: "#363536" },
      2: { base: "#302b28", shadow: "#141313", highlight: "#434242" },
      3: { base: "#3e342d", shadow: "#1c1612", highlight: "#54473d" },
      4: { base: "#503f32", shadow: "#261b13", highlight: "#6b5443" },
      5: { base: "#654d39", shadow: "#332419", highlight: "#84664e" },
      6: { base: "#7c5f43", shadow: "#493726", highlight: "#947251" },
      7: { base: "#967652", shadow: "#5b4731", highlight: "#ae8b63" },
      8: { base: "#b49265", shadow: "#735c3e", highlight: "#cba777" },
      9: { base: "#cdb086", shadow: "#8b7657", highlight: "#e0c397" },
      10: { base: "#ddc9a7", shadow: "#a49377", highlight: "#ebd8b9" },
    },
  },

  GOLD: {
    hueDeg: 55,
    levels: {
      1: { base: "#292620", shadow: "#191814", highlight: "#343129" },
      2: { base: "#302b24", shadow: "#1e1b16", highlight: "#3d372e" },
      3: { base: "#3f3527", shadow: "#272118", highlight: "#514432" },
      4: { base: "#52412b", shadow: "#33281b", highlight: "#695337" },
      5: { base: "#695030", shadow: "#41321e", highlight: "#86663d" },
      6: { base: "#816239", shadow: "#503d23", highlight: "#a57d49" },
      7: { base: "#9c7a45", shadow: "#63491f", highlight: "#cdaa79" },
      8: { base: "#bb9856", shadow: "#745e35", highlight: "#efc36e" },
      9: { base: "#d1b376", shadow: "#826f49", highlight: "#e9ca8a" },
      10: { base: "#e1cb9a", shadow: "#8c7e5f", highlight: "#fce5b1" },
    },
  },

  COPPER: {
    hueDeg: 25,
    levels: {
      1: { base: "#2a221f", shadow: "#1a1513", highlight: "#362c28" },
      2: { base: "#312622", shadow: "#1e1815", highlight: "#3f312c" },
      3: { base: "#412c26", shadow: "#281b18", highlight: "#533831" },
      4: { base: "#563529", shadow: "#352119", highlight: "#6e4434" },
      5: { base: "#6f412d", shadow: "#45281c", highlight: "#8e533a" },
      6: { base: "#895035", shadow: "#553221", highlight: "#af6644" },
      7: { base: "#ab6440", shadow: "#703a1d", highlight: "#da9370" },
      8: { base: "#d07a4f", shadow: "#814c31", highlight: "#ff9c65" },
      9: { base: "#e2946e", shadow: "#8c5c44", highlight: "#fba981" },
      10: { base: "#edaf92", shadow: "#936c5b", highlight: "#ffc6a8" },
    },
  },

  RED: {
    hueDeg: 350,
    levels: {
      1: { base: "#2c2220", shadow: "#1c1312", highlight: "#332927" },
      2: { base: "#352526", shadow: "#231516", highlight: "#3d2c2d" },
      3: { base: "#462c2a", shadow: "#311917", highlight: "#503532" },
      4: { base: "#603330", shadow: "#451c1a", highlight: "#6d3d3a" },
      5: { base: "#7d3d37", shadow: "#5b201c", highlight: "#8d4943" },
      6: { base: "#974c3f", shadow: "#6f2a1f", highlight: "#aa5b4d" },
      7: { base: "#b85e4c", shadow: "#883525", highlight: "#cf705c" },
      8: { base: "#e0735c", shadow: "#a7422e", highlight: "#fc886f" },
      9: { base: "#f29079", shadow: "#b35945", highlight: "#ffa890" },
      10: { base: "#fcae99", shadow: "#b8715e", highlight: "#ffcab3" },
    },
  },

  VIOLET: {
    hueDeg: 280,
    levels: {
      1: { base: "#272328", shadow: "#181619", highlight: "#322d33" },
      2: { base: "#2e2733", shadow: "#1d1820", highlight: "#3b3241" },
      3: { base: "#3b2d3e", shadow: "#251c26", highlight: "#4c3a4f" },
      4: { base: "#4c344a", shadow: "#2f202e", highlight: "#61435f" },
      5: { base: "#603f5a", shadow: "#3c2738", highlight: "#7b5173" },
      6: { base: "#754e65", shadow: "#49303f", highlight: "#966481" },
      7: { base: "#8c617b", shadow: "#573c4c", highlight: "#b37c9d" },
      8: { base: "#a6789e", shadow: "#674a62", highlight: "#d49aca" },
      9: { base: "#bd97ba", shadow: "#755e73", highlight: "#d3abd0" },
      10: { base: "#d1b6d1", shadow: "#827182", highlight: "#eaceea" },
    },
  },

  MAHOGANY: {
    hueDeg: 320,
    levels: {
      1: { base: "#2a2124", shadow: "#1a1416", highlight: "#362a2e" },
      2: { base: "#32252c", shadow: "#1f171b", highlight: "#402f38" },
      3: { base: "#412b33", shadow: "#281b20", highlight: "#533741" },
      4: { base: "#55333b", shadow: "#352025", highlight: "#6d414c" },
      5: { base: "#6b3e46", shadow: "#42262b", highlight: "#894f5a" },
      6: { base: "#844d4f", shadow: "#523031", highlight: "#a96365" },
      7: { base: "#a05f60", shadow: "#633b3c", highlight: "#cd7a7b" },
      8: { base: "#c17476", shadow: "#784849", highlight: "#f79497" },
      9: { base: "#d89093", shadow: "#86595b", highlight: "#f0a4a7" },
      10: { base: "#e8aeb0", shadow: "#906c6d", highlight: "#ffc5c7" },
    },
  },

  ASH: {
    hueDeg: 210,
    levels: {
      1: { base: "#272624", shadow: "#181816", highlight: "#32312e" },
      2: { base: "#2d2c2c", shadow: "#1c1b1b", highlight: "#3a3838" },
      3: { base: "#393533", shadow: "#232120", highlight: "#494441" },
      4: { base: "#49403a", shadow: "#2d2824", highlight: "#5d524a" },
      5: { base: "#5b4e45", shadow: "#38302b", highlight: "#746458" },
      6: { base: "#706050", shadow: "#453c32", highlight: "#8f7b66" },
      7: { base: "#867862", shadow: "#544938", highlight: "#b4a691" },
      8: { base: "#9e967b", shadow: "#625d4c", highlight: "#cac09d" },
      9: { base: "#b7b39a", shadow: "#716f5f", highlight: "#cec9af" },
      10: { base: "#cecdb7", shadow: "#807f71", highlight: "#e8e6cf" },
    },
  },

  PEARL: {
    hueDeg: 240,
    levels: {
      1: { base: "#262527", shadow: "#181718", highlight: "#312f32" },
      2: { base: "#2c2b32", shadow: "#1b1b1f", highlight: "#383740" },
      3: { base: "#37333c", shadow: "#222025", highlight: "#46414d" },
      4: { base: "#453d47", shadow: "#2b262c", highlight: "#584e5b" },
      5: { base: "#544a56", shadow: "#342e35", highlight: "#6c5f6e" },
      6: { base: "#675c61", shadow: "#40393c", highlight: "#84767c" },
      7: { base: "#7b7377", shadow: "#4c474a", highlight: "#9d9398" },
      8: { base: "#90919a", shadow: "#595a5f", highlight: "#b8bac5" },
      9: { base: "#aaafb8", shadow: "#696c72", highlight: "#c0c5cf" },
      10: { base: "#c5c9d0", shadow: "#7a7d81", highlight: "#dee2e9" },
    },
  },

  GREEN: {
    hueDeg: 140,
    levels: {
      1: { base: "#242624", shadow: "#161816", highlight: "#2e312e" },
      2: { base: "#282d2c", shadow: "#191c1b", highlight: "#333a38" },
      3: { base: "#313633", shadow: "#1e2120", highlight: "#3f4541" },
      4: { base: "#3c413a", shadow: "#252824", highlight: "#4d534a" },
      5: { base: "#485045", shadow: "#2d322b", highlight: "#5c6658" },
      6: { base: "#596250", shadow: "#373d32", highlight: "#727d66" },
      7: { base: "#6a7c62", shadow: "#424d3d", highlight: "#889f7d" },
      8: { base: "#7b9f7a", shadow: "#4c634c", highlight: "#9dcc9c" },
      9: { base: "#98bb9a", shadow: "#5e745f", highlight: "#add2af" },
      10: { base: "#b6d2b7", shadow: "#718271", highlight: "#ceeccf" },
    },
  },

  BEIGE: {
    hueDeg: 40,
    levels: {
      1: { base: "#282523", shadow: "#191716", highlight: "#332f2d" },
      2: { base: "#2f2b2a", shadow: "#1d1b1a", highlight: "#3c3736" },
      3: { base: "#3d3430", shadow: "#26201e", highlight: "#4e433d" },
      4: { base: "#4f3f36", shadow: "#312721", highlight: "#655145" },
      5: { base: "#624d3f", shadow: "#3d3027", highlight: "#7d6351" },
      6: { base: "#795f49", shadow: "#4b3b2d", highlight: "#9b7a5d" },
      7: { base: "#927759", shadow: "#5b4a37", highlight: "#bb9872" },
      8: { base: "#ad946e", shadow: "#6b5c44", highlight: "#ddbd8d" },
      9: { base: "#c5b08d", shadow: "#7a6d57", highlight: "#ddc6a2" },
      10: { base: "#d9c9ac", shadow: "#877d6b", highlight: "#f3e2c4" },
    },
  },

  BLUE: {
    hueDeg: 220,
    levels: {
      1: { base: "#222528", shadow: "#151719", highlight: "#2c2f33" },
      2: { base: "#262b34", shadow: "#181b20", highlight: "#313743" },
      3: { base: "#2e333f", shadow: "#1d2027", highlight: "#3b4151" },
      4: { base: "#373c4c", shadow: "#22252f", highlight: "#464d61" },
      5: { base: "#41495d", shadow: "#282d3a", highlight: "#535d77" },
      6: { base: "#4e5a68", shadow: "#303840", highlight: "#647385" },
      7: { base: "#5b727f", shadow: "#38474f", highlight: "#7492a3" },
      8: { base: "#6493a5", shadow: "#3e5b66", highlight: "#80bcd3" },
      9: { base: "#81b2c2", shadow: "#506e78", highlight: "#95c8d9" },
      10: { base: "#a6cbd8", shadow: "#677e86", highlight: "#bde4f2" },
    },
  },

  YELLOW: {
    hueDeg: 60,
    levels: {
      1: { base: "#29251f", shadow: "#191713", highlight: "#342f28" },
      2: { base: "#302a22", shadow: "#1e1a15", highlight: "#3d362c" },
      3: { base: "#3f3425", shadow: "#272017", highlight: "#51432f" },
      4: { base: "#534028", shadow: "#332819", highlight: "#6a5233" },
      5: { base: "#6a4f2c", shadow: "#42311b", highlight: "#886538" },
      6: { base: "#836133", shadow: "#513c20", highlight: "#a87c41" },
      7: { base: "#a17a3e", shadow: "#644c26", highlight: "#ce9c4f" },
      8: { base: "#c79a4b", shadow: "#7b5f2e", highlight: "#ffc560" },
      9: { base: "#dbb36c", shadow: "#886f43", highlight: "#f4ca80" },
      10: { base: "#e9c991", shadow: "#907d5a", highlight: "#ffe3a8" },
    },
  },

  ORANGE: {
    hueDeg: 20,
    levels: {
      1: { base: "#2b211d", shadow: "#1b1412", highlight: "#372a25" },
      2: { base: "#332520", shadow: "#201714", highlight: "#412f29" },
      3: { base: "#432c23", shadow: "#2a1b16", highlight: "#56382d" },
      4: { base: "#593625", shadow: "#372117", highlight: "#72452f" },
      5: { base: "#734229", shadow: "#472919", highlight: "#935434" },
      6: { base: "#8d512f", shadow: "#57321d", highlight: "#b4683c" },
      7: { base: "#ad6438", shadow: "#6b3e23", highlight: "#dd8048" },
      8: { base: "#d67c44", shadow: "#854d2a", highlight: "#ff9f57" },
      9: { base: "#e99462", shadow: "#905c3d", highlight: "#f8a975" },
      10: { base: "#f4af85", shadow: "#976c52", highlight: "#fdc69a" },
    },
  },

  PINK: {
    hueDeg: 335,
    levels: {
      1: { base: "#2a2126", shadow: "#1a1418", highlight: "#362a31" },
      2: { base: "#322430", shadow: "#1f161e", highlight: "#402e3d" },
      3: { base: "#422a3a", shadow: "#291a24", highlight: "#54364a" },
      4: { base: "#573145", shadow: "#361e2b", highlight: "#6f3f58" },
      5: { base: "#6f3b52", shadow: "#452533", highlight: "#8e4c69" },
      6: { base: "#874a5c", shadow: "#542e39", highlight: "#ad5f76" },
      7: { base: "#a45c70", shadow: "#663945", highlight: "#d2768f" },
      8: { base: "#c7718c", shadow: "#7b4657", highlight: "#ff91b3" },
      9: { base: "#dc8da8", shadow: "#885768", highlight: "#f4a1bd" },
      10: { base: "#eaabc2", shadow: "#916a78", highlight: "#fbc2da" },
    },
  },

  MIXED: {
    hueDeg: 300,
    levels: {
      1: { base: "#211f20", shadow: "#181617", highlight: "#323031" },
      2: { base: "#2f282c", shadow: "#201b1e", highlight: "#433c40" },
      3: { base: "#3d3039", shadow: "#2a1f26", highlight: "#544750" },
      4: { base: "#4f3848", shadow: "#362330", highlight: "#6a5363" },
      5: { base: "#63425b", shadow: "#43283c", highlight: "#82627a" },
      6: { base: "#7a4f71", shadow: "#502f4a", highlight: "#9e7695" },
      7: { base: "#916189", shadow: "#5e3958", highlight: "#bc8eb3" },
      8: { base: "#a67ba0", shadow: "#6a4865", highlight: "#d9b0d2" },
      9: { base: "#ba99b5", shadow: "#745a70", highlight: "#f5d6f0" },
      10: { base: "#cbb5c8", shadow: "#7c6b79", highlight: "#e3cce0" },
    },
  },

  UNKNOWN: {
    hueDeg: 0,
    levels: {
      1: { base: "#1f1f1f", shadow: "#161616", highlight: "#303030" },
      2: { base: "#2c2c2c", shadow: "#1e1e1e", highlight: "#404040" },
      3: { base: "#363636", shadow: "#232323", highlight: "#4e4e4e" },
      4: { base: "#424242", shadow: "#2b2b2b", highlight: "#5f5f5f" },
      5: { base: "#525252", shadow: "#343434", highlight: "#737373" },
      6: { base: "#656565", shadow: "#3e3e3e", highlight: "#8c8c8c" },
      7: { base: "#7c7c7c", shadow: "#4c4c4c", highlight: "#ababab" },
      8: { base: "#989898", shadow: "#5c5c5c", highlight: "#d0d0d0" },
      9: { base: "#b4b4b4", shadow: "#6c6c6c", highlight: "#f3f3f3" },
      10: { base: "#cbcbcb", shadow: "#797979", highlight: "#f3f3f3" },
    },
  },
};

/**
 * Exposed underlying pigment (NRP) progression calibrated for display-accurate
 * eumelanin/pheomelanin readability (strictly L*-monotonic, no crushed black
 * L1–L3 and no green-shifted L10 yellow highlight).
 */
const EXPOSED_PIGMENT: Record<UniversalLevel, { base: string; name: string; toneFamily: ToneFamily }> = {
  1: { base: "#1d1514", name: "Dark Red-Violet / Black", toneFamily: "NATURAL" },
  2: { base: "#281915", name: "Darkest Red-Brown", toneFamily: "NATURAL" },
  3: { base: "#3a1e16", name: "Deep Red", toneFamily: "RED" },
  4: { base: "#572517", name: "Red", toneFamily: "RED" },
  5: { base: "#7c3417", name: "Red-Orange", toneFamily: "COPPER" },
  6: { base: "#a54f20", name: "Orange", toneFamily: "COPPER" },
  7: { base: "#c47429", name: "Yellow-Orange", toneFamily: "GOLD" },
  8: { base: "#d99d38", name: "Yellow (Gold)", toneFamily: "YELLOW" },
  9: { base: "#e6c360", name: "Pale Yellow", toneFamily: "YELLOW" },
  10: { base: "#f4e3ac", name: "Very Pale Yellow", toneFamily: "YELLOW" },
};

export function getUndertoneColor(level: UniversalLevel) {
  const lvl = (Math.max(1, Math.min(10, level)) || 7) as UniversalLevel;
  const pigment = EXPOSED_PIGMENT[lvl] ?? EXPOSED_PIGMENT[7];
  return {
    ...pigment,
    referenceColour: true,
    shadow: adjustLightness(pigment.base, 0.72),
    highlight: adjustLightness(pigment.base, 1.18),
    nameHi: pigment.name,
  };
}

// Existing compound preview for a shade without a chart anchor.
const COMPOUND_PREVIEW_SWATCHES: Readonly<Record<string, readonly [string, string, string]>> = {
  "7-RED-GOLD": ["#ab6743", "#703c22", "#da9673"],
};

export interface BlendShadeSpec {
  level: UniversalLevel;
  primaryTone: ToneFamily;
  secondaryTone?: ToneFamily | null;
  intensity?: ToneIntensity;
  weight: number;
}

export interface HairShadeSpec {
  level: UniversalLevel;
  primaryTone: ToneFamily;
  secondaryTone?: ToneFamily | null;
  intensity?: ToneIntensity;
  customColor?: string;
  isBleached?: boolean;
  blendShades?: BlendShadeSpec[];
}

export const STARTING_HAIR_NATURAL_PALETTE: Readonly<
  Record<UniversalLevel, { base: string; shadow: string; highlight: string }>
> = {
  // Derived from consensus of the 3 salon natural-level charts (neutral daylight, no muddy L7-L10 crush).
  1: { base: "#121212", shadow: "#070707", highlight: "#2b2a2a" }, // L*  5.5, a*  0.0, b*  0.0
  2: { base: "#1e1a18", shadow: "#0e0c0b", highlight: "#38322f" }, // L*  9.6, a* +1.5, b* +2.1
  3: { base: "#2f241d", shadow: "#1b130f", highlight: "#46372d" }, // L* 15.2, a* +3.9, b* +6.7
  4: { base: "#3f2e21", shadow: "#251a12", highlight: "#5a4332" }, // L* 20.5, a* +5.7, b* +11.4
  5: { base: "#523b2a", shadow: "#322217", highlight: "#72553d" }, // L* 27.0, a* +7.7, b* +14.5
  6: { base: "#71543d", shadow: "#4c3727", highlight: "#8e6c50" }, // L* 38.2, a* +8.8, b* +18.1
  7: { base: "#986e48", shadow: "#6b4c30", highlight: "#b5865a" }, // L* 49.9, a* +12.0, b* +27.7
  8: { base: "#bc9468", shadow: "#8b6c4a", highlight: "#d6ac7d" }, // L* 64.1, a* +9.3, b* +29.0
  9: { base: "#d6b68f", shadow: "#a28868", highlight: "#e8ca9f" }, // L* 75.9, a* +5.9, b* +24.1
  10: { base: "#e7d3b6", shadow: "#b2a086", highlight: "#f6e7d0" }, // L* 85.5, a* +2.4, b* +16.9
};

export function getStartingHairPreviewShade(spec: HairShadeSpec): {
  base: string;
  shadow: string;
  highlight: string;
  referenceColour?: boolean;
  exactChartColour?: boolean;
} {
  if (
    !spec.isBleached &&
    !spec.customColor &&
    (!spec.blendShades || spec.blendShades.length === 0) &&
    spec.primaryTone === "NATURAL" &&
    !spec.secondaryTone &&
    (!spec.intensity || spec.intensity === "STANDARD")
  ) {
    const swatch = STARTING_HAIR_NATURAL_PALETTE[spec.level];
    if (swatch) {
      return { ...swatch, referenceColour: true, exactChartColour: true };
    }
  }
  return getHairPreviewShade(spec);
}

export function getHairPreviewShade(spec: HairShadeSpec) {
  if (spec.blendShades && spec.blendShades.length >= 2) {
    return mixHairShades(spec.blendShades);
  }
  if (spec.blendShades && spec.blendShades.length === 1) {
    const only = spec.blendShades[0];
    return getHairPreviewShade({
      level: only.level,
      primaryTone: only.primaryTone,
      secondaryTone: only.secondaryTone,
      intensity: only.intensity ?? spec.intensity,
    });
  }
  if (spec.customColor) {
    return {
      base: spec.customColor,
      shadow: adjustLightness(spec.customColor, 0.74),
      highlight: adjustLightness(spec.customColor, 1.16),
    };
  }
  if (spec.isBleached) return getUndertoneColor(spec.level);
  const shade = computeHairColorimetry(spec.level, spec.primaryTone, spec.secondaryTone, spec.intensity);
  return {
    base: shade.baseHex,
    shadow: shade.shadowHex,
    highlight: shade.highlightHex,
    referenceColour: spec.primaryTone === "NATURAL" && !spec.secondaryTone && (!spec.intensity || spec.intensity === "STANDARD"),
  };
}

function getToneLevel(level: UniversalLevel, tone: ToneFamily) {
  const curve = TONE_CURVES[tone] || TONE_CURVES.NATURAL;
  return curve.levels[level] || curve.levels[7];
}

export function computeHairColorimetry(
  level: UniversalLevel,
  primaryTone: ToneFamily,
  secondaryTone?: ToneFamily | null,
  intensity: ToneIntensity = "STANDARD"
): HairColorimetryResult {
  const compoundKey = secondaryTone ? `${level}-${primaryTone}-${secondaryTone}` : "";
  const reference = COMPOUND_PREVIEW_SWATCHES[compoundKey];
  const primaryLevel = getToneLevel(level, primaryTone);
  let [base, shadow, highlight] = reference ?? [primaryLevel.base, primaryLevel.shadow, primaryLevel.highlight];

  if (!reference && secondaryTone && secondaryTone !== primaryTone && TONE_CURVES[secondaryTone]) {
    const secondary = getToneLevel(level, secondaryTone);
    base = blendHex(base, secondary.base, 0.7);
    shadow = blendHex(shadow, secondary.shadow, 0.7);
    highlight = blendHex(highlight, secondary.highlight, 0.7);
  }

  // Intensity modifier
  if (intensity === "INTENSE" || intensity === "EXTRA_INTENSE") {
    highlight = adjustLightness(highlight, 1.1);
  } else if (intensity === "SOFT") {
    base = blendHex(base, getToneLevel(level, "NATURAL").base, 0.5);
  }

  // Realistic hair fiber linear gradient with directional luster
  const gradient = `linear-gradient(135deg, ${shadow} 0%, ${base} 45%, ${highlight} 70%, ${shadow} 100%)`;

  // Cartoon dialogue reaction
  const reactions = getCartoonReactions(level, primaryTone, secondaryTone);

  return {
    level,
    primaryTone,
    secondaryTone: secondaryTone || null,
    baseHex: base,
    shadowHex: shadow,
    highlightHex: highlight,
    gradient,
    sheenIntensity: level >= 7 ? 0.85 : 0.65,
    undertoneSummaryEn: getUndertoneEn(level),
    undertoneSummaryHi: getUndertoneHi(level),
    reactionSpeechEn: reactions.en,
    reactionSpeechHi: reactions.hi,
  };
}

// ---------------------------------------------------------------------------
// Perceptual Colour Math: Linear sRGB, CIE XYZ, Bradford CAT, OKLab & CIEDE2000
// ---------------------------------------------------------------------------

export function rgbToOklab(rByte: number, gByte: number, bByte: number): [number, number, number] {
  const r = srgbByteToLinear(rByte);
  const g = srgbByteToLinear(gByte);
  const b = srgbByteToLinear(bByte);

  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function oklabToRgb(L: number, a: number, b: number): [number, number, number] {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const linR = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const linG = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const linB = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  return [linearToSrgbByte(linR), linearToSrgbByte(linG), linearToSrgbByte(linB)];
}

export function hexToOklab(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex);
  return rgbToOklab(r, g, b);
}

export function oklabToHex(L: number, a: number, b: number): string {
  const [r, g, cB] = oklabToRgb(L, a, b);
  return rgbToHex(r, g, cB);
}

export function hexToCielab(hex: string): [number, number, number] {
  const [rb, gb, bb] = hexToRgb(hex);
  const r = srgbByteToLinear(rb);
  const g = srgbByteToLinear(gb);
  const b = srgbByteToLinear(bb);

  const X = r * 0.4124564 + g * 0.3575761 + b * 0.1804375;
  const Y = r * 0.2126729 + g * 0.7151522 + b * 0.072175;
  const Z = r * 0.0193339 + g * 0.119192 + b * 0.9503041;

  const f = (t: number) =>
    t > 0.008856451679 ? Math.cbrt(t) : 7.787037 * t + 16.0 / 116.0;

  const fx = f(Math.max(0, X / 0.95047));
  const fy = f(Math.max(0, Y / 1.0));
  const fz = f(Math.max(0, Z / 1.08883));

  return [
    Math.max(0, 116.0 * fy - 16.0),
    500.0 * (fx - fy),
    200.0 * (fy - fz),
  ];
}

/**
 * Exact inverse of hexToCielab under D65 reference white (0.95047, 1.0, 1.08883).
 * Used to render Kubelka-Munk spectral CIELAB predictions (including CIE-adapted
 * Illuminant A / 4000K Salon LED values) faithfully on sRGB displays.
 */
export function cielabD65ToHex(L: number, a: number, b: number): string {
  const fy = (Math.max(0, Math.min(100, L)) + 16.0) / 116.0;
  const fx = fy + a / 500.0;
  const fz = fy - b / 200.0;

  const invF = (t: number) => {
    const t3 = t * t * t;
    return t3 > 0.008856451679 ? t3 : (t - 16.0 / 116.0) / 7.787037;
  };

  const X = Math.max(0, invF(fx) * 0.95047);
  const Y = Math.max(0, invF(fy) * 1.0);
  const Z = Math.max(0, invF(fz) * 1.08883);

  const linR = +3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z;
  const linG = -0.969266 * X + 1.8760108 * Y + 0.041556 * Z;
  const linB = +0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z;

  return rgbToHex(linearToSrgbByte(linR), linearToSrgbByte(linG), linearToSrgbByte(linB));
}

export function buildShadeFromHex(baseHex: string): {
  base: string;
  shadow: string;
  highlight: string;
  referenceColour: boolean;
} {
  return {
    base: baseHex,
    shadow: adjustLightness(baseHex, 0.68),
    highlight: adjustLightness(baseHex, 1.22),
    referenceColour: true,
  };
}

export function ciede2000Lab(
  L1: number,
  a1: number,
  b1: number,
  L2: number,
  a2: number,
  b2: number
): number {
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2.0;
  const Cbar7 = Math.pow(Cbar, 7);
  const G = 0.5 * (1.0 - Math.sqrt(Cbar7 / (Cbar7 + Math.pow(25.0, 7))));

  const a1p = (1.0 + G) * a1;
  const a2p = (1.0 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);

  const deg = (rad: number) => (rad * 180.0) / Math.PI;
  const rad = (d: number) => (d * Math.PI) / 180.0;

  const h1p = C1p < 1e-12 ? 0.0 : (deg(Math.atan2(b1, a1p)) + 360.0) % 360.0;
  const h2p = C2p < 1e-12 ? 0.0 : (deg(Math.atan2(b2, a2p)) + 360.0) % 360.0;

  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0.0;
  if (C1p * C2p !== 0) {
    const diff = h2p - h1p;
    dhp = Math.abs(diff) <= 180 ? diff : diff > 180 ? diff - 360 : diff + 360;
  }
  const dHp = 2.0 * Math.sqrt(C1p * C2p) * Math.sin(rad(dhp / 2.0));

  const Lbp = (L1 + L2) / 2.0;
  const Cbp = (C1p + C2p) / 2.0;
  let hbp = h1p + h2p;
  if (C1p * C2p !== 0) {
    hbp = Math.abs(h1p - h2p) <= 180 ? (h1p + h2p) / 2.0 : h1p + h2p < 360 ? (h1p + h2p + 360) / 2.0 : (h1p + h2p - 360) / 2.0;
  }

  const T =
    1.0 -
    0.17 * Math.cos(rad(hbp - 30.0)) +
    0.24 * Math.cos(rad(2.0 * hbp)) +
    0.32 * Math.cos(rad(3.0 * hbp + 6.0)) -
    0.2 * Math.cos(rad(4.0 * hbp - 63.0));

  const dTheta = 30.0 * Math.exp(-Math.pow((hbp - 275.0) / 25.0, 2));
  const Cbp7 = Math.pow(Cbp, 7);
  const Rc = 2.0 * Math.sqrt(Cbp7 / (Cbp7 + Math.pow(25.0, 7)));
  const Lbp50_2 = Math.pow(Lbp - 50.0, 2);
  const Sl = 1.0 + (0.015 * Lbp50_2) / Math.sqrt(20.0 + Lbp50_2);
  const Sc = 1.0 + 0.045 * Cbp;
  const Sh = 1.0 + 0.015 * Cbp * T;
  const Rt = -Math.sin(rad(2.0 * dTheta)) * Rc;

  return Math.sqrt(
    Math.pow(dLp / Sl, 2) +
      Math.pow(dCp / Sc, 2) +
      Math.pow(dHp / Sh, 2) +
      Rt * (dCp / Sc) * (dHp / Sh)
  );
}

export function ciede2000Hex(hex1: string, hex2: string): number {
  const [L1, a1, b1] = hexToCielab(hex1);
  const [L2, a2, b2] = hexToCielab(hex2);
  return ciede2000Lab(L1, a1, b1, L2, a2, b2);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export const DISPLAY_EXPOSURE = 0.7225; // Cumulative -15% then -15% linear-light darkening (0.85 * 0.85)

function scaleLinearHex(hex: string, factor: number): string {
  if (factor === 1) return hex;
  const [rb, gb, bb] = hexToRgb(hex);
  const r = linearToSrgbByte(srgbByteToLinear(rb) * factor);
  const g = linearToSrgbByte(srgbByteToLinear(gb) * factor);
  const b = linearToSrgbByte(srgbByteToLinear(bb) * factor);
  return rgbToHex(r, g, b);
}

export function getGreyFibreColor(mode: "DAYLIGHT" | "WARM" | "COOL"): string {
  return scaleLinearHex(applyMetamerism("#a49f98", mode), DISPLAY_EXPOSURE);
}

// Applies illuminant adaptation + uniform linear-light DISPLAY_EXPOSURE (0.85 = 15% darker)
// across swatches, strands, palette, and confirmed colour boxes while keeping TONE_CURVES on lab anchors.
export function getDisplayedHairColor(
  hex: string,
  mode: Parameters<typeof applyMetamerism>[1],
  referenceColour = false
): string {
  void referenceColour;
  return scaleLinearHex(applyMetamerism(hex, mode), DISPLAY_EXPOSURE);
}

/**
 * Bradford Chromatic Adaptation Transform (CAT02/Bradford cone space) simulating
 * real-world hair reflectance appearance under:
 * - DAYLIGHT (CIE D65, 6500K natural sun)
 * - WARM (3000K Warm Salon Halogen/Tungsten balance; boosts amber/copper flare)
 * - COOL (4000K Cool Studio LED / F11; accentuates violet/ash reflection & contrast)
 */
export function applyMetamerism(hex: string, mode: "DAYLIGHT" | "WARM" | "COOL"): string {
  if (mode === "DAYLIGHT") return hex;

  const [rb, gb, bb] = hexToRgb(hex);
  const r = srgbByteToLinear(rb);
  const g = srgbByteToLinear(gb);
  const b = srgbByteToLinear(bb);

  // Linear sRGB -> CIE XYZ (D65)
  const X = r * 0.4124564 + g * 0.3575761 + b * 0.1804375;
  const Y = r * 0.2126729 + g * 0.7151522 + b * 0.072175;
  const Z = r * 0.0193339 + g * 0.119192 + b * 0.9503041;

  // Bradford matrix M_A
  const rho = 0.8951 * X + 0.2664 * Y - 0.1614 * Z;
  const gam = -0.7502 * X + 1.7135 * Y + 0.0367 * Z;
  const bet = 0.0389 * X - 0.0685 * Y + 1.0296 * Z;

  // Cone white points: D65 reference vs partial viewer-adapted 3000K Warm / 4000K Cool LED
  // Using partial adaptation blend on the monitor's D65 white keeps hair colour believable
  // instead of washing white highlights yellow or cyan.
  const d65 = [0.941428, 1.040417, 1.089532];
  const targetCone =
    mode === "WARM"
      ? [1.012, 0.996, 0.725] // 3000K salon bulb illuminant weighting in Bradford cone space
      : [0.904, 1.018, 1.186]; // 4000K cool LED / daylight-office balance

  const catStrength = mode === "WARM" ? 0.46 : 0.42;
  const sRho = 1.0 + catStrength * (targetCone[0] / d65[0] - 1.0);
  const sGam = 1.0 + catStrength * (targetCone[1] / d65[1] - 1.0);
  const sBet = 1.0 + catStrength * (targetCone[2] / d65[2] - 1.0);

  // Subtle phenolic spectral metamerism asymmetry:
  // Long-wavelength red/copper hair reflects disproportionately under 3000K tungsten,
  // while cool ash/violet hair holds cleaner neutrality under 4000K LED.
  const redWarmthBias = Math.max(0, r - b);
  const blueCoolBias = Math.max(0, b - r);
  const rhoAdj = rho * sRho * (mode === "WARM" ? 1 + 0.035 * redWarmthBias : 1 - 0.02 * blueCoolBias);
  const gamAdj = gam * sGam;
  const betAdj = bet * sBet * (mode === "COOL" ? 1 + 0.03 * blueCoolBias : 1 - 0.025 * redWarmthBias);

  // Inverse Bradford M_A^-1
  const X2 = 0.9869929 * rhoAdj - 0.1470543 * gamAdj + 0.1599627 * betAdj;
  const Y2 = 0.4323053 * rhoAdj + 0.5183603 * gamAdj + 0.0492912 * betAdj;
  const Z2 = -0.0085287 * rhoAdj + 0.0400428 * gamAdj + 0.9684867 * betAdj;

  // CIE XYZ -> Linear sRGB
  const linR = +3.2404542 * X2 - 1.5371385 * Y2 - 0.4985314 * Z2;
  const linG = -0.969266 * X2 + 1.8760108 * Y2 + 0.041556 * Z2;
  const linB = +0.0556434 * X2 - 0.2040259 * Y2 + 1.0572252 * Z2;

  return rgbToHex(linearToSrgbByte(linR), linearToSrgbByte(linG), linearToSrgbByte(linB));
}

export function estimateIlluminantShiftDeltaE(
  hex: string,
  mode: "WARM" | "COOL"
): number {
  const lit = applyMetamerism(hex, mode);
  return Number(ciede2000Hex(hex, lit).toFixed(2));
}

const TONE_DIGIT_MAP: Record<ToneFamily, string> = {
  NATURAL: "0",
  ASH: "1",
  PEARL: "2",
  GOLD: "3",
  COPPER: "4",
  MAHOGANY: "5",
  VIOLET: "6",
  RED: "6",
  GREEN: "7",
  BEIGE: "8",
  BLUE: "1",
  YELLOW: "3",
  ORANGE: "4",
  PINK: "5",
  MIXED: "9",
  UNKNOWN: "0",
};

export function getSalonShadeCode(
  level: UniversalLevel,
  primary: ToneFamily,
  secondary?: ToneFamily | null
): { code: string; name: string } {
  const pDigit = primary === "BLUE" && !secondary ? "11" : (TONE_DIGIT_MAP[primary] || "0");
  const sDigit = secondary ? (TONE_DIGIT_MAP[secondary] || "") : "";
  const code = sDigit && sDigit !== pDigit ? `${level}/${pDigit}${sDigit}` : `${level}/${pDigit}`;

  let name = `Level ${level} ${primary}`;
  if (secondary && secondary !== primary) {
    name = `Level ${level} ${primary}/${secondary}`;
  }

  if (primary === "COPPER" && secondary === "GOLD") name = `Fiery Amber Copper`;
  else if (primary === "GOLD" && level >= 8) name = `Honey Blonde`;
  else if (primary === "GOLD") name = `Golden Warmth`;
  else if (primary === "COPPER") name = `Fiery Copper`;
  else if (primary === "ASH") name = `Smoky Ash`;
  else if (primary === "PEARL") name = `Cool Pearl`;
  else if (primary === "RED" && secondary === "VIOLET") name = `Deep Burgundy Plum`;
  else if (primary === "RED") name = `Crimson Red`;
  else if (primary === "NATURAL" && level === 1) name = `Jet Black`;
  else if (primary === "NATURAL" && level <= 3) name = `Deep Espresso Brunette`;
  else if (primary === "NATURAL" && level <= 5) name = `Rich Chocolate Brown`;
  else if (primary === "NATURAL" && level >= 9) name = `Pure Platinum Blonde`;

  return { code, name };
}

function hexToRgb(hex: string): [number, number, number] {
  const sanitized = hex.replace("#", "");
  const num = parseInt(sanitized, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((x) => x.toString(16).padStart(2, "0"))
      .join("")
  );
}

function srgbByteToLinear(byteVal: number): number {
  const c = Math.max(0, Math.min(255, byteVal)) / 255.0;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgbByte(lin: number): number {
  const v = Math.max(0, Math.min(1, lin));
  const s = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return Math.round(s * 255);
}

export function blendPigmentHexes(entries: Array<{ hex: string; weight: number }>): string {
  if (entries.length === 0) return "#967652";
  if (entries.length === 1) return entries[0].hex;

  const rawWeights = entries.map((e) => Math.max(0, e.weight));
  const totalWeight = rawWeights.reduce((acc, w) => acc + w, 0);
  const normWeights =
    totalWeight > 0
      ? rawWeights.map((w) => w / totalWeight)
      : entries.map(() => 1 / entries.length);

  const linearEntries = entries.map((e) => hexToRgb(e.hex).map(srgbByteToLinear));

  const mixChannel = (channelIdx: 0 | 1 | 2): number => {
    let ksMix = 0;
    for (let i = 0; i < linearEntries.length; i++) {
      const ref = Math.max(0.002, Math.min(0.999, linearEntries[i][channelIdx]));
      const ks = Math.pow(1 - ref, 2) / (2 * ref);
      ksMix += ks * normWeights[i];
    }
    const rMix = 1 + ksMix - Math.sqrt(ksMix * ksMix + 2 * ksMix);
    return linearToSrgbByte(rMix);
  };

  return rgbToHex(mixChannel(0), mixChannel(1), mixChannel(2));
}

export function mixHairShades(shades: BlendShadeSpec[]): {
  base: string;
  shadow: string;
  highlight: string;
  referenceColour?: boolean;
} {
  if (shades.length === 0) {
    return getHairPreviewShade({ level: 7, primaryTone: "NATURAL" });
  }
  if (shades.length === 1) {
    const only = shades[0];
    return getHairPreviewShade({
      level: only.level,
      primaryTone: only.primaryTone,
      secondaryTone: only.secondaryTone,
      intensity: only.intensity,
    });
  }

  const resolved = shades.map((s) => ({
    weight: s.weight,
    shade: getHairPreviewShade({
      level: s.level,
      primaryTone: s.primaryTone,
      secondaryTone: s.secondaryTone,
      intensity: s.intensity,
    }),
  }));

  return {
    base: blendPigmentHexes(resolved.map((r) => ({ hex: r.shade.base, weight: r.weight }))),
    shadow: blendPigmentHexes(resolved.map((r) => ({ hex: r.shade.shadow, weight: r.weight }))),
    highlight: blendPigmentHexes(resolved.map((r) => ({ hex: r.shade.highlight, weight: r.weight }))),
    referenceColour: false,
  };
}

function blendHex(hex1: string, hex2: string, weight1: number): string {
  return blendPigmentHexes([
    { hex: hex1, weight: weight1 },
    { hex: hex2, weight: 1 - weight1 },
  ]);
}

function adjustLightness(hex: string, factor: number): string {
  // OKLab lightness scaling preserves hue angle without distorting warm/cool reflect
  const [L, a, b] = hexToOklab(hex);
  const nextL = Math.max(0.02, Math.min(0.98, L * Math.pow(Math.max(0.1, factor), 0.78)));
  const chromaScale = factor > 1 ? 1.0 + (factor - 1.0) * 0.25 : 0.92 + factor * 0.08;
  return oklabToHex(nextL, a * chromaScale, b * chromaScale);
}

function getUndertoneEn(lvl: UniversalLevel): string {
  const map: Record<UniversalLevel, string> = {
    1: "Dense Black Eumelanin",
    2: "Dark Red-Brown",
    3: "Deep Red-Brown",
    4: "Red Melanin",
    5: "Red-Orange (Auburn)",
    6: "Orange (Copper)",
    7: "Orange-Yellow (Gold-Orange)",
    8: "Yellow (Gold)",
    9: "Pale Yellow",
    10: "Extra Pale Platinum Ivory",
  };
  return map[lvl];
}

function getUndertoneHi(lvl: UniversalLevel): string {
  return getUndertoneEn(lvl);
}

function getCartoonReactions(
  lvl: UniversalLevel,
  primary: ToneFamily,
  secondary?: ToneFamily | null
): { en: string; hi: string } {
  let text = `Level ${lvl} Natural gives silky, healthy depth.`;
  if (primary === "COPPER") {
    if (secondary === "GOLD") {
      text = `Level ${lvl} Amber Copper-Gold glows with sunlit radiance.`;
    } else if (secondary === "RED") {
      text = `Level ${lvl} Auburn Red-Copper gives rich fiery warmth.`;
    } else {
      text = `Level ${lvl} Copper looks vibrant with luminous shine.`;
    }
  } else if (primary === "GOLD") {
    text = `Level ${lvl} Gold gives gorgeous sunlit warmth.`;
  } else if (primary === "ASH" || primary === "PEARL") {
    text = `Level ${lvl} Cool Ash cancels yellow for a sleek, clean finish.`;
  } else if (primary === "RED" || primary === "MAHOGANY") {
    if (secondary === "VIOLET") {
      text = `Level ${lvl} Deep Plum Burgundy gives opulent velvet richness.`;
    } else {
      text = `Level ${lvl} Crimson Wine is bold, rich, and festive.`;
    }
  }

  return { en: text, hi: text };
}
