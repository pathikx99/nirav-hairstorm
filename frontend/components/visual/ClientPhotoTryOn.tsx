"use client";

import React, { useEffect, useRef, useState } from "react";
import { SplitSquareHorizontal } from "lucide-react";
import { ApplicationTechnique } from "../../types/formulation";
import { UniversalLevel } from "../../types/uhcr";
import { LightingMode } from "../../context/AppContext";
import { HeadingTooltip } from "../HeadingTooltip";
import {
  renderRecoloredHairToCanvas,
  segmentHairFromImageData,
} from "../../services/clientHairPhotoService";

interface ClientPhotoTryOnProps {
  photoDataUrl: string;
  targetHex: string;
  rootHex?: string;
  targetLevel: UniversalLevel;
  greyPercentage?: number;
  technique?: ApplicationTechnique;
  lightingMode?: LightingMode;
}

export function ClientPhotoTryOn({
  photoDataUrl,
  targetHex,
  rootHex,
  targetLevel,
  greyPercentage = 0,
  technique = "ALL_OVER",
  lightingMode = "DAYLIGHT",
}: ClientPhotoTryOnProps) {
  const afterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [splitPct, setSplitPct] = useState(65);
  const [dimensions, setDimensions] = useState<{ w: number; h: number }>({ w: 480, h: 480 });
  const [maskQuality, setMaskQuality] = useState<"HIGH" | "MEDIUM" | "LOW">("MEDIUM");

  useEffect(() => {
    let active = true;
    const img = new Image();
    img.src = photoDataUrl;
    img.onload = () => {
      if (!active || !afterCanvasRef.current) return;
      const maxDim = 640;
      let w = img.naturalWidth || img.width || 480;
      let h = img.naturalHeight || img.height || 480;
      if (w > maxDim || h > maxDim) {
        if (w > h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }

      setDimensions({ w, h });
      const workCanvas = afterCanvasRef.current;
      workCanvas.width = w;
      workCanvas.height = h;
      const ctx = workCanvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(img, 0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      const { hairMask, hairBounds, quality } = segmentHairFromImageData(imgData);
      setMaskQuality(quality);

      renderRecoloredHairToCanvas(img, workCanvas, hairMask, hairBounds, {
        rootsColor: rootHex ?? targetHex,
        midColor: targetHex,
        endsColor: targetHex,
        targetLevel,
        greyPercentage,
        technique,
        lightingMode,
      });
    };

    return () => {
      active = false;
    };
  }, [photoDataUrl, targetHex, rootHex, targetLevel, greyPercentage, technique, lightingMode]);

  return (
    <div className="rounded-3xl border border-amber-500/30 bg-neutral-950/90 p-4 sm:p-5 shadow-2xl space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800/80 pb-2.5">
        <div>
          <HeadingTooltip
            as="h4"
            description="Live OKLab lift & pigment transfer on client's uploaded scan"
            className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-1.5"
          >
            <SplitSquareHorizontal className="h-3.5 w-3.5 text-amber-400 shrink-0" aria-hidden="true" /> Client Photo Virtual Try-On (Before / After)
          </HeadingTooltip>
        </div>
        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-neutral-900 border border-neutral-800 text-amber-300">
          Mask Confidence: {maskQuality}
        </span>
      </div>

      <div
        className="relative w-full max-w-md mx-auto overflow-hidden rounded-2xl border border-neutral-800 bg-black select-none"
        style={{ aspectRatio: `${dimensions.w} / ${dimensions.h}` }}
      >
        {/* Original Before Layer */}
        {/* eslint-disable-next-line @next/next/no-img-element -- dynamic client data URL preview */}
        <img
          src={photoDataUrl}
          alt="Original Client Hair"
          className="absolute inset-0 h-full w-full object-contain"
        />

        {/* Recolored After Layer Clipped at splitPct */}
        <div
          className="absolute inset-0 overflow-hidden"
          style={{ clipPath: `inset(0 0 0 ${100 - splitPct}%)` }}
        >
          <canvas
            ref={afterCanvasRef}
            className="h-full w-full object-contain"
            aria-label="Virtual Hair Colour Try-On Result"
          />
        </div>

        {/* Split Line */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 w-0.5 bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.9)]"
          style={{ left: `${100 - splitPct}%` }}
        />

        <span className="absolute top-2 left-2 rounded-md bg-black/75 px-2 py-0.5 text-[10px] font-bold text-neutral-200 border border-white/15">
          Before
        </span>
        <span className="absolute top-2 right-2 rounded-md bg-amber-500/90 px-2 py-0.5 text-[10px] font-black text-neutral-950">
          After ({technique.replace(/_/g, " ")})
        </span>
      </div>

      <label className="flex items-center justify-between gap-3 max-w-md mx-auto text-xs font-bold text-neutral-300">
        <span>Before / After Reveal</span>
        <input
          type="range"
          min={0}
          max={100}
          value={splitPct}
          onChange={(e) => setSplitPct(Number(e.target.value))}
          className="flex-1 accent-amber-400 cursor-pointer"
        />
        <span className="font-mono text-amber-300 w-9 text-right">{splitPct}%</span>
      </label>
    </div>
  );
}
