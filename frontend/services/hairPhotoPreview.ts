import { getDisplayedHairColor, getHairPreviewShade } from "./hairColorimetryService";

type HairPreviewShade = Pick<ReturnType<typeof getHairPreviewShade>, "base" | "shadow" | "highlight">;
export interface PhotoHairShade extends HairPreviewShade {
  greyShare?: number;
  referenceColour?: boolean;
  technique?: string;
}

export interface HairPhotoPaintOptions {
  technique?: string;
  caliber?: "FINE" | "MEDIUM" | "COARSE_RESISTANT";
  coily?: boolean;
  exposure?: number;
}

export const HAIR_PHOTOS = {
  SILKY_STRAIGHT: "/hair/macro-straight.webp",
  WAVY: "/hair/macro-wave.webp",
  CURLY: "/hair/macro-tight.webp",
  COILY: "/hair/macro-tight.webp",
} as const;

interface HairPhoto {
  pixels: ImageData;
  luminance: Uint8Array;
  strandRank: Uint8Array;
  reference: [number, number, number];
}

const photoCache = new Map<string, Promise<HairPhoto>>();

async function decodePhoto(source: string, maxSize?: number) {
  const image = new Image();
  image.src = source;
  await image.decode();
  const canvas = document.createElement("canvas");
  const scale = maxSize ? Math.min(1, maxSize / Math.max(image.naturalWidth, image.naturalHeight)) : 1;
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Hair photo canvas is unavailable");
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

export function loadHairPhoto(source: string, maxSize?: number): Promise<HairPhoto> {
  const key = `${source}|${maxSize ?? ""}`;
  const cached = photoCache.get(key);
  if (cached) return cached;
  const pending = decodePhoto(source, maxSize).then((pixels): HairPhoto => {
    const luminance = new Uint8Array(pixels.width * pixels.height);
    const histogram = new Uint32Array(256);
    for (let p = 0, i = 0; p < luminance.length; p++, i += 4) {
      const luma = Math.round(pixels.data[i] * 0.2126 + pixels.data[i + 1] * 0.7152 + pixels.data[i + 2] * 0.0722);
      luminance[p] = luma;
      histogram[luma]++;
    }
    function percentile(fraction: number) {
      let count = 0;
      for (let i = 0; i < histogram.length; i++) {
        count += histogram[i];
        if (count >= luminance.length * fraction) return i;
      }
      return 255;
    }
    return {
      pixels,
      luminance,
      strandRank: rankStrandDetail(luminance, pixels.width),
      reference: [percentile(0.07), percentile(0.50), percentile(0.95)],
    };
  }).catch((error: unknown) => {
    photoCache.delete(key);
    throw error;
  });
  photoCache.set(key, pending);
  return pending;
}

function rankStrandDetail(luminance: Uint8Array, width: number) {
  const detail = new Uint8Array(luminance.length);
  const histogram = new Uint32Array(256);
  let samples = 0;
  for (let index = 0; index < luminance.length; index++) {
    const x = index % width;
    const left = index - Math.min(x, 3);
    const right = index + Math.min(width - x - 1, 3);
    const ridge = luminance[index] - (luminance[left] + luminance[right]) / 2;
    const bin = Math.max(0, Math.min(255, Math.round(ridge) + 128));
    detail[index] = bin;
    histogram[bin]++;
    samples++;
  }

  // Ranking the photographed ridges lets different grey percentages pick
  // different strands even when the original photo is very dark or low contrast.
  const ranks = new Uint8Array(256);
  let cumulative = 0;
  for (let bin = 255; bin >= 0; bin--) {
    ranks[bin] = Math.round(255 * (cumulative + histogram[bin] / 2) / Math.max(1, samples));
    cumulative += histogram[bin];
  }
  return detail.map((bin) => ranks[bin]);
}

export function lightPhotoShade(shade: PhotoHairShade, light: Parameters<typeof getDisplayedHairColor>[1]): PhotoHairShade {
  return {
    base: getDisplayedHairColor(shade.base, light, shade.referenceColour),
    shadow: getDisplayedHairColor(shade.shadow, light, shade.referenceColour),
    highlight: getDisplayedHairColor(shade.highlight, light, shade.referenceColour),
    greyShare: shade.greyShare,
    technique: shade.technique,
  };
}

const mix = (a: number, b: number, weight: number) => a + (b - a) * weight;

function rgb(hex: string) {
  const color = Number.parseInt(hex.replace("#", ""), 16);
  return [color >> 16 & 255, color >> 8 & 255, color & 255];
}

const toLinear = (value: number) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
const toSrgb = (value: number) => 255 * (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055);
const linearRgb = Float32Array.from({ length: 256 }, (_, value) => toLinear(value / 255));
const SRGB_STEPS = 16384;
const displayRgb = Uint8ClampedArray.from(
  { length: SRGB_STEPS + 1 }, (_, step) => toSrgb(step / SRGB_STEPS),
);

function createHairMaterial([low, mid, high]: HairPhoto["reference"], shade: HairPreviewShade) {
  const base = rgb(shade.base).map((channel) => linearRgb[channel]);
  const shadow = rgb(shade.shadow).map((channel) => linearRgb[channel]);
  const highlight = rgb(shade.highlight).map((channel) => linearRgb[channel]);
  const diffuse = new Float32Array(256 * 3);
  const sheen = new Float32Array(256);
  // Marschner TRT secondary specular: light passes through cortex twice, so transmittance
  // squares relative to normalized cortical reflectance and boosts chromatic warmth/richness.
  const baseLuma = Math.max(0.012, 0.2126 * base[0] + 0.7152 * base[1] + 0.0722 * base[2]);
  // Dark eumelanin absorbs double-transmitted TRT heavily; keep boost modest so black/brown hair stays rich.
  const trtColor = [
    Math.min(1, base[0] * Math.pow(Math.max(0.15, base[0] / baseLuma), 0.65) * 1.20 + highlight[0] * 0.12),
    Math.min(1, base[1] * Math.pow(Math.max(0.15, base[1] / baseLuma), 0.65) * 1.16 + highlight[1] * 0.10),
    Math.min(1, base[2] * Math.pow(Math.max(0.15, base[2] / baseLuma), 0.65) * 1.14 + highlight[2] * 0.09),
  ];
  const centre = linearRgb[mid];
  const shadowRange = Math.max(0.003, centre - linearRgb[low]);
  const lightRange = Math.max(0.012, linearRgb[high] - centre);

  for (let value = 0; value < 256; value++) {
    const source = linearRgb[value];
    const shadeDepth = Math.max(0, (centre - source) / shadowRange);
    const illumination = Math.max(0, (source - centre) / lightRange);
    // Deep strand gaps keep losing light past the shadow reference (crevice entrapment).
    const occlusion = 1 / (1 + Math.max(0, shadeDepth - 1) * 1.65);
    const reflected = illumination / (1 + illumination);
    sheen[value] = reflected * reflected;
    for (let channel = 0; channel < 3; channel++) {
      diffuse[value * 3 + channel] = shadeDepth > 0
        ? mix(base[channel], shadow[channel], Math.min(1, shadeDepth)) * occlusion
        : mix(base[channel], highlight[channel], reflected * 0.72);
    }
  }

  return { diffuse, sheen, trtColor, baseLuma };
}

export function paintHairPhoto(
  canvas: HTMLCanvasElement,
  photo: HairPhoto,
  shade: PhotoHairShade,
  silver = "#b8b5b0",
  glossy = false,
  options: HairPhotoPaintOptions = {},
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width, height, data: source } = photo.pixels;
  if (width <= 0 || height <= 0 || source.length < width * height * 4) return;
  const material = createHairMaterial(photo.reference, shade);
  // Darkened root shade for Shadow Root / Color Melt / Balayage depth
  const rootShade: HairPreviewShade = {
    base: shade.shadow,
    shadow: "#0c0a09",
    highlight: shade.base,
  };
  const rootMaterial = createHairMaterial(photo.reference, rootShade);
  // Real canities (white hair) has medullary air vacuoles scattering light with a pearl-silver cool cast
  const silverMaterial = createHairMaterial(photo.reference, {
    shadow: "#5a595c",
    base: silver,
    highlight: "#eceae6",
  });
  const frame = new ImageData(width, height);
  const output = frame.data;
  const detailRadius = width > 600 ? 2 : 1;
  const greyShare = Math.max(0, Math.min(1, shade.greyShare ?? 0));
  const technique = (options.technique ?? shade.technique ?? "ALL_OVER").toUpperCase();
  const caliberScale = options.caliber === "FINE" ? 0.85 : options.caliber === "COARSE_RESISTANT" ? 1.18 : 1.0;
  const coilyContrast = options.coily ? 1.16 : 1.0;

  for (let y = 0; y < height; y++) {
    const ty = y / Math.max(1, height - 1);
    for (let x = 0; x < width; x++) {
      const tx = x / Math.max(1, width - 1);
      const index = y * width + x;
      const pixel = index * 4;
      const luminance = photo.luminance[index];
      const tone = luminance * 3;
      const left = index - detailRadius;
      const right = index + detailRadius;
      const hasDetail = x >= detailRadius && x < width - detailRadius;
      const ridge = hasDetail ? luminance - (photo.luminance[left] + photo.luminance[right]) / 2 : 0;
      const fibreExposure = 1 + Math.max(-0.22, Math.min(0.10, (ridge / 80) * caliberScale * coilyContrast));
      const sourceRed = source[pixel];
      const sourceGreen = source[pixel + 1];
      const sourceBlue = source[pixel + 2];
      const chroma = Math.max(sourceRed, sourceGreen, sourceBlue) - Math.min(sourceRed, sourceGreen, sourceBlue);
      const highlightNeutrality = 1 - Math.min(1, chroma / Math.max(1, luminance));
      const sheen = material.sheen[luminance];
      const ridgeShine = Math.max(0, Math.min(1, ridge / 15));

      // Marschner R (~4% Fresnel surface glint) + TRT (cortex-transmitted sheen, suppressed in dense dark melanin)
      const cortexTransmit = Math.min(1, Math.pow(material.baseLuma / 0.16, 0.45));
      const specStrength = sheen * (0.35 * highlightNeutrality + 0.65 * ridgeShine);
      const primaryR = specStrength * (glossy ? 0.08 : 0.045) * (options.coily ? 0.82 : 1.0);
      const secondaryTRT = Math.pow(sheen, 0.78) * (0.45 + 0.55 * (1 - ridgeShine)) * (glossy ? 0.11 : 0.065) * cortexTransmit;

      const grey = greyShare === 1 ? 1 : greyShare > 0
        ? Math.max(0, Math.min(1, (greyShare - photo.strandRank[index] / 255) * 7.5 + 0.5))
        : 0;

      // Technique depth weight (0 = full target, 1 = natural deeper root/lowlight)
      let rootWeight = 0;
      if (technique === "SHADOW_ROOT") {
        rootWeight = ty < 0.2 ? 0.92 : ty < 0.45 ? 0.92 * (1 - (ty - 0.2) / 0.25) : 0;
      } else if (technique === "COLOR_MELT") {
        rootWeight = Math.max(0, Math.min(1, 1 - ty / 0.68)) * 0.88;
      } else if (technique === "BALAYAGE") {
        const ribbonWave = 0.5 + 0.5 * Math.sin(tx * Math.PI * 7 + photo.strandRank[index] * 0.02);
        const startPaint = 0.22 + ribbonWave * 0.26;
        rootWeight = ty < startPaint ? 0.82 : Math.max(0, (1 - (ty - startPaint) / 0.28) * 0.55);
      }

      // Tone down overall hair swatch luminance slightly in linear light so dark-UI L1-L10
      // swatches match real hair depth while keeping white/grey strands clearly readable.
      const baseExposure = options.exposure ?? 0.56;
      const displayExposure = mix(baseExposure, 0.90, grey);
      const specTarget = Math.min(0.76, 0.34 + material.baseLuma * 1.15);
      for (let channel = 0; channel < 3; channel++) {
        const targetPigment = material.diffuse[tone + channel];
        const deeperRoot = rootMaterial.diffuse[tone + channel];
        const zonedPigment = mix(targetPigment, deeperRoot, rootWeight);
        const silverTone = silverMaterial.diffuse[tone + channel];
        const baseColor = Math.min(1, mix(zonedPigment, silverTone, grey) * fibreExposure);
        // Apply TRT colored subsurface bloom then subtle neutral R cuticle highlight
        const withTrt = mix(baseColor, material.trtColor[channel], secondaryTRT * (1 - grey * 0.75) * (1 - rootWeight * 0.6));
        const fibre = mix(withTrt, grey > 0.5 ? 0.88 : specTarget, primaryR + (grey > 0.5 ? primaryR * 0.35 : 0));
        output[pixel + channel] = displayRgb[Math.round(Math.max(0, Math.min(1, fibre * displayExposure)) * SRGB_STEPS)];
      }
      output[pixel + 3] = source[pixel + 3];
    }
  }
  ctx.putImageData(frame, 0, 0);
}
