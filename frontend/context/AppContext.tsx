"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { readTechnique } from "../services/consultationStorage";
import { ApplicationTechnique } from "../types/formulation";
import { ClientHairPhotoAnalysis } from "../services/clientHairPhotoService";

export type AppMode = "STYLIST" | "CHEMIST";
export type ConsultationMode = "EXPRESS" | "PRO";
export type LightingMode = "DAYLIGHT" | "WARM" | "COOL";
export type AppLanguage = "en";

interface AppContextValue {
  mode: AppMode;
  setMode: (mode: AppMode) => void;
  consultationMode: ConsultationMode;
  setConsultationMode: (mode: ConsultationMode) => void;
  activeTechnique: ApplicationTechnique;
  setActiveTechnique: (tech: ApplicationTechnique) => void;
  lightingMode: LightingMode;
  setLightingMode: (light: LightingMode) => void;
  language: AppLanguage;
  setLanguage: (lang: AppLanguage) => void;
  // Exact Customer Hair Photo & Analysis
  clientPhoto: string | null;
  isCustomClientPhoto: boolean;
  setClientPhoto: (photo: string | null, isCustom?: boolean) => void;
  clientHairAnalysis: ClientHairPhotoAnalysis | null;
  setClientHairAnalysis: (analysis: ClientHairPhotoAnalysis | null) => void;
  clearClientSession: () => void;
  // Sound & Speech
  speak: (hi: string, en: string) => void;
  stopSpeaking: () => void;
  playChime: () => void;
  playBuzzer: () => void;
  playSiren: () => void;
  playBell: () => void;
  playTick: () => void;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<AppMode>("STYLIST");
  const [consultationMode, setConsultationModeState] = useState<ConsultationMode>("PRO");
  const [activeTechnique, setActiveTechniqueState] = useState<ApplicationTechnique>("ALL_OVER");
  const [lightingMode, setLightingModeState] = useState<LightingMode>("DAYLIGHT");
  const [language, setLanguageState] = useState<AppLanguage>("en");

  // Client Photo State
  const [clientPhoto, setClientPhotoState] = useState<string | null>(null);
  const [isCustomClientPhoto, setIsCustomClientPhoto] = useState<boolean>(false);
  const [clientHairAnalysis, setClientHairAnalysis] = useState<ClientHairPhotoAnalysis | null>(null);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const savedMode = localStorage.getItem("nh_app_mode") as AppMode;
        if (savedMode === "STYLIST" || savedMode === "CHEMIST") setModeState(savedMode);
        const savedConsult = localStorage.getItem("nh_consultation_mode") as ConsultationMode;
        if (savedConsult === "PRO") setConsultationModeState("PRO");
        else setConsultationModeState("PRO");
        const savedTech = readTechnique(localStorage.getItem("nh_active_technique"));
        if (savedTech) setActiveTechniqueState(savedTech);
        const savedLight = localStorage.getItem("nh_lighting_mode") as LightingMode;
        if (savedLight) setLightingModeState(savedLight);

        // Load saved customer photo only if it is a safe raster data URL
        const savedPhoto = localStorage.getItem("nh_client_photo");
        if (savedPhoto && /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(savedPhoto)) {
          setClientPhotoState(savedPhoto);
          setIsCustomClientPhoto(true);
        } else {
          setClientPhotoState(null);
          setIsCustomClientPhoto(false);
        }

        const savedAnalysis = localStorage.getItem("nh_client_hair_analysis");
        if (savedAnalysis) {
          const parsedAnalysis = JSON.parse(savedAnalysis);
          if (parsedAnalysis && typeof parsedAnalysis === "object" && !Array.isArray(parsedAnalysis)) {
            setClientHairAnalysis(parsedAnalysis);
          }
        }
      } catch {
        // ignore
      }
    });
    return () => { cancelled = true; };
  }, []);

  const setMode = (newMode: AppMode) => {
    setModeState(newMode);
    try {
      localStorage.setItem("nh_app_mode", newMode);
    } catch {
      // ignore
    }
  };

  const setConsultationMode = (newConsultationMode: ConsultationMode) => {
    setConsultationModeState(newConsultationMode);
    try {
      localStorage.setItem("nh_consultation_mode", newConsultationMode);
    } catch {
      // ignore
    }
  };

  const setActiveTechnique = (newTech: ApplicationTechnique) => {
    setActiveTechniqueState(newTech);
    try {
      localStorage.setItem("nh_active_technique", newTech);
    } catch {
      // ignore
    }
  };

  const setLightingMode = (newLight: LightingMode) => {
    setLightingModeState(newLight);
    try {
      localStorage.setItem("nh_lighting_mode", newLight);
    } catch {
      // ignore
    }
  };

  const setLanguage = (newLang: AppLanguage) => {
    setLanguageState(newLang);
  };

  const setClientPhoto = (photo: string | null, isCustom: boolean = true) => {
    setClientPhotoState(photo);
    setIsCustomClientPhoto(isCustom);
    try {
      if (photo && isCustom) {
        localStorage.setItem("nh_client_photo", photo);
        localStorage.setItem("nh_is_custom_client_photo", "true");
      } else if (!isCustom) {
        localStorage.removeItem("nh_client_photo");
        localStorage.removeItem("nh_is_custom_client_photo");
      }
    } catch {
      // ignore storage quota exceeded
    }
  };

  const setClientHairAnalysisHandler = (analysis: ClientHairPhotoAnalysis | null) => {
    setClientHairAnalysis(analysis);
    try {
      if (analysis) {
        localStorage.setItem("nh_client_hair_analysis", JSON.stringify(analysis));
      } else {
        localStorage.removeItem("nh_client_hair_analysis");
      }
    } catch {
      // ignore
    }
  };

  const clearClientSession = () => {
    setActiveTechniqueState("ALL_OVER");
    setClientPhotoState(null);
    setIsCustomClientPhoto(false);
    setClientHairAnalysis(null);
    try {
      for (const key of [
        "nh_hair_assessment",
        "nh_target_colour",
        "nh_client_photo",
        "nh_is_custom_client_photo",
        "nh_client_hair_analysis",
        "nh_active_mfg_id",
        "nh_manufacturer_id",
        "nh_target_blend",
        "nh_process_mode",
        "nh_active_technique",
      ]) {
        localStorage.removeItem(key);
      }
    } catch {
      // ignore
    }
  };

  // Safe no-ops
  const noop = () => {};

  return (
    <AppContext.Provider
      value={{
        mode,
        setMode,
        consultationMode,
        setConsultationMode,
        activeTechnique,
        setActiveTechnique,
        lightingMode,
        setLightingMode,
        language,
        setLanguage,
        clientPhoto,
        isCustomClientPhoto,
        setClientPhoto,
        clientHairAnalysis,
        setClientHairAnalysis: setClientHairAnalysisHandler,
        clearClientSession,
        speak: noop,
        stopSpeaking: noop,
        playChime: noop,
        playBuzzer: noop,
        playSiren: noop,
        playBell: noop,
        playTick: noop,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error("useApp must be used within an AppProvider");
  }
  return context;
}
