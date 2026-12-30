"use client";

import { useEffect, useRef } from "react";
import { loadHairPhoto, paintHairPhoto, type PhotoHairShade } from "../../services/hairPhotoPreview";

interface HairPhotoSwatchProps {
  shade: PhotoHairShade;
  source?: string;
  silver?: string;
  glossy?: boolean;
  greyPercentage?: number;
  technique?: string;
  caliber?: "FINE" | "MEDIUM" | "COARSE_RESISTANT";
  porosity?: "LOW" | "NORMAL" | "HIGH" | "EXTREME" | "UNKNOWN";
  condition?: "VIRGIN" | "HEALTHY" | "MODERATELY_DAMAGED" | "SEVERELY_DAMAGED" | "UNKNOWN";
  undercoatHex?: string;
  bleached?: boolean;
  coily?: boolean;
  lightAngle?: number;
  className?: string;
  maxSize?: number;
  exposure?: number;
}

export function HairPhotoSwatch({
  shade,
  source = "/hair/macro-straight.webp",
  silver,
  glossy = false,
  greyPercentage,
  technique,
  caliber,
  porosity,
  condition,
  undercoatHex,
  bleached = false,
  coily = false,
  lightAngle = 0,
  className,
  maxSize = 240,
  exposure,
}: HairPhotoSwatchProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { base, shadow, highlight } = shade;
  const effectiveGreyShare =
    shade.greyShare ?? (greyPercentage != null ? Math.max(0, Math.min(1, greyPercentage / 100)) : 0);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let current = true;
    loadHairPhoto(source, maxSize).then((photo) => {
      if (!current) return;
      if (canvas.width !== photo.width || canvas.height !== photo.height) {
        canvas.width = photo.width;
        canvas.height = photo.height;
      }
      paintHairPhoto(
        canvas,
        photo,
        { base, shadow, highlight, greyShare: effectiveGreyShare, technique },
        silver,
        glossy,
        { technique, caliber, porosity, condition, undercoatHex, bleached, coily, lightAngle, exposure },
      );
    }).catch(() => {
      if (current) canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    });
    return () => { current = false; };
  }, [base, shadow, highlight, effectiveGreyShare, technique, caliber, porosity, condition, undercoatHex, bleached, coily, lightAngle, exposure, source, silver, glossy, maxSize]);

  return <canvas ref={ref} aria-hidden="true" className={className} style={{ backgroundColor: base }} />;
}
