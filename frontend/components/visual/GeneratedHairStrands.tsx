"use client";

import { useEffect, useRef } from "react";
import type { PhotoHairShade } from "../../services/hairPhotoPreview";

export type StrandTexture = "WAVY" | "SILKY_STRAIGHT" | "CURLY" | "COILY";
export type StrandCaliber = "FINE" | "MEDIUM" | "COARSE_RESISTANT";
export type StrandDensity = "LOW" | "MEDIUM" | "HIGH";
type RGB = [number, number, number];

interface GeneratedHairStrandsProps {
  texture: StrandTexture;
  shade: PhotoHairShade;
  silver: string;
  glossy: boolean;
  bleached?: boolean;
  technique?: string;
  caliber?: StrandCaliber;
  density?: StrandDensity;
  lightAngle?: number; // -0.25 .. +0.25 light elevation shift
  width?: number;
  className?: string;
}

const profiles = {
  SILKY_STRAIGHT: { bend: 12, frequency: 0.68, drift: 32, coilDepth: 0, steps: 88, spacing: 100 },
  WAVY: { bend: 64, frequency: 1.65, drift: 70, coilDepth: 0, steps: 96, spacing: 104 },
  CURLY: { bend: 86, frequency: 3.35, drift: 42, coilDepth: 28, steps: 112, spacing: 106 },
  COILY: { bend: 54, frequency: 7.4, drift: 22, coilDepth: 36, steps: 140, spacing: 94 },
} satisfies Record<
  StrandTexture,
  { bend: number; frequency: number; drift: number; coilDepth: number; steps: number; spacing: number }
>;

function rgb(hex: string): RGB {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex;
  const value = Number.parseInt(clean, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function blend(from: RGB, to: RGB, amount: number): RGB {
  const c = Math.max(0, Math.min(1, amount));
  return [
    from[0] + (to[0] - from[0]) * c,
    from[1] + (to[1] - from[1]) * c,
    from[2] + (to[2] - from[2]) * c,
  ];
}

function colour(value: RGB) {
  return `rgb(${value.map((v) => Math.max(0, Math.min(255, Math.round(v)))).join(",")})`;
}

/**
 * Marschner-derived secondary TRT highlight: double cortical transmission
 * squares normalized dye absorption so rich coppers, golds, violets, and reds
 * exhibit a deeply saturated secondary sheen shifted slightly tip-ward of R.
 */
function computeTrtPigment(base: RGB, highlight: RGB): RGB {
  const norm = [base[0] / 255, base[1] / 255, base[2] / 255];
  const lum = Math.max(0.04, 0.2126 * norm[0] + 0.7152 * norm[1] + 0.0722 * norm[2]);
  const sq = [
    Math.min(1, norm[0] * Math.pow(Math.max(0.2, norm[0] / lum), 0.7) * 1.22 + (highlight[0] / 255) * 0.12),
    Math.min(1, norm[1] * Math.pow(Math.max(0.2, norm[1] / lum), 0.7) * 1.18 + (highlight[1] / 255) * 0.10),
    Math.min(1, norm[2] * Math.pow(Math.max(0.2, norm[2] / lum), 0.7) * 1.14 + (highlight[2] / 255) * 0.09),
  ];
  return [sq[0] * 255, sq[1] * 255, sq[2] * 255];
}

function dimLinear(value: RGB, factor = 0.56): RGB {
  return value.map((ch) => {
    const s = Math.max(0, Math.min(1, ch / 255));
    const lin = s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    const dimmed = Math.min(1, lin * factor);
    const out = dimmed <= 0.0031308 ? 12.92 * dimmed : 1.055 * dimmed ** (1 / 2.4) - 0.055;
    return out * 255;
  }) as RGB;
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
  exposure = 0.56,
) {
  const profile = profiles[texture];
  const { bend, frequency, drift, coilDepth, steps: numSteps, spacing: lockSpacing } = profile;
  const base = dimLinear(rgb(shade.base), exposure);
  const shadow = dimLinear(rgb(shade.shadow), exposure);
  const rootDark: RGB = blend(shadow, [12, 10, 9], 0.56);
  const rawHighlight = dimLinear(rgb(shade.highlight), exposure);
  const highlightLuma = rawHighlight[0] * 0.2126 + rawHighlight[1] * 0.7152 + rawHighlight[2] * 0.0722;
  const highlight = bleached
    ? blend(rawHighlight, [highlightLuma, highlightLuma, highlightLuma], 0.26)
    : rawHighlight;
  const trtColor = computeTrtPigment(base, highlight);
  const foldDepth = (bleached ? 0.25 : 0.36 + Math.max(0, (base[0] - 100) / 480))
    * (texture === "COILY" ? 1.28 : texture === "CURLY" ? 1.12 : 1.0);
  const silverBase = rgb(silver);
  const greyShare = Math.max(0, Math.min(1, shade.greyShare ?? 0));
  const width = 1600;
  const height = 900;
  let seed = 6251;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  ctx.setTransform(ctx.canvas.width / width, 0, 0, ctx.canvas.height / height, 0, 0);
  ctx.fillStyle = colour(blend(base, shadow, texture === "COILY" ? 0.84 : 0.76));
  ctx.fillRect(0, 0, width, height);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const caliberWidthMult = caliber === "FINE" ? 0.72 : caliber === "COARSE_RESISTANT" ? 1.32 : 1.0;
  const fibresPerLock = density === "LOW" ? 56 : density === "HIGH" ? 88 : 72;
  const techUpper = (technique || "ALL_OVER").toUpperCase();

  // Deep under-layer bed of finer, darker fibres creates authentic inter-bundle depth & crevice shadow
  const bedCount = density === "LOW" ? 360 : density === "HIGH" ? 540 : 460;
  for (let index = 0; index < bedCount; index++) {
    const start = index * (2020 / bedCount) - 190 + random() * 3.5;
    const phase = start / 290;
    const path = new Path2D();
    const bedSteps = texture === "COILY" ? 64 : 48;
    for (let step = 0; step <= bedSteps; step++) {
      const t = step / bedSteps;
      const harmonic = texture === "COILY"
        ? Math.sin(t * frequency * 5.2 + phase) + 0.38 * Math.sin(t * frequency * 11.4 + phase)
        : Math.sin(t * frequency * 5.4 + phase);
      const x = start + harmonic * bend * 0.52 + t * drift;
      const y = t * height + (texture === "COILY" ? Math.cos(t * frequency * 6.0 + phase) * 14 : 0);
      if (step === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    }
    const bedTint = blend(shadow, techUpper === "SHADOW_ROOT" ? rootDark : base, 0.22 + random() * 0.42);
    ctx.strokeStyle = colour(bedTint);
    ctx.lineWidth = (0.55 + random() * 2.0) * caliberWidthMult;
    ctx.stroke(path);
  }

  // Distinct clumped locks ordered randomly so foreground & background lock bundles interweave naturally
  const lockCount = Math.round(1880 / lockSpacing) + 2;
  const locks = Array.from({ length: lockCount }, (_, index) => ({
    index,
    centre: index * lockSpacing - 210 + (random() - 0.5) * 28,
    phase: index * 0.26 + (random() - 0.5) * 0.42,
    amplitude: bend * (0.76 + random() * 0.38),
    frequency: frequency * (0.94 + random() * 0.12),
    drift: drift * (0.45 + random() * 0.92),
    light: 0.25 + random() * 0.48 + lightAngle,
    spread: 0.9 + random() * 0.32,
    isHighlightRibbon:
      techUpper === "BALAYAGE"
        ? index % 3 !== 0
        : techUpper === "HIGHLIGHTS_FOIL"
          ? index % 2 === 0
          : false,
    order: random(),
  })).sort((a, b) => a.order - b.order);

  // Subtle cuticle tilt shift: primary specular R sits ~-0.075 toward root, TRT sits +0.085 toward tip
  const tiltShiftR = -0.075;
  const tiltShiftTrt = 0.085;
  const sheenCoeff = (glossy ? 1.32 : 1.0) * (texture === "SILKY_STRAIGHT" ? 1.15 : texture === "COILY" ? 0.78 : 1.0);

  for (const lock of locks) {
    for (let index = 0; index < fibresPerLock; index++) {
      const depth = index / (fibresPerLock - 1);
      const across = random() * 2 - 1;
      const variation = random();
      const hueJitter = (random() - 0.5) * 14; // natural strand-to-strand melanin variance
      const grey = random() < greyShare;
      const flyaway = index >= fibresPerLock - (texture === "COILY" ? 6 : 4);
      const offset = across * lockSpacing * (flyaway ? 1.12 : 0.78) * lock.spread;
      const phase = lock.phase + across * (texture === "COILY" ? 0.42 : 0.22);
      const waviness = (random() - 0.5) * (flyaway ? (texture === "COILY" ? 56 : 42) : (texture === "COILY" ? 12 : 5));
      const flyawayStart = Math.floor(random() * (numSteps * 0.34));
      const firstStep = flyaway ? flyawayStart : 0;
      const lastStep = flyaway ? Math.min(numSteps, firstStep + Math.floor(numSteps * 0.52) + Math.floor(random() * 14)) : numSteps;

      // Air-vacuole pearl-silver for white hair vs jittered pigment for dyed/melanin hair
      const filamentShadow: RGB = grey
        ? blend(silverBase, [28, 30, 34], 0.52)
        : [shadow[0] + hueJitter * 0.4, shadow[1] + hueJitter * 0.25, shadow[2]];
      const filamentBase: RGB = grey
        ? silverBase
        : [base[0] + hueJitter * 0.65, base[1] + hueJitter * 0.4, base[2] - hueJitter * 0.15];
      const filamentHighlight: RGB = grey
        ? blend(silverBase, [248, 248, 250], 0.32)
        : highlight;
      const pigment = blend(filamentShadow, filamentBase, 0.54 + variation * 0.46);

      const path = new Path2D();
      const lighting = ctx.createLinearGradient(0, 0, 0, height);
      const stopStep = texture === "COILY" ? 3 : 4;

      for (let step = firstStep; step <= lastStep; step++) {
        const t = step / numSteps;
        const angle = t * lock.frequency * Math.PI * 2 + phase;
        const spread = 0.94 + Math.sin(angle * 0.64 + lock.phase) * 0.24;
        const secondaryHarmonic = texture === "COILY"
          ? 0.44 * Math.sin(angle * 2.15 + phase * 1.3) + 0.16 * Math.cos(angle * 3.1)
          : 0.22 * Math.sin(angle * 1.77 + phase);
        const x =
          lock.centre +
          offset * spread +
          lock.drift * t +
          lock.amplitude * (Math.sin(angle) + secondaryHarmonic) +
          Math.sin(t * 10.4 + across * 6) * waviness;
        const y = t * height + Math.cos(angle) * coilDepth;
        if (step === firstStep) path.moveTo(x, y);
        else path.lineTo(x, y);

        if (step === firstStep || step === lastStep || step % stopStep === 0) {
          // Determine root/technique spatial modulation along vertical strand progress t
          let techRootWeight = 0;
          if (techUpper === "SHADOW_ROOT") {
            techRootWeight = t < 0.22 ? 0.9 : t < 0.44 ? 0.9 * (1 - (t - 0.22) / 0.22) : 0;
          } else if (techUpper === "COLOR_MELT") {
            techRootWeight = Math.max(0, Math.min(1, (0.64 - t) / 0.64)) * 0.85;
          } else if (techUpper === "BALAYAGE") {
            const startPaint = 0.24 + (lock.index % 3) * 0.08 + Math.abs(across) * 0.1;
            techRootWeight = !lock.isHighlightRibbon
              ? 0.72
              : t < startPaint
                ? 0.85
                : Math.max(0, (1 - (t - startPaint) / 0.25) * 0.65);
          } else if (techUpper === "HIGHLIGHTS_FOIL" && !lock.isHighlightRibbon) {
            techRootWeight = 0.58;
          }

          const facing = (1 + Math.sin(angle + 0.55 + across * 0.5)) / 2;
          const localCenter = lock.light + Math.sin(t * 6 + phase) * 0.08;
          const lockEdge = Math.abs(across + Math.sin(angle * 0.58 + phase) * 0.22);
          const curlPocketShadow =
            texture === "COILY"
              ? Math.max(0, -Math.cos(angle)) * 0.48
              : texture === "CURLY"
                ? Math.max(0, -Math.cos(angle)) * 0.24
                : 0;
          const occlusion =
            Math.min(1, Math.pow(Math.min(1, lockEdge), 2.7) * (0.55 + (1 - facing) * 0.45) + curlPocketShadow);

          const zonedBase = techRootWeight > 0 && !grey ? blend(filamentBase, rootDark, techRootWeight * 0.72) : filamentBase;
          const zonedPigment = techRootWeight > 0 && !grey ? blend(pigment, rootDark, techRootWeight * 0.78) : pigment;
          const diffuse = blend(blend(zonedPigment, zonedBase, facing), filamentShadow, occlusion * foldDepth);

          // Marschner R (root-shifted neutral specular highlight band)
          const rWindow = Math.exp(-(((t - (localCenter + tiltShiftR)) ** 2) / (caliber === "FINE" ? 0.032 : 0.044)));
          const rSurface = Math.pow(facing, 2.2) * rWindow * (1 - occlusion * 0.6);

          // Marschner TRT (tip-shifted saturated secondary glow traversing pigment twice)
          const trtWindow = Math.exp(-(((t - (localCenter + tiltShiftTrt)) ** 2) / 0.058));
          const trtSurface = Math.pow(facing, 1.55) * trtWindow * (1 - occlusion * 0.52);

          // TT edge forward scattering on fine / outer flyaways
          const ttScatter = flyaway || across > 0.72 || across < -0.72 ? (0.14 + (bleached ? 0.1 : 0)) * facing : 0;

          const trtLit = blend(
            diffuse,
            grey ? filamentHighlight : trtColor,
            trtSurface * (0.34 + variation * 0.42) * sheenCoeff * (1 - techRootWeight * 0.45),
          );
          const withTt = ttScatter > 0 ? blend(trtLit, filamentHighlight, ttScatter) : trtLit;
          const glint = Math.pow(rSurface, 1.8) * Math.pow(depth, 1.6) * (0.45 + variation * 0.55);
          const whiteSpec: RGB = grey ? [246, 247, 250] : [244, 240, 236];
          const sheen = blend(withTt, whiteSpec, glint * (glossy ? 0.42 : 0.25) * sheenCoeff);
          const alpha = flyaway && (step === firstStep || step === lastStep) ? 0 : 1;
          lighting.addColorStop(Math.max(0, Math.min(1, t)), alpha ? colour(sheen) : "transparent");
        }
      }

      const fibreWidth = (0.88 + variation * 2.45) * (1.22 - depth * 0.42) * caliberWidthMult;
      if (!flyaway && depth > 0.58) {
        // Cylindrical edge darkening models fiber circular rim reflectance drop-off
        ctx.strokeStyle = colour(blend(filamentShadow, filamentBase, 0.22));
        ctx.globalAlpha = 0.34;
        ctx.lineWidth = fibreWidth + 0.85 * caliberWidthMult;
        ctx.stroke(path);
      }
      ctx.strokeStyle = lighting;
      ctx.globalAlpha = flyaway ? 0.32 + variation * 0.28 : 0.72 + variation * 0.28;
      ctx.lineWidth = flyaway ? (0.55 + variation * 0.78) * caliberWidthMult : fibreWidth;
      ctx.stroke(path);
    }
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
  lightAngle = 0,
  width = 480,
  exposure = 0.56,
  className,
}: GeneratedHairStrandsProps & { exposure?: number }) {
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
      );
    }
  }, [texture, base, shadow, highlight, greyShare, silver, glossy, bleached, technique, caliber, density, lightAngle, width, exposure]);

  return (
    <canvas
      ref={ref}
      width={width}
      height={Math.round((width * 9) / 16)}
      aria-hidden="true"
      className={className}
      style={{ backgroundColor: shadow }}
    />
  );
}
