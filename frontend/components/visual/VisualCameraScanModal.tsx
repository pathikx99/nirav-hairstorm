"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { Camera, Check, Crosshair, Sparkles, Upload } from "lucide-react";
import { HairRegionInput } from "../../types/assessment";
import { useApp } from "../../context/AppContext";
import { HeadingTooltip } from "../HeadingTooltip";
import {
  segmentHairFromImageData,
  analyzeHairFromImageData,
  ClientHairPhotoAnalysis,
  HairAnalysisOptions,
} from "../../services/clientHairPhotoService";

interface VisualCameraScanModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApply: (
    roots: Partial<HairRegionInput>,
    midLengths: Partial<HairRegionInput>,
    ends: Partial<HairRegionInput>
  ) => void;
}

export function VisualCameraScanModal({
  isOpen,
  onClose,
  onApply,
}: VisualCameraScanModalProps) {
  const context = useApp();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analysisResult, setAnalysisResult] = useState<ClientHairPhotoAnalysis | null>(null);
  const [wbPickMode, setWbPickMode] = useState<boolean>(false);
  const [wbPoint, setWbPoint] = useState<{ x: number; y: number } | null>(null);
  const lastImageRef = useRef<HTMLImageElement | null>(null);

  const cameraRequest = useRef(0);

  // Stop camera stream safely
  const stopCamera = useCallback(() => {
    cameraRequest.current++;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  // Start live webcam / phone camera
  const startCamera = useCallback(async () => {
    stopCamera();
    const request = cameraRequest.current;
    setCameraError(null);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error("Camera API is not supported in this browser environment.");
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: "user",
        },
        audio: false,
      });

      if (cameraRequest.current !== request) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      setCameraActive(true);
    } catch (err: unknown) {
      if (cameraRequest.current !== request) return;
      const msg = err instanceof Error ? err.message : "Unable to access camera.";
      setCameraError(msg);
      setCameraActive(false);
    }
  }, [stopCamera]);

  useEffect(() => {
    const video = videoRef.current;
    if (!cameraActive || !video) return;
    video.srcObject = streamRef.current;
    return () => { video.srcObject = null; };
  }, [cameraActive]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const timer = window.setTimeout(() => {
      void startCamera();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      stopCamera();
      setCapturedPhoto(null);
      setAnalysisResult(null);
      setCameraError(null);
    };
  }, [isOpen, startCamera, stopCamera]);

  // Analyze an image (from video capture or file upload)
  const processImage = (img: HTMLImageElement, options: HairAnalysisOptions = {}) => {
    setIsAnalyzing(true);
    try {
      lastImageRef.current = img;
      const canvas = document.createElement("canvas");
      const maxDim = 800;
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }

      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
      setCapturedPhoto(dataUrl);

      const imgData = ctx.getImageData(0, 0, w, h);
      const { hairMask, hairBounds } = segmentHairFromImageData(imgData);
      const analysis = analyzeHairFromImageData(imgData, hairMask, hairBounds, options);

      setAnalysisResult(analysis);
      context.setClientPhoto(dataUrl, true);
      context.setClientHairAnalysis(analysis);
    } catch (err) {
      console.error("Hair analysis error:", err);
      setCameraError("Could not read this photo. Please try a different JPEG, PNG, or WebP image.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handlePhotoClickForWhiteBalance = (e: React.MouseEvent<HTMLImageElement>) => {
    if (!wbPickMode || !lastImageRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const img = lastImageRef.current;
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const maxDim = 800;
    const scale = Math.min(1, maxDim / Math.max(w, h));
    const canvasW = Math.round(w * scale);
    const canvasH = Math.round(h * scale);

    const displayScale = Math.min(rect.width / canvasW, rect.height / canvasH);
    const drawnW = canvasW * displayScale;
    const drawnH = canvasH * displayScale;
    const offsetX = (rect.width - drawnW) / 2;
    const offsetY = (rect.height - drawnH) / 2;

    const px = Math.round((e.clientX - rect.left - offsetX) / displayScale);
    const py = Math.round((e.clientY - rect.top - offsetY) / displayScale);
    if (px < 0 || py < 0 || px >= canvasW || py >= canvasH) return;

    setWbPoint({ x: px, y: py });
    setWbPickMode(false);
    processImage(lastImageRef.current, {
      whiteBalanceCardRoi: { x: px, y: py, radius: 12 },
      hasReferenceCard: true,
    });
  };

  // Capture snapshot from live video
  const handleCaptureSnapshot = () => {
    const video = videoRef.current;
    if (!video) return;

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    stopCamera();

    const img = new Image();
    img.src = canvas.toDataURL("image/jpeg", 0.95);
    img.onload = () => processImage(img);
  };

  // Upload Photo File
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowedMime = new Set(["image/jpeg", "image/png", "image/webp"]);
    if (!allowedMime.has(file.type)) {
      setCameraError("Unsupported file type. Upload a JPEG, PNG, or WebP image.");
      e.target.value = "";
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setCameraError("Photo exceeds the 15 MB upload limit.");
      e.target.value = "";
      return;
    }

    // Verify file header magic bytes rather than trusting client-supplied MIME alone
    try {
      const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
      const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
      const isPng =
        head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
      const isWebp =
        head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
        head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50;
      if (!isJpeg && !isPng && !isWebp) {
        setCameraError("Invalid image file content. Upload a valid JPEG, PNG, or WebP photo.");
        e.target.value = "";
        return;
      }
    } catch {
      setCameraError("Could not verify uploaded file. Please try again.");
      e.target.value = "";
      return;
    }
    setCameraError(null);

    stopCamera();
    const reader = new FileReader();
    reader.onerror = () => {
      setCameraError("Could not read uploaded photo. Please try another file.");
    };
    reader.onload = (event) => {
      const dataUrl = event.target?.result;
      if (typeof dataUrl !== "string") {
        setCameraError("Could not read uploaded photo. Please try another file.");
        return;
      }
      const img = new Image();
      img.onerror = () => {
        setCameraError("Image appears corrupted or unsupported. Please upload a valid JPEG, PNG, or WebP photo.");
      };
      img.onload = () => processImage(img);
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleConfirm = () => {
    if (!analysisResult) return;

    onApply(
      {
        observed_level: analysisResult.roots.level,
        observed_undertone: analysisResult.roots.tone,
        grey_percentage: analysisResult.roots.greyPercentage ?? 0,
        colourist_confirmed: true,
      },
      {
        observed_level: analysisResult.midLengths.level,
        observed_undertone: analysisResult.midLengths.tone,
        colourist_confirmed: true,
      },
      {
        observed_level: analysisResult.ends.level,
        observed_undertone: analysisResult.ends.tone,
        colourist_confirmed: true,
      }
    );

    stopCamera();
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4"
    >
      <div className="relative w-full max-w-xl rounded-3xl border border-neutral-700 bg-neutral-900 p-5 sm:p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30 shrink-0">
              <Camera className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <HeadingTooltip
                as="h3"
                description="Live camera capture & exact pixel hair analysis"
                className="text-lg font-black text-white"
              >
                Customer Hair Photo &amp; Scanner
              </HeadingTooltip>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="h-8 w-8 rounded-full bg-neutral-800 text-neutral-400 hover:text-white flex items-center justify-center font-bold"
          >
            ✕
          </button>
        </div>

        {/* Viewport / Viewfinder Window */}
        <div className="relative h-72 sm:h-80 w-full rounded-2xl overflow-hidden border-2 border-dashed border-amber-500/60 bg-neutral-950 flex flex-col items-center justify-center shadow-inner">
          {/* Live Video Stream */}
          {cameraActive && !capturedPhoto && (
            <>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="absolute inset-0 w-full h-full object-cover"
              />
              {/* Hair & Face Guide Overlay */}
              <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center">
                <div className="w-48 h-64 border-2 border-dashed border-amber-400/80 rounded-full flex flex-col items-center justify-between p-3 shadow-[0_0_20px_rgba(245,158,11,0.3)]">
                  <span className="text-[10px] font-mono font-black text-amber-300 bg-black/60 px-2 py-0.5 rounded">
                    ALIGN ROOTS HERE
                  </span>
                  <span className="text-[10px] font-mono font-black text-amber-300 bg-black/60 px-2 py-0.5 rounded">
                    FACE / CHIN
                  </span>
                </div>
              </div>
            </>
          )}

          {/* Captured / Uploaded Photo Preview */}
          {capturedPhoto && (
            /* eslint-disable-next-line @next/next/no-img-element -- dynamic camera/upload data URL preview */
            <img
              src={capturedPhoto}
              alt="Client Hair Capture"
              onClick={handlePhotoClickForWhiteBalance}
              className={`absolute inset-0 w-full h-full object-contain bg-black ${
                wbPickMode ? "cursor-crosshair" : ""
              }`}
            />
          )}
          {capturedPhoto && wbPickMode && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 rounded-xl bg-amber-500 text-neutral-950 px-3 py-1.5 text-xs font-black shadow-lg">
              Click any neutral white/grey card or white surface in frame
            </div>
          )}

          {/* Analyzing Spinner */}
          {isAnalyzing && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/75 backdrop-blur-xs space-y-2">
              <div className="h-10 w-10 animate-spin rounded-full border-4 border-amber-400 border-t-transparent" />
              <p className="text-xs font-black text-amber-300">
                Measuring Hair Levels & Pigment Reflect...
              </p>
            </div>
          )}

          {/* Camera Error / Standby Screen */}
          {!cameraActive && !capturedPhoto && (
            <div className="z-10 text-center space-y-3 p-4">
              <Camera className="mx-auto h-9 w-9 text-neutral-400" aria-hidden="true" />
              <p className="text-sm font-bold text-white">
                {cameraError ? "Camera Access Blocked" : "Live Camera Standby"}
              </p>
              <p className="text-xs text-neutral-400 max-w-xs mx-auto">
                {cameraError
                  ? "You can upload a customer photo or choose a salon client preset below."
                  : "Allow camera permission to capture customer hair live."}
              </p>
              <div className="flex gap-2 justify-center">
                <button
                  type="button"
                  onClick={startCamera}
                  className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-xs font-black text-neutral-950"
                >
                  Retry Camera
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-bold text-white border border-neutral-700"
                >
                  Upload Photo
                </button>
              </div>
            </div>
          )}

          {/* Corner Crosshairs */}
          <div className="absolute top-3 left-3 h-5 w-5 border-t-2 border-l-2 border-amber-400 pointer-events-none" />
          <div className="absolute top-3 right-3 h-5 w-5 border-t-2 border-r-2 border-amber-400 pointer-events-none" />
          <div className="absolute bottom-3 left-3 h-5 w-5 border-b-2 border-l-2 border-amber-400 pointer-events-none" />
          <div className="absolute bottom-3 right-3 h-5 w-5 border-b-2 border-r-2 border-amber-400 pointer-events-none" />
        </div>

        {/* Live Measured Levels Display */}
        {analysisResult && (
          <div className="rounded-2xl border border-neutral-800 bg-neutral-950 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-900 pb-2">
              <span className="text-xs font-black text-white flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-amber-400 shrink-0" aria-hidden="true" /> Exact Measured Hair Levels:
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setWbPickMode((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                    wbPickMode
                      ? "bg-amber-500 text-neutral-950 border-amber-300"
                      : "bg-neutral-900 text-sky-300 border-sky-500/40 hover:bg-neutral-800"
                  }`}
                >
                  {wbPickMode ? (
                    "Cancel Card Sample"
                  ) : wbPoint ? (
                    <>
                      <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>Re-Calibrate White Card</span>
                    </>
                  ) : (
                    <>
                      <Crosshair className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>Sample White/Grey Card</span>
                    </>
                  )}
                </button>
                <span
                  className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md ${
                    analysisResult.whiteBalanceStatus === "CALIBRATED"
                      ? "bg-emerald-500/15 text-emerald-400"
                      : "bg-amber-500/15 text-amber-300"
                  }`}
                >
                  {analysisResult.whiteBalanceStatus === "CALIBRATED" ? "WB Calibrated" : "Uncalibrated"} ({Math.round(analysisResult.roots.confidence * 100)}%)
                </span>
              </div>
            </div>

            {analysisResult.lightingWarning && (
              <p className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1.5">
                {analysisResult.lightingWarning}
              </p>
            )}

            <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-3 text-center space-y-1">
              <span className="block text-[10px] text-neutral-400 uppercase font-black">Detected Hair Colour</span>
              <span className="text-lg font-black text-amber-400">Level {analysisResult.roots.level}</span>
              <span className="block text-xs text-neutral-200 font-bold">{analysisResult.roots.tone}</span>
              {analysisResult.roots.cielab && (
                <span className="block text-[10px] text-neutral-500 font-mono">
                  L*{analysisResult.roots.cielab[0]} a*{analysisResult.roots.cielab[1]} b*{analysisResult.roots.cielab[2]}
                </span>
              )}
              {analysisResult.roots.greyPercentage !== undefined && analysisResult.roots.greyPercentage > 0 && (
                <span className="block text-[10px] text-neutral-300 font-mono">
                  {analysisResult.roots.greyPercentage}% Grey
                </span>
              )}
            </div>
          </div>
        )}

        {/* Controls / Actions */}
        <div className="flex flex-col sm:flex-row gap-2.5 pt-2 border-t border-neutral-800">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic"
            className="hidden"
            onChange={handleFileUpload}
          />

          {cameraActive && !capturedPhoto ? (
            <button
              type="button"
              onClick={handleCaptureSnapshot}
              className="w-full py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-neutral-950 font-black text-sm shadow-xl flex items-center justify-center gap-2 transition-all active:scale-95"
            >
              <Camera className="h-4 w-4 shrink-0" aria-hidden="true" /> CAPTURE CUSTOMER PHOTO
            </button>
          ) : capturedPhoto && analysisResult ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setCapturedPhoto(null);
                  setAnalysisResult(null);
                  setWbPoint(null);
                  setWbPickMode(false);
                  startCamera();
                }}
                className="py-3 px-4 rounded-2xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 font-bold text-xs"
              >
                Retake Photo
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                className="flex-1 py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-neutral-950 font-black text-sm shadow-xl flex items-center justify-center gap-2 transition-all active:scale-95"
              >
                <span>✓</span> USE THIS CLIENT PHOTO & LEVELS
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-neutral-950 font-black text-sm shadow-xl flex items-center justify-center gap-2 transition-all active:scale-95"
            >
              <Upload className="h-4 w-4 shrink-0" aria-hidden="true" /> UPLOAD CUSTOMER PHOTO
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
