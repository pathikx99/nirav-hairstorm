"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { readTechnique } from "../services/consultationStorage";
import { ApplicationTechnique } from "../types/formulation";

export type AppMode = "STYLIST" | "CHEMIST";
export type ConsultationMode = "EXPRESS" | "PRO";
export type LightingMode = "DAYLIGHT" | "WARM" | "COOL";
export type StrandTextureMode = "SILKY_STRAIGHT" | "WAVY" | "CURLY" | "COILY";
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
  strandTexture: StrandTextureMode;
  setStrandTexture: (texture: StrandTextureMode) => void;
  language: AppLanguage;
  setLanguage: (lang: AppLanguage) => void;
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
  const [strandTexture, setStrandTexture] = useState<StrandTextureMode>("WAVY");
  const [language, setLanguageState] = useState<AppLanguage>("en");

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

        // Clean up any legacy stored camera scan artifacts from older builds.
        localStorage.removeItem("nh_client_photo");
        localStorage.removeItem("nh_is_custom_client_photo");
        localStorage.removeItem("nh_client_hair_analysis");
        sessionStorage.removeItem("nh_client_photo");
        sessionStorage.removeItem("nh_is_custom_client_photo");
        sessionStorage.removeItem("nh_client_hair_analysis");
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

  const clearClientSession = () => {
    setActiveTechniqueState("ALL_OVER");
    try {
      for (const key of [
        "nh_client_photo",
        "nh_is_custom_client_photo",
        "nh_client_hair_analysis",
      ]) {
        sessionStorage.removeItem(key);
      }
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
        "nh_stage_brands",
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
        strandTexture,
        setStrandTexture,
        language,
        setLanguage,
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
