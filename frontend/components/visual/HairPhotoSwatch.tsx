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
  coily?: boolean;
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
  coily = false,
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
      if (canvas.width !== photo.pixels.width || canvas.height !== photo.pixels.height) {
        canvas.width = photo.pixels.width;
        canvas.height = photo.pixels.height;
      }
      paintHairPhoto(
        canvas,
        photo,
        { base, shadow, highlight, greyShare: effectiveGreyShare, technique },
        silver,
        glossy,
        { technique, caliber, coily, exposure },
      );
    }).catch(() => {
      if (current) canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    });
    return () => { current = false; };
  }, [base, shadow, highlight, effectiveGreyShare, technique, caliber, coily, exposure, source, silver, glossy, maxSize]);

  return <canvas ref={ref} aria-hidden="true" className={className} style={{ backgroundColor: base }} />;
}
