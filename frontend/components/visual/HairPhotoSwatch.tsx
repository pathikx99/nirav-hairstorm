"use client";

import { useEffect, useRef } from "react";
import { loadHairPhoto, paintHairPhoto, type PhotoHairShade } from "../../services/hairPhotoPreview";

interface HairPhotoSwatchProps {
  shade: PhotoHairShade;
  source?: string;
  silver?: string;
  glossy?: boolean;
  className?: string;
  maxSize?: number;
}

export function HairPhotoSwatch({
  shade, source = "/hair/macro-straight.webp", silver, glossy = false, className, maxSize = 240,
}: HairPhotoSwatchProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { base, shadow, highlight, greyShare } = shade;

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
      paintHairPhoto(canvas, photo, { base, shadow, highlight, greyShare }, silver, glossy);
    }).catch(() => {
      if (current) canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    });
    return () => { current = false; };
  }, [base, shadow, highlight, greyShare, source, silver, glossy, maxSize]);

  return <canvas ref={ref} aria-hidden="true" className={className} style={{ backgroundColor: base }} />;
}
