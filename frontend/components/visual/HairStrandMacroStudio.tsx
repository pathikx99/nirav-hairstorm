"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Building2,
  Camera,
  Dna,
  FlaskConical,
  Hand,
  Lightbulb,
  Microscope,
  Scale,
  Sun,
  Zap,
} from "lucide-react";
import { ToneFamily, ToneIntensity, UniversalLevel } from "../../types/uhcr";
import { ApplicationTechnique } from "../../types/formulation";
import {
  applyMetamerism,
  buildShadeFromHex,
  computeHairColorimetry,
  getDisplayedHairColor,
  getSalonShadeCode,
  getUndertoneColor,
  getHairPreviewShade,
  getGreyFibreColor,
} from "../../services/hairColorimetryService";
import {
  GeneratedHairStrands,
  type StrandCaliber,
  type StrandCondition,
  type StrandDensity,
  type StrandPorosity,
  type StrandTexture,
} from "./GeneratedHairStrands";
import { HairPhotoSwatch } from "./HairPhotoSwatch";
import { HeadingTooltip } from "../HeadingTooltip";
import { HAIR_PHOTOS, lightPhotoShade, type PhotoHairShade } from "../../services/hairPhotoPreview";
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
  previewShade?: PhotoHairShade;
  isBleached?: boolean;
  initialCaliber?: StrandCaliber;
  porosity?: StrandPorosity;
  condition?: StrandCondition;
  undercoatHex?: string;
  blendCount?: number;
  isLivePreview?: boolean;
  hasSpectralPrediction?: boolean;
  className?: string;
  showLightingComparison?: boolean;
  proofingMat?: boolean;
  predictedDisplayHexes?: Partial<Record<LightingMode, string>>;
  swatchExposure?: number;
}

export function HairStrandMacroStudio({
  level = 1,
  primaryTone = "NATURAL",
  secondaryTone = null,
  intensity = "STANDARD",
  technique = "ALL_OVER",
  lightingMode: propLightingMode,
  onLightingModeChange,
  greyPercentage = 0,
  swatchExposure,
  customColor,
  previewShade,
  isBleached = false,
  initialCaliber,
  porosity = "NORMAL",
  condition = "HEALTHY",
  undercoatHex,
  blendCount = 0,
  isLivePreview = false,
  hasSpectralPrediction = false,
  className = "",
  showLightingComparison = true,
  proofingMat = false,
  predictedDisplayHexes,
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

  const strandTexture: StrandTexture = context.strandTexture ?? "WAVY";
  const setStrandTexture = (next: StrandTexture) => context.setStrandTexture(next);
  const [renderMode, setRenderMode] = useState<"FIBRES" | "PHOTO">("PHOTO");
  const [caliberOverride, setCaliberOverride] = useState<StrandCaliber | null>(null);
  const caliber: StrandCaliber = caliberOverride ?? initialCaliber ?? "MEDIUM";
  const setCaliber = (next: StrandCaliber) => setCaliberOverride(next);
  const [density, setDensity] = useState<StrandDensity>("MEDIUM");
  const [lightAngle, setLightAngle] = useState<number>(0);

  // Interactive Zoom & Pan State (1.0x to 4.0x)
  const [zoom, setZoom] = useState<number>(1.0);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const containerRef = useRef<HTMLDivElement | null>(null);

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

  const shadeInfo = isBleached
    ? { code: `L${level}`, name: getUndertoneColor(level).name }
    : blendCount >= 2
      ? { code: `~L${level} MIX`, name: `${blendCount}-Colour Blend` }
      : getSalonShadeCode(level, primaryTone, secondaryTone);

  // Environmental metamerism versions
  const shade: PhotoHairShade = previewShade ?? getHairPreviewShade({
    level, primaryTone, secondaryTone, intensity, customColor, isBleached,
  });
  const baseHexToUse = shade.base;
  const displayShadeColor = (mode: LightingMode) =>
    shade.exactChartColour
      ? applyMetamerism(baseHexToUse, mode)
      : getDisplayedHairColor(baseHexToUse, mode, shade.referenceColour);
  const sunlightColor = predictedDisplayHexes?.DAYLIGHT ?? displayShadeColor("DAYLIGHT");
  const insideSalonColor = predictedDisplayHexes?.WARM ?? displayShadeColor("WARM");
  const coolIndoorColor = predictedDisplayHexes?.COOL ?? displayShadeColor("COOL");

  const activeColor =
    activeLight === "WARM"
      ? insideSalonColor
      : activeLight === "COOL"
      ? coolIndoorColor
      : sunlightColor;
  const shadeForLightingMode = (mode: LightingMode) => {
    const modeHex = predictedDisplayHexes?.[mode];
    if (modeHex) {
      return { ...buildShadeFromHex(modeHex), greyShare: greyPercentage / 100, technique };
    }
    return lightPhotoShade({ ...shade, greyShare: greyPercentage / 100, technique }, mode);
  };
  const renderedPhotoShade = shadeForLightingMode(activeLight);

  const isChemistMode = context?.mode === "CHEMIST";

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
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30 shrink-0">
            <Microscope className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <HeadingTooltip
                as="h3"
                description="Scroll or pinch to zoom"
                className="text-xs font-black uppercase tracking-wider text-white"
              >
                Strand Close-up
              </HeadingTooltip>
              {isBleached && (
                <span className="inline-flex items-center gap-1 text-[10px] font-mono font-black text-amber-400 bg-amber-500/20 px-1.5 py-0.5 rounded border border-amber-500/40">
                  <Zap className="h-3 w-3 shrink-0" aria-hidden="true" /> Bleached
                </span>
              )}
              {isLivePreview && (
                <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full bg-amber-400 text-neutral-950 shrink-0">
                  Live
                </span>
              )}
              {hasSpectralPrediction && (
                <span
                  data-testid="spectral-preview-badge"
                  className="rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-300 border border-emerald-500/40 shrink-0"
                >
                  {isChemistMode ? "KM Spectral" : "Formula Preview"}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Texture & Mode Controls */}
        <div className="flex flex-wrap items-center gap-1.5 self-start sm:self-auto">
          <div className="flex items-center gap-0.5 bg-neutral-900/90 p-1 rounded-xl border border-neutral-800 text-[10px] font-bold">
            {(
              [
                { id: "SILKY_STRAIGHT" as const, label: "Straight" },
                { id: "WAVY" as const, label: "Waves" },
                { id: "CURLY" as const, label: "Curls" },
                { id: "COILY" as const, label: "Coils 4C" },
              ]
            ).map((tex) => (
              <button
                key={tex.id}
                type="button"
                aria-pressed={strandTexture === tex.id}
                onClick={() => setStrandTexture(tex.id)}
                className={`px-2 py-1 rounded-lg transition-all cursor-pointer ${
                  strandTexture === tex.id
                    ? "bg-amber-500 text-neutral-950 font-black shadow-xs"
                    : "text-neutral-400 hover:text-white"
                }`}
              >
                {tex.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-0.5 bg-neutral-900/90 p-1 rounded-xl border border-neutral-800 text-[10px] font-bold">
            <button
              type="button"
              aria-pressed={renderMode === "PHOTO"}
              onClick={() => setRenderMode("PHOTO")}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg transition-all cursor-pointer ${
                renderMode === "PHOTO"
                  ? "bg-sky-400 text-neutral-950 font-black"
                  : "text-neutral-300 hover:text-white"
              }`}
            >
              <Camera className="h-3 w-3 shrink-0" aria-hidden="true" /> Photo
            </button>
            <button
              type="button"
              aria-pressed={renderMode === "FIBRES"}
              onClick={() => setRenderMode("FIBRES")}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg transition-all cursor-pointer ${
                renderMode === "FIBRES"
                  ? "bg-sky-400 text-neutral-950 font-black"
                  : "text-neutral-300 hover:text-white"
              }`}
            >
              <Dna className="h-3 w-3 shrink-0" aria-hidden="true" /> Fibres
            </button>
          </div>
        </div>
      </div>

      {/* Micro Caliber, Density & Specular Tilt Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-neutral-400 bg-neutral-900/40 rounded-xl px-3 py-1.5 border border-neutral-800/70">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="font-bold uppercase tracking-wider text-neutral-500">Caliber:</span>
            {(
              [
                { id: "FINE" as const, label: "Fine" },
                { id: "MEDIUM" as const, label: "Medium" },
                { id: "COARSE_RESISTANT" as const, label: "Coarse" },
              ]
            ).map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={caliber === c.id}
                onClick={() => setCaliber(c.id)}
                className={`px-2 py-0.5 rounded-md font-bold cursor-pointer transition-colors ${
                  caliber === c.id
                    ? "bg-neutral-200 text-neutral-950"
                    : "bg-neutral-800/80 text-neutral-300 hover:text-white"
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          {renderMode === "FIBRES" && (
            <div className="flex items-center gap-1.5">
              <span className="font-bold uppercase tracking-wider text-neutral-500">Density:</span>
              {(
                [
                  { id: "LOW" as const, label: "Low" },
                  { id: "MEDIUM" as const, label: "Med" },
                  { id: "HIGH" as const, label: "High" },
                ]
              ).map((d) => (
                <button
                  key={d.id}
                  type="button"
                  aria-pressed={density === d.id}
                  onClick={() => setDensity(d.id)}
                  className={`px-2 py-0.5 rounded-md font-bold transition-colors cursor-pointer ${
                    density === d.id
                      ? "bg-neutral-200 text-neutral-950"
                      : "bg-neutral-800/80 text-neutral-300 hover:text-white"
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <label className="flex items-center gap-2 font-bold text-neutral-400">
          <span>Light Angle</span>
          <input
            type="range"
            min={-20}
            max={20}
            value={Math.round(lightAngle * 100)}
            onChange={(e) => setLightAngle(Number(e.target.value) / 100)}
            className="w-20 accent-amber-400 cursor-pointer"
          />
        </label>
      </div>

      {/* Main High-Definition Hair Strand Canvas Viewport */}
      <div
        className={`rounded-2xl transition-colors ${
          proofingMat
            ? "bg-[#767676] p-3 border border-neutral-500/70 shadow-inner"
            : "bg-black p-2 border border-neutral-800/80 shadow-inner"
        }`}
      >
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
        className={`relative w-full h-72 sm:h-80 lg:h-[22rem] overflow-hidden border shadow-2xl group select-none touch-none ${
          proofingMat
            ? "rounded-xl border-neutral-600/70 bg-[#767676]"
            : "rounded-xl border-neutral-900 bg-black"
        }`}
        style={{
          cursor: zoom > 1.0 ? (isDragging ? "grabbing" : "grab") : "default",
        }}
      >
        {/* Pannable & Zoomable Canvas Wrapper */}
        <div
          className="absolute"
          style={{
            width: `${zoom * 100}%`,
            height: `${zoom * 100}%`,
            left: `calc(${(1 - zoom) * 50}% + ${pan.x}px)`,
            top: `calc(${(1 - zoom) * 50}% + ${pan.y}px)`,
          }}
        >
          {renderMode === "PHOTO" ? (
            <HairPhotoSwatch
              source={HAIR_PHOTOS[strandTexture]}
              shade={renderedPhotoShade}
              silver={getGreyFibreColor(activeLight)}
              glossy={technique === "GLOSS_TONING"}
              technique={technique}
              caliber={caliber}
              porosity={porosity}
              condition={condition}
              undercoatHex={undercoatHex}
              bleached={isBleached}
              coily={strandTexture === "COILY"}
              lightAngle={lightAngle}
              maxSize={zoom > 1.8 ? 2048 : 1400}
              exposure={swatchExposure}
              className="block h-full w-full object-cover pointer-events-none"
            />
          ) : (
            <GeneratedHairStrands
              texture={strandTexture}
              bleached={isBleached}
              technique={technique}
              caliber={caliber}
              density={density}
              porosity={porosity}
              condition={condition}
              undercoatHex={undercoatHex}
              lightAngle={lightAngle}
              shade={renderedPhotoShade}
              silver={getGreyFibreColor(activeLight)}
              glossy={technique === "GLOSS_TONING"}
              width={zoom >= 2.2 ? 2400 : 1800}
              exposure={swatchExposure}
              className="block h-full w-full object-cover pointer-events-none"
            />
          )}
        </div>

      </div>
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Left: Shade Identity Tag */}
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-neutral-900 border border-neutral-800 text-white text-xs min-w-0 max-w-full">
            <span
              className="w-3 h-3 rounded-full ring-1 ring-white/50 shrink-0 shadow-sm"
              style={{ backgroundColor: activeColor }}
            />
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
          <div className="flex items-center gap-0.5 p-0.5 rounded-full bg-neutral-900 border border-neutral-800 shrink-0 font-mono">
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

        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Bottom-Left: Interactive Hint or Preset Levels */}
          <div className="pointer-events-auto">
            {zoom > 1.0 ? (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-neutral-950/85 backdrop-blur-md border border-amber-500/40 text-[10px] font-mono text-amber-300 shadow-xl animate-in fade-in duration-150">
                <span className="inline-flex items-center gap-1">
                  <Hand className="h-3 w-3 shrink-0" aria-hidden="true" /> Drag to pan
                </span>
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
                  { label: "1x", val: 1.0, title: "1× overview" },
                  { label: "2x", val: 2.0, title: "2× zoom" },
                  { label: "3x", val: 3.0, title: "3× zoom" },
                  { label: "4x", val: 4.0, title: "4× zoom" },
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
              { id: "DAYLIGHT" as LightingMode, label: "Sun", Icon: Sun, title: "Outdoor Sunlight (6500K)" },
              { id: "WARM" as LightingMode, label: "Salon", Icon: Lightbulb, title: "Warm Salon Mirror (3000K)" },
              { id: "COOL" as LightingMode, label: "Cool", Icon: Building2, title: "Clean Indoor Light (4000K)" },
            ].map((lt) => (
              <button
                key={lt.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleSelectLighting(lt.id);
                }}
                title={lt.title}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full transition-all cursor-pointer whitespace-nowrap leading-tight ${
                  activeLight === lt.id
                    ? "bg-amber-500 text-neutral-950 font-black"
                    : "text-neutral-300 hover:text-white hover:bg-white/10"
                }`}
              >
                <lt.Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{lt.label}</span>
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
              <Scale className="h-3 w-3 shrink-0" aria-hidden="true" />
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
                  <Sun className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Direct Sunlight
                </span>
                <span className="text-[9px] font-mono text-neutral-400">6500K D65</span>
              </div>
              <div className="rounded-xl bg-[#767676] p-[3px] border border-neutral-600/50">
                <div className="w-full h-9 rounded-[9px] border border-black/25 shadow-inner relative overflow-hidden">
                  {renderMode === "PHOTO" ? (
                    <HairPhotoSwatch
                      source={HAIR_PHOTOS[strandTexture]}
                      shade={shadeForLightingMode("DAYLIGHT")}
                      silver={getGreyFibreColor("DAYLIGHT")}
                      glossy={technique === "GLOSS_TONING"}
                      technique={technique}
                      caliber={caliber}
                      porosity={porosity}
                      condition={condition}
                      undercoatHex={undercoatHex}
                      bleached={isBleached}
                      coily={strandTexture === "COILY"}
                      lightAngle={lightAngle}
                      maxSize={240}
                      exposure={swatchExposure}
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  ) : (
                    <GeneratedHairStrands
                      texture={strandTexture}
                      bleached={isBleached}
                      technique={technique}
                      caliber={caliber}
                      density={density}
                      porosity={porosity}
                      condition={condition}
                      undercoatHex={undercoatHex}
                      lightAngle={lightAngle}
                      shade={shadeForLightingMode("DAYLIGHT")}
                      silver={getGreyFibreColor("DAYLIGHT")}
                      glossy={technique === "GLOSS_TONING"}
                      exposure={swatchExposure}
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  )}
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between gap-1.5">
                <span
                  className={`text-[9px] font-black px-2 py-0.5 rounded shadow-xs inline-flex items-center gap-1 ${
                    activeLight === "DAYLIGHT"
                      ? "bg-white text-neutral-950 ring-1 ring-amber-500"
                      : "bg-white/95 text-neutral-950"
                  }`}
                >
                  <span>Sunlit Radiance</span>
                  {activeLight === "DAYLIGHT" && <span className="text-amber-600 font-black">✓</span>}
                </span>
              </div>
              <p className="text-[10px] text-neutral-400 mt-1.5 leading-relaxed">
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
                  <Lightbulb className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Inside Salon
                </span>
                <span className="text-[9px] font-mono text-neutral-400">3000K Warm</span>
              </div>
              <div className="rounded-xl bg-[#767676] p-[3px] border border-neutral-600/50">
                <div className="w-full h-9 rounded-[9px] border border-black/25 shadow-inner relative overflow-hidden">
                  {renderMode === "PHOTO" ? (
                    <HairPhotoSwatch
                      source={HAIR_PHOTOS[strandTexture]}
                      shade={shadeForLightingMode("WARM")}
                      silver={getGreyFibreColor("WARM")}
                      glossy={technique === "GLOSS_TONING"}
                      technique={technique}
                      caliber={caliber}
                      porosity={porosity}
                      condition={condition}
                      undercoatHex={undercoatHex}
                      bleached={isBleached}
                      coily={strandTexture === "COILY"}
                      lightAngle={lightAngle}
                      maxSize={240}
                      exposure={swatchExposure}
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  ) : (
                    <GeneratedHairStrands
                      texture={strandTexture}
                      bleached={isBleached}
                      technique={technique}
                      caliber={caliber}
                      density={density}
                      porosity={porosity}
                      condition={condition}
                      undercoatHex={undercoatHex}
                      lightAngle={lightAngle}
                      shade={shadeForLightingMode("WARM")}
                      silver={getGreyFibreColor("WARM")}
                      glossy={technique === "GLOSS_TONING"}
                      exposure={swatchExposure}
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  )}
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between gap-1.5">
                <span
                  className={`text-[9px] font-black px-2 py-0.5 rounded shadow-xs inline-flex items-center gap-1 ${
                    activeLight === "WARM"
                      ? "bg-amber-100 text-neutral-950 ring-1 ring-amber-500"
                      : "bg-amber-100/95 text-neutral-950"
                  }`}
                >
                  <span>Warm Salon Mirror</span>
                  {activeLight === "WARM" && <span className="text-amber-600 font-black">✓</span>}
                </span>
              </div>
              <p className="text-[10px] text-neutral-400 mt-1.5 leading-relaxed">
                Golden & amber undertones highlighted by warm halogen lamps.
              </p>
            </button>

            {/* 3. Cool Indoor Office */}
            <button
              type="button"
              onClick={() => handleSelectLighting("COOL")}
              className={`p-3 rounded-2xl border text-left transition-all duration-200 cursor-pointer group focus:outline-none focus:ring-2 focus:ring-sky-400 active:scale-[0.98] ${
                activeLight === "COOL"
                  ? "border-amber-400 bg-amber-500/15 shadow-lg shadow-amber-500/10 ring-1 ring-amber-400/60"
                  : "border-neutral-800 bg-neutral-900/60 hover:bg-neutral-900/90 hover:border-neutral-700"
              }`}
              title="Click to view hair color in 4000K cool indoor/office light"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-black text-sky-300 flex items-center gap-1.5">
                  <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Inside Cool Light
                </span>
                <span className="text-[9px] font-mono text-neutral-400">4000K Clean</span>
              </div>
              <div className="rounded-xl bg-[#767676] p-[3px] border border-neutral-600/50">
                <div className="w-full h-9 rounded-[9px] border border-black/25 shadow-inner relative overflow-hidden">
                  {renderMode === "PHOTO" ? (
                    <HairPhotoSwatch
                      source={HAIR_PHOTOS[strandTexture]}
                      shade={shadeForLightingMode("COOL")}
                      silver={getGreyFibreColor("COOL")}
                      glossy={technique === "GLOSS_TONING"}
                      technique={technique}
                      caliber={caliber}
                      porosity={porosity}
                      condition={condition}
                      undercoatHex={undercoatHex}
                      bleached={isBleached}
                      coily={strandTexture === "COILY"}
                      lightAngle={lightAngle}
                      maxSize={240}
                      exposure={swatchExposure}
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  ) : (
                    <GeneratedHairStrands
                      texture={strandTexture}
                      bleached={isBleached}
                      technique={technique}
                      caliber={caliber}
                      density={density}
                      porosity={porosity}
                      condition={condition}
                      undercoatHex={undercoatHex}
                      lightAngle={lightAngle}
                      shade={shadeForLightingMode("COOL")}
                      silver={getGreyFibreColor("COOL")}
                      glossy={technique === "GLOSS_TONING"}
                      exposure={swatchExposure}
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  )}
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between gap-1.5">
                <span
                  className={`text-[9px] font-black px-2 py-0.5 rounded shadow-xs inline-flex items-center gap-1 ${
                    activeLight === "COOL"
                      ? "bg-sky-100 text-neutral-950 ring-1 ring-sky-500"
                      : "bg-sky-50/95 text-neutral-950"
                  }`}
                >
                  <span>Cool / Ash Reveal</span>
                  {activeLight === "COOL" && <span className="text-sky-700 font-black">✓</span>}
                </span>
              </div>
              <p className="text-[10px] text-neutral-400 mt-1.5 leading-relaxed">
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
            <FlaskConical className="h-3.5 w-3.5 text-amber-400 shrink-0" aria-hidden="true" />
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
            <strong className="text-sky-300 font-bold text-xs">{nrpInfo.counterToner}</strong>
            <span className="text-[10px] text-neutral-400 block mt-0.5">Balances brassiness</span>
          </div>

          <div className="p-2.5 rounded-xl bg-neutral-900/50 border border-neutral-800">
            <span className="text-[9px] font-bold text-neutral-500 uppercase block">Hair Shine</span>
            <strong className="text-emerald-400 font-bold text-xs">
              {technique === "GLOSS_TONING" ? "Gloss finish" : "Natural sheen"}
            </strong>
            <span className="text-[10px] text-neutral-400 block mt-0.5">Simulated surface reflection</span>
          </div>
        </div>
      </details>
    </div>
  );
}
