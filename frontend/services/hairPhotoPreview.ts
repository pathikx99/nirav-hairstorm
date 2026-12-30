import { applyMetamerism, getDisplayedHairColor, getHairPreviewShade } from "./hairColorimetryService";

type HairPreviewShade = Pick<ReturnType<typeof getHairPreviewShade>, "base" | "shadow" | "highlight">;
export interface PhotoHairShade extends HairPreviewShade {
  greyShare?: number;
  referenceColour?: boolean;
  exactChartColour?: boolean;
  technique?: string;
}

export interface HairPhotoPaintOptions {
  technique?: string;
  caliber?: "FINE" | "MEDIUM" | "COARSE_RESISTANT";
  porosity?: "LOW" | "NORMAL" | "HIGH" | "EXTREME" | "UNKNOWN";
  condition?: "VIRGIN" | "HEALTHY" | "MODERATELY_DAMAGED" | "SEVERELY_DAMAGED" | "UNKNOWN";
  undercoatHex?: string;
  bleached?: boolean;
  coily?: boolean;
  exposure?: number;
  lightAngle?: number; // -0.25 .. +0.25 shifts specular highlight & directional lighting
}

export const HAIR_PHOTOS = {
  SILKY_STRAIGHT: "/hair/macro-straight.webp",
  WAVY: "/hair/macro-wave.webp",
  CURLY: "/hair/macro-tight.webp",
  COILY: "/hair/macro-coily.webp",
} as const;

interface GreyFiber {
  rank: number; // 0..1 threshold (lower = appears earlier in greying)
  bucket: number; // pre-quantized (depth, warmth, width) draw bucket
  points: Float32Array; // interleaved [x0, y0, x1, y1, ...] in photo pixel coordinates
}

interface HairPhoto {
  id: number;
  width: number;
  height: number;
  alpha: Uint8Array;
  normalized: Uint8Array; // Flat-fielded linear luminance mapped to 0..255 index
  ridgeDetail: Int8Array; // Local signed ridge contrast (-64..63)
  ao: Uint8Array; // Multi-scale local ambient occlusion (0..255, lower = deeper crevice)
  bundleVar: Int8Array; // Flow-aligned low-frequency per-bundle variation (-64..63)
  tanX: Int8Array; // Quantized unit local fiber tangent X (-127..127)
  tanY: Int8Array; // Quantized unit local fiber tangent Y (-127..127)
  greyFibers: GreyFiber[]; // Pre-traced smooth individual white-hair curves (sorted by rank)
  reference: [number, number, number]; // [low, mid, high] linear values in 0..1
}

let nextPhotoId = 1;

// Draw buckets encoding (depth brightness, subtle keratin warmth b* > 0, relative caliper width)
const FIBER_BUCKETS: ReadonlyArray<{ depth: number; warmth: number; widthMul: number; alpha: number }> = [
  // Deep / tucked softer silver strands (cool-neutral)
  { depth: 0.62, warmth: -0.025, widthMul: 0.85, alpha: 0.58 },
  // Deep / tucked slightly warm keratin
  { depth: 0.68, warmth: 0.03, widthMul: 0.9, alpha: 0.64 },
  // Mid-depth neutral silver
  { depth: 0.86, warmth: -0.015, widthMul: 0.96, alpha: 0.78 },
  // Mid-depth warm pearl
  { depth: 0.9, warmth: 0.035, widthMul: 1.04, alpha: 0.8 },
  // Surface sunlit translucent white strand (slightly coarser canities ~1.16x)
  { depth: 1.06, warmth: -0.02, widthMul: 1.15, alpha: 0.88 },
  // Surface sunlit ivory-pearl strand
  { depth: 1.04, warmth: 0.04, widthMul: 1.1, alpha: 0.86 },
];

const photoCache = new Map<string, Promise<HairPhoto>>();

const toLinear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const toSrgb = (value: number) =>
  255 * (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055);
const linearRgb = Float32Array.from({ length: 256 }, (_, value) => toLinear(value / 255));
const SRGB_STEPS = 16384;
const displayRgb = Uint8ClampedArray.from({ length: SRGB_STEPS + 1 }, (_, step) => toSrgb(step / SRGB_STEPS));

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

/**
 * Computes a coarse 12x12 smoothed illumination field and gently flattens
 * large-scale studio side-lighting bias (e.g. heavy dark shadow on one edge)
 * while keeping local strand ridges and macro clump depth intact.
 */
function flatFieldLinearLuminance(raw: Float32Array, width: number, height: number): Float32Array {
  const grid = 12;
  const cells = new Float32Array(grid * grid);
  const counts = new Uint32Array(grid * grid);
  let globalSum = 0;

  for (let y = 0; y < height; y++) {
    const gy = Math.min(grid - 1, Math.floor((y / height) * grid));
    for (let x = 0; x < width; x++) {
      const gx = Math.min(grid - 1, Math.floor((x / width) * grid));
      const v = raw[y * width + x];
      const cell = gy * grid + gx;
      cells[cell] += v;
      counts[cell]++;
      globalSum += v;
    }
  }

  const globalMean = Math.max(0.015, globalSum / Math.max(1, width * height));
  for (let i = 0; i < cells.length; i++) {
    cells[i] = counts[i] > 0 ? cells[i] / counts[i] : globalMean;
  }

  // Smooth the coarse illumination grid (3x3 box pass) so correction stays very low-frequency
  const smoothed = new Float32Array(grid * grid);
  for (let gy = 0; gy < grid; gy++) {
    for (let gx = 0; gx < grid; gx++) {
      let acc = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = gy + dy;
        if (ny < 0 || ny >= grid) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = gx + dx;
          if (nx < 0 || nx >= grid) continue;
          acc += cells[ny * grid + nx];
          n++;
        }
      }
      smoothed[gy * grid + gx] = acc / Math.max(1, n);
    }
  }

  // Flat-field division blended at 75% strength preserves natural bundle depth
  // while pulling underexposed shadows back into the readable dynamic range.
  const floor = Math.max(0.008, globalMean * 0.42);
  const out = new Float32Array(raw.length);
  const invW = grid / Math.max(1, width);
  const invH = grid / Math.max(1, height);

  for (let y = 0; y < height; y++) {
    const fy = Math.max(0, Math.min(grid - 1.001, y * invH - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(grid - 1, y0 + 1);
    const wy = fy - y0;
    for (let x = 0; x < width; x++) {
      const fx = Math.max(0, Math.min(grid - 1.001, x * invW - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(grid - 1, x0 + 1);
      const wx = fx - x0;

      const top = smoothed[y0 * grid + x0] * (1 - wx) + smoothed[y0 * grid + x1] * wx;
      const bot = smoothed[y1 * grid + x0] * (1 - wx) + smoothed[y1 * grid + x1] * wx;
      const localIllum = Math.max(floor, top * (1 - wy) + bot * wy);
      const idx = y * width + x;
      const ratio = globalMean / localIllum;
      const gain = 1 + (Math.max(0.55, Math.min(2.1, ratio)) - 1) * 0.75;
      out[idx] = Math.max(0, Math.min(1, raw[idx] * gain));
    }
  }
  return out;
}

/**
 * Computes signed ridges, a strongly smoothed Gaussian-like structure-tensor
 * hair flow field, and pre-traced crisp individual white-hair fiber polylines
 * that follow real waves, curls, and coils without zebra marbling or speckling.
 */
function buildRidgeAndFlowField(
  linearNorm: Uint8Array,
  width: number,
  height: number,
): { ridgeDetail: Int8Array; ao: Uint8Array; bundleVar: Int8Array; tanX: Int8Array; tanY: Int8Array; greyFibers: GreyFiber[] } {
  const len = width * height;
  const ridgeDetail = new Int8Array(len);
  const radius = width > 600 ? 2 : 1;

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      const l = linearNorm[row + Math.max(0, x - radius)];
      const r = linearNorm[row + Math.min(width - 1, x + radius)];
      const ridge = linearNorm[idx] - (l + r) * 0.5;
      ridgeDetail[idx] = Math.max(-64, Math.min(63, Math.round(ridge)));
    }
  }

  // 1. Structure tensor from Sobel gradients smoothed with 2-pass separable box blur
  const jxx = new Float32Array(len);
  const jxy = new Float32Array(len);
  const jyy = new Float32Array(len);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - 1) * width;
    const y1 = Math.min(height - 1, y + 1) * width;
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(width - 1, x + 1);
      const gx = linearNorm[row + x1] - linearNorm[row + x0];
      const gy = linearNorm[y1 + x] - linearNorm[y0 + x];
      const idx = row + x;
      jxx[idx] = gx * gx;
      jxy[idx] = gx * gy;
      jyy[idx] = gy * gy;
    }
  }

  const boxBlur = (src: Float32Array, win: number) => {
    const tmp = new Float32Array(len);
    const out = new Float32Array(len);
    const rowPre = new Float32Array(width + 1);
    for (let y = 0; y < height; y++) {
      const row = y * width;
      rowPre[0] = 0;
      for (let x = 0; x < width; x++) rowPre[x + 1] = rowPre[x] + src[row + x];
      for (let x = 0; x < width; x++) {
        const a = Math.max(0, x - win);
        const b = Math.min(width - 1, x + win);
        tmp[row + x] = (rowPre[b + 1] - rowPre[a]) / (b - a + 1);
      }
    }
    const colPre = new Float32Array(height + 1);
    for (let x = 0; x < width; x++) {
      colPre[0] = 0;
      for (let y = 0; y < height; y++) colPre[y + 1] = colPre[y] + tmp[y * width + x];
      for (let y = 0; y < height; y++) {
        const a = Math.max(0, y - win);
        const b = Math.min(height - 1, y + win);
        out[y * width + x] = (colPre[b + 1] - colPre[a]) / (b - a + 1);
      }
    }
    return out;
  };

  // Two-pass blur for butter-smooth streamlines on waves, curls, and coils
  const smoothWin = Math.max(4, Math.round(Math.min(width, height) * 0.014));
  const sxx = boxBlur(boxBlur(jxx, smoothWin), smoothWin);
  const sxy = boxBlur(boxBlur(jxy, smoothWin), smoothWin);
  const syy = boxBlur(boxBlur(jyy, smoothWin), smoothWin);

  const tanX = new Int8Array(len);
  const tanY = new Int8Array(len);
  const txF = new Float32Array(len);
  const tyF = new Float32Array(len);
  const coh = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    // Minor eigenvector of [[sxx, sxy], [sxy, syy]] lies along the hair fiber curve
    const dx = sxx[i] - syy[i];
    const disc = Math.hypot(dx, 2 * sxy[i]);
    const trace = sxx[i] + syy[i];
    coh[i] = trace > 1e-4 ? disc / trace : 0;
    const theta = 0.5 * Math.atan2(2 * sxy[i], dx) + Math.PI * 0.5;
    let tx = Math.cos(theta);
    let ty = Math.sin(theta);
    if (ty < 0) {
      tx = -tx;
      ty = -ty;
    }
    txF[i] = tx;
    tyF[i] = ty;
    tanX[i] = Math.round(tx * 127);
    tanY[i] = Math.round(ty * 127);
  }

  // Estimate global directional coherence to detect tightly kinked 4C coils vs waves/straight
  let cohSum = 0;
  const cohStride = Math.max(1, Math.floor(len / 8000));
  let cohSamples = 0;
  for (let i = 0; i < len; i += cohStride) {
    cohSum += coh[i];
    cohSamples++;
  }
  const meanCoh = cohSum / Math.max(1, cohSamples);
  const isCoilLike = meanCoh < 0.62;

  // Deterministic PRNG for stable, flicker-free fiber layouts across renders
  const hash = (a: number, b: number, seed: number) => {
    let h = Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };

  // Sample aligned tangent vector at floating-point (px, py)
  const sampleTan = (px: number, py: number, ptx: number, pty: number): [number, number, number] => {
    const sx = Math.max(0, Math.min(width - 1, Math.round(px)));
    const sy = Math.max(0, Math.min(height - 1, Math.round(py)));
    const idx = sy * width + sx;
    let cx = txF[idx];
    let cy = tyF[idx];
    if (cx * ptx + cy * pty < 0) {
      cx = -cx;
      cy = -cy;
    }
    return [cx, cy, coh[idx]];
  };

  // Bidirectional RK2 streamline tracer with gentle momentum damping & wiry micro-wave
  const stepLen = Math.max(2.0, Math.min(4.0, Math.min(width, height) / 260));
  const wiryFreq = isCoilLike ? 0.62 : 0.19;
  const traceFiber = (
    sx: number,
    sy: number,
    maxSteps: number,
    phase: number,
    wiryAmp: number,
  ): Float32Array | null => {
    const idx0 = Math.max(0, Math.min(height - 1, Math.round(sy))) * width +
      Math.max(0, Math.min(width - 1, Math.round(sx)));
    const initX = txF[idx0];
    const initY = tyF[idx0];
    const back: number[] = [];
    const fwd: number[] = [];

    for (const dir of [-1, 1]) {
      let px = sx;
      let py = sy;
      let ptx = initX * dir;
      let pty = initY * dir;
      const out = dir === -1 ? back : fwd;
      const stepsDir = Math.floor(maxSteps * 0.5);

      for (let s = 1; s <= stepsDir; s++) {
        // RK2 midpoint direction
        const [k1x, k1y, c1] = sampleTan(px, py, ptx, pty);
        const mx = px + k1x * (stepLen * 0.5);
        const my = py + k1y * (stepLen * 0.5);
        if (mx < -2 || mx > width + 2 || my < -2 || my > height + 2) break;
        const [k2x, k2y, c2] = sampleTan(mx, my, k1x, k1y);
        // Stop cleanly if tangent reverses sharply inside a tangled coil/crossover
        const bendDot = k2x * ptx + k2y * pty;
        if (bendDot < (isCoilLike ? 0.45 : 0.3) && s > 3) break;
        const blend = 0.38 + 0.28 * Math.min(c1, c2);
        let nx = ptx * (1 - blend) + k2x * blend;
        let ny = pty * (1 - blend) + k2y * blend;
        const nLen = Math.hypot(nx, ny);
        if (nLen < 1e-4) break;
        nx /= nLen;
        ny /= nLen;

        // Subtle organic wiry offset mimicking coarser canities bending radius / coil kinks
        const wave = Math.sin(s * wiryFreq + phase) * wiryAmp;
        px += nx * stepLen;
        py += ny * stepLen;
        ptx = nx;
        pty = ny;
        if (px < -4 || px > width + 4 || py < -4 || py > height + 4) break;
        out.push(px - ny * wave, py + nx * wave);
      }
    }

    const totalPts = back.length / 2 + 1 + fwd.length / 2;
    if (totalPts < (isCoilLike ? 5 : 8)) return null;
    const pts = new Float32Array(totalPts * 2);
    let o = 0;
    for (let i = back.length - 2; i >= 0; i -= 2) {
      pts[o++] = back[i];
      pts[o++] = back[i + 1];
    }
    pts[o++] = sx;
    pts[o++] = sy;
    for (let i = 0; i < fwd.length; i += 2) {
      pts[o++] = fwd[i];
      pts[o++] = fwd[i + 1];
    }
    return pts;
  };

  // 2. Stratified jittered seeding with shorter arcs prevents wave-valley "highway" bunching
  //    while keeping authentic ~22% 2-hair follicular-unit clustering pairs.
  const targetCount = Math.max(240, Math.min(3400, Math.round(width * (isCoilLike ? 3.2 : 2.65))));
  const cols = Math.max(18, Math.round(Math.sqrt(targetCount * (width / Math.max(1, height)))));
  const rows = Math.max(12, Math.round(targetCount / cols));
  const cellW = width / cols;
  const cellH = height / rows;
  const maxArcSteps = Math.max(
    isCoilLike ? 14 : 28,
    Math.round((height * (isCoilLike ? 0.22 : 0.56)) / stepLen),
  );
  const wiryMax = Math.max(0.18, Math.min(isCoilLike ? 1.55 : 0.55, (width / 960) * (isCoilLike ? 1.4 : 0.42)));

  const greyFibers: GreyFiber[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const seedId = r * cols + c;
      const sx = (c + hash(c, r, 11)) * cellW;
      const sy = (r + hash(c, r, 23)) * cellH;
      const rank = hash(c, r, 37);
      const steps = Math.round(maxArcSteps * (0.42 + hash(c, r, 53) * 0.62));
      const phase = hash(c, r, 67) * Math.PI * 2;
      const wiryAmp = wiryMax * (0.35 + hash(c, r, 79) * 0.65);
      const pts = traceFiber(sx, sy, steps, phase, wiryAmp);
      if (!pts) continue;

      const bucket = Math.min(FIBER_BUCKETS.length - 1, Math.floor(hash(c, r, 97) * FIBER_BUCKETS.length));
      greyFibers.push({ rank, bucket, points: pts });

      // Follicular-unit pairing: ~22% of white strands sprout a close-rank sibling ~2px away
      if (hash(c, r, 131) < 0.22 && seedId % 2 === 0) {
        const sIdx = Math.max(0, Math.min(height - 1, Math.round(sy))) * width +
          Math.max(0, Math.min(width - 1, Math.round(sx)));
        const pxOff = -tyF[sIdx];
        const pyOff = txF[sIdx];
        const gap = Math.max(1.1, (1.5 + hash(c, r, 149) * 1.4) * (width / 960));
        const sign = hash(c, r, 163) < 0.5 ? -1 : 1;
        const sibPts = traceFiber(
          sx + pxOff * gap * sign,
          sy + pyOff * gap * sign,
          Math.round(steps * (0.68 + hash(c, r, 173) * 0.3)),
          phase + 0.55,
          wiryAmp * 0.9,
        );
        if (sibPts) {
          const sibRank = Math.min(0.995, rank + 0.008 + hash(c, r, 191) * 0.032);
          const sibBucket = Math.min(FIBER_BUCKETS.length - 1, Math.floor(hash(c, r, 211) * FIBER_BUCKETS.length));
          greyFibers.push({ rank: sibRank, bucket: sibBucket, points: sibPts });
        }
      }
    }
  }

  // Multi-scale local Ambient Occlusion (coarse bundle luminance vs fine local luminance)
  const normF = new Float32Array(len);
  for (let i = 0; i < len; i++) normF[i] = linearNorm[i];
  const aoWin = Math.max(6, Math.round(Math.min(width, height) * 0.028));
  const coarseLum = boxBlur(boxBlur(normF, aoWin), Math.max(3, Math.round(aoWin * 0.5)));
  const ao = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    // Deep crevices sit well below surrounding bundle luminance -> soft darkening without crushing lit hair
    const rel = (normF[i] - coarseLum[i]) / 68;
    const occ = Math.max(0.54, Math.min(1.06, 0.94 + rel * 0.34));
    ao[i] = Math.max(0, Math.min(255, Math.round(occ * 220)));
  }

  // Flow-aligned low-frequency per-bundle variation (subtle sun-kissed warm vs deeper cool locks)
  const bvScale = Math.min(1, 240 / Math.max(width, height));
  const bvw = Math.max(16, Math.round(width * bvScale));
  const bvh = Math.max(16, Math.round(height * bvScale));
  const bvNoise = new Float32Array(bvw * bvh);
  for (let y = 0; y < bvh; y++) {
    for (let x = 0; x < bvw; x++) {
      // Smooth 4px-scale cell noise avoids speckling and zebra edges
      const nx = x >> 2;
      const ny = y >> 2;
      bvNoise[y * bvw + x] = hash(nx, ny, 313) * 2 - 1;
    }
  }
  const bvLic = new Float32Array(bvw * bvh);
  const bvSteps = 22;
  const invBx = width / bvw;
  const invBy = height / bvh;
  for (let y = 0; y < bvh; y++) {
    for (let x = 0; x < bvw; x++) {
      let acc = bvNoise[y * bvw + x];
      let wsum = 1;
      for (const dir of [-1, 1]) {
        let px = x + 0.5;
        let py = y + 0.5;
        let ptx = 0;
        let pty = dir;
        for (let s = 1; s <= bvSteps; s++) {
          const sx = Math.max(0, Math.min(width - 1, Math.floor(px * invBx)));
          const sy = Math.max(0, Math.min(height - 1, Math.floor(py * invBy)));
          const ti = sy * width + sx;
          let cx = txF[ti];
          let cy = tyF[ti];
          if (cx * ptx + cy * pty < 0) {
            cx = -cx;
            cy = -cy;
          }
          ptx = cx;
          pty = cy;
          px += cx * 1.2;
          py += cy * 1.2;
          if (px < 0 || px >= bvw || py < 0 || py >= bvh) break;
          const wt = Math.cos((s / (bvSteps + 1)) * Math.PI * 0.5);
          acc += bvNoise[Math.floor(py) * bvw + Math.floor(px)] * wt;
          wsum += wt;
        }
      }
      bvLic[y * bvw + x] = acc / wsum;
    }
  }
  const bundleVar = new Int8Array(len);
  const bxRatio = (bvw - 1) / Math.max(1, width - 1);
  const byRatio = (bvh - 1) / Math.max(1, height - 1);
  for (let y = 0; y < height; y++) {
    const fy = y * byRatio;
    const y0 = Math.floor(fy);
    const y1 = Math.min(bvh - 1, y0 + 1);
    const wy = fy - y0;
    for (let x = 0; x < width; x++) {
      const fx = x * bxRatio;
      const x0 = Math.floor(fx);
      const x1 = Math.min(bvw - 1, x0 + 1);
      const wx = fx - x0;
      const v00 = bvLic[y0 * bvw + x0];
      const v10 = bvLic[y0 * bvw + x1];
      const v01 = bvLic[y1 * bvw + x0];
      const v11 = bvLic[y1 * bvw + x1];
      const v = (v00 + (v10 - v00) * wx) * (1 - wy) + (v01 + (v11 - v01) * wx) * wy;
      bundleVar[y * width + x] = Math.max(-64, Math.min(63, Math.round(v * 90)));
    }
  }

  // Sort once by rank so rendering greyShare just iterates up to the active fraction
  greyFibers.sort((a, b) => a.rank - b.rank);
  return { ridgeDetail, ao, bundleVar, tanX, tanY, greyFibers };
}

// Reusable scratch canvas for anti-aliased flow-traced white-hair mask generation
let maskCanvas: HTMLCanvasElement | null = null;
function rasterizeGreyFiberMask(
  photo: HairPhoto,
  greyShare: number,
  caliberScale: number,
): Uint8ClampedArray | null {
  if (greyShare <= 0 || greyShare >= 1 || photo.greyFibers.length === 0) return null;
  const { width, height, greyFibers } = photo;
  if (!maskCanvas) maskCanvas = document.createElement("canvas");
  if (maskCanvas.width !== width || maskCanvas.height !== height) {
    maskCanvas.width = width;
    maskCanvas.height = height;
  }
  const mctx = maskCanvas.getContext("2d", { willReadFrequently: true });
  if (!mctx) return null;
  mctx.clearRect(0, 0, width, height);
  mctx.lineCap = "round";
  mctx.lineJoin = "round";

  // Non-linear Poisson-friendly fiber count so 10% reads wispy, 25% ~25% salt-scattered,
  // 50% balanced salt & pepper, and 75% silver-dominant without washing out dark strands.
  // Perceptual fiber-rank curve: balances high-contrast silver-on-dark irradiation
  // so 10% reads delicate, 25% mild, 50% true salt & pepper, and 75% silver-dominant.
  const activeRank =
    greyShare <= 0 ? 0 : greyShare >= 1 ? 1 : Math.pow(greyShare, 1.24);
  const baseWidth = Math.max(0.62, (width / 960) * 0.96 * caliberScale);

  const buckets: GreyFiber[][] = FIBER_BUCKETS.map(() => []);
  for (let i = 0; i < greyFibers.length; i++) {
    const f = greyFibers[i];
    if (f.rank > activeRank) break;
    buckets[f.bucket].push(f);
  }

  for (let b = 0; b < FIBER_BUCKETS.length; b++) {
    const list = buckets[b];
    if (list.length === 0) continue;
    const spec = FIBER_BUCKETS[b];
    // Pack fiber depth into R (0.6..1.15 -> 0..255), warmth into G (-0.06..0.06 -> 0..255)
    const rByte = Math.max(0, Math.min(255, Math.round(((spec.depth - 0.6) / 0.55) * 255)));
    const gByte = Math.max(0, Math.min(255, Math.round(((spec.warmth + 0.06) / 0.12) * 255)));
    mctx.strokeStyle = `rgba(${rByte},${gByte},255,${spec.alpha.toFixed(3)})`;
    mctx.lineWidth = Math.max(0.62, baseWidth * spec.widthMul);
    mctx.beginPath();
    for (let i = 0; i < list.length; i++) {
      const pts = list[i].points;
      mctx.moveTo(pts[0], pts[1]);
      for (let p = 2; p < pts.length; p += 2) {
        mctx.lineTo(pts[p], pts[p + 1]);
      }
    }
    mctx.stroke();
  }

  return mctx.getImageData(0, 0, width, height).data;
}

export function loadHairPhoto(source: string, maxSize?: number): Promise<HairPhoto> {
  const key = `${source}|${maxSize ?? ""}`;
  const cached = photoCache.get(key);
  if (cached) return cached;

  const pending = decodePhoto(source, maxSize)
    .then((pixels): HairPhoto => {
      const { width, height, data } = pixels;
      const len = width * height;
      const rawLinear = new Float32Array(len);
      const alpha = new Uint8Array(len);
      for (let p = 0, i = 0; p < len; p++, i += 4) {
        rawLinear[p] = 0.2126 * linearRgb[data[i]] + 0.7152 * linearRgb[data[i + 1]] + 0.0722 * linearRgb[data[i + 2]];
        alpha[p] = data[i + 3];
      }

      const flatLinear = flatFieldLinearLuminance(rawLinear, width, height);
      const histogram = new Uint32Array(256);
      const normalized = new Uint8Array(len);
      for (let p = 0; p < len; p++) {
        // Store perceptually spaced sRGB-like byte index for smooth 256-bin LUT lookup
        const idx = Math.max(0, Math.min(255, Math.round(toSrgb(flatLinear[p]))));
        normalized[p] = idx;
        histogram[idx]++;
      }

      const percentile = (fraction: number) => {
        let count = 0;
        for (let i = 0; i < 256; i++) {
          count += histogram[i];
          if (count >= len * fraction) return linearRgb[i];
        }
        return 1.0;
      };

      const pLow = percentile(0.08);
      const pMid = percentile(0.5);
      const pHigh = percentile(0.94);

      // Guard against low-key compressed assets (e.g. tight curls) blowing up WebP noise
      const low = Math.max(0, Math.min(pMid - 0.035, pLow));
      const high = Math.min(1, Math.max(pMid + 0.055, pHigh));

      const { ridgeDetail, ao, bundleVar, tanX, tanY, greyFibers } = buildRidgeAndFlowField(normalized, width, height);

      return {
        id: nextPhotoId++,
        width,
        height,
        alpha,
        normalized,
        ridgeDetail,
        ao,
        bundleVar,
        tanX,
        tanY,
        greyFibers,
        reference: [low, pMid, high],
      };
    })
    .catch((error: unknown) => {
      photoCache.delete(key);
      throw error;
    });

  photoCache.set(key, pending);
  return pending;
}

export function lightPhotoShade(
  shade: PhotoHairShade,
  light: Parameters<typeof getDisplayedHairColor>[1],
): PhotoHairShade {
  if (shade.exactChartColour) {
    return {
      base: applyMetamerism(shade.base, light),
      shadow: applyMetamerism(shade.shadow, light),
      highlight: applyMetamerism(shade.highlight, light),
      greyShare: shade.greyShare,
      exactChartColour: true,
      technique: shade.technique,
    };
  }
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
  return [(color >> 16) & 255, (color >> 8) & 255, color & 255];
}

function createHairMaterial([low, mid, high]: HairPhoto["reference"], shade: HairPreviewShade) {
  const base = rgb(shade.base).map((channel) => linearRgb[channel]);
  const shadow = rgb(shade.shadow).map((channel) => linearRgb[channel]);
  const highlight = rgb(shade.highlight).map((channel) => linearRgb[channel]);
  const diffuse = new Float32Array(256 * 3);
  const sheen = new Float32Array(256);

  // Marschner TRT secondary specular in linear light: double cortical transmission
  // squares normalized cortical reflectance relative to luminance so hue enriches realistically.
  const baseLuma = Math.max(0.01, 0.2126 * base[0] + 0.7152 * base[1] + 0.0722 * base[2]);
  const trtColor = [
    Math.min(1, base[0] * Math.pow(Math.max(0.2, base[0] / baseLuma), 0.55) * 1.12 + highlight[0] * 0.08),
    Math.min(1, base[1] * Math.pow(Math.max(0.2, base[1] / baseLuma), 0.55) * 1.1 + highlight[1] * 0.06),
    Math.min(1, base[2] * Math.pow(Math.max(0.2, base[2] / baseLuma), 0.55) * 1.08 + highlight[2] * 0.05),
  ];

  const shadowRange = Math.max(0.025, mid - low);
  const lightRange = Math.max(0.04, high - mid);
  // Real dark hair (L1-L3) displays deeper inter-clump shadows and crisper neutral ribbon sheen
  const darkRichness = baseLuma < 0.04 ? 0.86 : 0.72;

  // Calibrated diffuse curve centered on `base` (symmetric shadow/highlight excursion)
  // so the swatch's mean diffuse luminance matches the Confirmed Colour box accurately.
  for (let value = 0; value < 256; value++) {
    const source = linearRgb[value];
    const shadeDepth = Math.max(0, (mid - source) / shadowRange);
    const illumination = Math.max(0, (source - mid) / lightRange);
    // Gentle crevice attenuation keeps deep gaps readable without crushing L1–L4
    const occlusion = 1 / (1 + Math.max(0, shadeDepth - 1) * 0.6);
    const reflected = illumination / (1 + illumination * 0.75);
    // Gate specular strictly to upper highlights (p75+) so grayscale midtones never wash grey
    const specGate = Math.max(0, (illumination - 0.35) / 0.65);
    sheen[value] = specGate * specGate;

    for (let channel = 0; channel < 3; channel++) {
      diffuse[value * 3 + channel] =
        shadeDepth > 0
          ? mix(base[channel], shadow[channel], Math.min(0.92, shadeDepth * darkRichness)) * occlusion
          : mix(base[channel], highlight[channel], Math.min(0.85, reflected * 0.68));
    }
  }

  return { diffuse, sheen, trtColor, baseLuma };
}

// Shared offscreen WebGL2 Marschner renderer (single context across all swatches; seamless CPU fallback)
interface GlState {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  photoTex: WebGLTexture;
  tanTex: WebGLTexture;
  greyTex: WebGLTexture;
  lutTex: WebGLTexture;
  cachedPhotoId: number;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

let glState: GlState | null | false = null;

function getWebGL2State(): GlState | null {
  if (glState === false) return null;
  if (glState) return glState;
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2", { premultipliedAlpha: false, antialias: false, preserveDrawingBuffer: true });
    if (!gl) {
      glState = false;
      return null;
    }
    const vsSrc = `#version 300 es
      in vec2 aPos;
      out vec2 vUv;
      void main() {
        vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
        gl_Position = vec4(aPos, 0.0, 1.0);
      }`;
    const fsSrc = `#version 300 es
      precision highp float;
      in vec2 vUv;
      out vec4 fragColor;
      uniform sampler2D uPhoto; // R=norm, G=ridge(0.5), B=ao, A=bundleVar(0.5)
      uniform sampler2D uTan;   // R=tanX(0.5), G=tanY(0.5), B=alpha
      uniform sampler2D uGrey;  // R=depth, G=warmth, A=alpha
      uniform sampler2D uLut;   // 256x4: row0=diffuse, row1=rootDiffuse, row2=silverDiffuse, row3=sheen(R)
      uniform vec3 uTrtColor;
      uniform vec3 uUndercoat;
      uniform float uHasUndercoat;
      uniform vec2 uHalfXY;
      uniform float uLightAngle;
      uniform float uCaliber;
      uniform float uCoily;
      uniform float uEffectiveGloss;
      uniform float uGlossy;
      uniform float uCortexTransmit;
      uniform float uSpecBaseTarget;
      uniform float uSilverLuma;
      uniform float uTipPhotobleach;
      uniform float uBleached;
      uniform float uGreyShare;
      uniform float uBaseGreyLift;
      uniform float uHasGreyMask;
      uniform int uTechnique; // 0=all, 1=shadow_root, 2=color_melt, 3=balayage
      uniform float uExposure;

      vec3 linearToSrgb(vec3 c) {
        c = clamp(c, 0.0, 1.0);
        return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
      }

      void main() {
        vec4 pd = texture(uPhoto, vUv);
        vec4 td = texture(uTan, vUv);
        float normB = pd.r * 255.0;
        float ridge = (pd.g - 0.5) * 128.0;
        float aoGain = mix(0.89, 1.05, clamp(pd.b * (255.0 / 220.0), 0.0, 1.15));
        float bVar = (pd.a - 0.5) * 2.0; // ~ -1..1
        float uNorm = (floor(normB + 0.5) + 0.5) / 256.0;

        float ty = vUv.y;
        float tx = vUv.x;
        float sheenBandPos = 0.48 + uLightAngle * 1.4;
        float bandDist = abs(ty - sheenBandPos);
        float bandWindow = 0.72 + 0.58 * exp(-(bandDist * bandDist) / 0.11);

        vec2 ft = (td.rg - 0.5) * 2.0;
        float dotTH = dot(ft, uHalfXY);
        float tangentLobe = exp(-(dotTH * dotTH) / 0.11);
        float bandWeight = bandWindow * (0.64 + 0.56 * tangentLobe);

        float fibreExposure = 1.0 + clamp((ridge / 108.0) * uCaliber * mix(1.0, 1.08, uCoily), -0.11, 0.11);
        float lateralTilt = 1.0 + (tx - 0.5) * uLightAngle * 0.55;
        float sheen = texture(uLut, vec2(uNorm, 0.875)).r;
        float ridgeShine = clamp((ridge - 6.0) / 28.0, 0.0, 1.0);
        float specStrength = sheen * (0.2 + 0.8 * ridgeShine) * bandWeight;

        float primaryR = specStrength * mix(0.045, 0.098, uGlossy) * uEffectiveGloss * mix(1.0, 0.78, uCoily);
        float secondaryTRT = pow(max(0.0, sheen), 0.85) * bandWeight * mix(0.075, 0.125, uGlossy) * uEffectiveGloss * uCortexTransmit;
        float ttRim = pow(clamp((normB - 140.0) / 110.0, 0.0, 1.0), 1.6) * mix(0.025, 0.055, uGlossy) * uCortexTransmit;

        float bleachMottle = uBleached > 0.5
          ? 1.0 + 0.036 * sin(ty * 3.14159265 * 3.2 + sin(tx * 3.14159265 * 2.4) * 1.4) + 0.018 * sin(tx * 3.14159265 * 5.1)
          : 1.0;

        float grey = uBaseGreyLift;
        float fiberDepth = 1.0;
        float fiberWarmth = 0.0;
        if (uHasGreyMask > 0.5) {
          vec4 gm = texture(uGrey, vUv);
          if (gm.a > 0.002) {
            float lumVis = 0.44 + 0.56 * min(1.0, normB / 138.0);
            float ridgeVis = 0.72 + 0.28 * clamp((ridge + 14.0) / 30.0, 0.0, 1.0);
            grey = max(uBaseGreyLift, min(1.0, uBaseGreyLift + (1.0 - uBaseGreyLift) * gm.a * lumVis * ridgeVis));
            fiberDepth = 0.6 + gm.r * 0.55;
            fiberWarmth = gm.g * 0.12 - 0.06;
          }
        }
        if (uCoily > 0.5 && uGreyShare > 0.0 && uGreyShare < 1.0) {
          float crownNorm = clamp((normB - 110.0) / 115.0, 0.0, 1.0);
          grey = max(grey, crownNorm * crownNorm * uGreyShare * 0.55);
        }

        float rootWeight = 0.0;
        if (uTechnique == 1) {
          rootWeight = ty < 0.2 ? 0.9 : (ty < 0.45 ? 0.9 * (1.0 - (ty - 0.2) / 0.25) : 0.0);
        } else if (uTechnique == 2) {
          rootWeight = clamp(1.0 - ty / 0.68, 0.0, 1.0) * 0.85;
        } else if (uTechnique == 3) {
          float rw = 0.5 + 0.5 * sin(tx * 3.14159265 * 7.0 + ty * 0.45);
          float sp = 0.22 + rw * 0.26;
          rootWeight = ty < sp ? 0.8 : max(0.0, (1.0 - (ty - sp) / 0.28) * 0.52);
        }

        float specTarget = mix(uSpecBaseTarget, min(0.82, uSilverLuma * 2.0), grey);
        float canitiesGlint = (grey > 0.0 && uGreyShare < 1.0) ? sheen * bandWeight * 0.11 * grey : 0.0;
        float rootTipGain = 1.0 + (ty - 0.5) * 2.0 * uTipPhotobleach * (1.0 - grey * 0.7);
        float shadowCreviceMix = (uHasUndercoat > 0.5 && normB < 96.0) ? ((96.0 - normB) / 96.0) * 0.14 * (1.0 - grey) : 0.0;

        vec3 targetPigment = texture(uLut, vec2(uNorm, 0.125)).rgb;
        vec3 deeperRoot = texture(uLut, vec2(uNorm, 0.375)).rgb;
        vec3 silverDiff = texture(uLut, vec2(uNorm, 0.625)).rgb;

        // Hue-neutral per-bundle lightness variation preserves cool shades (BLUE, ASH, PEARL, VIOLET, GREEN)
        float bLift = 1.0 + bVar * 0.046 * (1.0 - grey * 0.6);
        vec3 bundleGain = vec3(bLift);
        vec3 withUndercoat = uHasUndercoat > 0.5 ? mix(targetPigment, uUndercoat, shadowCreviceMix) : targetPigment;
        vec3 zonedPigment = mix(withUndercoat, deeperRoot, rootWeight);
        vec3 warmthScale = vec3(1.0 + fiberWarmth, 1.0 + fiberWarmth * 0.35, 1.0 - fiberWarmth * 1.1);
        vec3 silverTone = uGreyShare >= 1.0 ? silverDiff : min(vec3(1.0), silverDiff * fiberDepth * warmthScale);
        vec3 baseColor = min(vec3(1.0), mix(zonedPigment, silverTone, grey) * bundleGain * aoGain * fibreExposure * lateralTilt * rootTipGain * bleachMottle);
        vec3 withTrt = mix(baseColor, uTrtColor, (secondaryTRT + ttRim) * (1.0 - grey * 0.82) * (1.0 - rootWeight * 0.55));
        vec3 fibre = mix(withTrt, vec3(specTarget), min(0.45, primaryR + canitiesGlint));
        fragColor = vec4(linearToSrgb(fibre * uExposure), td.b);
      }`;
    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };
    const vs = compile(gl.VERTEX_SHADER, vsSrc);
    const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) {
      glState = false;
      return null;
    }
    const program = gl.createProgram();
    if (!program) {
      glState = false;
      return null;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      glState = false;
      return null;
    }
    gl.useProgram(program);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const mkTex = (filter: number) => {
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      return tex;
    };

    const names = [
      "uPhoto", "uTan", "uGrey", "uLut", "uTrtColor", "uUndercoat", "uHasUndercoat",
      "uHalfXY", "uLightAngle", "uCaliber", "uCoily", "uEffectiveGloss", "uGlossy",
      "uCortexTransmit", "uSpecBaseTarget", "uSilverLuma", "uTipPhotobleach",
      "uBleached", "uGreyShare", "uBaseGreyLift", "uHasGreyMask", "uTechnique", "uExposure",
    ];
    const uniforms: Record<string, WebGLUniformLocation | null> = {};
    for (const n of names) uniforms[n] = gl.getUniformLocation(program, n);
    gl.uniform1i(uniforms.uPhoto, 0);
    gl.uniform1i(uniforms.uTan, 1);
    gl.uniform1i(uniforms.uGrey, 2);
    gl.uniform1i(uniforms.uLut, 3);

    glState = {
      canvas,
      gl,
      program,
      photoTex: mkTex(gl.NEAREST),
      tanTex: mkTex(gl.NEAREST),
      greyTex: mkTex(gl.NEAREST),
      lutTex: mkTex(gl.NEAREST),
      cachedPhotoId: -1,
      uniforms,
    };
    return glState;
  } catch {
    glState = false;
    return null;
  }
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
  const { width, height } = photo;
  if (width <= 0 || height <= 0) return;

  const material = createHairMaterial(photo.reference, shade);
  const rootShade: HairPreviewShade = {
    base: shade.shadow,
    shadow: "#141110",
    highlight: shade.base,
  };
  const rootMaterial = createHairMaterial(photo.reference, rootShade);

  // Real canities (white hair) derives shadow/highlight proportionally from calibrated silver
  // (keeps white/silver hair soft, translucent, pearlescent, and locked to DISPLAY_EXPOSURE).
  const scaleHexLin = (hex: string, factor: number) => {
    const [r, g, b] = rgb(hex).map((c) => {
      const s = Math.max(0, Math.min(1, linearRgb[c] * factor));
      return Math.max(0, Math.min(255, Math.round(toSrgb(s))));
    });
    return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
  };
  const silverMaterial = createHairMaterial(photo.reference, {
    shadow: scaleHexLin(silver, 0.52),
    base: silver,
    highlight: scaleHexLin(silver, 1.24),
  });
  const silverLuma = silverMaterial.baseLuma;

  const greyShare = Math.max(0, Math.min(1, shade.greyShare ?? 0));
  const technique = (options.technique ?? shade.technique ?? "ALL_OVER").toUpperCase();
  const caliberScale = options.caliber === "FINE" ? 0.86 : options.caliber === "COARSE_RESISTANT" ? 1.15 : 1.0;
  const coilyContrast = options.coily ? 1.08 : 1.0;
  const displayExposure = options.exposure ?? 1.0;
  const lightAngle = options.lightAngle ?? 0;

  // Porosity/condition + bleached F-layer lipid-removal optical mapping (Chiang 2016 βm)
  const isBleached = Boolean(options.bleached);
  const glossFactor =
    options.porosity === "EXTREME" || options.condition === "SEVERELY_DAMAGED"
      ? 0.52
      : options.porosity === "HIGH" || options.condition === "MODERATELY_DAMAGED"
        ? 0.7
        : options.porosity === "LOW" || options.condition === "VIRGIN"
          ? 1.24
          : 1.0;
  const effectiveGloss = glossFactor * (isBleached ? 0.68 : 1.0);
  const tipPhotobleach =
    options.porosity === "EXTREME" || options.condition === "SEVERELY_DAMAGED"
      ? 0.06
      : options.porosity === "HIGH" || options.condition === "MODERATELY_DAMAGED" || isBleached
        ? 0.042
        : 0.02;
  const undercoatLin = options.undercoatHex ? rgb(options.undercoatHex).map((c) => linearRgb[c]) : null;

  // Scale keratin specular target proportionally to base luminance so dark hair (L1-L3)
  // shows realistic subtle charcoal luster rather than bright chalk-white "grey hair" lines.
  const cortexTransmit = Math.min(1, Math.pow(material.baseLuma / 0.22, 0.42));
  const specBaseTarget = Math.min(0.78, Math.max(0.045, material.baseLuma * 2.2) + material.baseLuma * 0.4);

  // Light vector rotated by Light Angle slider for tangent-driven cylindrical sheen
  const lx = Math.sin(lightAngle * 2.6) * 0.58;
  const ly = -0.32 + lightAngle * 1.45;
  const lz = Math.max(0.4, Math.cos(lightAngle * 2.6) * 0.88);
  const hx = lx;
  const hy = ly;
  const hz = lz + 1.0;
  const hLen = Math.hypot(hx, hy, hz);
  const nhx = hx / hLen;
  const nhy = hy / hLen;

  const greyMask = rasterizeGreyFiberMask(photo, greyShare, caliberScale);
  const baseGreyLift = greyShare >= 1 ? 1 : greyShare > 0.68 ? ((greyShare - 0.68) / 0.32) ** 1.8 : 0;

  // Fast GPU path via shared WebGL2 Marschner fragment shader (automatic CPU fallback)
  const gls = getWebGL2State();
  if (gls) {
    try {
      const { gl, uniforms } = gls;
      if (gls.canvas.width !== width || gls.canvas.height !== height) {
        gls.canvas.width = width;
        gls.canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      if (gls.cachedPhotoId !== photo.id) {
        const len = width * height;
        const pBuf = new Uint8Array(len * 4);
        const tBuf = new Uint8Array(len * 4);
        for (let i = 0; i < len; i++) {
          const o = i * 4;
          pBuf[o] = photo.normalized[i];
          pBuf[o + 1] = Math.max(0, Math.min(255, Math.round(photo.ridgeDetail[i] + 128)));
          pBuf[o + 2] = photo.ao[i];
          pBuf[o + 3] = Math.max(0, Math.min(255, Math.round(photo.bundleVar[i] + 128)));
          tBuf[o] = Math.max(0, Math.min(255, Math.round(photo.tanX[i] + 128)));
          tBuf[o + 1] = Math.max(0, Math.min(255, Math.round(photo.tanY[i] + 128)));
          tBuf[o + 2] = photo.alpha[i];
          tBuf[o + 3] = 255;
        }
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, gls.photoTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, pBuf);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, gls.tanTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, tBuf);
        gls.cachedPhotoId = photo.id;
      }

      if (greyMask) {
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, gls.greyTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, greyMask);
      }

      // Pack 256x4 float-compatible RGBA8 linear LUT
      const lut = new Uint8Array(256 * 4 * 4);
      const pack = (row: number, src: Float32Array) => {
        const base = row * 256 * 4;
        for (let i = 0; i < 256; i++) {
          lut[base + i * 4] = Math.max(0, Math.min(255, Math.round(src[i * 3] * 255)));
          lut[base + i * 4 + 1] = Math.max(0, Math.min(255, Math.round(src[i * 3 + 1] * 255)));
          lut[base + i * 4 + 2] = Math.max(0, Math.min(255, Math.round(src[i * 3 + 2] * 255)));
          lut[base + i * 4 + 3] = 255;
        }
      };
      pack(0, material.diffuse);
      pack(1, rootMaterial.diffuse);
      pack(2, silverMaterial.diffuse);
      const sBase = 3 * 256 * 4;
      for (let i = 0; i < 256; i++) {
        lut[sBase + i * 4] = Math.max(0, Math.min(255, Math.round(material.sheen[i] * 255)));
        lut[sBase + i * 4 + 3] = 255;
      }
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, gls.lutTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 4, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut);

      const techCode =
        technique === "SHADOW_ROOT" ? 1 : technique === "COLOR_MELT" ? 2 : technique === "BALAYAGE" ? 3 : 0;
      gl.uniform3f(uniforms.uTrtColor, material.trtColor[0], material.trtColor[1], material.trtColor[2]);
      gl.uniform3f(
        uniforms.uUndercoat,
        undercoatLin ? undercoatLin[0] : 0,
        undercoatLin ? undercoatLin[1] : 0,
        undercoatLin ? undercoatLin[2] : 0,
      );
      gl.uniform1f(uniforms.uHasUndercoat, undercoatLin ? 1 : 0);
      gl.uniform2f(uniforms.uHalfXY, nhx, nhy);
      gl.uniform1f(uniforms.uLightAngle, lightAngle);
      gl.uniform1f(uniforms.uCaliber, caliberScale);
      gl.uniform1f(uniforms.uCoily, options.coily ? 1 : 0);
      gl.uniform1f(uniforms.uEffectiveGloss, effectiveGloss);
      gl.uniform1f(uniforms.uGlossy, glossy ? 1 : 0);
      gl.uniform1f(uniforms.uCortexTransmit, cortexTransmit);
      gl.uniform1f(uniforms.uSpecBaseTarget, specBaseTarget);
      gl.uniform1f(uniforms.uSilverLuma, silverLuma);
      gl.uniform1f(uniforms.uTipPhotobleach, tipPhotobleach);
      gl.uniform1f(uniforms.uBleached, isBleached ? 1 : 0);
      gl.uniform1f(uniforms.uGreyShare, greyShare);
      gl.uniform1f(uniforms.uBaseGreyLift, baseGreyLift);
      gl.uniform1f(uniforms.uHasGreyMask, greyMask ? 1 : 0);
      gl.uniform1i(uniforms.uTechnique, techCode);
      gl.uniform1f(uniforms.uExposure, displayExposure);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(gls.canvas, 0, 0, width, height);
      return;
    } catch {
      // Fall through cleanly to CPU path
    }
  }

  const frame = new ImageData(width, height);
  const output = frame.data;

  for (let y = 0; y < height; y++) {
    const ty = y / Math.max(1, height - 1);
    const sheenBandPos = 0.48 + lightAngle * 1.4;
    const bandDist = Math.abs(ty - sheenBandPos);
    const bandWindow = 0.72 + 0.58 * Math.exp(-(bandDist * bandDist) / 0.11);

    for (let x = 0; x < width; x++) {
      const tx = x / Math.max(1, width - 1);
      const index = y * width + x;
      const pixel = index * 4;
      const normByte = photo.normalized[index];
      const tone = normByte * 3;
      const ridge = photo.ridgeDetail[index];
      const aoGain = 0.89 + Math.min(1.15, photo.ao[index] / 220) * 0.16;
      const bVar = photo.bundleVar[index] / 64;

      // Local fiber tangent-angle modulation rotates highlights along real hair curvature
      const ftx = photo.tanX[index] / 127;
      const fty = photo.tanY[index] / 127;
      const dotTH = ftx * nhx + fty * nhy;
      const tangentLobe = Math.exp(-(dotTH * dotTH) / 0.11);
      const bandWeight = bandWindow * (0.64 + 0.56 * tangentLobe);

      // Subtle fibre-ridge relief centered at 1.0 so average luminance stays neutral
      const fibreExposure = 1 + Math.max(-0.11, Math.min(0.11, (ridge / 108) * caliberScale * coilyContrast));
      const lateralTilt = 1 + (tx - 0.5) * lightAngle * 0.55;

      const sheen = material.sheen[normByte];
      // Gate out crisp 1px flyaway spikes so stray fibres don't flash white on dark shades
      const ridgeShine = Math.max(0, Math.min(1, (ridge - 6) / 28));
      const specStrength = sheen * (0.2 + 0.8 * ridgeShine) * bandWeight;

      const primaryR = specStrength * (glossy ? 0.098 : 0.045) * effectiveGloss * (options.coily ? 0.78 : 1.0);
      const secondaryTRT =
        Math.pow(sheen, 0.85) * bandWeight * (glossy ? 0.125 : 0.075) * effectiveGloss * cortexTransmit;
      const ttRim = Math.pow(Math.max(0, Math.min(1, (normByte - 140) / 110)), 1.6) * (glossy ? 0.055 : 0.025) * cortexTransmit;
      // Real bleached hair exhibits subtle organic lift mottling/banding from uneven porosity
      const bleachMottle = isBleached
        ? 1 + 0.036 * Math.sin(ty * Math.PI * 3.2 + Math.sin(tx * Math.PI * 2.4) * 1.4) + 0.018 * Math.sin(tx * Math.PI * 5.1)
        : 1;

      // Flow-traced crisp individual white-hair strands woven into the 3D hair depth
      // Modulate alpha by underlying photo ridges & troughs so strands read photographed, not drawn
      let grey = baseGreyLift;
      let fiberDepth = 1.0;
      let fiberWarmth = 0;
      if (greyMask) {
        const ma = greyMask[pixel + 3];
        if (ma > 0) {
          const fiberA = ma / 255;
          const lumVis = 0.44 + 0.56 * Math.min(1, normByte / 138);
          const ridgeVis = 0.72 + 0.28 * Math.max(0, Math.min(1, (ridge + 14) / 30));
          grey = Math.max(baseGreyLift, Math.min(1, baseGreyLift + (1 - baseGreyLift) * fiberA * lumVis * ridgeVis));
          fiberDepth = 0.6 + (greyMask[pixel] / 255) * 0.55;
          fiberWarmth = (greyMask[pixel + 1] / 255) * 0.12 - 0.06;
        }
      }
      // Coiled 4C hair shows natural frosted silver coil crowns alongside kinked white fibers
      if (options.coily && greyShare > 0 && greyShare < 1) {
        const crownNorm = Math.max(0, Math.min(1, (normByte - 110) / 115));
        const coilFrost = crownNorm * crownNorm * greyShare * 0.55;
        if (coilFrost > grey) grey = coilFrost;
      }

      let rootWeight = 0;
      if (technique === "SHADOW_ROOT") {
        rootWeight = ty < 0.2 ? 0.9 : ty < 0.45 ? 0.9 * (1 - (ty - 0.2) / 0.25) : 0;
      } else if (technique === "COLOR_MELT") {
        rootWeight = Math.max(0, Math.min(1, 1 - ty / 0.68)) * 0.85;
      } else if (technique === "BALAYAGE") {
        const ribbonWave = 0.5 + 0.5 * Math.sin(tx * Math.PI * 7 + ty * 0.45);
        const startPaint = 0.22 + ribbonWave * 0.26;
        rootWeight = ty < startPaint ? 0.8 : Math.max(0, (1 - (ty - startPaint) / 0.28) * 0.52);
      }

      // Translucent air-filled medulla glint gives white strands subtle sparkle on lit curves
      const specTarget = mix(specBaseTarget, Math.min(0.82, silverLuma * 2.0), grey);
      const canitiesGlint = grey > 0 && greyShare < 1 ? sheen * bandWeight * 0.11 * grey : 0;
      // Zero-mean root-to-tip UV variation (richer roots, softly lightened ends) keeps mean locked to hex
      const rootTipGain = 1 + (ty - 0.5) * 2 * tipPhotobleach * (1 - grey * 0.7);
      const shadowCreviceMix =
        undercoatLin && normByte < 96
          ? ((96 - normByte) / 96) * 0.14 * (1 - grey)
          : 0;
      const greyDamp = 1 - grey * 0.6;
      for (let channel = 0; channel < 3; channel++) {
        const targetPigment = material.diffuse[tone + channel];
        const deeperRoot = rootMaterial.diffuse[tone + channel];
        const withUndercoat =
          shadowCreviceMix > 0 && undercoatLin
            ? mix(targetPigment, undercoatLin[channel], shadowCreviceMix)
            : targetPigment;
        const zonedPigment = mix(withUndercoat, deeperRoot, rootWeight);
        // Subtle per-fiber keratin warmth (b* > 0 ivory vs cool pearl silver)
        const warmthScale = channel === 0 ? 1 + fiberWarmth : channel === 1 ? 1 + fiberWarmth * 0.35 : 1 - fiberWarmth * 1.1;
        const silverTone =
          greyShare >= 1
            ? silverMaterial.diffuse[tone + channel]
            : Math.min(1, silverMaterial.diffuse[tone + channel] * fiberDepth * warmthScale);
        // Hue-neutral per-bundle lightness variation preserves cool shades (BLUE, ASH, PEARL, VIOLET, GREEN)
        const bundleGain = 1 + bVar * 0.046 * greyDamp;
        const baseColor = Math.min(
          1,
          mix(zonedPigment, silverTone, grey) * bundleGain * aoGain * fibreExposure * lateralTilt * rootTipGain * bleachMottle,
        );
        const withTrt = mix(
          baseColor,
          material.trtColor[channel],
          (secondaryTRT + ttRim) * (1 - grey * 0.82) * (1 - rootWeight * 0.55),
        );
        const fibre = mix(withTrt, specTarget, Math.min(0.45, primaryR + canitiesGlint));
        output[pixel + channel] =
          displayRgb[Math.round(Math.max(0, Math.min(1, fibre * displayExposure)) * SRGB_STEPS)];
      }
      output[pixel + 3] = photo.alpha[index];
    }
  }
  ctx.putImageData(frame, 0, 0);
}
