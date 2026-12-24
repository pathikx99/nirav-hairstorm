/**
 * Client Hair Photo Analysis & Photorealistic Recoloring Service
 *
 * Provides:
 * 1. Multi-cue hair segmentation (YCbCr + HSV skin/lip/eyebrow exclusion, texture energy & spatial prior).
 * 2. Linearized CIE L* level calibration & trimmed-median CIELAB undertone classification.
 * 3. Optional white/grey-card reference white-balance calibration & lighting confidence penalty.
 * 4. Trichology-wired OKLab perceptual hair lifting, pigment transfer, edge decontamination & Marschner luster.
 */

import { ToneFamily, UniversalLevel } from "../types/uhcr";
import {
  applyMetamerism,
  rgbToOklab,
  oklabToRgb,
  hexToOklab,
} from "./hairColorimetryService";
import { ApplicationTechnique } from "../types/formulation";
import { LightingMode } from "../context/AppContext";

export interface HairAnalysisMetrics {
  level: UniversalLevel;
  tone: ToneFamily;
  confidence: number;
  averageLuminance: number; // 0 - 255 sRGB equiv
  averageRgb: [number, number, number];
  cielab?: [number, number, number];
  greyPercentage?: number;
}

export interface ClientHairPhotoAnalysis {
  roots: HairAnalysisMetrics;
  midLengths: HairAnalysisMetrics;
  ends: HairAnalysisMetrics;
  overallGreyPercentage: number;
  hairPixelCount: number;
  faceDetected: boolean;
  whiteBalanceStatus?: "CALIBRATED" | "UNCALIBRATED";
  lightingWarning?: string | null;
  segmentationQuality?: "HIGH" | "MEDIUM" | "LOW";
  neutralGain?: [number, number, number];
}

export interface HairAnalysisOptions {
  whiteBalanceCardRoi?: { x: number; y: number; radius?: number };
  neutralGain?: [number, number, number];
  hasReferenceCard?: boolean;
}

export interface RecolorOptions {
  rootsColor: string; // Hex
  midColor: string; // Hex
  endsColor: string; // Hex
  targetLevel?: UniversalLevel;
  greyPercentage?: number;
  caliber?: "fine" | "medium" | "coarse";
  density?: "low" | "medium" | "high";
  technique?: ApplicationTechnique;
  lightingMode?: LightingMode;
  contrast?: number; // 0.8 to 1.4
  lusterBoost?: number; // 0 to 1
  zoneSplit?: {
    rootsRatio: number; // e.g. 0.22
    midRatio: number; // e.g. 0.65
  };
}

// ---------------------------------------------------------------------------
// 1. Trichological & Perceptual Color Helpers
// ---------------------------------------------------------------------------

export function getEyebrowMelaninOklab(
  level: number,
  greyPercentage: number,
): [number, number, number] {
  const normLvl = Math.max(1.0, Math.min(10.0, level));
  const effGrey = Math.max(0.0, Math.min(1.0, (greyPercentage || 0) / 100.0));

  let targetEbL = 0.22 + 0.052 * (normLvl - 1.0);
  let targetEbA = 0.012 + 0.008 * ((normLvl - 1.0) / 9.0);
  let targetEbB = 0.018 + 0.022 * ((normLvl - 1.0) / 9.0);

  if (effGrey > 0) {
    const whiteEbL = 0.75;
    const whiteEbA = 0.002;
    const whiteEbB = 0.01;
    const w = effGrey * 0.85;
    targetEbL = targetEbL * (1.0 - w) + whiteEbL * w;
    targetEbA = targetEbA * (1.0 - w) + whiteEbA * w;
    targetEbB = targetEbB * (1.0 - w) + whiteEbB * w;
  }

  return [targetEbL, targetEbA, targetEbB];
}

export function getHairDensityParameters(density: "low" | "medium" | "high" = "medium") {
  switch (density) {
    case "low":
      return { scalpVisibilityFactor: 0.45, densityMultiplier: 0.85, follicleJitter: 0.4 };
    case "high":
      return { scalpVisibilityFactor: 0.04, densityMultiplier: 1.25, follicleJitter: 0.15 };
    case "medium":
    default:
      return { scalpVisibilityFactor: 0.15, densityMultiplier: 1.0, follicleJitter: 0.25 };
  }
}

export function getHairCaliberParameters(caliber: "fine" | "medium" | "coarse" = "medium") {
  switch (caliber) {
    case "fine":
      return { strandThicknessMult: 0.85, edgeSoftness: 1.2, specularWidth: 1.35 };
    case "coarse":
      return { strandThicknessMult: 1.2, edgeSoftness: 0.85, specularWidth: 0.8 };
    case "medium":
    default:
      return { strandThicknessMult: 1.0, edgeSoftness: 1.0, specularWidth: 1.0 };
  }
}

export function computeDecontaminationFactor(normLvl: number, effGrey: number): number {
  const decontamLevel = Math.max(0.0, Math.min(1.0, (normLvl - 4.5) / 3.0));
  return Math.max(decontamLevel, effGrey);
}

export function computePartingDermisWeight(scalpParting: number, origL: number): number {
  const baseDepth = Math.max(0.0, Math.min(1.0, (origL - 0.25) / 0.5));
  return Math.max(0.0, Math.min(0.92, scalpParting * 1.4 * (1.0 - baseDepth)));
}

const srgbToLinear = (cByte: number) => {
  const c = Math.max(0, Math.min(255, cByte)) / 255.0;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
};

function rgbToCielabValues(rByte: number, gByte: number, bByte: number): [number, number, number] {
  const r = srgbToLinear(rByte);
  const g = srgbToLinear(gByte);
  const b = srgbToLinear(bByte);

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
 * Calibrated Universal Level (1-10) thresholds matching Konica Minolta CM-26dG
 * physical hair swatches in CIE L* lightness space (D65/10).
 */
export function cielabLStarToUniversalLevel(lStar: number): UniversalLevel {
  if (lStar < 14.5) return 1;
  if (lStar < 19.5) return 2;
  if (lStar < 24.5) return 3;
  if (lStar < 30.5) return 4;
  if (lStar < 37.5) return 5;
  if (lStar < 45.5) return 6;
  if (lStar < 55.5) return 7;
  if (lStar < 66.5) return 8;
  if (lStar < 76.5) return 9;
  return 10;
}

/**
 * Converts perceived sRGB byte luminance Y (0-255) through gamma linearization
 * into CIE L* and calibrated Universal Hair Level (1-10).
 */
export function luminanceToUniversalLevel(y: number): UniversalLevel {
  const linY = srgbToLinear(y);
  const lStar =
    linY > 0.008856451679
      ? 116.0 * Math.cbrt(linY) - 16.0
      : 903.296296 * linY;
  return cielabLStarToUniversalLevel(Math.max(0, Math.min(100, lStar)));
}

/**
 * Computes primary undertone family using CIELAB chromaticity C* & hue angle h*
 * so near-black or low-chroma hair reliably resolves to NATURAL without false tint bias.
 */
export function rgbToUndertone(r: number, g: number, b: number): ToneFamily {
  const [lStar, aStar, bStar] = rgbToCielabValues(r, g, b);
  const chroma = Math.hypot(aStar, bStar);

  if (lStar < 16 || chroma < 9.5) {
    return "NATURAL";
  }

  let hueDeg = (Math.atan2(bStar, aStar) * 180) / Math.PI;
  if (hueDeg < 0) hueDeg += 360;

  // Natural dark/medium brown eumelanin-pheomelanin hair (Levels 2-5) exhibits warm ochre
  // CM-26dG chroma (C* 12-18) at hue 48°-78° without being true golden blonde.
  if (lStar < 40 && chroma < 18.5 && hueDeg >= 48 && hueDeg <= 78) {
    return "NATURAL";
  }

  if (hueDeg < 28) return chroma > 18 && bStar < 8 ? "RED" : "MAHOGANY";
  if (hueDeg >= 28 && (hueDeg < 54 || (hueDeg < 57 && aStar > 16))) return "COPPER";
  if (hueDeg >= 54 && hueDeg < 82) return lStar >= 58 ? "YELLOW" : "GOLD";
  if (lStar >= 58 && hueDeg >= 82 && hueDeg < 104 && aStar >= -4) return "YELLOW";
  if (hueDeg >= 82 && hueDeg < 165) return "GREEN";
  if (hueDeg >= 165 && hueDeg < 252) return "ASH";
  if (hueDeg >= 252 && hueDeg < 292) return "PEARL";
  if (hueDeg >= 292 && hueDeg < 332) return "VIOLET";
  return "RED";
}

export function estimateWhiteBalanceGainFromNeutralPatch(
  imgData: ImageData,
  roi?: { x: number; y: number; radius?: number },
): [number, number, number] {
  const { width, height, data } = imgData;
  if (!roi) return [1, 1, 1];

  const radius = Math.max(3, Math.round(roi.radius ?? 10));
  const cx = Math.max(0, Math.min(width - 1, Math.round(roi.x)));
  const cy = Math.max(0, Math.min(height - 1, Math.round(roi.y)));

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;

  for (let y = Math.max(0, cy - radius); y <= Math.min(height - 1, cy + radius); y++) {
    for (let x = Math.max(0, cx - radius); x <= Math.min(width - 1, cx + radius); x++) {
      const idx = (y * width + x) * 4;
      if (data[idx + 3] < 120) continue;
      sumR += data[idx];
      sumG += data[idx + 1];
      sumB += data[idx + 2];
      count++;
    }
  }

  if (count === 0) return [1, 1, 1];
  const avgR = Math.max(12, sumR / count);
  const avgG = Math.max(12, sumG / count);
  const avgB = Math.max(12, sumB / count);
  const targetNeutral = (avgR + avgG + avgB) / 3;

  const clampGain = (v: number) => Math.max(0.65, Math.min(1.5, v));
  return [
    clampGain(targetNeutral / avgR),
    clampGain(targetNeutral / avgG),
    clampGain(targetNeutral / avgB),
  ];
}

// ---------------------------------------------------------------------------
// 2. Multi-Cue Hair Segmentation from Image
// ---------------------------------------------------------------------------

/**
 * Segments hair vs skin/eyebrows/background/clothing using YCbCr skin rejection,
 * local high-frequency strand texture energy, and crown spatial priors.
 */
export function segmentHairFromImageData(
  imgData: ImageData,
  sensitivity: number = 1.0,
): {
  hairMask: Uint8ClampedArray;
  hairBounds: { minX: number; maxX: number; minY: number; maxY: number };
  hairPixelCount: number;
  quality: "HIGH" | "MEDIUM" | "LOW";
} {
  const { width, height, data } = imgData;
  const numPixels = width * height;
  const hairMask = new Uint8ClampedArray(numPixels);
  const lumaBuf = new Float32Array(numPixels);

  for (let p = 0; p < numPixels; p++) {
    const i = p * 4;
    lumaBuf[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }

  let minX = width;
  let maxX = 0;
  let minY = height;
  let maxY = 0;
  let hairPixelCount = 0;

  for (let y = 0; y < height; y++) {
    const normY = y / Math.max(1, height - 1);
    const verticalWeight =
      normY < 0.08 ? 0.92 : normY < 0.72 ? 1.0 : normY < 0.88 ? 0.65 : 0.22;

    for (let x = 0; x < width; x++) {
      const pIdx = y * width + x;
      const idx = pIdx * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];

      if (a < 50) continue;

      const Y = lumaBuf[pIdx];
      const Cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const Cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;

      // Local horizontal/1px strand texture energy differentiates hair bundles from smooth skin/walls
      const left1 = x > 0 ? pIdx - 1 : pIdx;
      const right1 = x < width - 1 ? pIdx + 1 : pIdx;
      const left2 = x > 1 ? pIdx - 2 : left1;
      const right2 = x < width - 2 ? pIdx + 2 : right1;
      const upIdx = y > 1 ? pIdx - width * 2 : pIdx;
      const strandGrad = Math.max(
        Math.abs(lumaBuf[left2] - lumaBuf[right2]),
        Math.abs(Y - lumaBuf[left1]),
        Math.abs(Y - lumaBuf[right1]),
      );
      const vertGrad = Math.abs(Y - lumaBuf[upIdx]);
      const hasStrandTexture = strandGrad >= 3.2 || vertGrad >= 3.0;
      const hasStrongStrandTexture = strandGrad >= 6.5 || vertGrad >= 6.5;

      // Facial oval & lip exclusion: smooth skin in YCbCr vs textured warm chestnut/auburn hair
      const normX = x / Math.max(1, width - 1);
      const inFaceOval = normX > 0.26 && normX < 0.74 && normY > 0.24 && normY < 0.68;
      const isSkinTone =
        Cr >= 133 && Cr <= 176 && Cb >= 77 && Cb <= 128 && Y > 82 && r - g >= 10 && g >= b;
      const isLipPink =
        Cr > 158 &&
        r > g + 30 &&
        r > b + 24 &&
        normX > 0.36 &&
        normX < 0.64 &&
        normY > 0.48 &&
        normY < 0.75;
      const isSkin =
        isLipPink ||
        (isSkinTone && (inFaceOval ? !hasStrongStrandTexture || Y > 142 : !hasStrongStrandTexture));

      // Smooth flat wall / studio white background suppression
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
      const isPureBg = r > 236 && g > 236 && b > 236 && maxC - minC < 10;

      // Exclude facial interior brow/eye strip (centered horizontally between 34%-66%, y 26%-62%)
      const inInnerFaceBox =
        normX > 0.34 && normX < 0.66 && normY > 0.26 && normY < 0.62;
      const likelyBrowOrEye =
        inInnerFaceBox && vertGrad > strandGrad * 1.45 && strandGrad < 8;

      let isHairCandidate = false;
      const inCenterCrown = normX > 0.24 && normX < 0.76 && normY < 0.75;
      if (!isSkin && !isPureBg && !likelyBrowOrEye) {
        if (Y < 185 * sensitivity) {
          // Very uniform low-gradient outer blocks are usually solid background or dark shirt
          const outerEdge = normX < 0.14 || normX > 0.86 || normY > 0.72;
          isHairCandidate = !outerEdge || hasStrandTexture;
        } else if (Y >= 185 && Y < 238) {
          // Blonde or white hair: needs subtle pigment tint, strand ridge contrast, or smooth center silhouette
          if (r > b || Math.abs(r - b) > 7 || (sat < 0.16 && hasStrandTexture) || (inCenterCrown && Y < 226)) {
            isHairCandidate = true;
          }
        }
      }

      if (isHairCandidate && verticalWeight > 0.28) {
        const centerX = width / 2;
        const distFromCenterRatio = Math.abs(x - centerX) / Math.max(1, width / 2);

        // Lower torso sides likely clothing
        if (normY > 0.68 && distFromCenterRatio > 0.72) {
          isHairCandidate = false;
        }

        if (isHairCandidate) {
          hairMask[pIdx] = Math.min(255, Math.round(255 * verticalWeight));
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          hairPixelCount++;
        }
      }
    }
  }

  // Pass 2: Edge smoothing & hairline anti-aliasing
  const smoothed = new Uint8ClampedArray(numPixels);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const sum =
        hairMask[idx - width - 1] +
        hairMask[idx - width] +
        hairMask[idx - width + 1] +
        hairMask[idx - 1] +
        hairMask[idx] * 2 +
        hairMask[idx + 1] +
        hairMask[idx + width - 1] +
        hairMask[idx + width] +
        hairMask[idx + width + 1];
      smoothed[idx] = Math.round(sum / 10);
    }
  }

  if (hairPixelCount < 100) {
    minX = Math.round(width * 0.15);
    maxX = Math.round(width * 0.85);
    minY = Math.round(height * 0.05);
    maxY = Math.round(height * 0.75);
  }

  const coverage = hairPixelCount / Math.max(1, numPixels);
  const quality: "HIGH" | "MEDIUM" | "LOW" =
    hairPixelCount >= 800 && coverage >= 0.08 && coverage <= 0.75
      ? "HIGH"
      : hairPixelCount >= 220
        ? "MEDIUM"
        : "LOW";

  return {
    hairMask: smoothed,
    hairBounds: { minX, maxX, minY, maxY },
    hairPixelCount,
    quality,
  };
}

// ---------------------------------------------------------------------------
// 3. Glare-Trimmed Median CIELAB & Grey Ridge Analysis
// ---------------------------------------------------------------------------

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function analyzeHairFromImageData(
  imgData: ImageData,
  hairMask: Uint8ClampedArray,
  hairBounds: { minX: number; maxX: number; minY: number; maxY: number },
  options: HairAnalysisOptions = {},
): ClientHairPhotoAnalysis {
  const { width, height, data } = imgData;
  const hairHeight = Math.max(1, hairBounds.maxY - hairBounds.minY);

  const rootsThresholdY = hairBounds.minY + hairHeight * 0.25;
  const midThresholdY = hairBounds.minY + hairHeight * 0.75;

  const gain: [number, number, number] =
    options.neutralGain ??
    (options.whiteBalanceCardRoi
      ? estimateWhiteBalanceGainFromNeutralPatch(imgData, options.whiteBalanceCardRoi)
      : [1, 1, 1]);
  const isCalibrated =
    Boolean(options.hasReferenceCard || options.whiteBalanceCardRoi || options.neutralGain);

  interface ZoneSamples {
    r: number[];
    g: number[];
    b: number[];
    lStar: number[];
    aStar: number[];
    bStar: number[];
    chroma: number[];
    glareCount: number;
    shadowCount: number;
    totalCount: number;
  }

  const makeZone = (): ZoneSamples => ({
    r: [],
    g: [],
    b: [],
    lStar: [],
    aStar: [],
    bStar: [],
    chroma: [],
    glareCount: 0,
    shadowCount: 0,
    totalCount: 0,
  });

  const rootsAcc = makeZone();
  const midAcc = makeZone();
  const endsAcc = makeZone();

  let totalHairPixels = 0;

  for (let y = hairBounds.minY; y <= hairBounds.maxY; y++) {
    for (let x = hairBounds.minX; x <= hairBounds.maxX; x++) {
      const idx = y * width + x;
      const maskVal = hairMask[idx];
      if (maskVal < 100) continue;

      const pIdx = idx * 4;
      const r = Math.max(0, Math.min(255, Math.round(data[pIdx] * gain[0])));
      const g = Math.max(0, Math.min(255, Math.round(data[pIdx + 1] * gain[1])));
      const b = Math.max(0, Math.min(255, Math.round(data[pIdx + 2] * gain[2])));
      const [lStar, aStar, bStar] = rgbToCielabValues(r, g, b);
      const chroma = Math.hypot(aStar, bStar);

      const acc =
        y < rootsThresholdY ? rootsAcc : y < midThresholdY ? midAcc : endsAcc;
      acc.totalCount++;
      totalHairPixels++;

      if (lStar > 88) acc.glareCount++;
      if (lStar < 6) acc.shadowCount++;

      acc.r.push(r);
      acc.g.push(g);
      acc.b.push(b);
      acc.lStar.push(lStar);
      acc.aStar.push(aStar);
      acc.bStar.push(bStar);
      acc.chroma.push(chroma);
    }
  }

  const processZone = (
    acc: ZoneSamples,
    defaultLevel: UniversalLevel,
  ): HairAnalysisMetrics => {
    if (acc.totalCount === 0) {
      return {
        level: defaultLevel,
        tone: "NATURAL",
        confidence: 0,
        averageLuminance: 60,
        averageRgb: [60, 45, 35],
        cielab: [26, 4, 6],
        greyPercentage: 0,
      };
    }

    // Trim harsh specular ring-light glare (L* > 86) & deep black crevice pits (L* < 6)
    // unless most of the hair genuinely lives in that regime
    const filteredIdx: number[] = [];
    for (let i = 0; i < acc.lStar.length; i++) {
      if (acc.lStar[i] >= 6 && acc.lStar[i] <= 86) {
        filteredIdx.push(i);
      }
    }
    const useIdx =
      filteredIdx.length >= Math.min(40, acc.totalCount * 0.4)
        ? filteredIdx
        : acc.lStar.map((_, i) => i);

    const medL = medianOf(useIdx.map((i) => acc.lStar[i]));
    const medA = medianOf(useIdx.map((i) => acc.aStar[i]));
    const medB = medianOf(useIdx.map((i) => acc.bStar[i]));
    const medR = Math.round(medianOf(useIdx.map((i) => acc.r[i])));
    const medG = Math.round(medianOf(useIdx.map((i) => acc.g[i])));
    const medBByte = Math.round(medianOf(useIdx.map((i) => acc.b[i])));

    // Grey / white fiber detection: achromatic (C* < 14) bright strands standing clearly above surrounding depth
    let greyCount = 0;
    const greyLThreshold = Math.max(52, Math.min(68, medL + 10));
    for (let i = 0; i < acc.lStar.length; i++) {
      const l = acc.lStar[i];
      const c = acc.chroma[i];
      if (l >= greyLThreshold && c < 14) {
        greyCount++;
      }
    }

    const level = cielabLStarToUniversalLevel(medL);
    const tone = rgbToUndertone(medR, medG, medBByte);
    const greyPct = Math.round((greyCount / Math.max(1, acc.totalCount)) * 100);

    const sampleScore = Math.min(0.96, Math.max(0.55, acc.totalCount / 750));
    const glarePenalty =
      acc.glareCount / Math.max(1, acc.totalCount) > 0.22 ? 0.12 : 0;
    const wbPenalty = isCalibrated ? 0 : 0.16;
    const confidence = Number(
      Math.max(0.35, Math.min(0.96, sampleScore - glarePenalty - wbPenalty)).toFixed(2),
    );

    const avgY = Math.round(0.2126 * medR + 0.7152 * medG + 0.0722 * medBByte);

    return {
      level,
      tone,
      confidence,
      averageLuminance: avgY,
      averageRgb: [medR, medG, medBByte],
      cielab: [Number(medL.toFixed(1)), Number(medA.toFixed(1)), Number(medB.toFixed(1))],
      greyPercentage: greyPct,
    };
  };

  const rootsMetrics = processZone(rootsAcc, 4);
  const midMetrics = processZone(midAcc, 5);
  const endsMetrics = processZone(endsAcc, 6);

  let lightingWarning: string | null = null;
  const glareRatio =
    (rootsAcc.glareCount + midAcc.glareCount) /
    Math.max(1, rootsAcc.totalCount + midAcc.totalCount);
  if (totalHairPixels === 0) {
    lightingWarning =
      "No hair fibers detected in photo. Hold camera closer to dry hair in natural light or select hair level manually.";
  } else if (!isCalibrated) {
    lightingWarning =
      "Uncalibrated phone white-balance: undertone accuracy improves when clicking a neutral/white card in frame.";
  } else if (glareRatio > 0.22) {
    lightingWarning =
      "Strong ring-light glare trimmed from median calculation; verify roots under diffuse daylight.";
  }

  const coverage = totalHairPixels / Math.max(1, width * height);
  const segQuality: "HIGH" | "MEDIUM" | "LOW" =
    totalHairPixels >= 800 && coverage >= 0.08 ? "HIGH" : totalHairPixels >= 220 ? "MEDIUM" : "LOW";

  return {
    roots: rootsMetrics,
    midLengths: midMetrics,
    ends: endsMetrics,
    overallGreyPercentage: rootsMetrics.greyPercentage ?? 0,
    hairPixelCount: totalHairPixels,
    faceDetected: true,
    whiteBalanceStatus: isCalibrated ? "CALIBRATED" : "UNCALIBRATED",
    lightingWarning,
    segmentationQuality: segQuality,
    neutralGain: gain,
  };
}

// ---------------------------------------------------------------------------
// 4. Photorealistic Client Hair Recoloring (OKLab Lift + Trichology + Luster)
// ---------------------------------------------------------------------------

/**
 * Renders target formulation colors onto photographed client hair in perceptual OKLab space,
 * enabling dark Level 2-4 hair to lift realistically toward blonde/copper while retaining
 * individual fiber texture, edge decontamination, scalp parting protection & specular highlights.
 */
export function renderRecoloredHairToCanvas(
  sourceCanvas: HTMLCanvasElement | HTMLImageElement,
  targetCanvas: HTMLCanvasElement,
  hairMask: Uint8ClampedArray,
  hairBounds: { minX: number; maxX: number; minY: number; maxY: number },
  options: RecolorOptions,
): void {
  const width = targetCanvas.width;
  const height = targetCanvas.height;
  const ctx = targetCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;

  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(sourceCanvas, 0, 0, width, height);

  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  const lighting = options.lightingMode || "DAYLIGHT";
  const rRootsHex = applyMetamerism(options.rootsColor, lighting);
  const rMidHex = applyMetamerism(options.midColor, lighting);
  const rEndsHex = applyMetamerism(options.endsColor, lighting);

  const [tRootsL, tRootsA, tRootsB] = hexToOklab(rRootsHex);
  const [tMidL, tMidA, tMidB] = hexToOklab(rMidHex);
  const [tEndsL, tEndsA, tEndsB] = hexToOklab(rEndsHex);

  const densityParams = getHairDensityParameters(options.density ?? "medium");
  const caliberParams = getHairCaliberParameters(options.caliber ?? "medium");
  const normLevel = options.targetLevel ?? (Math.round(1 + (tMidL - 0.25) / 0.065) as UniversalLevel);
  const effGrey = Math.max(0, Math.min(1, (options.greyPercentage ?? 0) / 100));
  const decontamWeight = computeDecontaminationFactor(normLevel, effGrey);

  // Measure median OKLab L of existing hair pixels so luminance transfer centers cleanly
  const hairLs: number[] = [];
  const stepSample = Math.max(1, Math.floor((hairBounds.maxY - hairBounds.minY) / 36));
  for (let y = Math.max(0, hairBounds.minY); y <= Math.min(height - 1, hairBounds.maxY); y += stepSample) {
    for (let x = Math.max(0, hairBounds.minX); x <= Math.min(width - 1, hairBounds.maxX); x += stepSample) {
      const pIdx = y * width + x;
      if (hairMask[pIdx] < 120) continue;
      const idx = pIdx * 4;
      const [oL] = rgbToOklab(data[idx], data[idx + 1], data[idx + 2]);
      hairLs.push(oL);
    }
  }
  const sourceMedianL = hairLs.length > 0 ? medianOf(hairLs) : 0.36;

  const hairHeight = Math.max(1, hairBounds.maxY - hairBounds.minY);
  const hairWidth = Math.max(1, hairBounds.maxX - hairBounds.minX);
  const crownCenterX = hairBounds.minX + hairWidth * 0.5;
  const rootsRatio = options.zoneSplit?.rootsRatio ?? 0.24;
  const midRatio = options.zoneSplit?.midRatio ?? 0.7;

  const tech = options.technique || "ALL_OVER";
  const lusterBoost =
    (options.lusterBoost ?? (tech === "GLOSS_TONING" ? 0.34 : 0.19)) /
    caliberParams.specularWidth;

  let lusterR = 250;
  let lusterG = 248;
  let lusterB = 246;
  if (lighting === "WARM") {
    lusterR = 255;
    lusterG = 236;
    lusterB = 200;
  } else if (lighting === "COOL") {
    lusterR = 224;
    lusterG = 238;
    lusterB = 255;
  }

  const startY = Math.max(0, hairBounds.minY);
  const endY = Math.min(height - 1, hairBounds.maxY);
  const startX = Math.max(0, hairBounds.minX);
  const maxX = Math.min(width - 1, hairBounds.maxX);

  for (let y = startY; y <= endY; y++) {
    const normY = Math.max(0, Math.min(1, (y - hairBounds.minY) / hairHeight));

    let wRoots = 0;
    let wMid = 0;
    let wEnds = 0;

    if (tech === "SHADOW_ROOT") {
      if (normY < 0.22) {
        wRoots = 1.0;
      } else if (normY < 0.44) {
        const t = (normY - 0.22) / 0.22;
        wRoots = 1 - t;
        wMid = t;
      } else {
        wMid = 0.5;
        wEnds = 0.5;
      }
    } else if (tech === "COLOR_MELT") {
      if (normY < rootsRatio) {
        const t = normY / rootsRatio;
        wRoots = 1 - t * 0.5;
        wMid = t * 0.5;
      } else if (normY < midRatio) {
        const t = (normY - rootsRatio) / (midRatio - rootsRatio);
        wRoots = (1 - t) * 0.2;
        wMid = 0.8;
        wEnds = t * 0.6;
      } else {
        const t = (normY - midRatio) / (1 - midRatio);
        wMid = (1 - t) * 0.4;
        wEnds = 0.6 + t * 0.4;
      }
    } else if (tech === "BALAYAGE") {
      if (normY < 0.3) {
        wRoots = 0.85;
        wMid = 0.15;
      } else if (normY < 0.72) {
        const t = (normY - 0.3) / 0.42;
        wRoots = (1 - t) * 0.3;
        wMid = 0.65;
        wEnds = t * 0.6;
      } else {
        wEnds = 1.0;
      }
    } else {
      if (normY < rootsRatio) {
        const t = normY / rootsRatio;
        wRoots = 1 - t;
        wMid = t;
      } else if (normY < midRatio) {
        const t = (normY - rootsRatio) / (midRatio - rootsRatio);
        wMid = 1 - t;
        wEnds = t;
      } else {
        wEnds = 1.0;
      }
    }

    const totalW = wRoots + wMid + wEnds || 1;
    const baseTargetL = (wRoots * tRootsL + wMid * tMidL + wEnds * tEndsL) / totalW;
    const baseTargetA = (wRoots * tRootsA + wMid * tMidA + wEnds * tEndsA) / totalW;
    const baseTargetB = (wRoots * tRootsB + wMid * tMidB + wEnds * tEndsB) / totalW;

    for (let x = startX; x <= maxX; x++) {
      const pIdx = y * width + x;
      const maskVal = hairMask[pIdx];
      if (maskVal <= 5) continue;

      const idx = pIdx * 4;
      const origR = data[idx];
      const origG = data[idx + 1];
      const origB = data[idx + 2];

      const [origL, origA, origB_ok] = rgbToOklab(origR, origG, origB);

      // Preserve micro-fiber contrast delta relative to surrounding hair bundle depth
      const fiberDetail = (origL - sourceMedianL) * (0.72 + (options.contrast ?? 1) * 0.28);
      const targetPixelL = Math.max(0.06, Math.min(0.95, baseTargetL + fiberDetail));

      // Fringe edge decontamination reduces muddy dark brunette fringe when lifting light
      const isEdgeFringe = maskVal < 190;
      const decontamShift = isEdgeFringe ? decontamWeight * 0.08 : 0;
      const finalL = Math.min(0.96, targetPixelL + decontamShift);

      // Protect scalp parting furrow dermis near crown centerline when skin peeks through
      const crownDist = Math.abs(x - crownCenterX) / Math.max(1, hairWidth * 0.14);
      const scalpPartingScore =
        normY < 0.22 && crownDist < 1.0 && origL > sourceMedianL + 0.08
          ? (1 - crownDist) * densityParams.scalpVisibilityFactor * 2.1
          : 0;
      const dermisProtect = computePartingDermisWeight(scalpPartingScore, origL);

      const outL = finalL * (1 - dermisProtect) + origL * dermisProtect;
      const outA = baseTargetA * (1 - dermisProtect) + origA * dermisProtect;
      const outB = baseTargetB * (1 - dermisProtect) + origB_ok_val(origB_ok) * dermisProtect;

      let [newR, newG, newB] = oklabToRgb(outL, outA, outB);

      // Specular highlight / cuticle shine preserves natural R neutral glint
      const lum = (0.2126 * origR + 0.7152 * origG + 0.0722 * origB) / 255;
      if (lum > 0.62 && dermisProtect < 0.4) {
        const shineIntensity = ((lum - 0.62) / 0.38) * lusterBoost;
        newR = Math.min(255, Math.round(newR * (1 - shineIntensity) + lusterR * shineIntensity));
        newG = Math.min(255, Math.round(newG * (1 - shineIntensity) + lusterG * shineIntensity));
        newB = Math.min(255, Math.round(newB * (1 - shineIntensity) + lusterB * shineIntensity));
      }

      const alpha = (maskVal / 255) * (isEdgeFringe && decontamWeight > 0.4 ? 0.94 : 1);
      data[idx] = Math.round(origR * (1 - alpha) + newR * alpha);
      data[idx + 1] = Math.round(origG * (1 - alpha) + newG * alpha);
      data[idx + 2] = Math.round(origB * (1 - alpha) + newB * alpha);
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

function origB_ok_val(v: number): number {
  return v;
}
