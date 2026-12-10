"use client";

import { useEffect, useRef } from "react";
import type { PhotoHairShade } from "../../services/hairPhotoPreview";

type StrandTexture = "WAVY" | "SILKY_STRAIGHT" | "CURLY";
type RGB = [number, number, number];

interface GeneratedHairStrandsProps {
  texture: StrandTexture;
  shade: PhotoHairShade;
  silver: string;
  glossy: boolean;
  bleached?: boolean;
  width?: number;
  className?: string;
}

const profiles = {
  SILKY_STRAIGHT: { bend: 14, frequency: 0.7, drift: 36 },
  WAVY: { bend: 66, frequency: 1.65, drift: 74 },
  CURLY: { bend: 87, frequency: 3.4, drift: 43 },
} satisfies Record<StrandTexture, { bend: number; frequency: number; drift: number }>;

function rgb(hex: string): RGB {
  const value = Number.parseInt(hex.slice(1), 16);
  return [value >> 16 & 255, value >> 8 & 255, value & 255];
}

function blend(from: RGB, to: RGB, amount: number): RGB {
  return [
    from[0] + (to[0] - from[0]) * amount,
    from[1] + (to[1] - from[1]) * amount,
    from[2] + (to[2] - from[2]) * amount,
  ];
}

function colour(value: RGB) {
  return `rgb(${value.map(Math.round).join(",")})`;
}

function paintStrands(
  ctx: CanvasRenderingContext2D,
  texture: StrandTexture,
  shade: PhotoHairShade,
  silver: string,
  glossy: boolean,
  bleached: boolean,
) {
  const { bend, frequency, drift } = profiles[texture];
  const coilDepth = texture === "CURLY" ? 29 : 0;
  const base = rgb(shade.base);
  const shadow = rgb(shade.shadow);
  const rawHighlight = rgb(shade.highlight);
  const highlightLuma = rawHighlight[0] * 0.2126 + rawHighlight[1] * 0.7152 + rawHighlight[2] * 0.0722;
  const highlight = bleached
    ? blend(rawHighlight, [highlightLuma, highlightLuma, highlightLuma], 0.28)
    : rawHighlight;
  const foldDepth = bleached ? 0.24 : 0.34 + Math.max(0, (base[0] - 100) / 490);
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
  ctx.fillStyle = colour(blend(base, shadow, 0.74));
  ctx.fillRect(0, 0, width, height);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // A darker bed of fine fibres fills the spaces between the front locks.
  // It also keeps the corners and the gaps from showing a flat canvas.
  for (let index = 0; index < 460; index++) {
    const start = index * 4.4 - 190 + random() * 3;
    const phase = start / 300;
    const path = new Path2D();
    for (let step = 0; step <= 48; step++) {
      const t = step / 48;
      const x = start + Math.sin(t * frequency * 5.4 + phase) * bend * 0.52 + t * drift;
      if (step === 0) path.moveTo(x, 0);
      else path.lineTo(x, t * height);
    }
    ctx.strokeStyle = colour(blend(shadow, base, 0.24 + random() * 0.46));
    ctx.lineWidth = 0.55 + random() * 2;
    ctx.stroke(path);
  }

  // Neighbouring fibres travel in locks. Stagger their shape, width and
  // light so the whole frame does not read as one repeating sheet.
  const lockSpacing = 104;
  const locks = Array.from({ length: 20 }, (_, index) => ({
    centre: index * lockSpacing - 210 + (random() - 0.5) * 27,
    phase: index * 0.24 + (random() - 0.5) * 0.36,
    amplitude: bend * (0.77 + random() * 0.36),
    frequency: frequency * (0.96 + random() * 0.09),
    drift: drift * (0.45 + random() * 0.95),
    light: 0.24 + random() * 0.53,
    spread: 0.92 + random() * 0.3,
    order: random(),
  })).sort((a, b) => a.order - b.order);

  // Composite one lock at a time, so an overlapping lock covers each
  // section consistently instead of interleaving two layers of strokes.
  const fibresPerLock = 72;
  for (const lock of locks) {
    for (let index = 0; index < fibresPerLock; index++) {
      const depth = index / (fibresPerLock - 1);
      const across = random() * 2 - 1;
      const variation = random();
      const grey = random() < greyShare;
      const flyaway = index >= fibresPerLock - 3;
      const offset = across * lockSpacing * (flyaway ? 1.08 : 0.76) * lock.spread;
      const phase = lock.phase + across * 0.22;
      const waviness = (random() - 0.5) * (flyaway ? 44 : 5);
      const flyawayStart = Math.floor(random() * 30);
      const firstStep = flyaway ? flyawayStart : 0;
      const lastStep = flyaway ? firstStep + 48 + Math.floor(random() * 16) : 96;
      const filamentShadow = grey ? blend(silverBase, [0, 0, 0], 0.48) : shadow;
      const filamentBase = grey ? silverBase : base;
      const filamentHighlight = grey ? blend(silverBase, [255, 255, 255], 0.26) : highlight;
      const pigment = blend(filamentShadow, filamentBase, 0.57 + variation * 0.43);

      const path = new Path2D();
      const lighting = ctx.createLinearGradient(0, 0, 0, height);

      for (let step = firstStep; step <= lastStep; step++) {
        const t = step / 96;
        const angle = t * lock.frequency * Math.PI * 2 + phase;
        const spread = 0.94 + Math.sin(angle * 0.64 + lock.phase) * 0.24;
        const x = lock.centre + offset * spread + lock.drift * t
          + lock.amplitude * (Math.sin(angle) + 0.22 * Math.sin(angle * 1.77 + phase))
          + Math.sin(t * 10.4 + across * 6) * waviness;
        const y = t * height + Math.cos(angle) * coilDepth;
        if (step === firstStep) path.moveTo(x, y);
        else path.lineTo(x, y);

        if (step === firstStep || step === lastStep || step % 4 === 0) {
          // Use the curve direction and lock cross-section to place
          // reflections and shadows, with a narrow glint on some fibres.
          const facing = (1 + Math.sin(angle + 0.55 + across * 0.5)) / 2;
          const lightCentre = lock.light + Math.sin(t * 6 + phase) * 0.085;
          const lightWindow = Math.exp(-((t - lightCentre) ** 2) / 0.045);
          const lockEdge = Math.abs(across + Math.sin(angle * 0.58 + phase) * 0.2);
          const occlusion = Math.min(1, lockEdge) ** 3 * (0.55 + (1 - facing) * 0.45);
          const diffuse = blend(blend(pigment, filamentBase, facing), filamentShadow, occlusion * foldDepth);
          const surfaceLight = facing ** 2 * lightWindow * (1 - occlusion * 0.55);
          const lit = blend(diffuse, filamentHighlight, surfaceLight * (0.28 + variation * 0.68));
          const glint = surfaceLight ** 2 * depth ** 2 * variation ** 3;
          const sheen = blend(lit, [231, 223, 215], glint * (glossy ? 0.32 : 0.19));
          const alpha = flyaway && (step === firstStep || step === lastStep) ? 0 : 1;
          lighting.addColorStop(t, alpha ? colour(sheen) : "transparent");
        }
      }

      const fibreWidth = (0.9 + variation * 2.6) * (1.24 - depth * 0.44);
      if (!flyaway && depth > 0.63) {
        // A rounded fibre has a narrow coloured face and a darker rim.
        // Keeping both at fibre scale leaves texture visible when zoomed.
        ctx.strokeStyle = colour(blend(filamentShadow, filamentBase, 0.25));
        ctx.globalAlpha = 0.31;
        ctx.lineWidth = fibreWidth + 0.85;
        ctx.stroke(path);
      }
      ctx.strokeStyle = lighting;
      ctx.globalAlpha = flyaway ? 0.30 + variation * 0.27 : 0.69 + variation * 0.30;
      ctx.lineWidth = flyaway ? 0.55 + variation * 0.78 : fibreWidth;
      ctx.stroke(path);
    }
  }
  ctx.globalAlpha = 1;
}

export function GeneratedHairStrands({
  texture, shade, silver, glossy, bleached = false, width = 480, className,
}: GeneratedHairStrandsProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { base, shadow, highlight, greyShare } = shade;

  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (ctx) paintStrands(ctx, texture, { base, shadow, highlight, greyShare }, silver, glossy, bleached);
  }, [texture, base, shadow, highlight, greyShare, silver, glossy, bleached, width]);

  return (
    <canvas
      ref={ref}
      width={width}
      height={Math.round(width * 9 / 16)}
      aria-hidden="true"
      className={className}
      style={{ backgroundColor: shadow }}
    />
  );
}
