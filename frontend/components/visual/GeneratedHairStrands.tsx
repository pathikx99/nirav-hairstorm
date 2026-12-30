"use client";

import { useEffect, useRef } from "react";
import type { PhotoHairShade } from "../../services/hairPhotoPreview";

export type StrandTexture = "WAVY" | "SILKY_STRAIGHT" | "CURLY" | "COILY";
export type StrandCaliber = "FINE" | "MEDIUM" | "COARSE_RESISTANT";
export type StrandDensity = "LOW" | "MEDIUM" | "HIGH";
export type StrandPorosity = "LOW" | "NORMAL" | "HIGH" | "EXTREME" | "UNKNOWN";
export type StrandCondition = "VIRGIN" | "HEALTHY" | "MODERATELY_DAMAGED" | "SEVERELY_DAMAGED" | "UNKNOWN";
type RGB = [number, number, number]; // Linear RGB in [0..1]

interface GeneratedHairStrandsProps {
  texture: StrandTexture;
  shade: PhotoHairShade;
  silver: string;
  glossy: boolean;
  bleached?: boolean;
  technique?: string;
  caliber?: StrandCaliber;
  density?: StrandDensity;
  porosity?: StrandPorosity;
  condition?: StrandCondition;
  undercoatHex?: string;
  lightAngle?: number; // -0.25 .. +0.25 light elevation/tilt shift
  width?: number;
  exposure?: number;
  className?: string;
}

/**
 * Chiang (2016) inspired cuticle optical parameters mapped from hair porosity & condition.
 * Tight/virgin cuticles produce narrow high-gloss angel-rings; raised/damaged cuticles widen
 * longitudinal roughness (βm), lower gloss, add flyaways, and increase tip UV lightening.
 */
function getCuticleOpticalProfile(
  porosity: StrandPorosity,
  condition: StrandCondition,
  bleached: boolean,
) {
  if (porosity === "EXTREME" || condition === "SEVERELY_DAMAGED") {
    return { tiltShiftR: -0.092, tiltShiftTrt: 0.115, rSpread: 0.33, glossMult: 0.56, flyaways: 10, tipLift: 0.032, canitiesTipWarm: 0.045 };
  }
  if (porosity === "HIGH" || condition === "MODERATELY_DAMAGED" || bleached) {
    return { tiltShiftR: -0.082, tiltShiftTrt: 0.098, rSpread: 0.255, glossMult: 0.74, flyaways: 8, tipLift: 0.025, canitiesTipWarm: 0.03 };
  }
  if (porosity === "LOW" || condition === "VIRGIN") {
    return { tiltShiftR: -0.056, tiltShiftTrt: 0.072, rSpread: 0.12, glossMult: 1.26, flyaways: 3, tipLift: 0.011, canitiesTipWarm: 0.008 };
  }
  return { tiltShiftR: -0.068, tiltShiftTrt: 0.084, rSpread: 0.17, glossMult: 1.0, flyaways: 5, tipLift: 0.017, canitiesTipWarm: 0.016 };
}

const profiles = {
  SILKY_STRAIGHT: {
    bend: 12,
    frequency: 0.68,
    drift: 28,
    coilY: 0,
    coilX: 0,
    steps: 44,
    spanSteps: 4,
    spacing: 102,
  },
  WAVY: {
    bend: 60,
    frequency: 1.65,
    drift: 62,
    coilY: 0,
    coilX: 0,
    steps: 64,
    spanSteps: 4,
    spacing: 104,
  },
  CURLY: {
    bend: 74,
    frequency: 3.4,
    drift: 36,
    coilY: 22,
    coilX: 16,
    steps: 90,
    spanSteps: 4,
    spacing: 102,
  },
  COILY: {
    bend: 18,
    frequency: 8.8,
    drift: 14,
    coilY: 32,
    coilX: 30,
    steps: 136,
    spanSteps: 4,
    spacing: 88,
  },
} satisfies Record<
  StrandTexture,
  {
    bend: number;
    frequency: number;
    drift: number;
    coilY: number;
    coilX: number;
    steps: number;
    spanSteps: number;
    spacing: number;
  }
>;

function srgbToLinear(cByte: number): number {
  const s = Math.max(0, Math.min(255, cByte)) / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function linearToSrgbByte(lin: number): number {
  const v = Math.max(0, Math.min(1, lin));
  const s = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(s * 255)));
}

function hexToLinearRgb(hex: string): RGB {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex;
  const value = Number.parseInt(clean, 16);
  return [
    srgbToLinear((value >> 16) & 255),
    srgbToLinear((value >> 8) & 255),
    srgbToLinear(value & 255),
  ];
}

function mixLin(from: RGB, to: RGB, amount: number): RGB {
  const c = Math.max(0, Math.min(1, amount));
  return [
    from[0] + (to[0] - from[0]) * c,
    from[1] + (to[1] - from[1]) * c,
    from[2] + (to[2] - from[2]) * c,
  ];
}

function scaleLin(c: RGB, s: number): RGB {
  return [Math.max(0, Math.min(1, c[0] * s)), Math.max(0, Math.min(1, c[1] * s)), Math.max(0, Math.min(1, c[2] * s))];
}

function linearToCss(value: RGB): string {
  return `rgb(${linearToSrgbByte(value[0])},${linearToSrgbByte(value[1])},${linearToSrgbByte(value[2])})`;
}

/**
 * Symmetric OKLab conversion helpers for zero-bias natural strand variation
 * (replaces warm-biased RGB jitter that tinted cool Ash/Blue/Violet strands).
 */
function linearToOklab([r, g, b]: RGB): [number, number, number] {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToLinear(L: number, a: number, b: number): RGB {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return [
    Math.max(0, Math.min(1, 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
    Math.max(0, Math.min(1, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
    Math.max(0, Math.min(1, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)),
  ];
}

/**
 * Marschner TRT secondary highlight computed strictly in linear light:
 * double cortical transmission squares normalized reflectance relative to luminance.
 */
function computeTrtLinear(base: RGB, highlight: RGB): RGB {
  const lum = Math.max(0.015, 0.2126 * base[0] + 0.7152 * base[1] + 0.0722 * base[2]);
  return [
    Math.min(1, base[0] * Math.pow(Math.max(0.18, base[0] / lum), 0.6) * 1.15 + highlight[0] * 0.1),
    Math.min(1, base[1] * Math.pow(Math.max(0.18, base[1] / lum), 0.6) * 1.12 + highlight[1] * 0.09),
    Math.min(1, base[2] * Math.pow(Math.max(0.18, base[2] / lum), 0.6) * 1.1 + highlight[2] * 0.08),
  ];
}

// Deterministic multi-octave organic curve noise (eliminates repetitive pure-sine waves)
function fbm1D(t: number, phase: number): number {
  return (
    Math.sin(t * 2.1 + phase) * 0.55 +
    Math.sin(t * 4.7 + phase * 1.73 + 1.1) * 0.3 +
    Math.sin(t * 9.3 + phase * 2.39 + 2.4) * 0.15
  );
}

function sampleStrandPoint(
  t: number,
  texture: StrandTexture,
  centre: number,
  offset: number,
  drift: number,
  amplitude: number,
  frequency: number,
  phase: number,
  across: number,
  waviness: number,
  coilX: number,
  coilY: number,
  height: number,
): [number, number, number] {
  const angle = t * frequency * Math.PI * 2 + phase;
  const organic = fbm1D(t * (texture === "COILY" ? 3.2 : 1.8), phase * 0.85 + across * 1.3);
  if (texture === "COILY") {
    // Tight helical spring loops (Type 4C coils) with organic clumping modulation
    const clumpMod = 0.84 + 0.24 * Math.sin(angle * 0.35 + phase * 0.7) + 0.08 * organic;
    const loopX = coilX * Math.sin(angle) + coilX * 0.22 * Math.sin(angle * 2.0 + phase * 0.5);
    const loopY = coilY * Math.cos(angle) * 0.88;
    const x =
      centre +
      offset * clumpMod * 0.84 +
      drift * t +
      amplitude * (Math.sin(angle * 0.5 + phase) + organic * 0.35) +
      loopX +
      Math.sin(t * 14 + across * 6) * waviness * 0.45;
    const y = t * height + loopY;
    // Z-depth indicator (-1 back of curl loop .. +1 front crown facing viewer)
    const zDepth = Math.sin(angle);
    return [x, y, zDepth];
  }

  const spread = 0.92 + Math.sin(angle * 0.64 + phase) * 0.2 + organic * 0.12;
  const secondary =
    texture === "CURLY"
      ? 0.28 * Math.sin(angle * 2.05 + phase) + 0.08 * Math.cos(angle * 3.0) + organic * 0.26
      : 0.18 * Math.sin(angle * 1.77 + phase) + organic * 0.34;
  const x =
    centre +
    offset * spread +
    drift * t +
    amplitude * (Math.sin(angle) + secondary) +
    coilX * Math.sin(angle) * 0.45 +
    Math.sin(t * 10.4 + across * 6) * waviness;
  const y = t * height + Math.cos(angle) * coilY;
  const zDepth = texture === "CURLY" ? Math.sin(angle + 0.35) : Math.sin(angle * 0.85 + 0.55 + across * 0.4);
  return [x, y, zDepth];
}

function paintStrands(
  ctx: CanvasRenderingContext2D,
  texture: StrandTexture,
  shade: PhotoHairShade,
  silver: string,
  glossy: boolean,
  bleached: boolean,
  technique = "ALL_OVER",
  caliber: StrandCaliber = "MEDIUM",
  density: StrandDensity = "MEDIUM",
  lightAngle = 0,
  exposure = 1.0,
  porosity: StrandPorosity = "NORMAL",
  condition: StrandCondition = "HEALTHY",
  undercoatHex?: string,
) {
  const profile = profiles[texture];
  const { bend, frequency, drift, coilX, coilY, steps: numSteps, spanSteps, spacing: lockSpacing } = profile;
  const cuticle = getCuticleOpticalProfile(porosity, condition, bleached);

  const baseLin = scaleLin(hexToLinearRgb(shade.base), exposure);
  const shadowLin = scaleLin(hexToLinearRgb(shade.shadow), exposure);
  const undercoatRawLin = undercoatHex ? scaleLin(hexToLinearRgb(undercoatHex), exposure) : shadowLin;
  // Subtle natural underlying exposed pigment (eumelanin/pheomelanin inner undercoat bounce)
  const undercoatBedLin = mixLin(shadowLin, undercoatRawLin, 0.22);
  const rootDarkLin: RGB = mixLin(shadowLin, [0.008, 0.006, 0.005], 0.48);
  const rawHighlightLin = scaleLin(hexToLinearRgb(shade.highlight), exposure);
  const hiLuma = 0.2126 * rawHighlightLin[0] + 0.7152 * rawHighlightLin[1] + 0.0722 * rawHighlightLin[2];
  const highlightLin = bleached ? mixLin(rawHighlightLin, [hiLuma, hiLuma, hiLuma], 0.24) : rawHighlightLin;

  const baseLuma = Math.max(0.008, 0.2126 * baseLin[0] + 0.7152 * baseLin[1] + 0.0722 * baseLin[2]);
  const [okBaseL, okBaseA, okBaseB] = linearToOklab(baseLin);
  const trtLin = computeTrtLinear(baseLin, highlightLin);

  // Dual-scattering energy lift: light bounces between neighboring blonde/grey fibres,
  // reducing crevice darkening dramatically compared with dense dark eumelanin hair.
  const dualScatter = Math.max(0, Math.min(1, Math.pow(baseLuma, 0.38)));
  const bedShadowMix = 0.46 - dualScatter * 0.24; // L1–L2 ~0.42 vs L9–L10 ~0.24
  const foldDepth =
    (bleached ? 0.22 : 0.38 - dualScatter * 0.16) *
    (texture === "COILY" ? 1.18 : texture === "CURLY" ? 1.08 : 1.0);

  // Energy-conservative keratin Fresnel R specular with realistic dark-hair pinpoint glints
  // (closes L1 Fibres vs Photo sheen gap without washing L7-L10 highlights or blowing out white strands).
  const specLevelScale = Math.min(0.88, 0.27 + dualScatter * 0.61) * exposure;
  const whiteSpecLin: RGB = [specLevelScale * 0.99, specLevelScale * 0.97, specLevelScale * 0.95];
  const greySpecLin: RGB = [
    Math.min(0.66, 0.48 * exposure),
    Math.min(0.66, 0.48 * exposure),
    Math.min(0.68, 0.50 * exposure),
  ];

  const silverBaseLin = scaleLin(hexToLinearRgb(silver), exposure);
  const silverShadowLin = scaleLin(silverBaseLin, 0.48);
  const silverHiLin = mixLin(silverBaseLin, [Math.min(0.9, 0.85 * exposure), Math.min(0.9, 0.85 * exposure), Math.min(0.92, 0.87 * exposure)], 0.28);
  const greyShare = Math.max(0, Math.min(1, shade.greyShare ?? 0));
  // Perceptual area calibration: counteracts bright-on-dark irradiation & multi-layer overdraw
  // so 10% / 25% / 50% / 75% match visual hair ratio and Photo mode closely.
  const effectiveGreyProb =
    greyShare <= 0 ? 0 : greyShare >= 1 ? 1 : greyShare * (0.42 + 0.58 * greyShare);
  // Keep inner crevice bed & under-layer dark until high grey ratios so gaps stay dark at 25–50%
  const bedGreyMix = greyShare >= 1 ? 1 : Math.pow(greyShare, 2.5);

  const width = 1600;
  const height = 900;
  let seed = 6251;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Blend background & inner undercoat bed nonlinearly toward silver so dark gaps stay dark
  // at 25–50% while 100% white/grey hair has zero brown/undercoat bleed underneath.
  const effectiveBedBase = mixLin(baseLin, silverBaseLin, bedGreyMix);
  const effectiveBedShadow = mixLin(undercoatBedLin, silverShadowLin, bedGreyMix);

  ctx.setTransform(ctx.canvas.width / width, 0, 0, ctx.canvas.height / height, 0, 0);
  // Base canvas bed stays centered near effectiveBedBase so inter-fibre gaps don't crush overall lightness
  // (low follicular density deepens inner crevice contrast slightly for visible spacing).
  const densityBedLift = density === "LOW" ? 0.08 : density === "HIGH" ? -0.04 : 0;
  ctx.fillStyle = linearToCss(mixLin(effectiveBedBase, effectiveBedShadow, Math.max(0.12, bedShadowMix + densityBedLift)));
  ctx.fillRect(0, 0, width, height);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const caliberWidthMult = caliber === "FINE" ? 0.72 : caliber === "COARSE_RESISTANT" ? 1.32 : 1.0;
  const fibresPerLock = density === "LOW" ? 48 : density === "HIGH" ? 80 : 66;
  const techUpper = (technique || "ALL_OVER").toUpperCase();

  // Soft out-of-focus background bed layer simulates macro lens depth-of-field
  const hasFilter = typeof ctx.filter === "string";
  if (hasFilter) ctx.filter = "blur(0.75px)";
  const bedCount = density === "LOW" ? 240 : density === "HIGH" ? 380 : 310;
  for (let index = 0; index < bedCount; index++) {
    const start = index * (2020 / bedCount) - 190 + random() * 3.5;
    const phase = start / 290;
    const path = new Path2D();
    const bedSteps = texture === "COILY" ? 56 : 36;
    for (let step = 0; step <= bedSteps; step++) {
      const t = step / bedSteps;
      const [x, y] = sampleStrandPoint(
        t,
        texture,
        start,
        0,
        drift * 0.8,
        bend * 0.56,
        frequency,
        phase,
        0,
        0,
        coilX * 0.65,
        coilY * 0.55,
        height,
      );
      if (step === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    }
    const bedIsGrey = random() < bedGreyMix;
    const bedTint = mixLin(
      bedIsGrey ? silverShadowLin : undercoatBedLin,
      bedIsGrey ? silverBaseLin : (techUpper === "SHADOW_ROOT" ? rootDarkLin : baseLin),
      0.40 + dualScatter * 0.25 + random() * 0.24,
    );
    ctx.strokeStyle = linearToCss(bedTint);
    ctx.lineWidth = (0.85 + random() * 2.1) * caliberWidthMult;
    ctx.stroke(path);
  }
  if (hasFilter) ctx.filter = "none";

  // Distinct clumped locks ordered randomly so foreground/background interweave naturally
  const lockCount = Math.round(1880 / lockSpacing) + 2;
  const lockJitter = texture === "COILY" ? 48 : 26;
  const locks = Array.from({ length: lockCount }, (_, index) => ({
    index,
    centre: index * lockSpacing - 210 + (random() - 0.5) * lockJitter,
    phase: index * 0.28 + (random() - 0.5) * (texture === "COILY" ? 1.1 : 0.4),
    amplitude: bend * (0.78 + random() * 0.34),
    frequency: frequency * (0.94 + random() * 0.12),
    drift: drift * (0.45 + random() * 0.9),
    lightY: 0.28 + random() * 0.44 + lightAngle * 1.15,
    spread: texture === "COILY" ? 1.02 + random() * 0.32 : 0.9 + random() * 0.3,
    isHighlightRibbon:
      techUpper === "BALAYAGE"
        ? index % 3 !== 0
        : techUpper === "HIGHLIGHTS_FOIL"
          ? index % 2 === 0
          : false,
    order: random(),
  })).sort((a, b) => a.order - b.order);

  // Tilted light direction vector driven by Light Angle slider
  const lightSin = Math.sin(lightAngle * 2.6);
  const lightCos = Math.cos(lightAngle * 2.6);
  const lx = lightSin * 0.55;
  const ly = -0.35 + lightAngle * 1.4;
  const lz = Math.max(0.4, lightCos * 0.9);
  const lLen = Math.hypot(lx, ly, lz);
  const lightDir: [number, number, number] = [lx / lLen, ly / lLen, lz / lLen];

  // Cuticle tilt & longitudinal roughness (βm) driven by porosity / condition (Chiang 2016)
  const tiltShiftR = cuticle.tiltShiftR;
  const tiltShiftTrt = cuticle.tiltShiftTrt;
  const cortexTransmit = Math.min(1, Math.pow(baseLuma / 0.16, 0.38));
  const sheenCoeff =
    (glossy ? 1.32 : 1.0) *
    cuticle.glossMult *
    (texture === "SILKY_STRAIGHT" ? 1.12 : texture === "COILY" ? 0.8 : 1.0);
  const canitiesWarmTipLin: RGB = [silverBaseLin[0] * 1.03, silverBaseLin[1] * 1.0, silverBaseLin[2] * 0.9];

  for (const lock of locks) {
    // Soft inter-lock ambient occlusion shadow grounds overlapping bundles in 3D depth
    const aoPath = new Path2D();
    const aoSteps = texture === "COILY" ? 48 : 30;
    for (let s = 0; s <= aoSteps; s++) {
      const t = s / aoSteps;
      const [x, y] = sampleStrandPoint(
        t,
        texture,
        lock.centre + 6,
        0,
        lock.drift,
        lock.amplitude,
        lock.frequency,
        lock.phase,
        0,
        0,
        coilX,
        coilY,
        height,
      );
      if (s === 0) aoPath.moveTo(x, y);
      else aoPath.lineTo(x, y);
    }
    ctx.globalAlpha = 0.14 * (1 - dualScatter * 0.35);
    ctx.strokeStyle = linearToCss(effectiveBedShadow);
    ctx.lineWidth = lockSpacing * 0.86;
    ctx.stroke(aoPath);
    ctx.globalAlpha = 1;

    // Follicular-unit clustering: real greying progresses in localized 2-3 hair groups
    // (sharper clustering around 25-75%, uniform at 0% and 100%).
    const lockClusterBias =
      greyShare > 0.05 && greyShare < 0.95
        ? (random() - 0.5) * 0.22 * Math.sin(greyShare * Math.PI)
        : 0;
    const lockGreyProb = Math.max(0, Math.min(1, effectiveGreyProb + lockClusterBias));
    for (let index = 0; index < fibresPerLock; index++) {
      const depth = index / Math.max(1, fibresPerLock - 1);
      const across = random() * 2 - 1;
      const variation = random();
      const grey = greyShare === 1 ? true : greyShare === 0 ? false : random() < lockGreyProb;
      const flyaway = index >= fibresPerLock - (texture === "COILY" ? cuticle.flyaways + 1 : cuticle.flyaways);
      const offset = across * lockSpacing * (flyaway ? 1.15 : 0.78) * lock.spread;
      const phase = lock.phase + across * (texture === "COILY" ? 0.48 : 0.22) + (grey ? (random() - 0.5) * 0.32 : 0);
      // Real canities (grey/white) hairs are stiffer and slightly wirier than pigmented curls
      const wiryMult = grey ? 1.38 : 1.0;
      const waviness =
        (random() - 0.5) *
        (flyaway ? (texture === "COILY" ? 44 : 36) : texture === "COILY" ? 10 : 5.5) *
        wiryMult;
      const flyawayStart = Math.floor(random() * (numSteps * 0.32));
      const firstStep = flyaway ? flyawayStart : 0;
      const lastStep = flyaway
        ? Math.min(numSteps, firstStep + Math.floor(numSteps * 0.56) + Math.floor(random() * 12))
        : numSteps;

      // Symmetric zero-bias OKLab strand variation adds crisp micro-fibre separation on cool & dark hair
      const dL = (random() - 0.5) * 0.068;
      const cScale = 0.92 + random() * 0.16;
      const filamentBase: RGB = grey
        ? mixLin(silverShadowLin, silverBaseLin, 0.82 + (random() - 0.5) * 0.24)
        : oklabToLinear(Math.max(0.02, Math.min(0.95, okBaseL + dL)), okBaseA * cScale, okBaseB * cScale);
      const filamentShadow: RGB = grey ? silverShadowLin : mixLin(undercoatBedLin, filamentBase, 0.32 + dualScatter * 0.16);
      const filamentHighlight: RGB = grey ? silverHiLin : highlightLin;

      // Match pigmented width in Fibres view to avoid white strand area over-dominance
      const greyWidthMult = 1.0;
      const baseFibreWidth = (0.85 + variation * 2.25) * (1.2 - depth * 0.38) * caliberWidthMult * greyWidthMult;
      const baseAlpha = flyaway ? 0.38 + variation * 0.28 : 0.78 + variation * 0.22;

      // Pre-sample points once for smooth local tangent evaluation
      const pts: Array<[number, number, number, number]> = [];
      for (let step = firstStep; step <= lastStep; step++) {
        const t = step / numSteps;
        const [x, y, zDepth] = sampleStrandPoint(
          t,
          texture,
          lock.centre,
          offset,
          lock.drift,
          lock.amplitude,
          lock.frequency,
          phase,
          across,
          waviness,
          coilX,
          coilY,
          height,
        );
        pts.push([x, y, zDepth, t]);
      }

      // Draw contiguous curved sub-spans with true local tangent-angle Marschner lighting
      for (let i = 0; i < pts.length - 1; i += spanSteps) {
        const end = Math.min(pts.length - 1, i + spanSteps);
        const p0 = pts[i];
        const p1 = pts[end];
        const mid = pts[Math.floor((i + end) / 2)];
        const t = mid[3];

        // Normalized local fiber tangent (2D projected onto canvas + curl loop z derivative)
        const dx = p1[0] - p0[0];
        const dy = p1[1] - p0[1];
        const dz = (p1[2] - p0[2]) * 18;
        const tLen = Math.max(1e-3, Math.hypot(dx, dy, dz));
        const tx = dx / tLen;
        const ty = dy / tLen;
        const tz = dz / tLen;

        // Cylindrical facing term from curl crown + normal perpendicular to tangent
        const facing = Math.max(0, Math.min(1, 0.52 + mid[2] * 0.36 + (depth - 0.5) * 0.2));

        // Longitudinal Marschner half-angle approximation:
        // H = normalize(L + V) with V=(0,0,1); specular peaks when dot(T, H) approaches cuticle tilt
        const hx = lightDir[0];
        const hy = lightDir[1];
        const hz = lightDir[2] + 1.0;
        const hLen = Math.hypot(hx, hy, hz);
        const dotTH = (tx * hx + ty * hy + tz * hz) / hLen;

        const rSpread = caliber === "FINE" ? cuticle.rSpread * 0.85 : cuticle.rSpread * 1.08;
        const dotR = dotTH - tiltShiftR;
        const rLobe = Math.exp(-(dotR * dotR) / (2 * rSpread * rSpread));
        const rBandWindow = Math.exp(-(((t - (lock.lightY + tiltShiftR)) ** 2) / (0.09 + cuticle.rSpread * 0.25)));
        const rSurface = Math.pow(facing, 1.8) * (0.48 * rLobe + 0.52 * rBandWindow);

        const dotTrt = dotTH - tiltShiftTrt;
        const trtLobe = Math.exp(-(dotTrt * dotTrt) / (2 * 0.28 * 0.28));
        const trtWindow = Math.exp(-(((t - (lock.lightY + tiltShiftTrt)) ** 2) / 0.16));
        const trtSurface = Math.pow(facing, 1.35) * (0.45 * trtLobe + 0.55 * trtWindow);

        // Technique spatial root/lowlight modulation
        let techRootWeight = 0;
        if (techUpper === "SHADOW_ROOT") {
          techRootWeight = t < 0.2 ? 0.88 : t < 0.42 ? 0.88 * (1 - (t - 0.2) / 0.22) : 0;
        } else if (techUpper === "COLOR_MELT") {
          techRootWeight = Math.max(0, Math.min(1, (0.62 - t) / 0.62)) * 0.82;
        } else if (techUpper === "BALAYAGE") {
          const startPaint = 0.24 + (lock.index % 3) * 0.08 + Math.abs(across) * 0.1;
          techRootWeight = !lock.isHighlightRibbon
            ? 0.68
            : t < startPaint
              ? 0.8
              : Math.max(0, (1 - (t - startPaint) / 0.25) * 0.6);
        } else if (techUpper === "HIGHLIGHTS_FOIL" && !lock.isHighlightRibbon) {
          techRootWeight = 0.54;
        }

        const lockEdge = Math.abs(across);
        const curlPocketShadow =
          texture === "COILY"
            ? Math.max(0, -mid[2]) * 0.36
            : texture === "CURLY"
              ? Math.max(0, -mid[2]) * 0.2
              : 0;
        const occlusion = Math.min(
          0.95,
          Math.pow(Math.min(1, lockEdge), 2.8) * (0.45 + (1 - facing) * 0.35) + curlPocketShadow,
        );

        // Elliptical cross-section twist modulation + gentle root-to-tip keratin taper
        const tipTaper = flyaway ? 0.72 + 0.28 * (1 - Math.abs(t - 0.5) * 1.6) : 1.06 - t * 0.22;
        const ellipseTwist =
          texture === "COILY"
            ? 0.80 + 0.38 * (0.5 + 0.5 * mid[2])
            : texture === "CURLY"
              ? 0.88 + 0.24 * (0.5 + 0.5 * mid[2])
              : 1.0;
        ctx.lineWidth = (flyaway ? (0.5 + variation * 0.7) * caliberWidthMult * greyWidthMult : baseFibreWidth) * ellipseTwist * tipTaper;

        // Subtle zero-mean root-to-tip melanin gradient & UV photobleaching (richer root, softly lit tip)
        const tipShift = (t - 0.5) * 2 * cuticle.tipLift; // -tipLift at root, +tipLift at tip
        const agedBase: RGB = grey
          ? (t > 0.55 ? mixLin(filamentBase, canitiesWarmTipLin, ((t - 0.55) / 0.45) * cuticle.canitiesTipWarm * 6) : filamentBase)
          : tipShift > 0
            ? mixLin(filamentBase, filamentHighlight, tipShift * 1.45)
            : mixLin(filamentBase, undercoatBedLin, -tipShift * 1.15);

        const zonedBase =
          techRootWeight > 0 && !grey ? mixLin(agedBase, rootDarkLin, techRootWeight * 0.68) : agedBase;
        const zonedShadow =
          techRootWeight > 0 && !grey ? mixLin(filamentShadow, rootDarkLin, techRootWeight * 0.72) : filamentShadow;

        // Diffuse centered symmetrically on zonedBase so average matches Confirmed Colour box
        const litDiffuse = mixLin(zonedBase, filamentHighlight, Math.max(0, facing - 0.62) * (0.28 + dualScatter * 0.18));
        const shadedDiffuse = mixLin(litDiffuse, zonedShadow, occlusion * foldDepth);

        // Marschner TRT (double cortical transmission)
        const withTrt = mixLin(
          shadedDiffuse,
          grey ? filamentHighlight : trtLin,
          trtSurface * (0.14 + variation * 0.2) * sheenCoeff * cortexTransmit * (1 - techRootWeight * 0.45),
        );

        // Marschner TT edge forward scatter on outer/flyaway hairs
        const ttScatter =
          flyaway || Math.abs(across) > 0.74 ? (0.08 + (bleached ? 0.08 : 0)) * facing * (0.5 + 0.5 * dualScatter) : 0;
        const withTt = ttScatter > 0 ? mixLin(withTrt, filamentHighlight, ttScatter) : withTrt;

        // Energy-conservative Marschner R primary cuticle glint
        const glint = Math.pow(rSurface, 2.2) * Math.pow(depth, 1.25) * (0.42 + variation * 0.58);
        const finalLin = mixLin(
          withTt,
          grey ? greySpecLin : whiteSpecLin,
          Math.min(0.50, glint * (glossy ? 0.38 : 0.22) * sheenCoeff),
        );

        // Soft fade at start/end of flyaways
        const edgeFade =
          flyaway && (i === 0 || end === pts.length - 1) ? 0.4 : 1.0;

        ctx.globalAlpha = baseAlpha * edgeFade;
        ctx.strokeStyle = linearToCss(finalLin);
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]);
        for (let k = i + 1; k <= end; k++) {
          ctx.lineTo(pts[k][0], pts[k][1]);
        }
        ctx.stroke();
      }
    }
  }

  // Final micro-filament crown pass: crisp thin sub-pixel keratin strands arching across lock
  // seams break up soft vector ribbons on straight/wavy/curly hair (skipped on tight 4C coils
  // where random phase offsets would cross across helical spring loops).
  const microCount =
    texture === "COILY" ? 0 : density === "LOW" ? 90 : density === "HIGH" ? 180 : 135;
  for (let m = 0; m < microCount; m++) {
    const startX = -120 + random() * 1840;
    const phase = random() * Math.PI * 2;
    const mGrey = random() < effectiveGreyProb;
    const mStart = Math.floor(random() * (numSteps * 0.4));
    const mEnd = Math.min(numSteps, mStart + Math.floor(numSteps * (0.45 + random() * 0.45)));
    const mPath = new Path2D();
    for (let step = mStart; step <= mEnd; step++) {
      const t = step / numSteps;
      const [x, y] = sampleStrandPoint(
        t,
        texture,
        startX,
        (random() - 0.5) * 0.6,
        drift * (0.65 + random() * 0.02),
        bend * 0.92,
        frequency * (0.98 + (m % 5) * 0.015),
        phase,
        (m % 7) - 3,
        texture === "COILY" ? 6 : 2.5,
        coilX * 0.95,
        coilY * 0.85,
        height,
      );
      if (step === mStart) mPath.moveTo(x, y);
      else mPath.lineTo(x, y);
    }
    const isHighlightFilament = random() > 0.42;
    const mColor = mGrey
      ? (isHighlightFilament ? silverHiLin : silverShadowLin)
      : (isHighlightFilament ? mixLin(baseLin, highlightLin, 0.52) : mixLin(undercoatBedLin, baseLin, 0.38));
    ctx.globalAlpha = mGrey ? 0.16 : 0.24;
    ctx.lineWidth = (0.48 + random() * 0.58) * caliberWidthMult;
    ctx.strokeStyle = linearToCss(mColor);
    ctx.stroke(mPath);
  }
  ctx.globalAlpha = 1;
}

export function GeneratedHairStrands({
  texture,
  shade,
  silver,
  glossy,
  bleached = false,
  technique = "ALL_OVER",
  caliber = "MEDIUM",
  density = "MEDIUM",
  porosity = "NORMAL",
  condition = "HEALTHY",
  undercoatHex,
  lightAngle = 0,
  width = 480,
  exposure = 1.0,
  className,
}: GeneratedHairStrandsProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { base, shadow, highlight, greyShare } = shade;

  useEffect(() => {
    const canvasEl = ref.current;
    if (!canvasEl || canvasEl.width <= 0 || canvasEl.height <= 0) return;
    const renderCtx = canvasEl.getContext("2d");
    if (renderCtx) {
      paintStrands(
        renderCtx,
        texture,
        { base, shadow, highlight, greyShare },
        silver,
        glossy,
        bleached,
        technique,
        caliber,
        density,
        lightAngle,
        exposure,
        porosity,
        condition,
        undercoatHex,
      );
    }
  }, [texture, base, shadow, highlight, greyShare, silver, glossy, bleached, technique, caliber, density, porosity, condition, undercoatHex, lightAngle, width, exposure]);

  return (
    <canvas
      ref={ref}
      width={width}
      height={Math.round((width * 9) / 16)}
      aria-hidden="true"
      className={className}
      style={{ backgroundColor: base }}
    />
  );
}
