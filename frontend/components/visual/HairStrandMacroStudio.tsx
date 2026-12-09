"use client";

import React, { useEffect, useRef, useState, useMemo } from "react";
import { ToneFamily, ToneIntensity, UniversalLevel } from "../../types/uhcr";
import { ApplicationTechnique } from "../../types/formulation";
import {
  computeHairColorimetry,
  applyMetamerism,
  getSalonShadeCode,
  getUndertoneColor,
} from "../../services/hairColorimetryService";
import { LightingMode, useApp } from "../../context/AppContext";

interface HairStrandMacroStudioProps {
  level?: UniversalLevel;
  primaryTone?: ToneFamily;
  secondaryTone?: ToneFamily | null;
  intensity?: ToneIntensity;
  technique?: ApplicationTechnique;
  lightingMode?: LightingMode;
  onLightingModeChange?: (mode: LightingMode) => void;
  onLevelChange?: (level: UniversalLevel) => void;
  greyPercentage?: number;
  customColor?: string;
  isBleached?: boolean;
  zoneLabel?: string;
  customLightVector?: [number, number];
  className?: string;
  showLightingComparison?: boolean;
}

export function HairStrandMacroStudio({
  level = 1,
  primaryTone = "NATURAL",
  secondaryTone = null,
  intensity = "STANDARD",
  technique = "ALL_OVER",
  lightingMode: propLightingMode,
  onLightingModeChange,
  onLevelChange,
  greyPercentage = 0,
  customColor,
  isBleached = false,
  zoneLabel,
  customLightVector,
  className = "",
  showLightingComparison = true,
}: HairStrandMacroStudioProps) {
  const context = useApp();
  const [internalLight, setInternalLight] = useState<LightingMode | null>(null);
  const activeLight = propLightingMode ?? internalLight ?? context.lightingMode ?? "DAYLIGHT";

  const handleSelectLighting = (mode: LightingMode) => {
    setInternalLight(mode);
    if (onLightingModeChange) {
      onLightingModeChange(mode);
    }
    if (context?.setLightingMode) {
      context.setLightingMode(mode);
    }
  };

  const [strandTexture, setStrandTexture] = useState<"WAVY" | "SILKY_STRAIGHT" | "CURLY">("WAVY");

  // Interactive Zoom & Pan State (1.0x to 4.0x)
  const [zoom, setZoom] = useState<number>(1.0);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const dragStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const panStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const touchStartRef = useRef<{
    distance: number;
    initialZoom: number;
  }>({
    distance: 0,
    initialZoom: 1.0,
  });

  const clampPan = (targetPan: { x: number; y: number }, targetZoom: number) => {
    if (targetZoom <= 1.0) return { x: 0, y: 0 };
    const rect = containerRef.current?.getBoundingClientRect();
    const w = rect?.width || 600;
    const h = rect?.height || 200;
    const maxX = ((targetZoom - 1) * w) / 2;
    const maxY = ((targetZoom - 1) * h) / 2;
    return {
      x: Math.min(maxX, Math.max(-maxX, targetPan.x)),
      y: Math.min(maxY, Math.max(-maxY, targetPan.y)),
    };
  };

  const setZoomLevel = (targetZoom: number) => {
    const nextZoom = Math.min(4.0, Math.max(1.0, Number(targetZoom.toFixed(2))));
    setZoom(nextZoom);
    if (nextZoom <= 1.0) {
      setPan({ x: 0, y: 0 });
    } else {
      setPan((prev) => clampPan(prev, nextZoom));
    }
  };

  const handleZoomIn = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setZoomLevel(Math.min(4.0, zoom + 0.5));
  };

  const handleZoomOut = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setZoomLevel(Math.max(1.0, zoom - 0.5));
  };

  const handleResetZoom = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setZoom(1.0);
    setPan({ x: 0, y: 0 });
  };

  // Mouse wheel zoom with native passive: false prevention of page scroll
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const step = -e.deltaY * 0.002;

      setZoom((currentZoom) => {
        const nextZoom = Math.min(4.0, Math.max(1.0, Number((currentZoom + step).toFixed(2))));
        if (nextZoom === currentZoom) return currentZoom;

        setPan((prevPan) => {
          if (nextZoom <= 1.0) return { x: 0, y: 0 };
          const rect = container.getBoundingClientRect();
          const maxX = ((nextZoom - 1) * rect.width) / 2;
          const maxY = ((nextZoom - 1) * rect.height) / 2;
          return {
            x: Math.min(maxX, Math.max(-maxX, prevPan.x)),
            y: Math.min(maxY, Math.max(-maxY, prevPan.y)),
          };
        });

        return nextZoom;
      });
    };

    container.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      container.removeEventListener("wheel", onWheel);
    };
  }, []);

  // Mouse drag & pan handlers
  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || zoom <= 1.0) return;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    panStartRef.current = { ...pan };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDragging || zoom <= 1.0) return;
    const deltaX = e.clientX - dragStartRef.current.x;
    const deltaY = e.clientY - dragStartRef.current.y;

    const rect = containerRef.current?.getBoundingClientRect();
    const w = rect?.width || 600;
    const h = rect?.height || 200;
    const maxX = ((zoom - 1) * w) / 2;
    const maxY = ((zoom - 1) * h) / 2;

    const targetX = panStartRef.current.x + deltaX;
    const targetY = panStartRef.current.y + deltaY;

    setPan({
      x: Math.min(maxX, Math.max(-maxX, targetX)),
      y: Math.min(maxY, Math.max(-maxY, targetY)),
    });
  };

  const handleMouseUp = () => {
    if (isDragging) {
      setIsDragging(false);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    if (zoom > 1.05) {
      handleResetZoom();
    } else {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) {
        setZoomLevel(2.0);
        return;
      }
      const targetZoom = 2.0;
      const clickX = e.clientX - rect.left;
      const clickY = e.clientY - rect.top;
      const centerX = rect.width / 2;
      const centerY = rect.height / 2;
      const maxX = ((targetZoom - 1) * rect.width) / 2;
      const maxY = ((targetZoom - 1) * rect.height) / 2;
      const rawPanX = (centerX - clickX) * (targetZoom - 1);
      const rawPanY = (centerY - clickY) * (targetZoom - 1);

      setZoom(targetZoom);
      setPan({
        x: Math.min(maxX, Math.max(-maxX, rawPanX)),
        y: Math.min(maxY, Math.max(-maxY, rawPanY)),
      });
    }
  };

  // Touch handlers for mobile pan & pinch-to-zoom
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    if (e.touches.length === 1 && zoom > 1.0) {
      setIsDragging(true);
      dragStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      panStartRef.current = { ...pan };
    } else if (e.touches.length === 2) {
      setIsDragging(false);
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
      touchStartRef.current = {
        distance: dist,
        initialZoom: zoom,
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 1 && isDragging && zoom > 1.0) {
      const deltaX = e.touches[0].clientX - dragStartRef.current.x;
      const deltaY = e.touches[0].clientY - dragStartRef.current.y;

      const rect = containerRef.current?.getBoundingClientRect();
      const w = rect?.width || 600;
      const h = rect?.height || 200;
      const maxX = ((zoom - 1) * w) / 2;
      const maxY = ((zoom - 1) * h) / 2;

      setPan({
        x: Math.min(maxX, Math.max(-maxX, panStartRef.current.x + deltaX)),
        y: Math.min(maxY, Math.max(-maxY, panStartRef.current.y + deltaY)),
      });
    } else if (e.touches.length === 2 && touchStartRef.current.distance > 0) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
      const ratio = dist / touchStartRef.current.distance;
      const targetZoom = Math.min(4.0, Math.max(1.0, touchStartRef.current.initialZoom * ratio));
      setZoomLevel(targetZoom);
    }
  };

  const handleTouchEnd = () => {
    setIsDragging(false);
    touchStartRef.current.distance = 0;
  };

  // Compute colorimetry for target look
  const colorimetry = computeHairColorimetry(
    level,
    primaryTone,
    secondaryTone,
    intensity
  );

  const shadeInfo = getSalonShadeCode(level, primaryTone, secondaryTone);

  // Environmental metamerism versions
  const baseHexToUse = customColor || (isBleached ? getUndertoneColor(level).base : colorimetry.baseHex);
  const sunlightColor = applyMetamerism(baseHexToUse, "DAYLIGHT");
  const insideSalonColor = applyMetamerism(baseHexToUse, "WARM");
  const coolIndoorColor = applyMetamerism(baseHexToUse, "COOL");

  const activeColor =
    activeLight === "WARM"
      ? insideSalonColor
      : activeLight === "COOL"
      ? coolIndoorColor
      : sunlightColor;

  const isChemistMode = context?.mode === "CHEMIST";

  // Precompute 2,600 deterministic bundled filaments + rim flyaways across 16 organic tress sub-locks
  const strandTrajectoryData = useMemo(() => {
    const TOTAL_STRANDS = 2600;
    const NUM_BUNDLES = 16;
    const data: Array<{
      tX: number; // Normalized [-1, 1] across the hair bundle width
      bundleIdx: number;
      bundlePhase: number;
      depth: number; // 0 (deep inner shadow) to 1 (outer glossy surface)
      curvatureSeed: number;
      hueJitter: number; // Natural fiber-to-fiber melanin variation
      width: number;
      isFlyaway: boolean;
      flyawayDrift: number;
      canitiesSeed: number;
      crestJitter: number;
    }> = [];

    for (let i = 0; i < TOTAL_STRANDS; i++) {
      const h1 = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
      const rand1 = h1 - Math.floor(h1);
      const h2 = Math.cos(i * 43.123 + 23.456) * 23456.789;
      const rand2 = h2 - Math.floor(h2);
      const h3 = Math.sin(i * 91.345 + 11.111) * 56789.123;
      const rand3 = h3 - Math.floor(h3);
      const h4 = Math.cos(i * 67.891 + 5.432) * 19283.456;
      const rand4 = h4 - Math.floor(h4);

      const isFlyaway = i % 34 === 0;
      // Bell-curved distribution across [-1, 1] so dense core tapers softly at backlit edges
      const uniform = (i / TOTAL_STRANDS) * 2 - 1;
      const tX = isFlyaway
        ? uniform * 1.12 + (rand1 - 0.5) * 0.16
        : uniform * 0.96 + (rand1 - 0.5) * 0.08;
      const bundleIdx = Math.min(
        NUM_BUNDLES - 1,
        Math.max(0, Math.floor(((tX + 1) * 0.5) * NUM_BUNDLES))
      );
      const bundlePhase = (bundleIdx / NUM_BUNDLES) * Math.PI * 2;
      const depth = rand2;
      const curvatureSeed = rand3;
      const hueJitter = (rand4 - 0.5) * 2;
      const width = isFlyaway ? 0.65 + rand1 * 0.65 : 0.9 + rand1 * 1.55;
      const flyawayDrift = (rand2 - 0.5) * 75;
      const canitiesSeed = (i * 73 + 17) % 100;
      const crestJitter = (rand3 - 0.5) * 0.08;

      data.push({
        tX,
        bundleIdx,
        bundlePhase,
        depth,
        curvatureSeed,
        hueJitter,
        width,
        isFlyaway,
        flyawayDrift,
        canitiesSeed,
        crestJitter,
      });
    }

    // Sort once by depth so back strands paint before glossy surface strands
    data.sort((a, b) => a.depth - b.depth);
    return data;
  }, []);

  // Photorealistic Layered Hair Tress Rendering on Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    // 1. Soft Studio Backdrop with Subtle Backlit Hair Halo (separates dark shades cleanly)
    const bgGrad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.48,
      width * 0.08,
      width * 0.5,
      height * 0.5,
      width * 0.72
    );
    bgGrad.addColorStop(0, "#232026");
    bgGrad.addColorStop(0.5, "#141418");
    bgGrad.addColorStop(1, "#070709");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // 2. Parse Pigment Colorimetry
    const hex = activeColor.replace("#", "");
    const rBase = parseInt(hex.slice(0, 2), 16) || 40;
    const gBase = parseInt(hex.slice(2, 4), 16) || 30;
    const bBase = parseInt(hex.slice(4, 6), 16) || 25;

    let shineR = 255;
    let shineG = 253;
    let shineB = 246;
    let lusterStrength = 0.72;

    if (activeLight === "WARM") {
      shineR = 255;
      shineG = 244;
      shineB = 214;
      lusterStrength = 0.70;
    } else if (activeLight === "COOL") {
      shineR = 234;
      shineG = 244;
      shineB = 255;
      lusterStrength = 0.66;
    }

    if (technique === "GLOSS_TONING") {
      lusterStrength = Math.min(0.95, lusterStrength + 0.16);
    }

    const lightOffsetY = customLightVector ? customLightVector[1] * 0.16 : 0;
    const lightOffsetX = customLightVector ? customLightVector[0] * 0.14 : 0;

    // Geometry helper: computes (x, halfWidth) along normalized height u in [0, 1]
    const lockHalfWidth = width * 0.44;
    const lockCenterX = width * 0.5;
    const evalWaveX = (u: number, tX: number, bundlePhase: number, curveSeed: number): number => {
      const fanFactor = 0.86 + u * 0.24; // Gently narrower crown, natural flowing drape at bottom
      const baseX = lockCenterX + tX * lockHalfWidth * fanFactor;
      if (strandTexture === "WAVY") {
        const sCurve = Math.sin(u * Math.PI * 2.15 + 0.35) * (width * 0.042);
        const subWave = Math.sin(u * Math.PI * 3.0 + bundlePhase * 0.4) * (10 + curveSeed * 8);
        return baseX + sCurve + subWave;
      }
      if (strandTexture === "CURLY") {
        const spiral = Math.sin(u * Math.PI * 5.2 + bundlePhase * 0.65) * (width * 0.052);
        const coilDrift = Math.cos(u * Math.PI * 2.6 + curveSeed * 2.1) * 14;
        return baseX + spiral + coilDrift;
      }
      // Silky straight natural fall
      const silkSway = Math.sin(u * Math.PI * 1.15) * (width * 0.012);
      const fiberDrift = (curveSeed - 0.5) * 10 * u;
      return baseX + silkSway + fiberDrift;
    };

    const drawTressEdgePath = () => {
      const steps = 24;
      ctx.beginPath();
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const x = evalWaveX(u, -0.98, 0, 0.5);
        if (s === 0) ctx.moveTo(x, -6);
        else ctx.lineTo(x, u * (height + 12) - 6);
      }
      for (let s = steps; s >= 0; s--) {
        const u = s / steps;
        const x = evalWaveX(u, 0.98, Math.PI, 0.5);
        ctx.lineTo(x, u * (height + 12) - 6);
      }
      ctx.closePath();
    };

    // 3. Under-Volume Silhouette Mass (eliminates unnatural dark gaps between lines)
    ctx.save();
    drawTressEdgePath();
    const volumeGrad = ctx.createLinearGradient(0, 0, 0, height);
    volumeGrad.addColorStop(0, `rgb(${Math.round(rBase * 0.42)}, ${Math.round(gBase * 0.42)}, ${Math.round(bBase * 0.42)})`);
    volumeGrad.addColorStop(0.32, `rgb(${Math.round(rBase * 0.72)}, ${Math.round(gBase * 0.72)}, ${Math.round(bBase * 0.72)})`);
    volumeGrad.addColorStop(0.68, `rgb(${Math.round(rBase * 0.65)}, ${Math.round(gBase * 0.65)}, ${Math.round(bBase * 0.65)})`);
    volumeGrad.addColorStop(1, `rgb(${Math.round(rBase * 0.48)}, ${Math.round(gBase * 0.48)}, ${Math.round(bBase * 0.48)})`);
    ctx.fillStyle = volumeGrad;
    ctx.fill();

    // Soft internal bundle valley shadows (16 sub-locks)
    ctx.clip();
    const NUM_BUNDLES = 16;
    for (let b = 0; b < NUM_BUNDLES; b++) {
      const bt = ((b + 0.5) / NUM_BUNDLES) * 2 - 1;
      const bPhase = (b / NUM_BUNDLES) * Math.PI * 2;
      const ridgeShadow = (b % 2 === 0 ? 0.18 : 0.08);
      ctx.beginPath();
      for (let s = 0; s <= 16; s++) {
        const u = s / 16;
        const px = evalWaveX(u, bt, bPhase, 0.5);
        if (s === 0) ctx.moveTo(px, -4);
        else ctx.lineTo(px, u * (height + 8) - 4);
      }
      ctx.strokeStyle = `rgba(0, 0, 0, ${ridgeShadow})`;
      ctx.lineWidth = (lockHalfWidth * 2) / NUM_BUNDLES * 0.72;
      ctx.lineCap = "round";
      ctx.stroke();
    }
    ctx.restore();

    // Helper for smooth multi-segment fiber spline
    const traceStrandPath = (
      tX: number,
      bundlePhase: number,
      curvatureSeed: number,
      isFlyaway: boolean,
      flyawayDrift: number
    ) => {
      const segs = strandTexture === "CURLY" ? 12 : 8;
      const pts: Array<{ x: number; y: number }> = [];
      for (let k = 0; k <= segs; k++) {
        const u = k / segs;
        const extra = isFlyaway ? Math.sin(u * Math.PI) * flyawayDrift : 0;
        pts.push({
          x: evalWaveX(u, tX, bundlePhase, curvatureSeed) + extra,
          y: u * (height + 12) - 6,
        });
      }
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let k = 1; k < pts.length - 1; k++) {
        const mx = (pts[k].x + pts[k + 1].x) * 0.5;
        const my = (pts[k].y + pts[k + 1].y) * 0.5;
        ctx.quadraticCurveTo(pts[k].x, pts[k].y, mx, my);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);
    };

    // 4. Depth-Sorted Individual Cylindrical Keratin Filaments (2,600 strands)
    const sortedStrands = strandTrajectoryData;
    const crest1U = Math.max(0.18, Math.min(0.65, 0.36 + lightOffsetY));
    const crest2U = Math.max(0.52, Math.min(0.88, 0.72 + lightOffsetY * 0.6));
    const crestSkewX = lightOffsetX * 0.25;

    for (let i = 0; i < sortedStrands.length; i++) {
      const strand = sortedStrands[i];
      const isWhiteFiber = greyPercentage > 0 && strand.canitiesSeed < greyPercentage;

      // Determine curl front/back depth boost so helical curls pop in 3D
      const curlShade =
        strandTexture === "CURLY"
          ? 0.8 + 0.35 * (0.5 + 0.5 * Math.cos(strand.bundlePhase))
          : 1.0;

      let r: number;
      let g: number;
      let b: number;
      let alpha: number;

      if (isWhiteFiber) {
        const whiteLum = 0.78 + 0.22 * strand.depth;
        r = Math.min(255, Math.round(shineR * 0.97 * whiteLum));
        g = Math.min(255, Math.round(shineG * 0.98 * whiteLum));
        b = Math.min(255, Math.round(shineB * 1.0 * whiteLum));
        alpha = strand.isFlyaway ? 0.55 : 0.78 + 0.22 * strand.depth;
      } else {
        // Natural biological filament-to-filament depth & warm/cool cortex variation
        const aoFactor = (0.48 + 0.68 * strand.depth) * curlShade;
        const melaninVar = 1 + strand.hueJitter * 0.08;
        r = Math.min(255, Math.max(0, Math.round(rBase * aoFactor * melaninVar)));
        g = Math.min(255, Math.max(0, Math.round(gBase * aoFactor * (1 + strand.hueJitter * 0.04))));
        b = Math.min(255, Math.max(0, Math.round(bBase * aoFactor * (1 - strand.hueJitter * 0.04))));
        alpha = strand.isFlyaway ? 0.35 : 0.55 + 0.42 * strand.depth;
      }

      ctx.save();
      traceStrandPath(
        strand.tX,
        strand.bundlePhase,
        strand.curvatureSeed,
        strand.isFlyaway,
        strand.flyawayDrift
      );
      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha})`;
      ctx.lineWidth = isWhiteFiber ? strand.width * 1.2 : strand.width;
      ctx.stroke();

      // 5. Crisp Marschner Broken Specular Filament Glints along the wave crests
      // Every surface strand catches a narrow, sparkling anisotropic highlight segment along its wave crest!
      if (!strand.isFlyaway && strand.depth > 0.42) {
        const drawCrestSegment = (baseCrestU: number, intensityMul: number) => {
          const localCenterU = Math.max(
            0.08,
            Math.min(0.92, baseCrestU + strand.tX * crestSkewX + strand.crestJitter)
          );
          const halfBand = strandTexture === "SILKY_STRAIGHT" ? 0.095 : 0.068;
          const u0 = localCenterU - halfBand;
          const u1 = localCenterU;
          const u2 = localCenterU + halfBand;

          const p0x = evalWaveX(u0, strand.tX, strand.bundlePhase, strand.curvatureSeed);
          const p1x = evalWaveX(u1, strand.tX, strand.bundlePhase, strand.curvatureSeed);
          const p2x = evalWaveX(u2, strand.tX, strand.bundlePhase, strand.curvatureSeed);
          const p0y = u0 * height;
          const p1y = u1 * height;
          const p2y = u2 * height;

          // Secondary TRT colored sheen slightly broader + primary R white cuticle gleam at center
          const specGrad = ctx.createLinearGradient(p0x, p0y, p2x, p2y);
          const rTrt = Math.min(255, Math.round(rBase * 1.38 + 38));
          const gTrt = Math.min(255, Math.round(gBase * 1.34 + 30));
          const bTrt = Math.min(255, Math.round(bBase * 1.28 + 22));
          const coreAlpha = Math.min(0.75, (0.28 + 0.44 * strand.depth) * lusterStrength * intensityMul);
          const trtAlpha = Math.min(0.55, (0.22 + 0.30 * strand.depth) * lusterStrength * intensityMul);

          specGrad.addColorStop(0, `rgba(${rTrt}, ${gTrt}, ${bTrt}, 0)`);
          specGrad.addColorStop(0.28, `rgba(${rTrt}, ${gTrt}, ${bTrt}, ${trtAlpha})`);
          specGrad.addColorStop(0.5, `rgba(${shineR}, ${shineG}, ${shineB}, ${coreAlpha})`);
          specGrad.addColorStop(0.72, `rgba(${rTrt}, ${gTrt}, ${bTrt}, ${trtAlpha})`);
          specGrad.addColorStop(1, `rgba(${rTrt}, ${gTrt}, ${bTrt}, 0)`);

          ctx.globalCompositeOperation = "screen";
          ctx.beginPath();
          ctx.moveTo(p0x, p0y);
          ctx.quadraticCurveTo(p1x, p1y, p2x, p2y);
          ctx.strokeStyle = specGrad;
          ctx.lineWidth = Math.max(1.0, strand.width * 1.15);
          ctx.stroke();
        };

        drawCrestSegment(crest1U, 1.0);
        if (strandTexture !== "SILKY_STRAIGHT") {
          drawCrestSegment(crest2U, 0.52);
        }
      }

      ctx.restore();
    }

    // 6. Soft Horizontal Satin Ribbon Sheen over Hair Tress (smooths highlight band continuity)
    ctx.save();
    drawTressEdgePath();
    ctx.clip();
    ctx.globalCompositeOperation = "screen";
    const ribbonGrad = ctx.createLinearGradient(0, crest1U * height - height * 0.14, 0, crest1U * height + height * 0.14);
    ribbonGrad.addColorStop(0, `rgba(${shineR}, ${shineG}, ${shineB}, 0)`);
    ribbonGrad.addColorStop(0.5, `rgba(${shineR}, ${shineG}, ${shineB}, ${0.14 * lusterStrength})`);
    ribbonGrad.addColorStop(1, `rgba(${shineR}, ${shineG}, ${shineB}, 0)`);
    ctx.fillStyle = ribbonGrad;
    ctx.fillRect(0, 0, width, height);

    // Subtle root depth fade + natural edge vignette
    ctx.globalCompositeOperation = "source-over";
    const rootDepthGrad = ctx.createLinearGradient(0, 0, 0, height);
    rootDepthGrad.addColorStop(0, "rgba(0, 0, 0, 0.34)");
    rootDepthGrad.addColorStop(0.14, "rgba(0, 0, 0, 0)");
    rootDepthGrad.addColorStop(0.88, "rgba(0, 0, 0, 0)");
    rootDepthGrad.addColorStop(1, "rgba(0, 0, 0, 0.38)");
    ctx.fillStyle = rootDepthGrad;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    // 7. Gentle Studio Frame Vignette
    ctx.save();
    const vignette = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      width * 0.34,
      width * 0.5,
      height * 0.5,
      width * 0.72
    );
    vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
    vignette.addColorStop(0.7, "rgba(0, 0, 0, 0.22)");
    vignette.addColorStop(1, "rgba(0, 0, 0, 0.65)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }, [
    activeColor,
    activeLight,
    strandTexture,
    technique,
    customLightVector,
    greyPercentage,
    level,
    primaryTone,
    secondaryTone,
    intensity,
    isBleached,
    strandTrajectoryData,
  ]);

  // Natural Remaining Pigment (NRP) under this level
  const nrpMap: Record<UniversalLevel, { pigment: string; counterToner: string; desc: string }> = {
    1: { pigment: "Dense Black-Brown Melanin", counterToner: "None Required", desc: "Maximum pigment density, light absorption" },
    2: { pigment: "Dark Red-Brown", counterToner: "Ash / Green", desc: "Deep eumelanin core" },
    3: { pigment: "Deep Red-Brown", counterToner: "Ash / Blue-Green", desc: "Dark brown base warmth" },
    4: { pigment: "Red Melanin", counterToner: "Green / Ash Matte", desc: "Prominent natural red undertone" },
    5: { pigment: "Red-Orange (Auburn)", counterToner: "Ash-Blue / .1", desc: "Warm auburn lift tone" },
    6: { pigment: "Orange (Copper)", counterToner: "Blue / Ash .1", desc: "Vibrant copper warmth exposed" },
    7: { pigment: "Orange-Yellow (Gold-Orange)", counterToner: "Blue-Violet / Pearl .12", desc: "Warm golden-copper balance" },
    8: { pigment: "Yellow (Gold)", counterToner: "Violet .2 / Lavender", desc: "Pure yellow melanin" },
    9: { pigment: "Pale Yellow", counterToner: "Soft Violet / Pearl .21", desc: "Translucent pale yellow" },
    10: { pigment: "Extra Pale Platinum Ivory", counterToner: "Silver Pearl / .02", desc: "Clean platinum canvas" },
  };

  const nrpInfo = nrpMap[level] || nrpMap[7];

  return (
    <div
      className={`rounded-3xl border border-neutral-800 bg-neutral-950/90 p-4 sm:p-5 shadow-2xl space-y-4 ${className}`}
    >
      {/* Studio Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-neutral-800/80 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/15 text-base border border-amber-500/30 shrink-0">
            🔬
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-black uppercase tracking-wider text-white">
                Fiber Macro Inspection
              </h3>
              <span className="text-[10px] font-mono font-bold text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/30">
                {Math.round(zoom * 100)}x Optical
              </span>
              {isBleached && (
                <span className="text-[10px] font-mono font-black text-amber-400 bg-amber-500/20 px-1.5 py-0.5 rounded border border-amber-500/40">
                  ⚡ Bleached
                </span>
              )}
            </div>
            <p className="text-[10px] text-neutral-400">
              Natural hair preview • Scroll or tap 2x–4x to inspect strands
            </p>
          </div>
        </div>

        {/* Texture Switcher */}
        <div className="flex items-center gap-1 bg-neutral-900/90 p-1 rounded-xl border border-neutral-800 text-[10px] font-bold self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setStrandTexture("WAVY")}
            className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
              strandTexture === "WAVY"
                ? "bg-amber-500 text-neutral-950 font-black shadow-xs"
                : "text-neutral-400 hover:text-white"
            }`}
          >
            Waves
          </button>
          <button
            type="button"
            onClick={() => setStrandTexture("SILKY_STRAIGHT")}
            className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
              strandTexture === "SILKY_STRAIGHT"
                ? "bg-amber-500 text-neutral-950 font-black shadow-xs"
                : "text-neutral-400 hover:text-white"
            }`}
          >
            Straight
          </button>
          <button
            type="button"
            onClick={() => setStrandTexture("CURLY")}
            className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
              strandTexture === "CURLY"
                ? "bg-amber-500 text-neutral-950 font-black shadow-xs"
                : "text-neutral-400 hover:text-white"
            }`}
          >
            Curls
          </button>
        </div>
      </div>

      {/* Main High-Definition Hair Strand Canvas Viewport */}
      <div
        ref={containerRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onDoubleClick={handleDoubleClick}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className="relative w-full h-56 sm:h-64 rounded-2xl overflow-hidden border border-neutral-800 shadow-2xl group select-none touch-none bg-neutral-950"
        style={{
          cursor: zoom > 1.0 ? (isDragging ? "grabbing" : "grab") : "default",
        }}
      >
        {/* Pannable & Zoomable Canvas Wrapper */}
        <div
          className="w-full h-full transform-gpu"
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            transformOrigin: "center center",
            transition: isDragging ? "none" : "transform 140ms cubic-bezier(0.2, 0.8, 0.2, 1)",
          }}
        >
          <canvas
            ref={canvasRef}
            width={1920}
            height={800}
            className="w-full h-full object-cover pointer-events-none"
          />
        </div>

        {/* Top Floating Control Bar */}
        <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none z-10">
          {/* Left: Shade Identity Tag */}
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-neutral-950/85 backdrop-blur-md border border-neutral-700/60 text-white text-xs shadow-xl pointer-events-auto max-w-[calc(100%-100px)] min-w-0">
            <span
              className="w-3 h-3 rounded-full ring-1 ring-white/50 shrink-0 shadow-sm"
              style={{ backgroundColor: activeColor }}
            />
            {zoneLabel && (
              <span className="text-amber-400 font-bold bg-amber-500/20 px-1.5 py-0.5 rounded text-[10px] shrink-0">
                {zoneLabel}
              </span>
            )}
            <strong className="text-amber-400 font-mono font-black shrink-0">{shadeInfo.code}</strong>
            <span className="text-neutral-300 truncate text-[11px] font-medium">• {shadeInfo.name}</span>
            {greyPercentage > 0 && (
              <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-white/20 text-white text-[9px] font-mono font-black border border-white/30 flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-white" />
                <span>{greyPercentage}%</span>
              </span>
            )}
          </div>

          {/* Right: Sleek Zoom Controls Pill */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-full bg-neutral-950/85 backdrop-blur-md border border-neutral-700/60 shadow-xl pointer-events-auto shrink-0 font-mono">
            <button
              type="button"
              onClick={handleZoomOut}
              disabled={zoom <= 1.0}
              className="w-6 h-6 flex items-center justify-center rounded-full text-xs font-black text-neutral-300 hover:text-white hover:bg-white/15 disabled:opacity-25 disabled:pointer-events-none transition-all cursor-pointer active:scale-90"
              title="Zoom Out (Scroll Down)"
              aria-label="Zoom Out"
            >
              −
            </button>
            <button
              type="button"
              onClick={handleResetZoom}
              className="px-2 py-0.5 rounded-full text-[10px] font-bold text-amber-400 hover:text-amber-300 hover:bg-amber-500/10 transition-colors cursor-pointer"
              title="Click to reset zoom to 1.0x"
            >
              {zoom.toFixed(1)}x
            </button>
            <button
              type="button"
              onClick={handleZoomIn}
              disabled={zoom >= 4.0}
              className="w-6 h-6 flex items-center justify-center rounded-full text-xs font-black text-neutral-300 hover:text-white hover:bg-white/15 disabled:opacity-25 disabled:pointer-events-none transition-all cursor-pointer active:scale-90"
              title="Zoom In (Scroll Up)"
              aria-label="Zoom In"
            >
              +
            </button>
          </div>
        </div>

        {/* Bottom Floating Control Bar */}
        <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none z-10">
          {/* Bottom-Left: Interactive Hint or Preset Levels */}
          <div className="pointer-events-auto">
            {zoom > 1.0 ? (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-neutral-950/85 backdrop-blur-md border border-amber-500/40 text-[10px] font-mono text-amber-300 shadow-xl animate-in fade-in duration-150">
                <span>✋ Drag to pan</span>
                <span className="text-white/30">•</span>
                <button
                  type="button"
                  onClick={handleResetZoom}
                  className="underline hover:text-white cursor-pointer font-bold"
                >
                  ↺ Reset
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-0.5 p-0.5 rounded-full bg-neutral-950/80 backdrop-blur-md border border-neutral-700/60 shadow-lg text-[9px] font-mono">
                <span className="text-neutral-500 px-1.5 text-[8px] uppercase tracking-wider font-bold">Zoom:</span>
                {[
                  { label: "1x", val: 1.0, title: "100x Overview" },
                  { label: "2x", val: 2.0, title: "200x Cuticle View" },
                  { label: "3x", val: 3.0, title: "300x Fiber Macro" },
                  { label: "4x", val: 4.0, title: "400x Cellular Macro" },
                ].map((preset) => {
                  const isActive = Math.abs(zoom - preset.val) < 0.15;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setZoomLevel(preset.val);
                      }}
                      className={`px-1.5 py-0.5 rounded-full font-bold transition-all cursor-pointer ${
                        isActive
                          ? "bg-amber-500 text-neutral-950 font-black shadow-xs"
                          : "text-neutral-400 hover:text-white hover:bg-white/10"
                      }`}
                      title={preset.title}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Bottom-Right: Quick 1-Tap Lighting Switcher */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-full bg-neutral-950/85 backdrop-blur-md border border-neutral-700/60 text-[10px] font-bold shadow-xl pointer-events-auto shrink-0">
            {[
              { id: "DAYLIGHT" as LightingMode, label: "☀️ Sun", title: "Outdoor Sunlight (6500K)" },
              { id: "WARM" as LightingMode, label: "💡 Salon", title: "Warm Salon Mirror (3000K)" },
              { id: "COOL" as LightingMode, label: "🏢 Cool", title: "Clean Indoor Light (4000K)" },
            ].map((lt) => (
              <button
                key={lt.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleSelectLighting(lt.id);
                }}
                title={lt.title}
                className={`px-2 py-0.5 rounded-full transition-all cursor-pointer whitespace-nowrap leading-tight ${
                  activeLight === lt.id
                    ? "bg-amber-500 text-neutral-950 font-black"
                    : "text-neutral-300 hover:text-white hover:bg-white/10"
                }`}
              >
                {lt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Side-by-Side 3-Lighting Real-World Comparison Cards */}
      {showLightingComparison && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider flex items-center gap-1">
              <span>⚖️</span>
              <span>Real-World Lighting Environments:</span>
            </span>
            <span className="text-[10px] text-neutral-500 font-mono">
              Observe how pigments & silver strands react under different lights
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {/* 1. Direct Sunlight */}
            <button
              type="button"
              onClick={() => handleSelectLighting("DAYLIGHT")}
              className={`p-3 rounded-2xl border text-left transition-all duration-200 cursor-pointer group focus:outline-none focus:ring-2 focus:ring-amber-400 active:scale-[0.98] ${
                activeLight === "DAYLIGHT"
                  ? "border-amber-400 bg-amber-500/15 shadow-lg shadow-amber-500/10 ring-1 ring-amber-400/60"
                  : "border-neutral-800 bg-neutral-900/60 hover:bg-neutral-900/90 hover:border-neutral-700"
              }`}
              title="Click to view hair color in direct 6500K outdoor sunlight"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-black text-amber-300 flex items-center gap-1.5">
                  <span>☀️</span> Direct Sunlight
                </span>
                <span className="text-[9px] font-mono text-neutral-400">6500K D65</span>
              </div>
              <div
                className="w-full h-8 rounded-xl border border-white/20 shadow-inner flex items-center justify-center relative overflow-hidden group-hover:scale-[1.01] transition-transform"
                style={{
                  backgroundColor: sunlightColor,
                  backgroundImage: `radial-gradient(ellipse at 50% 30%, rgba(255, 255, 255, 0.25) 0%, rgba(255, 255, 255, 0) 70%)`,
                }}
              >
                <span
                  className={`text-[9px] font-black px-2.5 py-0.5 rounded shadow-xs transition-all flex items-center gap-1 ${
                    activeLight === "DAYLIGHT"
                      ? "bg-white text-neutral-950 ring-1 ring-amber-400 scale-105 font-black"
                      : "bg-white/70 text-neutral-950 group-hover:bg-white/90"
                  }`}
                >
                  <span>Sunlit Radiance</span>
                  {activeLight === "DAYLIGHT" && <span className="text-amber-600 font-black">✓</span>}
                </span>
              </div>
              <p className="text-[10px] text-neutral-400 mt-2 leading-relaxed">
                Maximum clarity and vibrant reflections under outdoor sky.
              </p>
            </button>

            {/* 2. Inside Warm Salon */}
            <button
              type="button"
              onClick={() => handleSelectLighting("WARM")}
              className={`p-3 rounded-2xl border text-left transition-all duration-200 cursor-pointer group focus:outline-none focus:ring-2 focus:ring-amber-400 active:scale-[0.98] ${
                activeLight === "WARM"
                  ? "border-amber-400 bg-amber-500/15 shadow-lg shadow-amber-500/10 ring-1 ring-amber-400/60"
                  : "border-neutral-800 bg-neutral-900/60 hover:bg-neutral-900/90 hover:border-neutral-700"
              }`}
              title="Click to view hair color inside warm 3000K salon mirror lighting"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-black text-amber-300 flex items-center gap-1.5">
                  <span>💡</span> Inside Salon
                </span>
                <span className="text-[9px] font-mono text-neutral-400">3000K Warm</span>
              </div>
              <div
                className="w-full h-8 rounded-xl border border-white/20 shadow-inner flex items-center justify-center relative overflow-hidden group-hover:scale-[1.01] transition-transform"
                style={{
                  backgroundColor: insideSalonColor,
                  backgroundImage: `radial-gradient(ellipse at 50% 30%, rgba(254, 243, 199, 0.3) 0%, rgba(254, 243, 199, 0) 70%)`,
                }}
              >
                <span
                  className={`text-[9px] font-black px-2.5 py-0.5 rounded shadow-xs transition-all flex items-center gap-1 ${
                    activeLight === "WARM"
                      ? "bg-amber-100 text-neutral-950 ring-1 ring-amber-400 scale-105 font-black"
                      : "bg-amber-100/70 text-neutral-950 group-hover:bg-amber-100/90"
                  }`}
                >
                  <span>Warm Salon Mirror</span>
                  {activeLight === "WARM" && <span className="text-amber-600 font-black">✓</span>}
                </span>
              </div>
              <p className="text-[10px] text-neutral-400 mt-2 leading-relaxed">
                Golden & amber undertones highlighted by warm halogen lamps.
              </p>
            </button>

            {/* 3. Cool Indoor Office */}
            <button
              type="button"
              onClick={() => handleSelectLighting("COOL")}
              className={`p-3 rounded-2xl border text-left transition-all duration-200 cursor-pointer group focus:outline-none focus:ring-2 focus:ring-blue-400 active:scale-[0.98] ${
                activeLight === "COOL"
                  ? "border-amber-400 bg-amber-500/15 shadow-lg shadow-amber-500/10 ring-1 ring-amber-400/60"
                  : "border-neutral-800 bg-neutral-900/60 hover:bg-neutral-900/90 hover:border-neutral-700"
              }`}
              title="Click to view hair color in 4000K cool indoor/office light"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-black text-blue-300 flex items-center gap-1.5">
                  <span>🏢</span> Inside Cool Light
                </span>
                <span className="text-[9px] font-mono text-neutral-400">4000K Clean</span>
              </div>
              <div
                className="w-full h-8 rounded-xl border border-white/20 shadow-inner flex items-center justify-center relative overflow-hidden group-hover:scale-[1.01] transition-transform"
                style={{
                  backgroundColor: coolIndoorColor,
                  backgroundImage: `radial-gradient(ellipse at 50% 30%, rgba(224, 231, 255, 0.28) 0%, rgba(224, 231, 255, 0) 70%)`,
                }}
              >
                <span
                  className={`text-[9px] font-black px-2.5 py-0.5 rounded shadow-xs transition-all flex items-center gap-1 ${
                    activeLight === "COOL"
                      ? "bg-blue-50 text-neutral-950 ring-1 ring-blue-400 scale-105 font-black"
                      : "bg-blue-50/70 text-neutral-950 group-hover:bg-blue-50/90"
                  }`}
                >
                  <span>Cool / Ash Reveal</span>
                  {activeLight === "COOL" && <span className="text-blue-600 font-black">✓</span>}
                </span>
              </div>
              <p className="text-[10px] text-neutral-400 mt-2 leading-relaxed">
                Reveals clean ash & cancels unwanted brass under office lights.
              </p>
            </button>
          </div>
        </div>
      )}

      {/* Collapsible Hair Science Details (Open in Chemist mode, collapsed in Easy Stylist mode) */}
      <details
        open={isChemistMode}
        className="pt-2 border-t border-neutral-800 group"
      >
        <summary className="cursor-pointer list-none flex items-center justify-between text-xs font-bold text-neutral-300 hover:text-white py-1 select-none">
          <span className="flex items-center gap-2">
            <span>🧪</span>
            <span>Hair Science Details (Level {level} • {nrpInfo.pigment})</span>
          </span>
          <span className="text-[10px] text-amber-400 font-semibold group-open:rotate-180 transition-transform">
            ▼
          </span>
        </summary>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 text-xs">
          <div className="p-2.5 rounded-xl bg-neutral-900/50 border border-neutral-800">
            <span className="text-[9px] font-bold text-neutral-500 uppercase block">Depth Level</span>
            <strong className="text-white font-black text-sm">Level {level}</strong>
            <span className="text-[10px] text-neutral-400 block mt-0.5">{colorimetry.undertoneSummaryEn}</span>
          </div>

          <div className="p-2.5 rounded-xl bg-neutral-900/50 border border-neutral-800">
            <span className="text-[9px] font-bold text-neutral-500 uppercase block">Warm Undertone (NRP)</span>
            <strong className="text-amber-400 font-bold text-xs">{nrpInfo.pigment}</strong>
            <span className="text-[10px] text-neutral-400 block mt-0.5">{nrpInfo.desc}</span>
          </div>

          <div className="p-2.5 rounded-xl bg-neutral-900/50 border border-neutral-800">
            <span className="text-[9px] font-bold text-neutral-500 uppercase block">Counter-Toner</span>
            <strong className="text-indigo-400 font-bold text-xs">{nrpInfo.counterToner}</strong>
            <span className="text-[10px] text-neutral-400 block mt-0.5">Balances brassiness</span>
          </div>

          <div className="p-2.5 rounded-xl bg-neutral-900/50 border border-neutral-800">
            <span className="text-[9px] font-bold text-neutral-500 uppercase block">Hair Shine</span>
            <strong className="text-emerald-400 font-bold text-xs">
              {technique === "GLOSS_TONING" ? "Ultra-Gloss 98%" : "Healthy Shine 88%"}
            </strong>
            <span className="text-[10px] text-neutral-400 block mt-0.5">Natural cuticle glow</span>
          </div>
        </div>
      </details>
    </div>
  );
}
