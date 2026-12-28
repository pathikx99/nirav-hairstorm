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
      1: { base: "#181615", shadow: "#0c0b0a", highlight: "#252220" },
      2: { base: "#302b28", shadow: "#1b1816", highlight: "#3d3633" },
      3: { base: "#3e342d", shadow: "#231d19", highlight: "#4e4139" },
      4: { base: "#503f32", shadow: "#2e241c", highlight: "#634e3e" },
      5: { base: "#654d39", shadow: "#3b2c20", highlight: "#7b5e46" },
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
      1: { base: "#211f1d", shadow: "#181615", highlight: "#32302e" },
      2: { base: "#312b26", shadow: "#221d19", highlight: "#46403b" },
      3: { base: "#403429", shadow: "#2c2219", highlight: "#594d42" },
      4: { base: "#54402c", shadow: "#382919", highlight: "#715d4a" },
      5: { base: "#694e30", shadow: "#453119", highlight: "#8c7154" },
      6: { base: "#816137", shadow: "#533b1a", highlight: "#aa8a62" },
      7: { base: "#9c7a45", shadow: "#63491f", highlight: "#cdaa79" },
      8: { base: "#ba9657", shadow: "#745928", highlight: "#f4cf94" },
      9: { base: "#d3b379", shadow: "#826a3d", highlight: "#ffefb9" },
      10: { base: "#e5cc9e", shadow: "#8b7855", highlight: "#fff1c6" },
    },
  },

  COPPER: {
    hueDeg: 25,
    levels: {
      1: { base: "#231f1d", shadow: "#191614", highlight: "#33302e" },
      2: { base: "#342924", shadow: "#241b18", highlight: "#483d39" },
      3: { base: "#453027", shadow: "#301f18", highlight: "#5d483f" },
      4: { base: "#5c3829", shadow: "#3f2317", highlight: "#785546" },
      5: { base: "#75432d", shadow: "#4f2817", highlight: "#976550" },
      6: { base: "#915134", shadow: "#603019", highlight: "#b87a5d" },
      7: { base: "#ab6440", shadow: "#703a1d", highlight: "#da9370" },
      8: { base: "#ca8052", shadow: "#824a26", highlight: "#ffb88c" },
      9: { base: "#e29f73", shadow: "#8f5c3a", highlight: "#ffdfb5" },
      10: { base: "#efbc9a", shadow: "#946e53", highlight: "#ffeaca" },
    },
  },

  RED: {
    hueDeg: 350,
    levels: {
      1: { base: "#231f1f", shadow: "#191616", highlight: "#332f30" },
      2: { base: "#332728", shadow: "#231a1b", highlight: "#473c3c" },
      3: { base: "#452d2f", shadow: "#301d1e", highlight: "#5c4546" },
      4: { base: "#5b3436", shadow: "#3f2021", highlight: "#765051" },
      5: { base: "#773c3e", shadow: "#522325", highlight: "#975e5f" },
      6: { base: "#964849", shadow: "#65282a", highlight: "#bc706f" },
      7: { base: "#b55753", shadow: "#792f2e", highlight: "#e18681" },
      8: { base: "#cf7165", shadow: "#883f37", highlight: "#ffa89b" },
      9: { base: "#e09283", shadow: "#8f5349", highlight: "#ffd0c1" },
      10: { base: "#e8b2a5", shadow: "#91675e", highlight: "#ffe8dc" },
    },
  },

  VIOLET: {
    hueDeg: 280,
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
      10: { base: "#cbb5c8", shadow: "#7c6b79", highlight: "#ffeeff" },
    },
  },

  MAHOGANY: {
    hueDeg: 320,
    levels: {
      1: { base: "#221f20", shadow: "#191616", highlight: "#333030" },
      2: { base: "#312829", shadow: "#221b1c", highlight: "#453c3e" },
      3: { base: "#422e32", shadow: "#2e1e21", highlight: "#594649" },
      4: { base: "#56363b", shadow: "#3b2125", highlight: "#715256" },
      5: { base: "#6f3f45", shadow: "#4b252b", highlight: "#8e6065" },
      6: { base: "#894b52", shadow: "#5c2b32", highlight: "#ae7277" },
      7: { base: "#a55b60", shadow: "#6d3439", highlight: "#d0898c" },
      8: { base: "#bd7576", shadow: "#7b4345", highlight: "#efabaa" },
      9: { base: "#ce9593", shadow: "#825756", highlight: "#ffd2cf" },
      10: { base: "#d9b2b0", shadow: "#866967", highlight: "#ffebe9" },
    },
  },

  ASH: {
    hueDeg: 210,
    levels: {
      1: { base: "#201f1f", shadow: "#171616", highlight: "#303030" },
      2: { base: "#2d2b2a", shadow: "#1f1d1c", highlight: "#42403f" },
      3: { base: "#383531", shadow: "#262320", highlight: "#504d4a" },
      4: { base: "#48413a", shadow: "#2f2a24", highlight: "#645e57" },
      5: { base: "#5a5144", shadow: "#3a3329", highlight: "#7b7266" },
      6: { base: "#6f6352", shadow: "#463d30", highlight: "#968a7a" },
      7: { base: "#867862", shadow: "#544938", highlight: "#b4a691" },
      8: { base: "#a49479", shadow: "#655944", highlight: "#dbcbb2" },
      9: { base: "#beb098", shadow: "#746956", highlight: "#fff1d9" },
      10: { base: "#d2c8b6", shadow: "#7e7768", highlight: "#fcf3e1" },
    },
  },

  PEARL: {
    hueDeg: 240,
    levels: {
      1: { base: "#1f2020", shadow: "#161617", highlight: "#303030" },
      2: { base: "#2b2b2c", shadow: "#1d1d1e", highlight: "#3f3f41" },
      3: { base: "#353437", shadow: "#232325", highlight: "#4d4c4f" },
      4: { base: "#424145", shadow: "#2b2a2d", highlight: "#5e5d61" },
      5: { base: "#515055", shadow: "#333237", highlight: "#727176" },
      6: { base: "#646269", shadow: "#3e3d42", highlight: "#8b8990" },
      7: { base: "#7c7982", shadow: "#4c4a51", highlight: "#aba8b1" },
      8: { base: "#97949f", shadow: "#5c5962", highlight: "#cfccd6" },
      9: { base: "#b5b1be", shadow: "#6d6a73", highlight: "#f5f2fe" },
      10: { base: "#cecad8", shadow: "#7b7783", highlight: "#f6f2ff" },
    },
  },

  GREEN: {
    hueDeg: 140,
    levels: {
      1: { base: "#1e201d", shadow: "#151715", highlight: "#2f312e" },
      2: { base: "#272c27", shadow: "#1a1e1a", highlight: "#3c413b" },
      3: { base: "#2f372e", shadow: "#1e251d", highlight: "#474f46" },
      4: { base: "#3a4538", shadow: "#242d23", highlight: "#566155" },
      5: { base: "#465444", shadow: "#2b3629", highlight: "#687566" },
      6: { base: "#566854", shadow: "#344132", highlight: "#7e8f7c" },
      7: { base: "#6b8068", shadow: "#3f503d", highlight: "#9baf98" },
      8: { base: "#849d80", shadow: "#4c604a", highlight: "#bcd4b9" },
      9: { base: "#9ebb9a", shadow: "#5a7158", highlight: "#e0fbdc" },
      10: { base: "#b4d5af", shadow: "#668063", highlight: "#ddfcd9" },
    },
  },

  BEIGE: {
    hueDeg: 40,
    levels: {
      1: { base: "#211f1e", shadow: "#171615", highlight: "#31302f" },
      2: { base: "#2f2b29", shadow: "#201d1b", highlight: "#43403e" },
      3: { base: "#3b342f", shadow: "#28221e", highlight: "#534c47" },
      4: { base: "#4d4036", shadow: "#332921", highlight: "#695d52" },
      5: { base: "#604f3e", shadow: "#3f3124", highlight: "#827060" },
      6: { base: "#77614a", shadow: "#4d3b29", highlight: "#9f8872" },
      7: { base: "#917859", shadow: "#5c4931", highlight: "#c0a78a" },
      8: { base: "#af946f", shadow: "#6d593c", highlight: "#e8cda9" },
      9: { base: "#c8b18f", shadow: "#7b6a4f", highlight: "#fff1d0" },
      10: { base: "#dbcaaf", shadow: "#847863", highlight: "#fff2d9" },
    },
  },

  BLUE: {
    hueDeg: 220,
    levels: {
      1: { base: "#1d2022", shadow: "#141719", highlight: "#2e3133" },
      2: { base: "#252c31", shadow: "#181e22", highlight: "#3a4045" },
      3: { base: "#2b363e", shadow: "#1b242b", highlight: "#444e56" },
      4: { base: "#34444f", shadow: "#1f2c35", highlight: "#51606a" },
      5: { base: "#3e5362", shadow: "#243540", highlight: "#617482" },
      6: { base: "#4c6678", shadow: "#2b404e", highlight: "#768d9e" },
      7: { base: "#5f7f95", shadow: "#344e5f", highlight: "#91adc2" },
      8: { base: "#759bb5", shadow: "#3f5e72", highlight: "#b0d2eb" },
      9: { base: "#8db9d7", shadow: "#4c6f87", highlight: "#d2f9ff" },
      10: { base: "#a1d2f5", shadow: "#557e98", highlight: "#cdf9ff" },
    },
  },

  YELLOW: {
    hueDeg: 60,
    levels: {
      1: { base: "#211f1c", shadow: "#181614", highlight: "#32302d" },
      2: { base: "#312b24", shadow: "#221d17", highlight: "#464039" },
      3: { base: "#413426", shadow: "#2c2217", highlight: "#5a4d3f" },
      4: { base: "#554027", shadow: "#392917", highlight: "#735d46" },
      5: { base: "#6b4f2c", shadow: "#463217", highlight: "#8f7350" },
      6: { base: "#856230", shadow: "#553c17", highlight: "#af8c5a" },
      7: { base: "#a27c3c", shadow: "#664b1f", highlight: "#d6b06e" },
      8: { base: "#c2994c", shadow: "#785b24", highlight: "#ffd485" },
      9: { base: "#deb76c", shadow: "#876d35", highlight: "#fff3a8" },
      10: { base: "#edd08f", shadow: "#8e7c4b", highlight: "#fff7bf" },
    },
  },

  ORANGE: {
    hueDeg: 20,
    levels: {
      1: { base: "#231f1d", shadow: "#191614", highlight: "#33302e" },
      2: { base: "#342923", shadow: "#241b17", highlight: "#483d38" },
      3: { base: "#463025", shadow: "#301f16", highlight: "#5e483d" },
      4: { base: "#5d3725", shadow: "#402214", highlight: "#795442" },
      5: { base: "#774227", shadow: "#502714", highlight: "#996449" },
      6: { base: "#944f2b", shadow: "#622f14", highlight: "#bb7753" },
      7: { base: "#b06236", shadow: "#733817", highlight: "#df8f63" },
      8: { base: "#cf7c46", shadow: "#85471e", highlight: "#ffb37c" },
      9: { base: "#e69b66", shadow: "#91592f", highlight: "#ffdc9f" },
      10: { base: "#f2b78b", shadow: "#956b46", highlight: "#ffe7b8" },
    },
  },

  PINK: {
    hueDeg: 335,
    levels: {
      1: { base: "#221f20", shadow: "#191616", highlight: "#333030" },
      2: { base: "#32272a", shadow: "#221a1d", highlight: "#463b3f" },
      3: { base: "#432e35", shadow: "#2f1e24", highlight: "#5a464d" },
      4: { base: "#583541", shadow: "#3c212b", highlight: "#73515f" },
      5: { base: "#723d4e", shadow: "#4e2434", highlight: "#926074" },
      6: { base: "#8e4860", shadow: "#5f2a3e", highlight: "#b4728b" },
      7: { base: "#ab5775", shadow: "#70334a", highlight: "#d68aa7" },
      8: { base: "#c5718f", shadow: "#7e4259", highlight: "#f7acc7" },
      9: { base: "#d792ac", shadow: "#86586b", highlight: "#ffd0e3" },
      10: { base: "#e3b3c5", shadow: "#896c78", highlight: "#ffe7f2" },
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
      10: { base: "#cbb5c8", shadow: "#7c6b79", highlight: "#ffeeff" },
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
 * Exposed pigment preview. Levels 2–10 use RGB samples from the marker
 * centres of Wella's Brazilian Illuminage Technical Folder, PDF page 4.
 * Level 1 extends the black end of the chart. Strand shading is derived
 * from these digital anchors.
 */
const EXPOSED_PIGMENT: Record<UniversalLevel, { base: string; name: string; toneFamily: ToneFamily }> = {
  1: { base: "#010101", name: "Deep Black", toneFamily: "NATURAL" },
  2: { base: "#020203", name: "Black", toneFamily: "NATURAL" },
  3: { base: "#140e0b", name: "Brown", toneFamily: "NATURAL" },
  4: { base: "#281c10", name: "Red-Brown", toneFamily: "RED" },
  5: { base: "#4e3114", name: "Red-Orange", toneFamily: "COPPER" },
  6: { base: "#8a4921", name: "Orange", toneFamily: "COPPER" },
  7: { base: "#ad562e", name: "Orange-Yellow", toneFamily: "GOLD" },
  8: { base: "#be7734", name: "Yellow", toneFamily: "YELLOW" },
  9: { base: "#cc9b41", name: "Pale Yellow", toneFamily: "YELLOW" },
  10: { base: "#e8df92", name: "Very Pale Yellow", toneFamily: "YELLOW" },
};

export function getUndertoneColor(level: UniversalLevel) {
  const lvl = (Math.max(1, Math.min(10, level)) || 7) as UniversalLevel;
  const pigment = EXPOSED_PIGMENT[lvl] ?? EXPOSED_PIGMENT[7];
  return {
    ...pigment,
    referenceColour: true,
    shadow: adjustLightness(pigment.base, 0.6),
    highlight: blendHex(pigment.base, "#d8c6a8", 0.89),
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
    shadow: adjustLightness(baseHex, 0.62),
    highlight: adjustLightness(baseHex, 1.32),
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

export function getGreyFibreColor(mode: "DAYLIGHT" | "WARM" | "COOL"): string {
  return applyMetamerism("#a49f98", mode);
}

// Applies illuminant adaptation without artificial darkening/desaturation so
// screen swatches stay aligned with calibrated CIELAB reference measurements.
export function getDisplayedHairColor(
  hex: string,
  mode: Parameters<typeof applyMetamerism>[1],
  referenceColour = false
): string {
  void referenceColour;
  return applyMetamerism(hex, mode);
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
