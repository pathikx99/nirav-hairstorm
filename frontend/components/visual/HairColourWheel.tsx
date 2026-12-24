"use client";

import React, { useMemo, useState } from "react";
import { ToneFamily, ToneIntensity, UniversalLevel } from "../../types/uhcr";
import { useApp } from "../../context/AppContext";
import { lightPhotoShade } from "../../services/hairPhotoPreview";
import { getHairPreviewShade } from "../../services/hairColorimetryService";
import {
  applyBlendRatioPreset,
  computeWheelBlendVector,
  getSelectionSectorId,
  makeBlendSelectionId,
  setWheelBlendSlotLevel,
  setWheelBlendSlotPercentage,
  summarizeWheelBlend,
  toBlendShadeSpecs,
  toggleWheelBlendSelection,
  type WheelBlendSelection,
  type WheelBlendSummary,
} from "../../services/wheelBlendService";

export interface ColourWheelSector {
  id: string;
  tone: ToneFamily;
  secondaryTone: ToneFamily | null;
  angleDeg: number; // Exact center angle in degrees (0 = 12 o'clock, 30° increments)
  nameEn: string;
  nameHi: string;
  reflectCode: string; // Formatted reflect display (e.g. ".4 (/4)")
  iccCode: string; // Universal ICC digit (e.g. "4", "43")
  wellaCode: string; // Wella notation (e.g. "4", "43")
  lorealCode: string; // L'Oréal notation (e.g. "4", "43")
  schwarzkopfCode: string; // Schwarzkopf notation (e.g. "7", "78")
  matrixCode: string; // Matrix notation (e.g. "C", "CR")
  oppositeTone: ToneFamily;
  oppositeSecondaryTone: ToneFamily | null;
  oppositeAngleDeg: number; // angleDeg + 180°
  oppositeNameEn: string;
  oppositeReflectCode: string;
  oppositeIccCode: string;
  oppositeWellaCode: string;
  oppositeLorealCode: string;
  oppositeSchwarzkopfCode: string;
  neutralizesWhatEn: string;
  cielabHueDeg: number;
}

// 12 mathematically calibrated 30° sectors with exact 180° diametric opposition pairs
export const WHEEL_SECTORS: ColourWheelSector[] = [
  {
    id: "sector-gold",
    tone: "GOLD",
    secondaryTone: null,
    angleDeg: 0, // 12 o'clock
    nameEn: "Warm Gold / Yellow",
    nameHi: "Gold / Warm Yellow",
    reflectCode: ".3 (/3)",
    iccCode: "3",
    wellaCode: "3",
    lorealCode: "3",
    schwarzkopfCode: "5",
    matrixCode: "G",
    oppositeTone: "VIOLET",
    oppositeSecondaryTone: null,
    oppositeAngleDeg: 180,
    oppositeNameEn: "Plum Violet / Iridescent",
    oppositeReflectCode: ".2 (/6)",
    oppositeIccCode: "2",
    oppositeWellaCode: "6",
    oppositeLorealCode: "2",
    oppositeSchwarzkopfCode: "9",
    neutralizesWhatEn: "Violet (.2 / /6) neutralizes brassy yellow reflect",
    cielabHueDeg: 90,
  },
  {
    id: "sector-amber",
    tone: "GOLD",
    secondaryTone: "COPPER",
    angleDeg: 30, // 1 o'clock
    nameEn: "Amber / Gold-Copper",
    nameHi: "Amber / Gold-Copper",
    reflectCode: ".34 (/34)",
    iccCode: "34",
    wellaCode: "34",
    lorealCode: "34",
    schwarzkopfCode: "57",
    matrixCode: "GC",
    oppositeTone: "PEARL",
    oppositeSecondaryTone: "ASH",
    oppositeAngleDeg: 210,
    oppositeNameEn: "Pearl Cendré / Blue-Violet",
    oppositeReflectCode: ".21 (/86)",
    oppositeIccCode: "21",
    oppositeWellaCode: "86",
    oppositeLorealCode: "21",
    oppositeSchwarzkopfCode: "1",
    neutralizesWhatEn: "Blue-violet (.21 / /86) neutralizes golden amber warmth",
    cielabHueDeg: 60,
  },
  {
    id: "sector-copper",
    tone: "COPPER",
    secondaryTone: null,
    angleDeg: 60, // 2 o'clock
    nameEn: "Vibrant Copper / Orange",
    nameHi: "Vibrant Copper / Orange",
    reflectCode: ".4 (/4)",
    iccCode: "4",
    wellaCode: "4",
    lorealCode: "4",
    schwarzkopfCode: "7",
    matrixCode: "C",
    oppositeTone: "ASH",
    oppositeSecondaryTone: null,
    oppositeAngleDeg: 240,
    oppositeNameEn: "Cool Blue / Ash",
    oppositeReflectCode: ".1 (/1)",
    oppositeIccCode: "1",
    oppositeWellaCode: "1",
    oppositeLorealCode: "1",
    oppositeSchwarzkopfCode: "2",
    neutralizesWhatEn: "Blue / Ash (.1 / /1) neutralizes orange brassiness",
    cielabHueDeg: 45,
  },
  {
    id: "sector-auburn",
    tone: "COPPER",
    secondaryTone: "RED",
    angleDeg: 90, // 3 o'clock
    nameEn: "Red-Copper / Auburn",
    nameHi: "Red-Copper / Auburn",
    reflectCode: ".46 (/43)",
    iccCode: "46",
    wellaCode: "43",
    lorealCode: "46",
    schwarzkopfCode: "78",
    matrixCode: "CR",
    oppositeTone: "ASH",
    oppositeSecondaryTone: "GREEN",
    oppositeAngleDeg: 270,
    oppositeNameEn: "Matte Ash / Blue-Green",
    oppositeReflectCode: ".17 (/19)",
    oppositeIccCode: "17",
    oppositeWellaCode: "19",
    oppositeLorealCode: "17",
    oppositeSchwarzkopfCode: "23",
    neutralizesWhatEn: "Blue-green (.17 / /19) neutralizes fiery red-orange warmth",
    cielabHueDeg: 30,
  },
  {
    id: "sector-red",
    tone: "RED",
    secondaryTone: null,
    angleDeg: 120, // 4 o'clock
    nameEn: "Ruby Red / Crimson",
    nameHi: "Ruby Red / Crimson",
    reflectCode: ".6 (/4)",
    iccCode: "6",
    wellaCode: "4",
    lorealCode: "6",
    schwarzkopfCode: "8",
    matrixCode: "R",
    oppositeTone: "GREEN",
    oppositeSecondaryTone: null,
    oppositeAngleDeg: 300,
    oppositeNameEn: "Matte Green / Olive",
    oppositeReflectCode: ".7 (/2)",
    oppositeIccCode: "7",
    oppositeWellaCode: "2",
    oppositeLorealCode: "7",
    oppositeSchwarzkopfCode: "3",
    neutralizesWhatEn: "Matte Green (.7 / /2) neutralizes deep red warmth",
    cielabHueDeg: 15,
  },
  {
    id: "sector-mahogany",
    tone: "MAHOGANY",
    secondaryTone: "VIOLET",
    angleDeg: 150, // 5 o'clock
    nameEn: "Mahogany / Red-Violet",
    nameHi: "Mahogany / Red-Violet",
    reflectCode: ".5 (/65)",
    iccCode: "5",
    wellaCode: "65",
    lorealCode: "5",
    schwarzkopfCode: "89",
    matrixCode: "M",
    oppositeTone: "BEIGE",
    oppositeSecondaryTone: "GOLD",
    oppositeAngleDeg: 330,
    oppositeNameEn: "Natural Sand / Beige",
    oppositeReflectCode: ".13 (/38)",
    oppositeIccCode: "13",
    oppositeWellaCode: "38",
    oppositeLorealCode: "13",
    oppositeSchwarzkopfCode: "4",
    neutralizesWhatEn: "Sand-olive (.13 / /38) neutralizes red-violet mahogany reflect",
    cielabHueDeg: 345,
  },
  {
    id: "sector-violet",
    tone: "VIOLET",
    secondaryTone: null,
    angleDeg: 180, // 6 o'clock
    nameEn: "Plum Violet / Purple",
    nameHi: "Plum Violet / Purple",
    reflectCode: ".2 (/6)",
    iccCode: "2",
    wellaCode: "6",
    lorealCode: "2",
    schwarzkopfCode: "9",
    matrixCode: "V",
    oppositeTone: "GOLD",
    oppositeSecondaryTone: null,
    oppositeAngleDeg: 0,
    oppositeNameEn: "Warm Gold / Yellow",
    oppositeReflectCode: ".3 (/3)",
    oppositeIccCode: "3",
    oppositeWellaCode: "3",
    oppositeLorealCode: "3",
    oppositeSchwarzkopfCode: "5",
    neutralizesWhatEn: "Gold / Yellow (.3 / /3) neutralizes unwanted violet dullness",
    cielabHueDeg: 300,
  },
  {
    id: "sector-pearl",
    tone: "PEARL",
    secondaryTone: "ASH",
    angleDeg: 210, // 7 o'clock
    nameEn: "Pearl Cendré / Blue-Violet",
    nameHi: "Pearl Cendré / Blue-Violet",
    reflectCode: ".21 (/86)",
    iccCode: "21",
    wellaCode: "8",
    lorealCode: "21",
    schwarzkopfCode: "1",
    matrixCode: "P",
    oppositeTone: "GOLD",
    oppositeSecondaryTone: "COPPER",
    oppositeAngleDeg: 30,
    oppositeNameEn: "Amber / Gold-Copper",
    oppositeReflectCode: ".34 (/34)",
    oppositeIccCode: "34",
    oppositeWellaCode: "34",
    oppositeLorealCode: "34",
    oppositeSchwarzkopfCode: "57",
    neutralizesWhatEn: "Amber (.34 / /34) neutralizes overly icy blue-violet cast",
    cielabHueDeg: 270,
  },
  {
    id: "sector-ash",
    tone: "ASH",
    secondaryTone: null,
    angleDeg: 240, // 8 o'clock
    nameEn: "Cool Blue / Ash",
    nameHi: "Cool Blue / Ash",
    reflectCode: ".1 (/1)",
    iccCode: "1",
    wellaCode: "1",
    lorealCode: "1",
    schwarzkopfCode: "2",
    matrixCode: "A",
    oppositeTone: "COPPER",
    oppositeSecondaryTone: null,
    oppositeAngleDeg: 60,
    oppositeNameEn: "Vibrant Copper / Orange",
    oppositeReflectCode: ".4 (/4)",
    oppositeIccCode: "4",
    oppositeWellaCode: "4",
    oppositeLorealCode: "4",
    oppositeSchwarzkopfCode: "7",
    neutralizesWhatEn: "Copper (.4 / /4) neutralizes overly flat blue-ash reflect",
    cielabHueDeg: 240,
  },
  {
    id: "sector-matte-ash",
    tone: "ASH",
    secondaryTone: "GREEN",
    angleDeg: 270, // 9 o'clock
    nameEn: "Matte Ash / Blue-Green",
    nameHi: "Matte Ash / Blue-Green",
    reflectCode: ".17 (/19)",
    iccCode: "17",
    wellaCode: "19",
    lorealCode: "17",
    schwarzkopfCode: "23",
    matrixCode: "AG",
    oppositeTone: "COPPER",
    oppositeSecondaryTone: "RED",
    oppositeAngleDeg: 90,
    oppositeNameEn: "Red-Copper / Auburn",
    oppositeReflectCode: ".46 (/43)",
    oppositeIccCode: "46",
    oppositeWellaCode: "43",
    oppositeLorealCode: "46",
    oppositeSchwarzkopfCode: "78",
    neutralizesWhatEn: "Red-copper (.46 / /43) neutralizes muddy teal-green tone",
    cielabHueDeg: 195,
  },
  {
    id: "sector-matte",
    tone: "GREEN",
    secondaryTone: null,
    angleDeg: 300, // 10 o'clock
    nameEn: "Matte Green / Olive",
    nameHi: "Matte Green / Olive",
    reflectCode: ".7 (/2)",
    iccCode: "7",
    wellaCode: "2",
    lorealCode: "7",
    schwarzkopfCode: "3",
    matrixCode: "G",
    oppositeTone: "RED",
    oppositeSecondaryTone: null,
    oppositeAngleDeg: 120,
    oppositeNameEn: "Ruby Red / Crimson",
    oppositeReflectCode: ".6 (/4)",
    oppositeIccCode: "6",
    oppositeWellaCode: "4",
    oppositeLorealCode: "6",
    oppositeSchwarzkopfCode: "8",
    neutralizesWhatEn: "Ruby red (.6 / /4) neutralizes unwanted khaki-green cast",
    cielabHueDeg: 150,
  },
  {
    id: "sector-beige",
    tone: "BEIGE",
    secondaryTone: "GOLD",
    angleDeg: 330, // 11 o'clock
    nameEn: "Natural Sand / Beige",
    nameHi: "Natural Sand / Beige",
    reflectCode: ".13 (/38)",
    iccCode: "13",
    wellaCode: "38",
    lorealCode: "13",
    schwarzkopfCode: "4",
    matrixCode: "B",
    oppositeTone: "MAHOGANY",
    oppositeSecondaryTone: "VIOLET",
    oppositeAngleDeg: 150,
    oppositeNameEn: "Mahogany / Red-Violet",
    oppositeReflectCode: ".5 (/65)",
    oppositeIccCode: "5",
    oppositeWellaCode: "65",
    oppositeLorealCode: "5",
    oppositeSchwarzkopfCode: "89",
    neutralizesWhatEn: "Mahogany (.5 / /65) neutralizes overly drab beige cast",
    cielabHueDeg: 110,
  },
];

// Universal Underlying Exposed Pigments (EUP) by Depth Level (1 to 10)
export const LEVEL_METRICS: Record<
  UniversalLevel,
  {
    name: string;
    lStar: number;
    eupName: string;
    eupMelaninDistribution: string;
    eupCancelReflect: string;
    eupCancelToneName: string;
  }
> = {
  1: {
    name: "Black",
    lStar: 16.0,
    eupName: "Dense Black Eumelanin",
    eupMelaninDistribution: "100% Eumelanin (No Exposed Warmth)",
    eupCancelReflect: ".0 (/0)",
    eupCancelToneName: "Natural Base",
  },
  2: {
    name: "Darkest Brown",
    lStar: 20.0,
    eupName: "Dark Brown Eumelanin",
    eupMelaninDistribution: "95% Eumelanin / 5% Dark Red",
    eupCancelReflect: ".0 (/0)",
    eupCancelToneName: "Natural Base",
  },
  3: {
    name: "Dark Brown",
    lStar: 25.0,
    eupName: "Deep Red-Brown",
    eupMelaninDistribution: "90% Eumelanin / 10% Deep Red",
    eupCancelReflect: ".7 (/2)",
    eupCancelToneName: "Matte Green Anti-Red",
  },
  4: {
    name: "Medium Brown",
    lStar: 30.5,
    eupName: "Red Eumelanin",
    eupMelaninDistribution: "80% Eumelanin / 20% Red",
    eupCancelReflect: ".7 (/2)",
    eupCancelToneName: "Matte Green Anti-Red",
  },
  5: {
    name: "Light Brown",
    lStar: 37.0,
    eupName: "Red-Orange (Auburn)",
    eupMelaninDistribution: "65% Eumelanin / 35% Red-Orange",
    eupCancelReflect: ".17 (/19)",
    eupCancelToneName: "Matte Blue-Green",
  },
  6: {
    name: "Dark Blonde",
    lStar: 45.0,
    eupName: "Orange (Copper)",
    eupMelaninDistribution: "45% Eumelanin / 55% Orange",
    eupCancelReflect: ".1 (/1)",
    eupCancelToneName: "Blue-Ash Anti-Orange",
  },
  7: {
    name: "Medium Blonde",
    lStar: 54.0,
    eupName: "Yellow-Orange (Gold-Copper)",
    eupMelaninDistribution: "25% Eumelanin / 75% Yellow-Orange",
    eupCancelReflect: ".21 (/86)",
    eupCancelToneName: "Pearl Cendré (Blue-Violet)",
  },
  8: {
    name: "Light Blonde",
    lStar: 64.0,
    eupName: "Yellow (Gold)",
    eupMelaninDistribution: "10% Eumelanin / 90% Yellow",
    eupCancelReflect: ".2 (/6)",
    eupCancelToneName: "Violet Anti-Yellow",
  },
  9: {
    name: "Very Light Blonde",
    lStar: 74.0,
    eupName: "Pale Yellow",
    eupMelaninDistribution: "2% Eumelanin / 98% Pale Yellow",
    eupCancelReflect: ".2 (/96)",
    eupCancelToneName: "Pale Violet-Pearl",
  },
  10: {
    name: "Platinum Blonde",
    lStar: 84.0,
    eupName: "Extra Pale Platinum Yellow",
    eupMelaninDistribution: "0% Eumelanin / 100% Platinum",
    eupCancelReflect: ".22 (/81)",
    eupCancelToneName: "Ultra-Violet / Silver",
  },
};

interface HairColourWheelProps {
  selectedLevel: UniversalLevel;
  selectedPrimaryTone: ToneFamily;
  selectedSecondaryTone?: ToneFamily | null;
  intensity?: ToneIntensity;
  onSelect: (
    level: UniversalLevel,
    primaryTone: ToneFamily,
    secondaryTone: ToneFamily | null,
    intensity: ToneIntensity
  ) => void;
  blendSelections?: WheelBlendSelection[];
  onBlendChange?: (
    selections: WheelBlendSelection[],
    summary: WheelBlendSummary
  ) => void;
  className?: string;
}

function findSectorForSelection(
  tone: ToneFamily,
  secondaryTone?: ToneFamily | null
): ColourWheelSector | null {
  if (tone === "NATURAL" && !secondaryTone) return null;
  return (
    WHEEL_SECTORS.find(
      (s) =>
        s.tone === tone &&
        (secondaryTone ? s.secondaryTone === secondaryTone : true)
    ) ||
    WHEEL_SECTORS.find((s) => s.tone === tone) ||
    WHEEL_SECTORS[0]
  );
}

function getSlotBrandCodes(slot: WheelBlendSelection) {
  const sec = findSectorForSelection(slot.tone, slot.secondaryTone);
  if (!sec) {
    return {
      name: "Natural Base",
      icc: `${slot.level}.0`,
      wella: `${slot.level}/0`,
      loreal: `${slot.level}.0`,
      schwarzkopf: `${slot.level}-0`,
      matrix: `${slot.level}N`,
    };
  }
  return {
    name: sec.nameEn.split(" / ")[0],
    icc: `${slot.level}.${sec.iccCode}`,
    wella: `${slot.level}/${sec.wellaCode}`,
    loreal: `${slot.level}.${sec.lorealCode}`,
    schwarzkopf: `${slot.level}-${sec.schwarzkopfCode}`,
    matrix: `${slot.level}${sec.matrixCode}`,
  };
}

const SECTOR_ANGLE_LOOKUP: Record<string, number> = Object.fromEntries(
  WHEEL_SECTORS.map((s) => [s.id, s.angleDeg])
);

export function HairColourWheel({
  selectedLevel,
  selectedPrimaryTone,
  selectedSecondaryTone,
  intensity = "STANDARD",
  onSelect,
  blendSelections,
  onBlendChange,
  className = "",
}: HairColourWheelProps) {
  const { lightingMode } = useApp();
  const [mixModeEnabled, setMixModeEnabled] = useState(false);
  const [focusedSlotIdx, setFocusedSlotIdx] = useState(0);
  const [wheelLevel, setWheelLevel] = useState<UniversalLevel>(selectedLevel);

  const singleFallbackSelection = useMemo<WheelBlendSelection>(() => {
    const matchedSector = findSectorForSelection(
      selectedPrimaryTone,
      selectedSecondaryTone
    );
    const secId = matchedSector ? matchedSector.id : "sector-natural";
    return {
      id: makeBlendSelectionId(secId, selectedLevel),
      sectorId: secId,
      level: selectedLevel,
      tone: matchedSector ? matchedSector.tone : "NATURAL",
      secondaryTone: matchedSector ? matchedSector.secondaryTone : null,
      percentage: 100,
    };
  }, [selectedLevel, selectedPrimaryTone, selectedSecondaryTone]);

  const [internalBlend, setInternalBlend] = useState<WheelBlendSelection[]>([
    singleFallbackSelection,
  ]);

  const activeBlend = useMemo(() => {
    if (blendSelections && blendSelections.length > 0) return blendSelections;
    if (mixModeEnabled || internalBlend.length >= 2) return internalBlend;
    return [singleFallbackSelection];
  }, [blendSelections, mixModeEnabled, internalBlend, singleFallbackSelection]);

  const isMultiBlend = activeBlend.length >= 2;
  const isMixMode = mixModeEnabled || isMultiBlend;
  const safeFocusedIdx = Math.min(focusedSlotIdx, activeBlend.length - 1);
  const level = isMixMode ? wheelLevel : selectedLevel;

  // Active sector match based on primary and secondary tone (or dominant/resultant in mix)
  const activeSector =
    WHEEL_SECTORS.find(
      (s) =>
        s.tone === selectedPrimaryTone &&
        (selectedSecondaryTone ? s.secondaryTone === selectedSecondaryTone : true)
    ) ||
    WHEEL_SECTORS.find((s) => s.tone === selectedPrimaryTone) ||
    WHEEL_SECTORS[0];

  const isNaturalBase =
    !isMultiBlend &&
    getSelectionSectorId(activeBlend[0] ?? singleFallbackSelection) === "sector-natural";

  const blendSummary = useMemo(
    () => summarizeWheelBlend(activeBlend, intensity, 60),
    [activeBlend, intensity]
  );

  const shade = lightPhotoShade(
    getHairPreviewShade({
      level: isMultiBlend ? blendSummary.level : level,
      primaryTone: isMultiBlend ? blendSummary.primaryTone : selectedPrimaryTone,
      secondaryTone: isMultiBlend
        ? blendSummary.secondaryTone
        : selectedSecondaryTone,
      intensity,
      blendShades: isMultiBlend
        ? toBlendShadeSpecs(activeBlend, intensity)
        : undefined,
    }),
    lightingMode
  );

  const paletteColor = (primaryTone: ToneFamily, secondaryTone?: ToneFamily | null) =>
    lightPhotoShade(getHairPreviewShade({ level, primaryTone, secondaryTone, intensity }), lightingMode).base;

  // Wheel geometry dimensions
  const center = 160;
  const radius = 135;
  const innerRadius = 52;
  const labelRadius = 96;
  const numSectors = WHEEL_SECTORS.length;
  const sectorAngle = 360 / numSectors; // 30°

  const commitBlend = (nextList: WheelBlendSelection[], nextFocusIdx?: number) => {
    setInternalBlend(nextList);
    if (typeof nextFocusIdx === "number") {
      setFocusedSlotIdx(Math.max(0, Math.min(nextList.length - 1, nextFocusIdx)));
    } else if (safeFocusedIdx >= nextList.length) {
      setFocusedSlotIdx(Math.max(0, nextList.length - 1));
    }
    const summary = summarizeWheelBlend(nextList, intensity, 60);
    if (onBlendChange) {
      onBlendChange(nextList, summary);
    } else {
      onSelect(
        summary.level,
        summary.primaryTone,
        summary.secondaryTone,
        summary.intensity
      );
    }
  };

  const handleToggleMixMode = (enableMix: boolean) => {
    setMixModeEnabled(enableMix);
    if (enableMix) {
      setWheelLevel(selectedLevel);
      if (activeBlend.length === 1) {
        setInternalBlend([singleFallbackSelection]);
        setFocusedSlotIdx(0);
      }
      return;
    }
    // Returning to single-shade mode preserves the highest-percentage (or focused) shade
    const dominant = [...activeBlend].sort((a, b) => b.percentage - a.percentage)[0] ?? singleFallbackSelection;
    const collapsed: WheelBlendSelection[] = [{ ...dominant, percentage: 100 }];
    setInternalBlend(collapsed);
    setFocusedSlotIdx(0);
    setWheelLevel(dominant.level);
    const summary = summarizeWheelBlend(collapsed, intensity, 60);
    if (onBlendChange) {
      onBlendChange(collapsed, summary);
    } else {
      onSelect(
        dominant.level,
        dominant.tone,
        dominant.secondaryTone,
        "STANDARD"
      );
    }
  };

  const handleSelectSector = (sector: ColourWheelSector) => {
    if (!isMixMode) {
      const single: WheelBlendSelection[] = [
        {
          id: makeBlendSelectionId(sector.id, selectedLevel),
          sectorId: sector.id,
          level: selectedLevel,
          tone: sector.tone,
          secondaryTone: sector.secondaryTone,
          percentage: 100,
        },
      ];
      setInternalBlend(single);
      setFocusedSlotIdx(0);
      if (onBlendChange) {
        onBlendChange(single, summarizeWheelBlend(single, intensity, 60));
      } else {
        onSelect(selectedLevel, sector.tone, sector.secondaryTone, "STANDARD");
      }
      return;
    }

    const candidateId = makeBlendSelectionId(sector.id, wheelLevel);
    const next = toggleWheelBlendSelection(
      activeBlend,
      {
        id: candidateId,
        sectorId: sector.id,
        level: wheelLevel,
        tone: sector.tone,
        secondaryTone: sector.secondaryTone,
      },
      3
    );
    const addedIdx = next.findIndex((item) => item.id === candidateId);
    commitBlend(next, addedIdx >= 0 ? addedIdx : 0);
  };

  const handleSelectNatural = () => {
    if (!isMixMode) {
      const single: WheelBlendSelection[] = [
        {
          id: makeBlendSelectionId("sector-natural", selectedLevel),
          sectorId: "sector-natural",
          level: selectedLevel,
          tone: "NATURAL",
          secondaryTone: null,
          percentage: 100,
        },
      ];
      setInternalBlend(single);
      setFocusedSlotIdx(0);
      if (onBlendChange) {
        onBlendChange(single, summarizeWheelBlend(single, intensity, 60));
      } else {
        onSelect(selectedLevel, "NATURAL", null, "STANDARD");
      }
      return;
    }

    const candidateId = makeBlendSelectionId("sector-natural", wheelLevel);
    const next = toggleWheelBlendSelection(
      activeBlend,
      {
        id: candidateId,
        sectorId: "sector-natural",
        level: wheelLevel,
        tone: "NATURAL",
        secondaryTone: null,
      },
      3
    );
    const addedIdx = next.findIndex((item) => item.id === candidateId);
    commitBlend(next, addedIdx >= 0 ? addedIdx : 0);
  };

  const handleLevelChange = (newLvl: UniversalLevel) => {
    setWheelLevel(newLvl);
    if (isMixMode) {
      // In Mix mode, moving the master Depth bar sets the depth for picking the next slice,
      // while leaving existing slots at their own independent levels.
      if (activeBlend.length === 1) {
        const next = setWheelBlendSlotLevel(activeBlend, 0, newLvl);
        commitBlend(next, 0);
      }
      return;
    }

    const single: WheelBlendSelection[] = [
      {
        ...singleFallbackSelection,
        id: makeBlendSelectionId(getSelectionSectorId(singleFallbackSelection), newLvl),
        level: newLvl,
        percentage: 100,
      },
    ];
    setInternalBlend(single);
    if (onBlendChange) {
      onBlendChange(single, summarizeWheelBlend(single, intensity, 60));
    } else {
      onSelect(
        newLvl,
        isNaturalBase ? "NATURAL" : activeSector.tone,
        isNaturalBase ? null : activeSector.secondaryTone,
        "STANDARD"
      );
    }
  };

  const handleSlotLevelChange = (idx: number, newLvl: UniversalLevel) => {
    const next = setWheelBlendSlotLevel(activeBlend, idx, newLvl);
    commitBlend(next, idx);
  };

  const handleApplyLevelToAll = () => {
    const next = activeBlend.map((item) => {
      const secId = getSelectionSectorId(item);
      return {
        ...item,
        id: makeBlendSelectionId(secId, level),
        sectorId: secId,
        level,
      };
    });
    commitBlend(next, safeFocusedIdx);
  };

  const handleSlotPercentageChange = (idx: number, pct: number) => {
    const next = setWheelBlendSlotPercentage(activeBlend, idx, pct);
    commitBlend(next, idx);
  };

  const handleApplyPreset = (preset: number[]) => {
    const next = applyBlendRatioPreset(activeBlend, preset);
    commitBlend(next, safeFocusedIdx);
  };

  const handleRemoveSlot = (id: string) => {
    if (activeBlend.length <= 1) return;
    const next = toggleWheelBlendSelection(
      activeBlend,
      { id, level, tone: "NATURAL", secondaryTone: null },
      3
    );
    commitBlend(next, 0);
  };

  const round2 = (n: number) => Math.round(n * 100) / 100;

  // Helper to generate SVG pie slice path
  const describeArc = (
    cx: number,
    cy: number,
    rIn: number,
    rOut: number,
    startAngle: number,
    endAngle: number
  ) => {
    // 0° is 12 o'clock (deg - 90 converts math standard to clock face)
    const toRad = (deg: number) => ((deg - 90) * Math.PI) / 180;
    const x1 = round2(cx + rOut * Math.cos(toRad(startAngle)));
    const y1 = round2(cy + rOut * Math.sin(toRad(startAngle)));
    const x2 = round2(cx + rOut * Math.cos(toRad(endAngle)));
    const y2 = round2(cy + rOut * Math.sin(toRad(endAngle)));
    const x3 = round2(cx + rIn * Math.cos(toRad(endAngle)));
    const y3 = round2(cy + rIn * Math.sin(toRad(endAngle)));
    const x4 = round2(cx + rIn * Math.cos(toRad(startAngle)));
    const y4 = round2(cy + rIn * Math.sin(toRad(startAngle)));

    const largeArc = endAngle - startAngle > 180 ? 1 : 0;

    return `M ${x1} ${y1} A ${rOut} ${rOut} 0 ${largeArc} 1 ${x2} ${y2} L ${x3} ${y3} A ${rIn} ${rIn} 0 ${largeArc} 0 ${x4} ${y4} Z`;
  };

  // Compute exact collinear opposite angle for the neutralization ray
  const toRad = (deg: number) => ((deg - 90) * Math.PI) / 180;
  const blendVector = useMemo(
    () => computeWheelBlendVector(activeBlend, SECTOR_ANGLE_LOOKUP),
    [activeBlend]
  );

  const resultantSector = useMemo(() => {
    if (blendVector.isNeutralized) return null;
    let best = WHEEL_SECTORS[0];
    let bestDiff = 360;
    for (const sec of WHEEL_SECTORS) {
      const rawDiff = Math.abs(sec.angleDeg - blendVector.resultantAngleDeg);
      const diff = Math.min(rawDiff, 360 - rawDiff);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = sec;
      }
    }
    return best;
  }, [blendVector]);

  const activeAngle = isMultiBlend
    ? blendVector.resultantAngleDeg
    : isNaturalBase
      ? 0
      : activeSector.angleDeg;
  const oppositeAngle = (activeAngle + 180) % 360;

  // Active and opposite positions sit exactly at radial center of their respective slices
  const actX = isMultiBlend
    ? round2(center + (radius - 14) * blendVector.ux)
    : round2(center + (radius - 12) * Math.cos(toRad(activeAngle)));
  const actY = isMultiBlend
    ? round2(center + (radius - 14) * blendVector.uy)
    : round2(center + (radius - 12) * Math.sin(toRad(activeAngle)));
  const oppX = round2(center + (radius - 12) * Math.cos(toRad(oppositeAngle)));
  const oppY = round2(center + (radius - 12) * Math.sin(toRad(oppositeAngle)));

  const blendPinCoords = activeBlend.map((slot, idx) => {
    const secId = getSelectionSectorId(slot);
    const sameSectorBefore = activeBlend
      .slice(0, idx)
      .filter((prev) => getSelectionSectorId(prev) === secId).length;

    if (secId === "sector-natural") {
      return {
        x: center + sameSectorBefore * 18 - (sameSectorBefore > 0 ? 9 : 0),
        y: center - 30,
        lineX: center,
        lineY: center,
      };
    }
    const ang = SECTOR_ANGLE_LOOKUP[secId] ?? 0;
    const pinRadius = Math.max(innerRadius + 14, radius - 15 - sameSectorBefore * 20);
    const px = round2(center + pinRadius * Math.cos(toRad(ang)));
    const py = round2(center + pinRadius * Math.sin(toRad(ang)));
    return { x: px, y: py, lineX: px, lineY: py };
  });

  // Current level details
  const displayLevel = isMultiBlend ? blendSummary.level : level;
  const levelMetric = LEVEL_METRICS[displayLevel] || LEVEL_METRICS[7];

  // Cross-brand numbers calculation
  const iccNumber = isMultiBlend
    ? activeBlend.map((s) => getSlotBrandCodes(s).icc).join(" + ")
    : isNaturalBase
      ? `${level}.0`
      : `${level}.${activeSector.iccCode}`;
  const wellaNumber = isMultiBlend
    ? activeBlend
        .map((s, idx) => `${blendSummary.grams[idx]}g ${getSlotBrandCodes(s).wella}`)
        .join(" + ")
    : isNaturalBase
      ? `${level}/0`
      : `${level}/${activeSector.wellaCode}`;
  const lorealNumber = isMultiBlend
    ? activeBlend
        .map((s, idx) => `${blendSummary.grams[idx]}g ${getSlotBrandCodes(s).loreal}`)
        .join(" + ")
    : isNaturalBase
      ? `${level}.0`
      : `${level}.${activeSector.lorealCode}`;
  const schwarzkopfNumber = isMultiBlend
    ? activeBlend
        .map((s, idx) => `${blendSummary.grams[idx]}g ${getSlotBrandCodes(s).schwarzkopf}`)
        .join(" + ")
    : isNaturalBase
      ? `${level}-0`
      : `${level}-${activeSector.schwarzkopfCode}`;
  const matrixNumber = isMultiBlend
    ? activeBlend
        .map((s, idx) => `${blendSummary.grams[idx]}g ${getSlotBrandCodes(s).matrix}`)
        .join(" + ")
    : isNaturalBase
      ? `${level}N`
      : `${level}${activeSector.matrixCode}`;

  const effectiveSector = isMultiBlend
    ? (resultantSector ?? activeSector)
    : activeSector;
  const oppIccNumber = `${displayLevel}.${effectiveSector.oppositeIccCode}`;
  const oppWellaNumber = `${displayLevel}/${effectiveSector.oppositeWellaCode}`;
  const hasMixedLevels =
    isMultiBlend && activeBlend.some((slot) => slot.level !== level);

  return (
    <div
      className={`rounded-3xl border border-neutral-800 bg-neutral-900/90 p-4 sm:p-6 shadow-2xl space-y-4 ${className}`}
      suppressHydrationWarning
    >
      {/* 1. Clean Header + 1 Colour / Mix 2-3 Mode Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-800 pb-3.5">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-white tracking-tight flex items-center gap-2">
            <span>🎡</span> Colour Wheel
          </h2>
          <p className="text-xs text-neutral-400 mt-0.5">
            {isMixMode
              ? "Pick 2–3 slices across any depth level, then tune their % mix ratios."
              : "Tap any slice to pick a tone, or switch to Mix 2–3 to blend multiple colours."}
          </p>
        </div>

        <div
          role="group"
          aria-label="Colour Wheel Selection Mode"
          className="flex items-center gap-1 rounded-xl border border-neutral-800 bg-neutral-950 p-1 self-start sm:self-auto"
        >
          <button
            type="button"
            aria-pressed={!isMixMode}
            onClick={() => handleToggleMixMode(false)}
            className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
              !isMixMode
                ? "bg-amber-400 text-neutral-950 shadow-xs"
                : "text-neutral-300 hover:text-white hover:bg-neutral-800"
            }`}
          >
            🎯 1 Colour
          </button>
          <button
            type="button"
            aria-pressed={isMixMode}
            onClick={() => handleToggleMixMode(true)}
            className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
              isMixMode
                ? "bg-amber-400 text-neutral-950 shadow-xs"
                : "text-neutral-300 hover:text-white hover:bg-neutral-800"
            }`}
          >
            🧪 Mix 2–3 {isMultiBlend ? `(${activeBlend.length}/3)` : ""}
          </button>
        </div>
      </div>

      {/* 2. Clean Depth Level Bar (1 to 10) */}
      <div className="rounded-2xl border border-neutral-800 bg-neutral-950/70 p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-neutral-300 uppercase tracking-wider">
              {isMixMode ? `Next Tap Depth: L${level}` : "Depth Level:"}
            </span>
            <span className="text-xs font-mono font-black text-amber-400">
              {(LEVEL_METRICS[level] || LEVEL_METRICS[7]).name}
            </span>
          </div>
          {hasMixedLevels && (
            <button
              type="button"
              onClick={handleApplyLevelToAll}
              className="text-[11px] font-bold bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border border-neutral-700 px-2.5 py-0.5 rounded-lg cursor-pointer transition-colors"
            >
              Sync all to L{level}
            </button>
          )}
        </div>

        <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
          {([1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as UniversalLevel[]).map((lvl) => {
            const metric = LEVEL_METRICS[lvl];
            const isLvlSelected = level === lvl;
            return (
              <button
                key={lvl}
                type="button"
                onClick={() => handleLevelChange(lvl)}
                className={`py-1.5 px-1 text-center rounded-xl text-xs font-black transition-all cursor-pointer ${
                  isLvlSelected
                    ? "bg-amber-400 text-neutral-950 shadow-sm ring-1 ring-amber-300"
                    : "bg-neutral-900 text-neutral-300 border border-neutral-800 hover:bg-neutral-800 hover:text-white"
                }`}
                title={`Level ${lvl} ${metric.name}`}
              >
                L{lvl}
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Main Wheel & Salon Formulation Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* Left Column: Interactive Wheel + Legend + Chips */}
        <div className="flex flex-col items-center space-y-3">
          <div className="relative w-[300px] h-[300px] sm:w-[320px] sm:h-[320px] select-none">
            <svg
              viewBox="0 0 320 320"
              className="w-full h-full drop-shadow-[0_15px_30px_rgba(0,0,0,0.85)]"
            >
              <defs>
                {/* Glow Filter */}
                <filter id="wheel-glow" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="3" result="blur" />
                  <feComposite in="SourceGraphic" in2="blur" operator="over" />
                </filter>
              </defs>

              {/* Outer boundary ring with angle tick marks */}
              <circle
                cx={center}
                cy={center}
                r={radius + 4}
                fill="none"
                stroke="#333333"
                strokeWidth="2"
              />

              {/* 12 Chromatic Sectors with exact 30° spacing */}
              {WHEEL_SECTORS.map((sector) => {
                const startAngle = sector.angleDeg - sectorAngle / 2;
                const endAngle = sector.angleDeg + sectorAngle / 2;
                const blendIdx = activeBlend.findIndex(
                  (item) => getSelectionSectorId(item) === sector.id
                );
                const isSelected = blendIdx !== -1;

                const pathData = describeArc(
                  center,
                  center,
                  innerRadius,
                  isSelected ? radius + 7 : radius,
                  startAngle,
                  endAngle
                );

                // Calibrate sector fill based on current depth level (melanin density)
                const sectorColor = paletteColor(sector.tone, sector.secondaryTone);

                // Sector label coordinates
                const rad = toRad(sector.angleDeg);
                const lx = round2(center + labelRadius * Math.cos(rad));
                const ly = round2(center + labelRadius * Math.sin(rad));

                // Outer degree label coordinates
                const degRadius = radius - 8;
                const dx = round2(center + degRadius * Math.cos(rad));
                const dy = round2(center + degRadius * Math.sin(rad));

                return (
                  <g
                    key={sector.id}
                    onClick={() => handleSelectSector(sector)}
                    role="button"
                    tabIndex={0}
                    aria-label={`${sector.nameEn} (${sector.iccCode})${isSelected && isMultiBlend ? `, selected #${blendIdx + 1}` : ""}`}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleSelectSector(sector);
                      }
                    }}
                    className="cursor-pointer transition-transform duration-200 focus:outline-none"
                  >
                    {/* Pie Slice */}
                    <path
                      d={pathData}
                      fill={sectorColor}
                      stroke={isSelected ? "#ffffff" : "#171717"}
                      strokeWidth={isSelected ? "3" : "1.5"}
                      opacity={isSelected ? 1 : 0.9}
                      className="hover:opacity-100 hover:brightness-125 transition-all duration-300 ease-out"
                    />

                    {/* Numeric Reflect Badge on Slice (.3, .4, .6, etc.) */}
                    <circle
                      cx={lx}
                      cy={ly}
                      r="10.5"
                      fill="#000000"
                      fillOpacity={isSelected ? "0.85" : "0.55"}
                      stroke={isSelected ? "#ffffff" : "#404040"}
                      strokeWidth="1"
                    />
                    <text
                      x={lx}
                      y={ly + 3.5}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize="9.5"
                      fontWeight="900"
                      fontFamily="monospace"
                      className="pointer-events-none select-none"
                    >
                      .{sector.iccCode}
                    </text>

                    {/* Degree indicator near rim */}
                    <text
                      x={dx}
                      y={dy + 2.5}
                      textAnchor="middle"
                      fill={isSelected ? "#ffffff" : "#a3a3a3"}
                      fontSize="7"
                      fontWeight="bold"
                      fontFamily="monospace"
                      className="pointer-events-none select-none opacity-80"
                    >
                      {sector.angleDeg}°
                    </text>
                  </g>
                );
              })}

              {/* Blend Polygon & Neutralization Ray */}
              {isMultiBlend ? (
                <g className="pointer-events-none">
                  {blendPinCoords.length === 2 && (
                    <line
                      x1={blendPinCoords[0].lineX}
                      y1={blendPinCoords[0].lineY}
                      x2={blendPinCoords[1].lineX}
                      y2={blendPinCoords[1].lineY}
                      stroke="#fbbf24"
                      strokeWidth="2"
                      strokeDasharray="4,3"
                      opacity="0.85"
                    />
                  )}
                  {blendPinCoords.length === 3 && (
                    <polygon
                      points={blendPinCoords.map((p) => `${p.lineX},${p.lineY}`).join(" ")}
                      fill="rgba(251, 191, 36, 0.14)"
                      stroke="#fbbf24"
                      strokeWidth="2"
                      strokeDasharray="4,3"
                    />
                  )}

                  {/* Neutralization ray from blended vector centroid */}
                  {!blendVector.isNeutralized && (
                    <>
                      <line
                        x1={actX}
                        y1={actY}
                        x2={oppX}
                        y2={oppY}
                        stroke="#ffffff"
                        strokeWidth="2"
                        strokeDasharray="4,4"
                        opacity="0.85"
                      />
                      <circle
                        cx={oppX}
                        cy={oppY}
                        r="8"
                        fill="none"
                        stroke="#f59e0b"
                        strokeWidth="2.5"
                        strokeDasharray="3,3"
                        className="animate-pulse"
                      />
                    </>
                  )}

                  {/* Resultant Blended Colour Centroid Pin */}
                  <circle
                    cx={actX}
                    cy={actY}
                    r="8"
                    fill={shade.base}
                    stroke="#fbbf24"
                    strokeWidth="2.5"
                    filter="url(#wheel-glow)"
                  />
                </g>
              ) : (
                !isNaturalBase && (
                  <g className="pointer-events-none">
                    {/* Dashed line to exact opposite neutralizing tone passing straight through center */}
                    <line
                      x1={actX}
                      y1={actY}
                      x2={oppX}
                      y2={oppY}
                      stroke="#ffffff"
                      strokeWidth="2.5"
                      strokeDasharray="4,4"
                      opacity="0.9"
                    />
                    {/* Center Pivot Marker */}
                    <circle
                      cx={center}
                      cy={center}
                      r="4"
                      fill="#ffffff"
                      stroke="#f59e0b"
                      strokeWidth="2"
                    />
                    {/* Selector Ring on Active Sector */}
                    <circle
                      cx={actX}
                      cy={actY}
                      r="9"
                      fill="#ffffff"
                      stroke="#000000"
                      strokeWidth="2.5"
                      filter="url(#wheel-glow)"
                    />
                    {/* Opposite Target Marker with 180° Indicator */}
                    <circle
                      cx={oppX}
                      cy={oppY}
                      r="8"
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth="3"
                      strokeDasharray="3,3"
                      className="animate-pulse"
                    />
                  </g>
                )
              )}

              {/* Center Circle: Natural Base (.0 / /0) Equilibrium Point (a*=0, b*=0) */}
              <g
                onClick={handleSelectNatural}
                role="button"
                tabIndex={0}
                aria-label="Natural Base .0"
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleSelectNatural();
                  }
                }}
                className="cursor-pointer transition-transform duration-200 focus:outline-none"
              >
                <circle
                  cx={center}
                  cy={center}
                  r={innerRadius - 2}
                  fill={paletteColor("NATURAL")}
                  stroke={
                    activeBlend.some(
                      (item) => getSelectionSectorId(item) === "sector-natural"
                    )
                      ? "#f59e0b"
                      : "#525252"
                  }
                  strokeWidth={
                    activeBlend.some(
                      (item) => getSelectionSectorId(item) === "sector-natural"
                    )
                      ? "3.5"
                      : "2"
                  }
                  className="hover:brightness-110 transition-all duration-300 ease-out"
                />
                <text
                  x={center}
                  y={center - 10}
                  textAnchor="middle"
                  fill={level >= 8 ? "#171717" : "#ffffff"}
                  fontSize="10"
                  fontWeight="900"
                  fontFamily="sans-serif"
                >
                  NATURAL
                </text>
                <text
                  x={center}
                  y={center + 4}
                  textAnchor="middle"
                  fill={level >= 8 ? "#78350f" : "#fbbf24"}
                  fontSize="12"
                  fontWeight="900"
                  fontFamily="monospace"
                >
                  .{level}.0 / {level}/0
                </text>
                <text
                  x={center}
                  y={center + 17}
                  textAnchor="middle"
                  fill={level >= 8 ? "#404040" : "#d4d4d4"}
                  fontSize="8"
                  fontWeight="bold"
                >
                  100% Grey Base
                </text>
              </g>

              {/* Numbered Slot Pins (1, 2, 3) rendered on top when mixing 2-3 colours */}
              {isMultiBlend &&
                blendPinCoords.map((coord, idx) => (
                  <g key={`pin-${activeBlend[idx].id}`} className="pointer-events-none">
                    <circle
                      cx={coord.x}
                      cy={coord.y}
                      r="9.5"
                      fill="#171717"
                      stroke="#fbbf24"
                      strokeWidth="2"
                    />
                    <text
                      x={coord.x}
                      y={coord.y + 3.5}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize="10"
                      fontWeight="900"
                      fontFamily="monospace"
                    >
                      {idx + 1}
                    </text>
                  </g>
                ))}
            </svg>
          </div>

          {/* Wheel Quick Legend */}
          <div className="flex flex-wrap items-center justify-center gap-3 text-[10px] text-neutral-400 font-medium">
            {isMultiBlend ? (
              <>
                <span className="flex items-center gap-1">
                  <span className="h-3.5 w-3.5 rounded-full bg-neutral-900 border border-amber-400 text-[8px] font-black text-white inline-flex items-center justify-center">
                    1–3
                  </span>{" "}
                  Selected Colours
                </span>
                <span className="flex items-center gap-1">
                  <span
                    className="h-2.5 w-2.5 rounded-full border-2 border-amber-400 inline-block"
                    style={{ backgroundColor: shade.base }}
                  />{" "}
                  Blended Result ({blendVector.isNeutralized ? "Neutralized" : `${activeAngle}°`})
                </span>
                {!blendVector.isNeutralized && (
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full border-2 border-amber-400 inline-block" /> Neutralizer ({oppositeAngle}°)
                  </span>
                )}
              </>
            ) : (
              <>
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-white inline-block shadow-xs" /> Selected ({activeAngle}°)
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full border-2 border-amber-400 inline-block" /> Neutralizer ({oppositeAngle}°)
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-neutral-600 inline-block" /> Center (.0 Base)
                </span>
              </>
            )}
          </div>

          {/* Quick Tone List (collapsed by default so wheel stays clean) */}
          <details className="w-full rounded-2xl border border-neutral-800/80 bg-neutral-950/60 px-3 py-2">
            <summary className="text-[11px] font-bold text-neutral-300 cursor-pointer select-none flex items-center justify-between">
              <span>Browse by tone name ({isMixMode ? `${activeBlend.length}/3 selected` : "13 options"})</span>
              <span className="text-[10px] text-neutral-500 font-normal">Tap to expand</span>
            </summary>
            <div className="flex flex-wrap justify-center gap-1.5 pt-2.5">
              {(() => {
                const natEntries = activeBlend
                  .map((item, idx) => ({ item, idx }))
                  .filter(({ item }) => getSelectionSectorId(item) === "sector-natural");
                const isNatSelected = natEntries.length > 0;
                return (
                  <button
                    type="button"
                    aria-pressed={isNatSelected}
                    onClick={handleSelectNatural}
                    className={`px-2 py-1 rounded-xl text-[10px] font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                      isNatSelected
                        ? "bg-amber-500 text-neutral-950 font-black shadow-md ring-1 ring-amber-400"
                        : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                    }`}
                  >
                    {isMultiBlend && isNatSelected && (
                      <span className="px-1 rounded bg-neutral-950 text-amber-300 font-mono text-[9px]">
                        {natEntries.map((e) => `#${e.idx + 1} L${e.item.level}`).join(",")}
                      </span>
                    )}
                    <span
                      className="h-2 w-2 rounded-full ring-1 ring-white/30"
                      style={{ backgroundColor: paletteColor("NATURAL") }}
                    />
                    <span>Natural</span>
                    <span className="font-mono text-[9px] opacity-80">
                      {isMultiBlend && isNatSelected
                        ? `${natEntries.reduce((s, e) => s + e.item.percentage, 0)}%`
                        : ".0"}
                    </span>
                  </button>
                );
              })()}

              {WHEEL_SECTORS.map((s) => {
                const matchingEntries = activeBlend
                  .map((item, idx) => ({ item, idx }))
                  .filter(({ item }) => getSelectionSectorId(item) === s.id);
                const isSelected = matchingEntries.length > 0;
                const chipColor = paletteColor(s.tone, s.secondaryTone);
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => handleSelectSector(s)}
                    className={`px-2 py-1 rounded-xl text-[10px] font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                      isSelected
                        ? "bg-amber-500 text-neutral-950 font-black shadow-md ring-1 ring-amber-400"
                        : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                    }`}
                  >
                    {isMultiBlend && isSelected && (
                      <span className="px-1 rounded bg-neutral-950 text-amber-300 font-mono text-[9px]">
                        {matchingEntries.map((e) => `#${e.idx + 1} L${e.item.level}`).join(",")}
                      </span>
                    )}
                    <span
                      className="h-2 w-2 rounded-full shadow-xs ring-1 ring-white/30"
                      style={{ backgroundColor: chipColor }}
                    />
                    <span>{s.nameEn.split(" / ")[0]}</span>
                    <span className="font-mono text-[9px] opacity-80">
                      {isMultiBlend && isSelected
                        ? `${matchingEntries.reduce((sum, e) => sum + e.item.percentage, 0)}%`
                        : `.${s.iccCode}`}
                    </span>
                  </button>
                );
              })}
            </div>
          </details>
        </div>

        {/* Right Column: Result Swatch + Mix Controls + Tube Matrix */}
        <div className="space-y-3.5">
          {/* Card 1: Result Preview & Custom Mix Builder */}
          <div className="rounded-2xl border border-neutral-800 bg-neutral-950/80 p-3.5 space-y-3">
            {/* Proper Pure Colour Palette Swatch (no hair texture; hair preview sits below) */}
            <div className="rounded-xl border border-neutral-800 bg-neutral-900/90 overflow-hidden">
              {/* Single Pure Target Colour Swatch */}
              <div
                className="relative h-24 sm:h-28 w-full"
                style={{ backgroundColor: shade.base, forcedColorAdjust: "none" }}
                title={`Target Colour ${shade.base.toUpperCase()}`}
              >
                <span className="absolute bottom-2 right-2.5 rounded-md bg-black/75 px-2 py-0.5 font-mono text-[10px] font-bold text-white border border-white/15">
                  {shade.base.toUpperCase()}
                </span>
              </div>

              {/* High-Contrast Palette Metadata Row */}
              <div className="px-3 py-2 flex items-center justify-between gap-2 bg-neutral-950/90 border-t border-neutral-800/80">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono font-bold text-neutral-400">
                      {isMultiBlend ? `Blended ~L${blendSummary.level}` : `Level ${level}`}
                    </span>
                    <span className="text-neutral-600">•</span>
                    <span className="text-xs font-black text-white truncate">
                      {isMultiBlend
                        ? activeBlend.map((s) => `${s.percentage}% ${getSlotBrandCodes(s).icc}`).join(" + ")
                        : isNaturalBase
                          ? "Pure Natural Base"
                          : activeSector.nameEn}
                    </span>
                  </div>
                </div>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-400 text-neutral-950 font-black text-[10px] font-mono shrink-0">
                  {isMultiBlend
                    ? `${activeBlend.length}-COLOUR MIX`
                    : isNaturalBase
                      ? ".0 NATURAL"
                      : `.${activeSector.iccCode}`}
                </span>
              </div>
            </div>

            {/* Inline Mix Slots when in Mix Mode */}
            {isMixMode && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-black text-amber-300 uppercase tracking-wider">
                    Mix Colours ({activeBlend.length}/3)
                  </span>
                  <div className="flex items-center gap-1">
                    {activeBlend.length === 2 &&
                      [
                        { label: "50/50", preset: [50, 50] },
                        { label: "70/30", preset: [70, 30] },
                        { label: "80/20", preset: [80, 20] },
                      ].map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => handleApplyPreset(p.preset)}
                          className="px-2 py-0.5 rounded-md bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-[10px] font-mono font-bold text-neutral-200 cursor-pointer"
                        >
                          {p.label}
                        </button>
                      ))}
                    {activeBlend.length === 3 &&
                      [
                        { label: "Equal", preset: [34, 33, 33] },
                        { label: "40/30/30", preset: [40, 30, 30] },
                        { label: "50/30/20", preset: [50, 30, 20] },
                      ].map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => handleApplyPreset(p.preset)}
                          className="px-2 py-0.5 rounded-md bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-[10px] font-mono font-bold text-neutral-200 cursor-pointer"
                        >
                          {p.label}
                        </button>
                      ))}
                    {isMultiBlend && (
                      <button
                        type="button"
                        onClick={() => handleToggleMixMode(false)}
                        className="px-2 py-0.5 rounded-md bg-neutral-900 hover:bg-rose-950/60 border border-neutral-700 hover:border-rose-500/40 text-[10px] font-bold text-neutral-300 hover:text-rose-200 cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                {activeBlend.length === 1 && (
                  <p className="text-[11px] text-amber-200/90 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
                    Tap 1–2 more slices on the wheel (change depth above anytime to mix different levels).
                  </p>
                )}

                <div className="space-y-2">
                  {activeBlend.map((slot, idx) => {
                    const codes = getSlotBrandCodes(slot);
                    const slotHex = lightPhotoShade(
                      getHairPreviewShade({
                        level: slot.level,
                        primaryTone: slot.tone,
                        secondaryTone: slot.secondaryTone,
                        intensity,
                      }),
                      lightingMode
                    ).base;
                    const maxSliderPct = activeBlend.length === 2 ? 90 : 80;

                    return (
                      <div
                        key={slot.id}
                        className="rounded-xl border border-neutral-800 bg-neutral-900/80 p-2.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="h-5 w-5 rounded-full bg-neutral-950 border border-amber-400 text-[10px] font-black text-amber-300 flex items-center justify-center shrink-0">
                              {idx + 1}
                            </span>
                            <span
                              className="h-3.5 w-3.5 rounded-full ring-1 ring-white/30 shrink-0"
                              style={{ backgroundColor: slotHex }}
                            />
                            <span className="text-xs font-black text-white truncate">
                              {codes.name}
                            </span>
                            <select
                              aria-label={`Depth level for colour ${idx + 1} (${codes.name})`}
                              value={slot.level}
                              onChange={(e) =>
                                handleSlotLevelChange(
                                  idx,
                                  Number(e.target.value) as UniversalLevel
                                )
                              }
                              className="rounded-md border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-[10px] font-mono font-bold text-amber-300 focus:border-amber-400 focus:outline-none cursor-pointer"
                            >
                              {([1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as UniversalLevel[]).map(
                                (lvl) => (
                                  <option key={lvl} value={lvl}>
                                    L{lvl} · {LEVEL_METRICS[lvl].name}
                                  </option>
                                )
                              )}
                            </select>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs font-mono font-black text-white">
                              {slot.percentage}%
                            </span>
                            <span className="text-[10px] font-mono text-emerald-300">
                              {blendSummary.grams[idx]}g
                            </span>
                            {activeBlend.length > 1 && (
                              <button
                                type="button"
                                aria-label={`Remove ${codes.name} from mix`}
                                onClick={() => handleRemoveSlot(slot.id)}
                                className="h-6 w-6 rounded-lg border border-neutral-700 bg-neutral-950 hover:bg-rose-950 hover:border-rose-500/50 text-xs font-bold text-neutral-300 hover:text-rose-200 flex items-center justify-center cursor-pointer"
                              >
                                ×
                              </button>
                            )}
                          </div>
                        </div>

                        {isMultiBlend && (
                          <input
                            type="range"
                            min={10}
                            max={maxSliderPct}
                            step={1}
                            aria-label={`Mix percentage for ${codes.name}`}
                            value={slot.percentage}
                            onChange={(e) =>
                              handleSlotPercentageChange(idx, Number(e.target.value))
                            }
                            className="block w-full min-w-0 h-6 cursor-pointer accent-amber-400"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Card 2: Brand Tube Numbers */}
          <div className="rounded-2xl border border-neutral-800 bg-neutral-950/80 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider">
                🔢 Brand Shade Codes
              </span>
              <span className="text-[10px] font-mono text-neutral-400">
                Matrix: <strong className="text-neutral-200">{matrixNumber}</strong>
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
              <div className="rounded-xl border border-neutral-800/80 bg-neutral-900/90 p-2">
                <span className="text-[9px] text-neutral-400 font-bold block uppercase">Universal</span>
                <span className={`${isMultiBlend ? "text-[11px]" : "text-sm"} font-black font-mono text-white block mt-0.5 break-words`}>{iccNumber}</span>
              </div>
              <div className="rounded-xl border border-neutral-800/80 bg-neutral-900/90 p-2">
                <span className="text-[9px] text-amber-400 font-bold block uppercase">Wella</span>
                <span className={`${isMultiBlend ? "text-[11px]" : "text-sm"} font-black font-mono text-amber-300 block mt-0.5 break-words`}>{wellaNumber}</span>
              </div>
              <div className="rounded-xl border border-neutral-800/80 bg-neutral-900/90 p-2">
                <span className="text-[9px] text-blue-400 font-bold block uppercase">L&apos;Oréal</span>
                <span className={`${isMultiBlend ? "text-[11px]" : "text-sm"} font-black font-mono text-blue-300 block mt-0.5 break-words`}>{lorealNumber}</span>
              </div>
              <div className="rounded-xl border border-neutral-800/80 bg-neutral-900/90 p-2">
                <span className="text-[9px] text-red-400 font-bold block uppercase">Schwarzkopf</span>
                <span className={`${isMultiBlend ? "text-[11px]" : "text-sm"} font-black font-mono text-red-300 block mt-0.5 break-words`}>{schwarzkopfNumber}</span>
              </div>
            </div>
          </div>

          {/* Card 3: Collapsible Colorimetry & Neutralization Science */}
          <details className="rounded-2xl border border-amber-500/25 bg-amber-500/5 p-3.5">
            <summary className="flex items-center justify-between text-xs font-bold text-amber-300 cursor-pointer select-none">
              <span className="flex items-center gap-1.5">
                <span>⚖️</span>
                <span>Neutralization &amp; Underlying Pigment (NRP)</span>
              </span>
              <span className="font-mono text-[10px] text-neutral-300 bg-neutral-900 px-2 py-0.5 rounded border border-neutral-700">
                {isMultiBlend && blendVector.isNeutralized ? "Balanced .0" : `Counter: ${oppIccNumber}`}
              </span>
            </summary>

            <div className="space-y-2.5 pt-3">
              {isMultiBlend && blendVector.isNeutralized ? (
                <div className="rounded-xl border border-emerald-500/30 bg-neutral-950/90 p-2 text-center font-mono text-xs text-emerald-300 font-bold">
                  Complementary tones cancel out → Neutralized toward {displayLevel}.0 Natural Base
                </div>
              ) : (
                <div className="rounded-xl border border-neutral-800 bg-neutral-950/90 p-2 text-center font-mono text-xs flex items-center justify-center gap-1.5 flex-wrap">
                  <span className="text-amber-400 font-bold">
                    {isMultiBlend ? `Mix (~${effectiveSector.nameEn.split(" / ")[0]} ${activeAngle}°)` : `${iccNumber} (${activeSector.nameEn.split(" / ")[0]} ${activeAngle}°)`}
                  </span>
                  <span className="text-neutral-400">+</span>
                  <span className="text-cyan-400 font-bold">
                    {oppIccNumber} ({effectiveSector.oppositeNameEn.split(" / ")[0]} {oppositeAngle}°)
                  </span>
                  <span className="text-neutral-400">=</span>
                  <span className="text-emerald-400 font-bold">
                    {displayLevel}.0 (Neutral)
                  </span>
                </div>
              )}

              <p className="text-[11px] text-neutral-300 leading-relaxed">
                {isMultiBlend && blendVector.isNeutralized
                  ? "Selected colours sit across opposing sides of the wheel, cancelling excess warmth/coolness into a balanced natural tone."
                  : isNaturalBase
                    ? "Natural base contains complete primary pigment balance. No counteracting reflect required."
                    : effectiveSector.neutralizesWhatEn}
              </p>

              <div className="pt-2 border-t border-neutral-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="text-neutral-300">
                  🧬 NRP: <strong className="text-white">{levelMetric.eupName}</strong>
                </span>
                <span className="font-mono text-[10px] text-cyan-400">
                  Anti-Warmth: {levelMetric.eupCancelReflect} • Wella {oppWellaNumber}
                </span>
              </div>
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
