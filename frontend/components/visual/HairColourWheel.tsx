"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Dna,
  FlaskConical,
  Hash,
  Palette,
  Pencil,
  Scale,
  Target,
} from "lucide-react";
import { ToneFamily, ToneIntensity, UniversalLevel } from "../../types/uhcr";
import { useApp } from "../../context/AppContext";
import { HeadingTooltip } from "../HeadingTooltip";
import { HairPhotoSwatch } from "./HairPhotoSwatch";
import { HAIR_PHOTOS, lightPhotoShade } from "../../services/hairPhotoPreview";
import { getGreyFibreColor, getHairPreviewShade } from "../../services/hairColorimetryService";
import {
  applyBlendRatioPreset,
  computeWheelBlendVector,
  getSelectionSectorId,
  makeBlendSelectionId,
  replaceWheelBlendSlot,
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
  angleDeg: number; // Exact center angle in degrees (0 = 12 o'clock, 15° increments)
  tier: "CORE" | "MID";
  family: "WARM" | "COOL" | "NEUTRAL";
  nameEn: string;
  nameHi: string;
  reflectCode: string; // Formatted reflect display (e.g. ".4 (/4)")
  iccCode: string; // Unique badge digit (e.g. "4", "43", "44")
  wellaCode: string;
  lorealCode: string;
  schwarzkopfCode: string;
  matrixCode: string;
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

// 24 mathematically calibrated 15° sectors with exact 180° diametric opposition pairs
// Original 12 sector IDs stay pinned at 0°, 30°, 60°, ... for backward compatibility.
export const WHEEL_SECTORS: ColourWheelSector[] = [
  {
    id: "sector-gold",
    tone: "GOLD",
    secondaryTone: null,
    angleDeg: 0,
    tier: "CORE",
    family: "WARM",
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
    oppositeNameEn: "Plum Violet / Purple",
    oppositeReflectCode: ".2 (/6)",
    oppositeIccCode: "2",
    oppositeWellaCode: "6",
    oppositeLorealCode: "2",
    oppositeSchwarzkopfCode: "9",
    neutralizesWhatEn: "Violet (.2 / /6) neutralizes brassy yellow reflect",
    cielabHueDeg: 90,
  },
  {
    id: "sector-yellow",
    tone: "YELLOW",
    secondaryTone: null,
    angleDeg: 15,
    tier: "MID",
    family: "WARM",
    nameEn: "Bright Yellow / Canary Gold",
    nameHi: "Bright Yellow / Gold",
    reflectCode: ".33 (/33)",
    iccCode: "33",
    wellaCode: "33",
    lorealCode: "33",
    schwarzkopfCode: "55",
    matrixCode: "GG",
    oppositeTone: "VIOLET",
    oppositeSecondaryTone: "PEARL",
    oppositeAngleDeg: 195,
    oppositeNameEn: "Iris Violet / Pearl",
    oppositeReflectCode: ".22 (/66)",
    oppositeIccCode: "22",
    oppositeWellaCode: "66",
    oppositeLorealCode: "22",
    oppositeSchwarzkopfCode: "99",
    neutralizesWhatEn: "Intense iris-violet (.22 / /66) cancels bright yellow tones",
    cielabHueDeg: 80,
  },
  {
    id: "sector-amber",
    tone: "GOLD",
    secondaryTone: "COPPER",
    angleDeg: 30,
    tier: "CORE",
    family: "WARM",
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
    cielabHueDeg: 65,
  },
  {
    id: "sector-honey-copper",
    tone: "ORANGE",
    secondaryTone: "GOLD",
    angleDeg: 45,
    tier: "MID",
    family: "WARM",
    nameEn: "Honey Copper / Marigold",
    nameHi: "Honey Copper / Apricot",
    reflectCode: ".43 (/43)",
    iccCode: "43",
    wellaCode: "43",
    lorealCode: "43",
    schwarzkopfCode: "75",
    matrixCode: "CG",
    oppositeTone: "PEARL",
    oppositeSecondaryTone: "BLUE",
    oppositeAngleDeg: 225,
    oppositeNameEn: "Slate Pearl / Cool Blue-Violet",
    oppositeReflectCode: ".28 (/81)",
    oppositeIccCode: "28",
    oppositeWellaCode: "81",
    oppositeLorealCode: "28",
    oppositeSchwarzkopfCode: "12",
    neutralizesWhatEn: "Slate blue-pearl (.28 / /81) softens warm apricot-copper cast",
    cielabHueDeg: 55,
  },
  {
    id: "sector-copper",
    tone: "COPPER",
    secondaryTone: null,
    angleDeg: 60,
    tier: "CORE",
    family: "WARM",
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
    oppositeNameEn: "Cool Ash / Blue",
    oppositeReflectCode: ".1 (/1)",
    oppositeIccCode: "1",
    oppositeWellaCode: "1",
    oppositeLorealCode: "1",
    oppositeSchwarzkopfCode: "2",
    neutralizesWhatEn: "Blue / Ash (.1 / /1) neutralizes orange brassiness",
    cielabHueDeg: 45,
  },
  {
    id: "sector-orange",
    tone: "ORANGE",
    secondaryTone: null,
    angleDeg: 75,
    tier: "MID",
    family: "WARM",
    nameEn: "Fiery Orange / Tangerine",
    nameHi: "Fiery Orange / Copper",
    reflectCode: ".44 (/44)",
    iccCode: "44",
    wellaCode: "44",
    lorealCode: "44",
    schwarzkopfCode: "77",
    matrixCode: "CC",
    oppositeTone: "BLUE",
    oppositeSecondaryTone: null,
    oppositeAngleDeg: 255,
    oppositeNameEn: "Cool Blue / Sapphire",
    oppositeReflectCode: ".11 (/88)",
    oppositeIccCode: "11",
    oppositeWellaCode: "88",
    oppositeLorealCode: "11",
    oppositeSchwarzkopfCode: "22",
    neutralizesWhatEn: "Pure blue (.11 / /88) powerfully cancels fiery orange brass",
    cielabHueDeg: 38,
  },
  {
    id: "sector-auburn",
    tone: "COPPER",
    secondaryTone: "RED",
    angleDeg: 90,
    tier: "CORE",
    family: "WARM",
    nameEn: "Red-Copper / Auburn",
    nameHi: "Red-Copper / Auburn",
    reflectCode: ".46 (/45)",
    iccCode: "46",
    wellaCode: "45",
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
    id: "sector-crimson-copper",
    tone: "RED",
    secondaryTone: "COPPER",
    angleDeg: 105,
    tier: "MID",
    family: "WARM",
    nameEn: "Crimson Copper / Terracotta",
    nameHi: "Crimson Copper / Red-Orange",
    reflectCode: ".64 (/44)",
    iccCode: "64",
    wellaCode: "47",
    lorealCode: "64",
    schwarzkopfCode: "87",
    matrixCode: "RC",
    oppositeTone: "BLUE",
    oppositeSecondaryTone: "GREEN",
    oppositeAngleDeg: 285,
    oppositeNameEn: "Teal Ash / Green-Blue",
    oppositeReflectCode: ".71 (/28)",
    oppositeIccCode: "71",
    oppositeWellaCode: "28",
    oppositeLorealCode: "71",
    oppositeSchwarzkopfCode: "32",
    neutralizesWhatEn: "Teal blue-green (.71 / /28) counteracts deep crimson-copper glow",
    cielabHueDeg: 22,
  },
  {
    id: "sector-red",
    tone: "RED",
    secondaryTone: null,
    angleDeg: 120,
    tier: "CORE",
    family: "WARM",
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
    id: "sector-rose",
    tone: "PINK",
    secondaryTone: null,
    angleDeg: 135,
    tier: "MID",
    family: "WARM",
    nameEn: "Rose Red / Berry Pink",
    nameHi: "Rose Red / Pink",
    reflectCode: ".62 (/65)",
    iccCode: "62",
    wellaCode: "56",
    lorealCode: "62",
    schwarzkopfCode: "86",
    matrixCode: "RV",
    oppositeTone: "GREEN",
    oppositeSecondaryTone: "BEIGE",
    oppositeAngleDeg: 315,
    oppositeNameEn: "Olive Sand / Matte Beige",
    oppositeReflectCode: ".73 (/23)",
    oppositeIccCode: "73",
    oppositeWellaCode: "23",
    oppositeLorealCode: "73",
    oppositeSchwarzkopfCode: "34",
    neutralizesWhatEn: "Olive-beige (.73 / /23) neutralizes rosy-pink warmth cleanly",
    cielabHueDeg: 355,
  },
  {
    id: "sector-mahogany",
    tone: "MAHOGANY",
    secondaryTone: "VIOLET",
    angleDeg: 150,
    tier: "CORE",
    family: "WARM",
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
    cielabHueDeg: 340,
  },
  {
    id: "sector-plum-mahogany",
    tone: "VIOLET",
    secondaryTone: "MAHOGANY",
    angleDeg: 165,
    tier: "MID",
    family: "COOL",
    nameEn: "Plum Wine / Violet-Mahogany",
    nameHi: "Plum Wine / Burgundy",
    reflectCode: ".25 (/65)",
    iccCode: "25",
    wellaCode: "66",
    lorealCode: "25",
    schwarzkopfCode: "98",
    matrixCode: "VM",
    oppositeTone: "BEIGE",
    oppositeSecondaryTone: "ASH",
    oppositeAngleDeg: 345,
    oppositeNameEn: "Cool Sand / Beige-Ash",
    oppositeReflectCode: ".31 (/31)",
    oppositeIccCode: "31",
    oppositeWellaCode: "31",
    oppositeLorealCode: "31",
    oppositeSchwarzkopfCode: "42",
    neutralizesWhatEn: "Beige-ash (.31 / /31) softens rich plum-mahogany intensity",
    cielabHueDeg: 320,
  },
  {
    id: "sector-violet",
    tone: "VIOLET",
    secondaryTone: null,
    angleDeg: 180,
    tier: "CORE",
    family: "COOL",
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
    id: "sector-iris",
    tone: "VIOLET",
    secondaryTone: "PEARL",
    angleDeg: 195,
    tier: "MID",
    family: "COOL",
    nameEn: "Iris Violet / Pearl",
    nameHi: "Iris Violet / Lilac Pearl",
    reflectCode: ".22 (/66)",
    iccCode: "22",
    wellaCode: "66",
    lorealCode: "22",
    schwarzkopfCode: "99",
    matrixCode: "VV",
    oppositeTone: "YELLOW",
    oppositeSecondaryTone: null,
    oppositeAngleDeg: 15,
    oppositeNameEn: "Bright Yellow / Canary Gold",
    oppositeReflectCode: ".33 (/33)",
    oppositeIccCode: "33",
    oppositeWellaCode: "33",
    oppositeLorealCode: "33",
    oppositeSchwarzkopfCode: "55",
    neutralizesWhatEn: "Warm canary gold (.33 / /33) balances overly lilac iris tones",
    cielabHueDeg: 285,
  },
  {
    id: "sector-pearl",
    tone: "PEARL",
    secondaryTone: "ASH",
    angleDeg: 210,
    tier: "CORE",
    family: "COOL",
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
    id: "sector-slate-pearl",
    tone: "PEARL",
    secondaryTone: "BLUE",
    angleDeg: 225,
    tier: "MID",
    family: "COOL",
    nameEn: "Slate Pearl / Cool Blue-Violet",
    nameHi: "Slate Pearl / Icy Blue",
    reflectCode: ".28 (/81)",
    iccCode: "28",
    wellaCode: "81",
    lorealCode: "28",
    schwarzkopfCode: "12",
    matrixCode: "PB",
    oppositeTone: "ORANGE",
    oppositeSecondaryTone: "GOLD",
    oppositeAngleDeg: 45,
    oppositeNameEn: "Honey Copper / Marigold",
    oppositeReflectCode: ".43 (/43)",
    oppositeIccCode: "43",
    oppositeWellaCode: "43",
    oppositeLorealCode: "43",
    oppositeSchwarzkopfCode: "75",
    neutralizesWhatEn: "Honey copper (.43 / /43) restores warmth to icy slate-pearl hair",
    cielabHueDeg: 255,
  },
  {
    id: "sector-ash",
    tone: "ASH",
    secondaryTone: null,
    angleDeg: 240,
    tier: "CORE",
    family: "COOL",
    nameEn: "Cool Ash / Blue",
    nameHi: "Cool Ash / Smoky",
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
    id: "sector-blue",
    tone: "BLUE",
    secondaryTone: null,
    angleDeg: 255,
    tier: "MID",
    family: "COOL",
    nameEn: "Cool Blue / Sapphire",
    nameHi: "Cool Blue / Navy",
    reflectCode: ".11 (/88)",
    iccCode: "11",
    wellaCode: "88",
    lorealCode: "11",
    schwarzkopfCode: "22",
    matrixCode: "AA",
    oppositeTone: "ORANGE",
    oppositeSecondaryTone: null,
    oppositeAngleDeg: 75,
    oppositeNameEn: "Fiery Orange / Tangerine",
    oppositeReflectCode: ".44 (/44)",
    oppositeIccCode: "44",
    oppositeWellaCode: "44",
    oppositeLorealCode: "44",
    oppositeSchwarzkopfCode: "77",
    neutralizesWhatEn: "Tangerine orange (.44 / /44) neutralizes overly blue-black cast",
    cielabHueDeg: 220,
  },
  {
    id: "sector-matte-ash",
    tone: "ASH",
    secondaryTone: "GREEN",
    angleDeg: 270,
    tier: "CORE",
    family: "COOL",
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
    oppositeReflectCode: ".46 (/45)",
    oppositeIccCode: "46",
    oppositeWellaCode: "45",
    oppositeLorealCode: "46",
    oppositeSchwarzkopfCode: "78",
    neutralizesWhatEn: "Red-copper (.46 / /45) neutralizes muddy teal-green tone",
    cielabHueDeg: 195,
  },
  {
    id: "sector-teal-ash",
    tone: "BLUE",
    secondaryTone: "GREEN",
    angleDeg: 285,
    tier: "MID",
    family: "COOL",
    nameEn: "Teal Ash / Green-Blue",
    nameHi: "Teal Ash / Cool Jade",
    reflectCode: ".71 (/28)",
    iccCode: "71",
    wellaCode: "28",
    lorealCode: "71",
    schwarzkopfCode: "32",
    matrixCode: "GB",
    oppositeTone: "RED",
    oppositeSecondaryTone: "COPPER",
    oppositeAngleDeg: 105,
    oppositeNameEn: "Crimson Copper / Terracotta",
    oppositeReflectCode: ".64 (/47)",
    oppositeIccCode: "64",
    oppositeWellaCode: "47",
    oppositeLorealCode: "64",
    oppositeSchwarzkopfCode: "87",
    neutralizesWhatEn: "Crimson-copper (.64 / /47) cancels stubborn emerald-teal cast",
    cielabHueDeg: 175,
  },
  {
    id: "sector-matte",
    tone: "GREEN",
    secondaryTone: null,
    angleDeg: 300,
    tier: "CORE",
    family: "COOL",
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
    id: "sector-olive",
    tone: "GREEN",
    secondaryTone: "BEIGE",
    angleDeg: 315,
    tier: "MID",
    family: "NEUTRAL",
    nameEn: "Olive Sand / Matte Beige",
    nameHi: "Olive Sand / Soft Matte",
    reflectCode: ".73 (/23)",
    iccCode: "73",
    wellaCode: "23",
    lorealCode: "73",
    schwarzkopfCode: "34",
    matrixCode: "MB",
    oppositeTone: "PINK",
    oppositeSecondaryTone: null,
    oppositeAngleDeg: 135,
    oppositeNameEn: "Rose Red / Berry Pink",
    oppositeReflectCode: ".62 (/56)",
    oppositeIccCode: "62",
    oppositeWellaCode: "56",
    oppositeLorealCode: "62",
    oppositeSchwarzkopfCode: "86",
    neutralizesWhatEn: "Berry rose (.62 / /56) corrects drab, swampy olive cast",
    cielabHueDeg: 130,
  },
  {
    id: "sector-beige",
    tone: "BEIGE",
    secondaryTone: "GOLD",
    angleDeg: 330,
    tier: "CORE",
    family: "NEUTRAL",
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
    cielabHueDeg: 112,
  },
  {
    id: "sector-sand",
    tone: "BEIGE",
    secondaryTone: "ASH",
    angleDeg: 345,
    tier: "MID",
    family: "NEUTRAL",
    nameEn: "Cool Sand / Beige-Ash",
    nameHi: "Cool Sand / Ash Beige",
    reflectCode: ".31 (/31)",
    iccCode: "31",
    wellaCode: "31",
    lorealCode: "31",
    schwarzkopfCode: "42",
    matrixCode: "BA",
    oppositeTone: "VIOLET",
    oppositeSecondaryTone: "MAHOGANY",
    oppositeAngleDeg: 165,
    oppositeNameEn: "Plum Wine / Violet-Mahogany",
    oppositeReflectCode: ".25 (/65)",
    oppositeIccCode: "25",
    oppositeWellaCode: "66",
    oppositeLorealCode: "25",
    oppositeSchwarzkopfCode: "98",
    neutralizesWhatEn: "Plum-mahogany (.25 / /65) revives cool muted sand-beige tones",
    cielabHueDeg: 100,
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

export interface WheelLivePreview {
  level: UniversalLevel;
  primaryTone: ToneFamily;
  secondaryTone: ToneFamily | null;
  intensity: ToneIntensity;
  blendShades?: ReturnType<typeof toBlendShadeSpecs>;
  isMultiBlend?: boolean;
}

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
  onPreviewChange?: (preview: WheelLivePreview | null) => void;
  className?: string;
}

const NATURAL_SECTOR_ID = "sector-natural";
const INTENSITY_OPTIONS: Array<{ id: ToneIntensity; label: string }> = [
  { id: "SOFT", label: "Soft" },
  { id: "STANDARD", label: "Standard" },
  { id: "INTENSE", label: "Intense" },
];

// Vivid pure pigment colours matching professional salon brand colour wheels
// (Wella Color Star, L'Oréal, Schwarzkopf, Redken, Matrix) so hues stay unmistakable at every level.
const BRAND_WHEEL_PIGMENTS: Record<string, string> = {
  "sector-gold": "#facc15",           // 0°   Yellow / Gold (.3)
  "sector-yellow": "#fde047",         // 15°  Bright Yellow (.33)
  "sector-amber": "#f59e0b",          // 30°  Amber / Yellow-Orange (.34)
  "sector-honey-copper": "#fb923c",   // 45°  Gold-Orange / Marigold (.43)
  "sector-copper": "#f97316",         // 60°  Orange / Copper (.4)
  "sector-orange": "#ea580c",         // 75°  Intense Orange (.44)
  "sector-auburn": "#e04a22",         // 90°  Red-Orange / Auburn (.46)
  "sector-crimson-copper": "#dc302a", // 105° Red-Copper (.64)
  "sector-red": "#dc2626",            // 120° Pure Red (.6)
  "sector-rose": "#db2777",           // 135° Rose / Berry Pink (.62)
  "sector-mahogany": "#b0266e",       // 150° Mahogany / Red-Violet (.5)
  "sector-plum-mahogany": "#8b2d99",  // 165° Plum / Violet-Mahogany (.25)
  "sector-violet": "#7c3aed",         // 180° Violet / Purple (.2)
  "sector-iris": "#6d4ae8",           // 195° Iris / Intense Violet (.22)
  "sector-pearl": "#5b61e0",          // 210° Pearl / Blue-Violet (.21)
  "sector-slate-pearl": "#4772d8",    // 225° Slate Pearl / Violet-Blue (.28)
  "sector-ash": "#3b82c4",            // 240° Ash / Cool Blue (.1)
  "sector-blue": "#1d4ed8",           // 255° Pure Blue (.11)
  "sector-matte-ash": "#0d8a9c",      // 270° Matte Ash / Blue-Green (.17)
  "sector-teal-ash": "#0d9488",       // 285° Teal / Green-Blue (.71)
  "sector-matte": "#16a34a",          // 300° Matte Green (.7)
  "sector-olive": "#65a30d",          // 315° Olive / Yellow-Green (.73)
  "sector-beige": "#b6a83a",          // 330° Warm Sand / Beige (.13)
  "sector-sand": "#d4b84a",           // 345° Cool Sand / Beige-Ash (.31)
};

// Classic 6-point salon Colour Star anchors on the outer rim
const BRAND_STAR_RIM_LABELS: Record<number, { letter: string; label: string; color: string }> = {
  0: { letter: "Y", label: "Yellow (Primary)", color: "#facc15" },
  60: { letter: "O", label: "Orange (Secondary)", color: "#f97316" },
  120: { letter: "R", label: "Red (Primary)", color: "#ef4444" },
  180: { letter: "V", label: "Violet (Secondary)", color: "#a78bfa" },
  240: { letter: "B", label: "Blue / Ash (Primary)", color: "#60a5fa" },
  300: { letter: "G", label: "Green (Secondary)", color: "#4ade80" },
};

type BrowserFilter = "ALL" | "WARM" | "COOL" | "NEUTRAL";
type WheelColorMode = "BRAND_PIGMENT" | "HAIR_SHADE";

function findSectorById(sectorId: string): ColourWheelSector | null {
  if (sectorId === NATURAL_SECTOR_ID) return null;
  return WHEEL_SECTORS.find((s) => s.id === sectorId) ?? null;
}

function findSectorForSelection(
  tone: ToneFamily,
  secondaryTone?: ToneFamily | null
): ColourWheelSector | null {
  if (tone === "NATURAL" && !secondaryTone) return null;
  // .43 / /43 (Copper-Gold / Wella Red-Gold) maps to sector-honey-copper on the 24-wedge wheel
  if ((tone === "COPPER" || tone === "RED") && secondaryTone === "GOLD") {
    return WHEEL_SECTORS.find((s) => s.id === "sector-honey-copper") || WHEEL_SECTORS[0];
  }
  return (
    WHEEL_SECTORS.find(
      (s) => s.tone === tone && (s.secondaryTone ?? null) === (secondaryTone ?? null)
    ) ||
    WHEEL_SECTORS.find(
      (s) => s.tone === tone && (secondaryTone ? s.secondaryTone === secondaryTone : true)
    ) ||
    WHEEL_SECTORS.find((s) => s.tone === tone) ||
    WHEEL_SECTORS[0]
  );
}

// Authentic salon hair shade names by depth band for the 24 wheel tones (+ Natural .0)
const HAIR_TONE_LABELS_BY_BAND: Record<string, [string, string, string, string, string]> = {
  // [L1-2 Dark/Black, L3-4 Deep Brown, L5-6 Light Brown/Dk Blonde, L7-8 Blonde, L9-10 Very Light/Platinum]
  "sector-natural": ["Jet Black", "Espresso Brown", "Chocolate Base", "Natural Blonde", "Platinum Base"],
  "sector-gold": ["Golden Black", "Dark Golden Brown", "Honey Brown", "Golden Blonde", "Butter Blonde"],
  "sector-yellow": ["Warm Gold Black", "Bright Gold Brown", "Caramel Gold", "Sunny Gold Blonde", "Vanilla Gold"],
  "sector-amber": ["Amber Black", "Chestnut Amber", "Warm Amber Brown", "Butterscotch Blonde", "Champagne Amber"],
  "sector-honey-copper": ["Honey Copper Black", "Copper Chestnut", "Toffee Copper", "Apricot Blonde", "Peach Champagne"],
  "sector-copper": ["Copper Black", "Rich Copper Brown", "Cinnamon Copper", "Ginger Copper", "Pastel Apricot"],
  "sector-orange": ["Burnt Copper Black", "Tangerine Brown", "Spiced Copper", "Fiery Copper Blonde", "Soft Coral Blonde"],
  "sector-auburn": ["Auburn Black", "Deep Auburn Brown", "Auburn Chestnut", "Strawberry Auburn", "Warm Peach Rose"],
  "sector-crimson-copper": ["Crimson Black", "Terracotta Brown", "Russet Red-Copper", "Copper Red Blonde", "Sunset Rose Blonde"],
  "sector-red": ["Black Cherry", "Dark Burgundy Red", "Crimson Brown", "Ruby Red Blonde", "Strawberry Rose"],
  "sector-rose": ["Berry Black", "Dark Berry Brown", "Mulberry Rose", "Rose Gold Blonde", "Pastel Rose"],
  "sector-mahogany": ["Mahogany Black", "Deep Mahogany", "Wine Mahogany", "Rose Mahogany", "Dusty Rose Platinum"],
  "sector-plum-mahogany": ["Plum Black", "Dark Plum Brown", "Burgundy Plum", "Orchid Plum Blonde", "Mauve Platinum"],
  "sector-violet": ["Violet Black", "Dark Violet Brown", "Mulberry Violet", "Amethyst Blonde", "Lavender Platinum"],
  "sector-iris": ["Iris Black", "Cool Violet Brown", "Smoky Iris Brown", "Lilac Blonde", "Ultra-Violet Platinum"],
  "sector-pearl": ["Pearl Black", "Dark Pearl Brown", "Cool Pearl Brown", "Icy Pearl Blonde", "Platinum Pearl"],
  "sector-slate-pearl": ["Slate Black", "Dark Slate Brown", "Pewter Pearl", "Slate Pearl Blonde", "Icy Silver Pearl"],
  "sector-ash": ["Ash Black", "Cool Ash Brown", "Mushroom Ash", "Smoky Ash Blonde", "Silver Ash"],
  "sector-blue": ["Blue Black", "Midnight Blue Brown", "Denim Ash Brown", "Cool Blue Blonde", "Icy Steel Platinum"],
  "sector-matte-ash": ["Matte Ash Black", "Cool Olive Ash", "Khaki Ash Brown", "Matte Ash Blonde", "Cool Frost Ash"],
  "sector-teal-ash": ["Teal Black", "Deep Teal Brown", "Slate Teal Brown", "Cool Jade Blonde", "Frost Teal Platinum"],
  "sector-matte": ["Matte Black", "Dark Olive Brown", "Mossy Matte Brown", "Olive Blonde", "Mint Frost Blonde"],
  "sector-olive": ["Olive Black", "Warm Olive Brown", "Olive Sand Brown", "Soft Olive Blonde", "Pale Sage Blonde"],
  "sector-beige": ["Sand Black", "Warm Sand Brown", "Bisque Beige Brown", "Sand Beige Blonde", "Cream Sand"],
  "sector-sand": ["Cool Beige Black", "Taupe Sand Brown", "Cool Beige Brown", "Champagne Sand", "Ivory Sand"],
};

function getHairLevelShadeName(level: UniversalLevel, sectorId: string, fallback: string): string {
  if (sectorId === NATURAL_SECTOR_ID) {
    return `${LEVEL_METRICS[level].name} Base`;
  }
  const entry = HAIR_TONE_LABELS_BY_BAND[sectorId];
  if (!entry) return fallback;
  const bandIdx = level <= 2 ? 0 : level <= 4 ? 1 : level <= 6 ? 2 : level <= 8 ? 3 : 4;
  return entry[bandIdx];
}

function getBrandCodesForShade(
  level: UniversalLevel,
  sectorId: string,
  tone: ToneFamily,
  secondaryTone?: ToneFamily | null,
  colorMode: WheelColorMode = "BRAND_PIGMENT"
) {
  const sec = sectorId === NATURAL_SECTOR_ID ? null : (findSectorById(sectorId) ?? findSectorForSelection(tone, secondaryTone));
  if (!sec) {
    return {
      name: colorMode === "HAIR_SHADE" ? getHairLevelShadeName(level, NATURAL_SECTOR_ID, "Natural Base") : "Natural Base",
      icc: `${level}/0`,
      wella: `${level}/0`,
      loreal: `${level}.0`,
      schwarzkopf: `${level}-0`,
      matrix: `${level}N`,
    };
  }
  const pigmentName = sec.nameEn.split(" / ")[0];
  return {
    name: colorMode === "HAIR_SHADE" ? getHairLevelShadeName(level, sec.id, pigmentName) : pigmentName,
    icc: `${level}/${sec.iccCode}`,
    wella: `${level}/${sec.wellaCode}`,
    loreal: `${level}.${sec.lorealCode}`,
    schwarzkopf: `${level}-${sec.schwarzkopfCode}`,
    matrix: `${level}${sec.matrixCode}`,
  };
}

function getSlotBrandCodes(slot: WheelBlendSelection, colorMode: WheelColorMode = "BRAND_PIGMENT") {
  return getBrandCodesForShade(slot.level, getSelectionSectorId(slot), slot.tone, slot.secondaryTone, colorMode);
}

// High-contrast black/white foreground selector using WCAG relative luminance
function getContrastTextColor(hex: string): "#171717" | "#ffffff" {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return "#ffffff";
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const luminance = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return luminance > 0.179 ? "#171717" : "#ffffff";
}

const SECTOR_ANGLE_LOOKUP: Record<string, number> = Object.fromEntries(
  WHEEL_SECTORS.map((s) => [s.id, s.angleDeg])
);

function buildExternalKey(
  level: UniversalLevel,
  primaryTone: ToneFamily,
  secondaryTone: ToneFamily | null | undefined,
  intensity: ToneIntensity,
  blendSelections?: WheelBlendSelection[]
) {
  const blendPart = blendSelections && blendSelections.length > 0
    ? blendSelections.map((b) => `${b.id}:${b.percentage}`).join(",")
    : "single";
  return `${level}|${primaryTone}|${secondaryTone ?? ""}|${intensity}|${blendPart}`;
}

export function HairColourWheel({
  selectedLevel,
  selectedPrimaryTone,
  selectedSecondaryTone,
  intensity = "STANDARD",
  onSelect,
  blendSelections,
  onBlendChange,
  onPreviewChange,
  className = "",
}: HairColourWheelProps) {
  const { lightingMode, strandTexture } = useApp();

  const confirmedSingle = useMemo<WheelBlendSelection>(() => {
    const matchedSector = findSectorForSelection(selectedPrimaryTone, selectedSecondaryTone);
    const secId = matchedSector ? matchedSector.id : NATURAL_SECTOR_ID;
    return {
      id: makeBlendSelectionId(secId, selectedLevel),
      sectorId: secId,
      level: selectedLevel,
      tone: matchedSector ? matchedSector.tone : "NATURAL",
      secondaryTone: matchedSector ? matchedSector.secondaryTone : null,
      percentage: 100,
    };
  }, [selectedLevel, selectedPrimaryTone, selectedSecondaryTone]);

  const confirmedBlend = useMemo<WheelBlendSelection[]>(() => {
    if (blendSelections && blendSelections.length >= 2) return blendSelections;
    return [confirmedSingle];
  }, [blendSelections, confirmedSingle]);

  const externalKey = buildExternalKey(
    selectedLevel,
    selectedPrimaryTone,
    selectedSecondaryTone,
    intensity,
    blendSelections
  );

  // Mode, draft mix, and staged preview state (nothing auto-commits or pre-fills in Mix mode!)
  const [prevExternalKey, setPrevExternalKey] = useState(externalKey);
  const [mixModeEnabled, setMixModeEnabled] = useState(
    Boolean(blendSelections && blendSelections.length >= 2)
  );
  const [draftBlend, setDraftBlend] = useState<WheelBlendSelection[]>(() =>
    blendSelections && blendSelections.length >= 2 ? blendSelections : []
  );
  const [previewSectorId, setPreviewSectorId] = useState<string | null>(null);
  const [previewLevel, setPreviewLevel] = useState<UniversalLevel>(selectedLevel);
  const [previewIntensity, setPreviewIntensity] = useState<ToneIntensity>(intensity);
  const [editingSlotIdx, setEditingSlotIdx] = useState<number | null>(null);
  const [replaceTargetIdx, setReplaceTargetIdx] = useState<number>(2);
  const [browserFilter, setBrowserFilter] = useState<BrowserFilter>("ALL");
  const [browserOpen, setBrowserOpen] = useState(false);
  const [wheelColorMode, setWheelColorMode] = useState<WheelColorMode>("BRAND_PIGMENT");
  const [justApplied, setJustApplied] = useState(false);
  const [selfCommittedKey, setSelfCommittedKey] = useState<string | null>(null);

  // Sync smoothly when parent props change externally (e.g. Quick Picks, Lookbook, hydration)
  // — but ignore echoes of our own commitSingle / commitMix updates so Mix 2-3 stays open after slot #1!
  if (externalKey !== prevExternalKey) {
    setPrevExternalKey(externalKey);
    if (selfCommittedKey !== null && externalKey === selfCommittedKey) {
      setSelfCommittedKey(null);
    } else {
      const isExtMulti = Boolean(blendSelections && blendSelections.length >= 2);
      setSelfCommittedKey(null);
      setDraftBlend(isExtMulti ? confirmedBlend : []);
      setPreviewIntensity(intensity);
      setEditingSlotIdx(null);
      setPreviewSectorId(null);
      setJustApplied(false);
      if (isExtMulti) {
        setMixModeEnabled(true);
        setPreviewLevel(confirmedBlend[0].level);
      } else {
        setPreviewLevel(selectedLevel);
        if (blendSelections === undefined || blendSelections.length < 2) {
          setMixModeEnabled(false);
        }
      }
    }
  }

  const isMultiDraft = draftBlend.length >= 2;
  const isMixMode = mixModeEnabled || isMultiDraft || (blendSelections !== undefined && blendSelections.length >= 2);
  const confirmedSectorId = getSelectionSectorId(confirmedSingle);

  const hasPreview = previewSectorId !== null;
  const previewSector = previewSectorId ? findSectorById(previewSectorId) : null;
  const isPreviewNatural = previewSectorId === NATURAL_SECTOR_ID;
  const previewTone: ToneFamily = previewSector ? previewSector.tone : "NATURAL";
  const previewSecondaryTone: ToneFamily | null = previewSector ? previewSector.secondaryTone : null;
  const previewMatchesSingle =
    !hasPreview ||
    (previewSectorId === confirmedSectorId &&
      previewLevel === selectedLevel &&
      previewIntensity === intensity);

  const alreadyInDraftIdx = previewSectorId
    ? draftBlend.findIndex(
        (item) => getSelectionSectorId(item) === previewSectorId && item.level === previewLevel
      )
    : -1;

  const safeReplaceIdx = Math.min(replaceTargetIdx, Math.max(0, draftBlend.length - 1));
  const safeEditingIdx =
    editingSlotIdx !== null && editingSlotIdx < draftBlend.length ? editingSlotIdx : null;

  // Compute summaries & swatch colours
  const activeDisplayBlend = useMemo(
    () => (isMixMode ? draftBlend : [confirmedSingle]),
    [isMixMode, draftBlend, confirmedSingle]
  );
  const blendSummary = useMemo(
    () => summarizeWheelBlend(activeDisplayBlend, previewIntensity, 60),
    [activeDisplayBlend, previewIntensity]
  );

  // Simulated "After" mix when user previews another colour while Mix Bowl already has 1–3 colours
  const simulatedAfterBlend = useMemo<WheelBlendSelection[] | null>(() => {
    if (!isMixMode || !previewSectorId || draftBlend.length === 0) return null;
    const sec = findSectorById(previewSectorId);
    const candidate = {
      id: makeBlendSelectionId(previewSectorId, previewLevel),
      sectorId: previewSectorId,
      level: previewLevel,
      tone: sec ? sec.tone : ("NATURAL" as ToneFamily),
      secondaryTone: sec ? sec.secondaryTone : null,
    };
    if (safeEditingIdx !== null) {
      return replaceWheelBlendSlot(draftBlend, safeEditingIdx, candidate);
    }
    if (draftBlend.length < 3) {
      if (alreadyInDraftIdx !== -1) return null;
      return toggleWheelBlendSelection(draftBlend, candidate, 3);
    }
    return replaceWheelBlendSlot(draftBlend, safeReplaceIdx, candidate);
  }, [
    isMixMode,
    previewSectorId,
    previewLevel,
    draftBlend,
    safeEditingIdx,
    alreadyInDraftIdx,
    safeReplaceIdx,
  ]);

  const simulatedAfterSummary = useMemo(
    () =>
      simulatedAfterBlend
        ? summarizeWheelBlend(simulatedAfterBlend, previewIntensity, 60)
        : null,
    [simulatedAfterBlend, previewIntensity]
  );

  const simulatedAfterHex = useMemo(() => {
    if (!simulatedAfterBlend || !simulatedAfterSummary) return null;
    return lightPhotoShade(
      getHairPreviewShade({
        level: simulatedAfterSummary.level,
        primaryTone: simulatedAfterSummary.primaryTone,
        secondaryTone: simulatedAfterSummary.secondaryTone,
        intensity: previewIntensity,
        blendShades:
          simulatedAfterBlend.length >= 2
            ? toBlendShadeSpecs(simulatedAfterBlend, previewIntensity)
            : undefined,
      }),
      lightingMode
    ).base;
  }, [simulatedAfterBlend, simulatedAfterSummary, previewIntensity, lightingMode]);

  const previewShadeHex = useMemo(() => {
    const sec = previewSectorId ? findSectorById(previewSectorId) : null;
    return lightPhotoShade(
      getHairPreviewShade({
        level: previewLevel,
        primaryTone: sec ? sec.tone : "NATURAL",
        secondaryTone: sec ? sec.secondaryTone : null,
        intensity: previewIntensity,
      }),
      lightingMode
    ).base;
  }, [previewLevel, previewSectorId, previewIntensity, lightingMode]);

  const confirmedSingleHex = useMemo(
    () =>
      lightPhotoShade(
        getHairPreviewShade({
          level: selectedLevel,
          primaryTone: selectedPrimaryTone,
          secondaryTone: selectedSecondaryTone,
          intensity,
        }),
        lightingMode
      ).base,
    [selectedLevel, selectedPrimaryTone, selectedSecondaryTone, intensity, lightingMode]
  );

  const resultantHex = useMemo(() => {
    const sec = previewSectorId ? findSectorById(previewSectorId) : null;
    return lightPhotoShade(
      getHairPreviewShade({
        level: isMultiDraft ? blendSummary.level : draftBlend.length === 1 ? draftBlend[0].level : previewLevel,
        primaryTone: isMultiDraft
          ? blendSummary.primaryTone
          : draftBlend.length === 1
            ? draftBlend[0].tone
            : sec
              ? sec.tone
              : "NATURAL",
        secondaryTone: isMultiDraft
          ? blendSummary.secondaryTone
          : draftBlend.length === 1
            ? draftBlend[0].secondaryTone
            : sec
              ? sec.secondaryTone
              : null,
        intensity: previewIntensity,
        blendShades: isMultiDraft
          ? toBlendShadeSpecs(draftBlend, previewIntensity)
          : undefined,
      }),
      lightingMode
    ).base;
  }, [
    isMultiDraft,
    blendSummary,
    previewLevel,
    previewSectorId,
    previewIntensity,
    draftBlend,
    lightingMode,
  ]);

  const paletteColor = (primaryTone: ToneFamily, secondaryTone?: ToneFamily | null) =>
    lightPhotoShade(
      getHairPreviewShade({
        level: previewLevel,
        primaryTone,
        secondaryTone,
        intensity: previewIntensity,
      }),
      lightingMode
    ).base;

  const getWheelSliceColor = (sector: ColourWheelSector) => {
    if (wheelColorMode === "BRAND_PIGMENT") {
      return BRAND_WHEEL_PIGMENTS[sector.id] ?? paletteColor(sector.tone, sector.secondaryTone);
    }
    return paletteColor(sector.tone, sector.secondaryTone);
  };

  // Larger, spacious SVG geometry (480x480 viewBox)
  const size = 480;
  const center = size / 2; // 240
  const outerRadius = 202;
  const innerRadius = 64;
  const coreBadgeRadius = 164;
  const midBadgeRadius = 124;
  const numSectors = WHEEL_SECTORS.length; // 24
  const sectorAngle = 360 / numSectors; // 15°

  const round2 = (n: number) => Math.round(n * 100) / 100;
  const toRad = (deg: number) => ((deg - 90) * Math.PI) / 180;

  const describeArc = (
    cx: number,
    cy: number,
    rIn: number,
    rOut: number,
    startAngle: number,
    endAngle: number
  ) => {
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

  // Compute neutralization vector for either the mix or single previewed tone
  const blendVector = useMemo(
    () => computeWheelBlendVector(activeDisplayBlend, SECTOR_ANGLE_LOOKUP),
    [activeDisplayBlend]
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

  const raySector = isMultiDraft
    ? (resultantSector ?? WHEEL_SECTORS[0])
    : previewSector
      ? previewSector
      : isMixMode && draftBlend.length === 1
        ? (findSectorById(getSelectionSectorId(draftBlend[0])) ?? WHEEL_SECTORS[0])
        : (findSectorById(confirmedSectorId) ?? WHEEL_SECTORS[0]);
  const showSingleRay =
    !isMultiDraft &&
    (hasPreview
      ? !isPreviewNatural
      : isMixMode
        ? draftBlend.length === 1 && getSelectionSectorId(draftBlend[0]) !== NATURAL_SECTOR_ID
        : confirmedSectorId !== NATURAL_SECTOR_ID);
  const activeAngle = isMultiDraft
    ? blendVector.resultantAngleDeg
    : !showSingleRay
      ? 0
      : raySector.angleDeg;
  const oppositeAngle = (activeAngle + 180) % 360;

  const actX = isMultiDraft
    ? round2(center + (outerRadius - 22) * blendVector.ux)
    : round2(center + (outerRadius - 18) * Math.cos(toRad(activeAngle)));
  const actY = isMultiDraft
    ? round2(center + (outerRadius - 22) * blendVector.uy)
    : round2(center + (outerRadius - 18) * Math.sin(toRad(activeAngle)));
  const oppX = round2(center + (outerRadius - 18) * Math.cos(toRad(oppositeAngle)));
  const oppY = round2(center + (outerRadius - 18) * Math.sin(toRad(oppositeAngle)));

  const blendPinCoords = draftBlend.map((slot, idx) => {
    const secId = getSelectionSectorId(slot);
    const sameSectorBefore = draftBlend
      .slice(0, idx)
      .filter((prev) => getSelectionSectorId(prev) === secId).length;
    if (secId === NATURAL_SECTOR_ID) {
      return {
        x: center + sameSectorBefore * 24 - (sameSectorBefore > 0 ? 12 : 0),
        y: center - 38,
        lineX: center,
        lineY: center,
      };
    }
    const ang = SECTOR_ANGLE_LOOKUP[secId] ?? 0;
    const pinRadius = Math.max(innerRadius + 20, outerRadius - 22 - sameSectorBefore * 28);
    const px = round2(center + pinRadius * Math.cos(toRad(ang)));
    const py = round2(center + pinRadius * Math.sin(toRad(ang)));
    return { x: px, y: py, lineX: px, lineY: py };
  });

  // Preview coordinates for dashed amber indicator ring
  const previewPinCoord = useMemo(() => {
    if (!previewSectorId || previewSectorId === NATURAL_SECTOR_ID) return null;
    const ang = SECTOR_ANGLE_LOOKUP[previewSectorId] ?? 0;
    const pr = outerRadius - 14;
    return {
      x: round2(center + pr * Math.cos(toRad(ang))),
      y: round2(center + pr * Math.sin(toRad(ang))),
    };
  }, [previewSectorId, center, outerRadius]);

  // Immediate commit helpers — selecting any single colour or mix edit confirms right away.
  const commitSingle = (
    sectorId: string,
    lvl: UniversalLevel,
    nextInt: ToneIntensity
  ) => {
    const targetSec = findSectorById(sectorId);
    const targetTone: ToneFamily = targetSec ? targetSec.tone : "NATURAL";
    const targetSecTone: ToneFamily | null = targetSec ? targetSec.secondaryTone : null;
    const single: WheelBlendSelection[] = [
      {
        id: makeBlendSelectionId(sectorId, lvl),
        sectorId,
        level: lvl,
        tone: targetTone,
        secondaryTone: targetSecTone,
        percentage: 100,
      },
    ];
    const summary = summarizeWheelBlend(single, nextInt, 60);
    const nextKey = buildExternalKey(
      summary.level,
      summary.primaryTone,
      summary.secondaryTone,
      summary.intensity,
      undefined
    );
    setSelfCommittedKey(nextKey !== externalKey ? nextKey : null);
    setDraftBlend(single);
    setPreviewSectorId(null);
    setJustApplied(true);
    if (onBlendChange) {
      onBlendChange(single, summary);
    } else {
      onSelect(lvl, targetTone, targetSecTone, nextInt);
    }
  };

  const commitMix = (
    nextBlend: WheelBlendSelection[],
    nextInt: ToneIntensity = previewIntensity
  ) => {
    setDraftBlend(nextBlend);
    setPreviewSectorId(null);
    if (nextBlend.length === 0) {
      setJustApplied(false);
      return;
    }
    const summary = summarizeWheelBlend(nextBlend, nextInt, 60);
    const nextKey = buildExternalKey(
      summary.level,
      summary.primaryTone,
      summary.secondaryTone,
      summary.intensity,
      nextBlend.length >= 2 ? nextBlend : undefined
    );
    setSelfCommittedKey(nextKey !== externalKey ? nextKey : null);
    setJustApplied(true);
    if (onBlendChange) {
      onBlendChange(nextBlend, summary);
    } else {
      onSelect(summary.level, summary.primaryTone, summary.secondaryTone, summary.intensity);
    }
  };

  // Actions:
  // - Single colour: selecting immediately confirms (no confirm button).
  // - Mix 2-3: selecting stages a preview; one ✓ tick adds/updates/replaces AND confirms the whole mix.
  const handleStageSector = (sectorId: string) => {
    if (!isMixMode) {
      commitSingle(sectorId, previewLevel, previewIntensity);
      return;
    }
    setPreviewSectorId(sectorId);
    setJustApplied(false);
  };

  const handleStageLevel = (lvl: UniversalLevel) => {
    setPreviewLevel(lvl);
    if (!isMixMode) {
      commitSingle(previewSectorId ?? confirmedSectorId, lvl, previewIntensity);
      return;
    }
    setJustApplied(false);
  };

  const handleStageIntensity = (nextInt: ToneIntensity) => {
    setPreviewIntensity(nextInt);
    if (!isMixMode) {
      commitSingle(previewSectorId ?? confirmedSectorId, previewLevel, nextInt);
      return;
    }
    if (!hasPreview && draftBlend.length > 0) {
      commitMix(draftBlend, nextInt);
    }
  };

  // Single-tick confirmation for Mix 2-3 (adds/updates/replaces AND confirms the mix in one step!)
  const handleCommitPreviewToMix = () => {
    if (!previewSectorId) return;
    const targetSec = findSectorById(previewSectorId);
    const candidate = {
      id: makeBlendSelectionId(previewSectorId, previewLevel),
      sectorId: previewSectorId,
      level: previewLevel,
      tone: targetSec ? targetSec.tone : ("NATURAL" as ToneFamily),
      secondaryTone: targetSec ? targetSec.secondaryTone : null,
    };
    if (safeEditingIdx !== null) {
      const next = replaceWheelBlendSlot(draftBlend, safeEditingIdx, candidate);
      setEditingSlotIdx(null);
      commitMix(next);
      return;
    }
    if (draftBlend.length < 3) {
      if (alreadyInDraftIdx !== -1) return;
      const next = toggleWheelBlendSelection(draftBlend, candidate, 3);
      commitMix(next);
      return;
    }
    if (alreadyInDraftIdx !== -1) return;
    const next = replaceWheelBlendSlot(draftBlend, safeReplaceIdx, candidate);
    commitMix(next);
  };

  // Switch between 1 Colour and Mix 2-3 modes
  const handleToggleMixMode = (enableMix: boolean) => {
    setEditingSlotIdx(null);
    setPreviewSectorId(null);
    setJustApplied(false);
    setSelfCommittedKey(null);
    setMixModeEnabled(enableMix);
    if (enableMix) {
      // Start completely empty (0/3) unless a multi-colour mix is already saved!
      const startList = confirmedBlend.length >= 2 ? confirmedBlend : [];
      setDraftBlend(startList);
      return;
    }
    if (draftBlend.length >= 1) {
      const dominant =
        [...draftBlend].sort((a, b) => b.percentage - a.percentage)[0] ?? confirmedSingle;
      const collapsed: WheelBlendSelection[] = [{ ...dominant, percentage: 100 }];
      setDraftBlend([]);
      setPreviewLevel(dominant.level);
      if (onBlendChange) {
        onBlendChange(collapsed, summarizeWheelBlend(collapsed, previewIntensity, 60));
      } else {
        onSelect(dominant.level, dominant.tone, dominant.secondaryTone, previewIntensity);
      }
      return;
    }
    setDraftBlend([]);
    setPreviewLevel(selectedLevel);
  };

  // Mix mode slot editing
  const handleStageSlotEdit = (idx: number) => {
    const slot = draftBlend[idx];
    if (!slot) return;
    setEditingSlotIdx(idx);
    setPreviewSectorId(getSelectionSectorId(slot));
    setPreviewLevel(slot.level);
    setJustApplied(false);
  };

  const handleClearMix = () => {
    setEditingSlotIdx(null);
    commitMix([]);
  };

  const handleRemoveSlot = (id: string) => {
    setEditingSlotIdx(null);
    if (draftBlend.length <= 1) {
      commitMix([]);
      return;
    }
    const next = toggleWheelBlendSelection(
      draftBlend,
      { id, level: previewLevel, tone: "NATURAL", secondaryTone: null },
      3
    );
    commitMix(next);
  };

  const handleSlotLevelChange = (idx: number, newLvl: UniversalLevel) => {
    const next = setWheelBlendSlotLevel(draftBlend, idx, newLvl);
    commitMix(next);
  };

  const handleSlotPercentageChange = (idx: number, pct: number) => {
    const next = setWheelBlendSlotPercentage(draftBlend, idx, pct);
    commitMix(next);
  };

  const handleApplyPreset = (preset: number[]) => {
    const next = applyBlendRatioPreset(draftBlend, preset);
    commitMix(next);
  };

  const handleSyncAllLevels = () => {
    const next = draftBlend.map((item) => {
      const secId = getSelectionSectorId(item);
      return {
        ...item,
        id: makeBlendSelectionId(secId, previewLevel),
        sectorId: secId,
        level: previewLevel,
      };
    });
    commitMix(next);
  };

  // Display metadata
  const displayLevel = isMixMode && isMultiDraft ? blendSummary.level : isMixMode && draftBlend.length === 1 ? draftBlend[0].level : previewLevel;
  const levelMetric = LEVEL_METRICS[displayLevel] || LEVEL_METRICS[7];
  const confirmedBrandCodes = getBrandCodesForShade(
    selectedLevel,
    confirmedSectorId,
    selectedPrimaryTone,
    selectedSecondaryTone,
    wheelColorMode
  );
  const previewBrandCodes = hasPreview && previewSectorId
    ? getBrandCodesForShade(previewLevel, previewSectorId, previewTone, previewSecondaryTone, wheelColorMode)
    : confirmedBrandCodes;

  const getSectorDisplayName = (sector: ColourWheelSector | null, lvl: UniversalLevel) => {
    if (!sector) {
      return wheelColorMode === "HAIR_SHADE"
        ? getHairLevelShadeName(lvl, NATURAL_SECTOR_ID, "Pure Natural Base")
        : "Pure Natural Base";
    }
    return wheelColorMode === "HAIR_SHADE"
      ? getHairLevelShadeName(lvl, sector.id, sector.nameEn.split(" / ")[0])
      : sector.nameEn;
  };

  const isEmptyMixState = isMixMode && draftBlend.length === 0 && !hasPreview;

  // Emit live wheel preview (single preview slice, Natural .0, or live Mix Bowl draft)
  // so Strand Close-Up & Colour Palette always match what the user clicked on the wheel.
  const livePreviewPayload = useMemo<WheelLivePreview | null>(() => {
    if (previewSectorId) {
      const sec = findSectorById(previewSectorId);
      return {
        level: previewLevel,
        primaryTone: sec ? sec.tone : "NATURAL",
        secondaryTone: sec ? sec.secondaryTone : null,
        intensity: previewIntensity,
        isMultiBlend: false,
      };
    }
    if (isMixMode && draftBlend.length === 1) {
      const only = draftBlend[0];
      return {
        level: only.level,
        primaryTone: only.tone,
        secondaryTone: only.secondaryTone,
        intensity: previewIntensity,
        isMultiBlend: false,
      };
    }
    if (isMixMode && draftBlend.length >= 2) {
      return {
        level: blendSummary.level,
        primaryTone: blendSummary.primaryTone,
        secondaryTone: blendSummary.secondaryTone,
        intensity: previewIntensity,
        blendShades: toBlendShadeSpecs(draftBlend, previewIntensity),
        isMultiBlend: true,
      };
    }
    return null;
  }, [previewSectorId, previewLevel, previewIntensity, isMixMode, draftBlend, blendSummary]);

  const lastEmittedPreviewSig = useRef<string>("");
  useEffect(() => {
    if (!onPreviewChange) return;
    const sig = livePreviewPayload
      ? `${livePreviewPayload.level}|${livePreviewPayload.primaryTone}|${livePreviewPayload.secondaryTone ?? ""}|${livePreviewPayload.intensity}|${livePreviewPayload.blendShades?.map((s) => `${s.level}:${s.primaryTone}:${s.secondaryTone ?? ""}:${s.weight}`).join(",") ?? "single"}`
      : "null";
    if (sig === lastEmittedPreviewSig.current) return;
    lastEmittedPreviewSig.current = sig;
    onPreviewChange(livePreviewPayload);
  }, [livePreviewPayload, onPreviewChange]);

  const iccNumber = isMultiDraft
    ? draftBlend.map((s) => getSlotBrandCodes(s).icc).join(" + ")
    : isEmptyMixState
      ? "—"
      : hasPreview
        ? previewBrandCodes.icc
        : isMixMode && draftBlend.length === 1
          ? getSlotBrandCodes(draftBlend[0]).icc
          : confirmedBrandCodes.icc;
  const wellaNumber = isMultiDraft
    ? draftBlend.map((s, idx) => `${blendSummary.grams[idx]}g ${getSlotBrandCodes(s).wella}`).join(" + ")
    : isEmptyMixState
      ? "—"
      : hasPreview
        ? previewBrandCodes.wella
        : isMixMode && draftBlend.length === 1
          ? getSlotBrandCodes(draftBlend[0]).wella
          : confirmedBrandCodes.wella;
  const lorealNumber = isMultiDraft
    ? draftBlend.map((s, idx) => `${blendSummary.grams[idx]}g ${getSlotBrandCodes(s).loreal}`).join(" + ")
    : isEmptyMixState
      ? "—"
      : hasPreview
        ? previewBrandCodes.loreal
        : isMixMode && draftBlend.length === 1
          ? getSlotBrandCodes(draftBlend[0]).loreal
          : confirmedBrandCodes.loreal;
  const schwarzkopfNumber = isMultiDraft
    ? draftBlend.map((s, idx) => `${blendSummary.grams[idx]}g ${getSlotBrandCodes(s).schwarzkopf}`).join(" + ")
    : isEmptyMixState
      ? "—"
      : hasPreview
        ? previewBrandCodes.schwarzkopf
        : isMixMode && draftBlend.length === 1
          ? getSlotBrandCodes(draftBlend[0]).schwarzkopf
          : confirmedBrandCodes.schwarzkopf;
  const matrixNumber = isMultiDraft
    ? draftBlend.map((s, idx) => `${blendSummary.grams[idx]}g ${getSlotBrandCodes(s).matrix}`).join(" + ")
    : isEmptyMixState
      ? "—"
      : hasPreview
        ? previewBrandCodes.matrix
        : isMixMode && draftBlend.length === 1
          ? getSlotBrandCodes(draftBlend[0]).matrix
          : confirmedBrandCodes.matrix;

  const oppIccNumber = `${displayLevel}.${raySector.oppositeIccCode}`;
  const oppWellaNumber = `${displayLevel}/${raySector.oppositeWellaCode}`;
  const hasMixedLevels = isMultiDraft && draftBlend.some((slot) => slot.level !== previewLevel);

  const naturalHex = paletteColor("NATURAL");
  const naturalText = getContrastTextColor(naturalHex);
  const naturalSubText = naturalText === "#171717" ? "#525252" : "#e5e5e5";

  const filteredBrowserSectors = useMemo(() => {
    if (browserFilter === "ALL") return WHEEL_SECTORS;
    return WHEEL_SECTORS.filter((s) => s.family === browserFilter);
  }, [browserFilter]);

  const canAddToMix =
    hasPreview &&
    (safeEditingIdx !== null || alreadyInDraftIdx === -1);

  const mixPrimaryActionLabel = !hasPreview
    ? "Pick a Colour First"
    : safeEditingIdx !== null
      ? `Confirm #${safeEditingIdx + 1}`
      : draftBlend.length < 3
        ? alreadyInDraftIdx !== -1
          ? `Already #${alreadyInDraftIdx + 1}`
          : `Confirm & Add (${draftBlend.length + 1}/3)`
        : alreadyInDraftIdx !== -1
          ? `Already #${alreadyInDraftIdx + 1}`
          : `Confirm & Replace #${safeReplaceIdx + 1}`;

  return (
    <div
      className={`rounded-3xl border border-neutral-800 bg-neutral-900/90 p-4 sm:p-6 shadow-2xl space-y-5 ${className}`}
      suppressHydrationWarning
    >
      {/* 1. Header Bar: Title + Status + Mode Switch */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-neutral-800 pb-4">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <HeadingTooltip
              as="h2"
              description={
                isMixMode
                  ? "Tap a slice to preview, then press the ✓ tick to add and confirm your mix — no second apply step needed."
                  : "Tap any slice on the wheel to select and confirm your colour automatically."
              }
              className="text-lg sm:text-xl font-black text-white tracking-tight flex items-center gap-2"
            >
              <Palette className="h-5 w-5 text-amber-400 shrink-0" aria-hidden="true" /> Colour Wheel
            </HeadingTooltip>
            <span className="rounded-full bg-neutral-800 border border-neutral-700 px-2 py-0.5 text-[10px] font-mono font-bold text-neutral-300">
              24 Tones + Natural
            </span>
            {isMixMode && hasPreview ? (
              <span className="rounded-full bg-amber-500/20 border border-amber-400/50 px-2.5 py-0.5 text-[10px] font-black text-amber-300">
                ● Previewing — press ✓ to confirm
              </span>
            ) : isMixMode && draftBlend.length === 0 ? (
              <span className="rounded-full bg-amber-500/20 border border-amber-400/50 px-2.5 py-0.5 text-[10px] font-black text-amber-300">
                0/3 selected — pick colours
              </span>
            ) : (
              <span className="rounded-full bg-emerald-500/15 border border-emerald-500/40 px-2.5 py-0.5 text-[10px] font-black text-emerald-300">
                ✓ {isMixMode ? `${draftBlend.length}-colour mix confirmed` : justApplied ? "Confirmed" : "Auto-confirmed"}
              </span>
            )}
          </div>
        </div>

        <div
          role="group"
          aria-label="Colour Wheel Selection Mode"
          className="flex items-center gap-1 rounded-xl border border-neutral-800 bg-neutral-950 p-1 self-start md:self-auto shrink-0"
        >
          <button
            type="button"
            aria-pressed={!isMixMode}
            onClick={() => handleToggleMixMode(false)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
              !isMixMode
                ? "bg-amber-400 text-neutral-950 shadow-xs"
                : "text-neutral-300 hover:text-white hover:bg-neutral-800"
            }`}
          >
            <Target className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>1 Colour</span>
          </button>
          <button
            type="button"
            aria-pressed={isMixMode}
            onClick={() => handleToggleMixMode(true)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
              isMixMode
                ? "bg-amber-400 text-neutral-950 shadow-xs"
                : "text-neutral-300 hover:text-white hover:bg-neutral-800"
            }`}
          >
            <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Mix 2–3 {isMixMode ? `(${draftBlend.length}/3)` : ""}</span>
          </button>
        </div>
      </div>

      {/* 2. Depth Level Swatches (L1–L10) + Tone Intensity Bar */}
      <div className="rounded-2xl border border-neutral-800 bg-neutral-950/75 p-3.5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-neutral-300 uppercase tracking-wider">
              {isMixMode ? "Preview Depth:" : "Depth Level:"}
            </span>
            <span className="text-xs font-mono font-black text-amber-400">
              L{previewLevel} · {(LEVEL_METRICS[previewLevel] || LEVEL_METRICS[7]).name}
            </span>
            {hasMixedLevels && (
              <button
                type="button"
                onClick={handleSyncAllLevels}
                className="text-[11px] font-bold bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border border-neutral-700 px-2.5 py-0.5 rounded-lg cursor-pointer transition-colors"
              >
                Sync mix to L{previewLevel}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <div
              role="group"
              aria-label="Wheel Colour Display"
              className="flex items-center gap-1 rounded-xl border border-neutral-800 bg-neutral-900 p-0.5"
            >
              <button
                type="button"
                aria-pressed={wheelColorMode === "BRAND_PIGMENT"}
                onClick={() => setWheelColorMode("BRAND_PIGMENT")}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                  wheelColorMode === "BRAND_PIGMENT"
                    ? "bg-amber-400 text-neutral-950"
                    : "text-neutral-300 hover:text-white"
                }`}
                title="Pure vivid pigment colours like Wella, L'Oréal, and Schwarzkopf salon wheels"
              >
                Brand Wheel
              </button>
              <button
                type="button"
                aria-pressed={wheelColorMode === "HAIR_SHADE"}
                onClick={() => setWheelColorMode("HAIR_SHADE")}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                  wheelColorMode === "HAIR_SHADE"
                    ? "bg-amber-400 text-neutral-950"
                    : "text-neutral-300 hover:text-white"
                }`}
                title="Level-adjusted realistic hair shade colours"
              >
                Hair L{previewLevel}
              </button>
            </div>

            <div
              role="group"
              aria-label="Tone Intensity"
              className="flex items-center gap-1 rounded-xl border border-neutral-800 bg-neutral-900 p-0.5"
            >
              {INTENSITY_OPTIONS.map((opt) => {
                const active = previewIntensity === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleStageIntensity(opt.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      active
                        ? "bg-white text-neutral-950"
                        : "text-neutral-300 hover:text-white"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
          {([1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as UniversalLevel[]).map((lvl) => {
            const metric = LEVEL_METRICS[lvl];
            const isLvlSelected = previewLevel === lvl;
            const chipHex = lightPhotoShade(
              getHairPreviewShade({ level: lvl, primaryTone: "NATURAL" }),
              lightingMode
            ).base;
            return (
              <button
                key={lvl}
                type="button"
                aria-pressed={isLvlSelected}
                onClick={() => handleStageLevel(lvl)}
                className={`flex flex-col items-center justify-center gap-1 py-1.5 px-1 rounded-xl text-xs font-black transition-all cursor-pointer border ${
                  isLvlSelected
                    ? "bg-amber-400 text-neutral-950 border-amber-300 shadow-sm"
                    : "bg-neutral-900 text-neutral-300 border-neutral-800 hover:bg-neutral-800 hover:text-white"
                }`}
                title={`Level ${lvl} ${metric.name}`}
              >
                <span
                  className="inline-flex w-full max-w-[40px] rounded-[7px] bg-[#767676] p-[2px] border border-black/25"
                  aria-hidden="true"
                >
                  <span
                    className="h-3 w-full rounded-[5px] border border-black/25 block"
                    style={{ backgroundColor: chipHex, forcedColorAdjust: "none" }}
                  />
                </span>
                <span>L{lvl}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Main Studio Layout: Big Hero Wheel on Left | Ordered Control Stack on Right */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(340px,0.95fr)] gap-6 items-start">
        {/* LEFT COLUMN: Bigger 24-Colour Wheel + Quick Action Strip + Legend + Tone Browser */}
        <div className="flex flex-col items-center space-y-3.5">
          <div className="relative w-full max-w-[460px] aspect-square mx-auto select-none">
            <svg
              viewBox={`0 0 ${size} ${size}`}
              className="w-full h-full drop-shadow-[0_18px_36px_rgba(0,0,0,0.85)]"
            >
              <defs>
                <filter id="wheel-glow" x="-25%" y="-25%" width="150%" height="150%">
                  <feGaussianBlur stdDeviation="3.5" result="blur" />
                  <feComposite in="SourceGraphic" in2="blur" operator="over" />
                </filter>
              </defs>

              {/* Outer calibrated rim ring with degree ticks */}
              <circle
                cx={center}
                cy={center}
                r={outerRadius + 10}
                fill="none"
                stroke="#333333"
                strokeWidth="1.5"
              />
              {WHEEL_SECTORS.map((sec) => {
                const isMajor = sec.tier === "CORE";
                const starAnchor = BRAND_STAR_RIM_LABELS[sec.angleDeg];
                const rad = toRad(sec.angleDeg);
                const tIn = outerRadius + 6;
                const tOut = isMajor ? outerRadius + 14 : outerRadius + 11;
                const tx1 = round2(center + tIn * Math.cos(rad));
                const ty1 = round2(center + tIn * Math.sin(rad));
                const tx2 = round2(center + tOut * Math.cos(rad));
                const ty2 = round2(center + tOut * Math.sin(rad));
                const labelR = outerRadius + 24;
                const lx = round2(center + labelR * Math.cos(rad));
                const ly = round2(center + labelR * Math.sin(rad));
                return (
                  <g key={`tick-${sec.id}`} className="pointer-events-none">
                    <line
                      x1={tx1}
                      y1={ty1}
                      x2={tx2}
                      y2={ty2}
                      stroke={starAnchor ? starAnchor.color : isMajor ? "#737373" : "#404040"}
                      strokeWidth={starAnchor ? "2.5" : isMajor ? "2" : "1"}
                    />
                    {starAnchor ? (
                      <g>
                        <circle
                          cx={lx}
                          cy={ly}
                          r="10"
                          fill="#171717"
                          stroke={starAnchor.color}
                          strokeWidth="1.8"
                        />
                        <text
                          x={lx}
                          y={ly + 3.5}
                          textAnchor="middle"
                          fill={starAnchor.color}
                          fontSize="10"
                          fontWeight="900"
                          fontFamily="var(--font-inter), sans-serif"
                        >
                          {starAnchor.letter}
                        </text>
                      </g>
                    ) : (
                      isMajor && (
                        <text
                          x={lx}
                          y={ly + 3}
                          textAnchor="middle"
                          fill="#a3a3a3"
                          fontSize="9"
                          fontWeight="bold"
                          fontFamily="var(--font-inter), sans-serif"
                          style={{ fontVariantNumeric: "tabular-nums" }}
                        >
                          {sec.angleDeg}°
                        </text>
                      )
                    )}
                  </g>
                );
              })}

              {/* 24 Chromatic Sectors with 15° spacing */}
              {WHEEL_SECTORS.map((sector) => {
                const startAngle = sector.angleDeg - sectorAngle / 2;
                const endAngle = sector.angleDeg + sectorAngle / 2;
                const blendIdx = activeDisplayBlend.findIndex(
                  (item) => getSelectionSectorId(item) === sector.id
                );
                const isConfirmedOnSlice = blendIdx !== -1;
                const isPreviewed = previewSectorId === sector.id;
                const rOut = isPreviewed
                  ? outerRadius + 9
                  : isConfirmedOnSlice
                    ? outerRadius + 5
                    : outerRadius;

                const pathData = describeArc(
                  center,
                  center,
                  innerRadius,
                  rOut,
                  startAngle,
                  endAngle
                );

                const sectorColor = getWheelSliceColor(sector);
                const rad = toRad(sector.angleDeg);
                const badgeR = sector.tier === "CORE" ? coreBadgeRadius : midBadgeRadius;
                const bx = round2(center + badgeR * Math.cos(rad));
                const by = round2(center + badgeR * Math.sin(rad));
                const circleR = sector.tier === "CORE" ? 14 : 12;

                return (
                  <g
                    key={sector.id}
                    onClick={() => handleStageSector(sector.id)}
                    role="button"
                    tabIndex={0}
                    aria-label={`${getSectorDisplayName(sector, previewLevel)} (${previewLevel}.${sector.iccCode})${isPreviewed ? ", previewing" : ""}${isConfirmedOnSlice ? (isMultiDraft ? `, in mix slot ${blendIdx + 1}` : ", confirmed") : ""}`}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleStageSector(sector.id);
                      }
                    }}
                    className="cursor-pointer focus:outline-none"
                  >
                    <title>{`${getSectorDisplayName(sector, previewLevel)} (${previewLevel}.${sector.iccCode}) — click to preview`}</title>
                    <path
                      d={pathData}
                      fill={sectorColor}
                      stroke={
                        isPreviewed
                          ? "#fbbf24"
                          : isConfirmedOnSlice
                            ? "#ffffff"
                            : "#171717"
                      }
                      strokeWidth={isPreviewed ? "3.5" : isConfirmedOnSlice ? "2.5" : "1.2"}
                      strokeDasharray={isPreviewed && !isConfirmedOnSlice ? "6,3" : undefined}
                      opacity={isPreviewed || isConfirmedOnSlice ? 1 : 0.94}
                      className="hover:opacity-100 hover:brightness-115 transition-all duration-200 ease-out"
                    />

                    {/* Staggered reflect code badge (.3, .33, .4, etc.) */}
                    <circle
                      cx={bx}
                      cy={by}
                      r={circleR}
                      fill={isPreviewed ? "#fbbf24" : "#0a0a0a"}
                      fillOpacity={isPreviewed ? "0.98" : isConfirmedOnSlice ? "0.88" : "0.68"}
                      stroke={
                        isPreviewed
                          ? "#171717"
                          : isConfirmedOnSlice
                            ? "#ffffff"
                            : "#525252"
                      }
                      strokeWidth={isPreviewed || isConfirmedOnSlice ? "1.6" : "1"}
                    />
                    <text
                      x={bx}
                      y={by + 3.5}
                      textAnchor="middle"
                      fill={isPreviewed ? "#171717" : "#ffffff"}
                      fontSize={sector.tier === "CORE" ? "10" : "9"}
                      fontWeight="900"
                      fontFamily="var(--font-inter), sans-serif"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                      className="pointer-events-none select-none"
                    >
                      .{sector.iccCode}
                    </text>
                  </g>
                );
              })}

              {/* Blend Polygon & Neutralization Ray */}
              {isMultiDraft ? (
                <g className="pointer-events-none">
                  {blendPinCoords.length === 2 && (
                    <line
                      x1={blendPinCoords[0].lineX}
                      y1={blendPinCoords[0].lineY}
                      x2={blendPinCoords[1].lineX}
                      y2={blendPinCoords[1].lineY}
                      stroke="#fbbf24"
                      strokeWidth="2.2"
                      strokeDasharray="5,4"
                      opacity="0.9"
                    />
                  )}
                  {blendPinCoords.length === 3 && (
                    <polygon
                      points={blendPinCoords.map((p) => `${p.lineX},${p.lineY}`).join(" ")}
                      fill="rgba(251, 191, 36, 0.14)"
                      stroke="#fbbf24"
                      strokeWidth="2.2"
                      strokeDasharray="5,4"
                    />
                  )}

                  {!blendVector.isNeutralized && (
                    <>
                      <line
                        x1={actX}
                        y1={actY}
                        x2={oppX}
                        y2={oppY}
                        stroke="#ffffff"
                        strokeWidth="2"
                        strokeDasharray="5,5"
                        opacity="0.8"
                      />
                      <circle
                        cx={oppX}
                        cy={oppY}
                        r="7"
                        fill="none"
                        stroke="#38bdf8"
                        strokeWidth="2.0"
                        strokeDasharray="3,2.5"
                      />
                    </>
                  )}

                  <circle
                    cx={actX}
                    cy={actY}
                    r="10"
                    fill={resultantHex}
                    stroke="#fbbf24"
                    strokeWidth="2.5"
                    filter="url(#wheel-glow)"
                  />
                </g>
              ) : (
                showSingleRay && (
                  <g className="pointer-events-none">
                    <line
                      x1={actX}
                      y1={actY}
                      x2={oppX}
                      y2={oppY}
                      stroke="#ffffff"
                      strokeWidth="2.2"
                      strokeDasharray="5,5"
                      opacity="0.85"
                    />
                    <circle
                      cx={center}
                      cy={center}
                      r="5"
                      fill="#ffffff"
                      stroke="#fbbf24"
                      strokeWidth="2"
                    />
                    <circle
                      cx={oppX}
                      cy={oppY}
                      r="7.2"
                      fill="none"
                      stroke="#38bdf8"
                      strokeWidth="2.2"
                      strokeDasharray="3,2.5"
                    />
                  </g>
                )
              )}

              {/* Staged Preview Ring Indicator */}
              {previewPinCoord && (
                <g className="pointer-events-none">
                  <circle
                    cx={previewPinCoord.x}
                    cy={previewPinCoord.y}
                    r="8"
                    fill={previewShadeHex}
                    stroke="#fbbf24"
                    strokeWidth="3"
                    filter="url(#wheel-glow)"
                  />
                </g>
              )}

              {/* Confirmed single-colour tick marker when viewing a different preview */}
              {!isMultiDraft &&
                !isMixMode &&
                confirmedSectorId !== NATURAL_SECTOR_ID && (
                  (() => {
                    const cAng = SECTOR_ANGLE_LOOKUP[confirmedSectorId] ?? 0;
                    const cx = round2(center + (outerRadius - 14) * Math.cos(toRad(cAng)));
                    const cy = round2(center + (outerRadius - 14) * Math.sin(toRad(cAng)));
                    return (
                      <g className="pointer-events-none">
                        <circle
                          cx={cx}
                          cy={cy}
                          r="9.5"
                          fill="#10b981"
                          stroke="#ffffff"
                          strokeWidth="2"
                        />
                        <text
                          x={cx}
                          y={cy + 3.5}
                          textAnchor="middle"
                          fill="#052e16"
                          fontSize="11"
                          fontWeight="900"
                        >
                          ✓
                        </text>
                      </g>
                    );
                  })()
                )}

              {/* Center Circle: Natural Base (.0 / /0) */}
              <g
                onClick={() => handleStageSector(NATURAL_SECTOR_ID)}
                role="button"
                tabIndex={0}
                aria-label={`Natural Base .0${previewSectorId === NATURAL_SECTOR_ID ? ", previewing" : ""}`}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleStageSector(NATURAL_SECTOR_ID);
                  }
                }}
                className="cursor-pointer focus:outline-none"
              >
                <title>{`Natural Base (L${previewLevel}.0) — click to preview`}</title>
                <circle
                  cx={center}
                  cy={center}
                  r={innerRadius - 3}
                  fill={naturalHex}
                  stroke={
                    previewSectorId === NATURAL_SECTOR_ID
                      ? "#fbbf24"
                      : activeDisplayBlend.some(
                            (item) => getSelectionSectorId(item) === NATURAL_SECTOR_ID
                          )
                        ? "#ffffff"
                        : "#525252"
                  }
                  strokeWidth={
                    previewSectorId === NATURAL_SECTOR_ID
                      ? "3.5"
                      : activeDisplayBlend.some(
                            (item) => getSelectionSectorId(item) === NATURAL_SECTOR_ID
                          )
                        ? "3"
                        : "2"
                  }
                  className="hover:brightness-110 transition-all duration-200"
                />
                <text
                  x={center}
                  y={center - 14}
                  textAnchor="middle"
                  fill={naturalText}
                  fontSize="11"
                  fontWeight="900"
                  fontFamily="var(--font-inter), sans-serif"
                >
                  NATURAL
                </text>
                <text
                  x={center}
                  y={center + 4}
                  textAnchor="middle"
                  fill={naturalText}
                  fontSize="14"
                  fontWeight="900"
                  fontFamily="var(--font-inter), sans-serif"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {previewLevel}.0 / {previewLevel}/0
                </text>
                <text
                  x={center}
                  y={center + 20}
                  textAnchor="middle"
                  fill={naturalSubText}
                  fontSize="9"
                  fontWeight="bold"
                >
                  Pure Base
                </text>
                {!isMultiDraft && !isMixMode && confirmedSectorId === NATURAL_SECTOR_ID && (
                  <text
                    x={center}
                    y={center + 37}
                    textAnchor="middle"
                    fill="#10b981"
                    fontSize="12"
                    fontWeight="900"
                  >
                    ✓
                  </text>
                )}
              </g>

              {/* Numbered Slot Pins (1, 2, 3) rendered on top when mixing in Mix Mode */}
              {isMixMode &&
                draftBlend.length > 0 &&
                blendPinCoords.map((coord, idx) => (
                  <g key={`pin-${draftBlend[idx].id}`} className="pointer-events-none">
                    <circle
                      cx={coord.x}
                      cy={coord.y}
                      r="11.5"
                      fill={safeEditingIdx === idx ? "#fbbf24" : "#171717"}
                      stroke={safeEditingIdx === idx ? "#ffffff" : "#fbbf24"}
                      strokeWidth="2.2"
                    />
                    <text
                      x={coord.x}
                      y={coord.y + 4}
                      textAnchor="middle"
                      fill={safeEditingIdx === idx ? "#171717" : "#ffffff"}
                      fontSize="11"
                      fontWeight="900"
                      fontFamily="var(--font-inter), sans-serif"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      {idx + 1}
                    </text>
                  </g>
                ))}
            </svg>
          </div>

          {/* Floating Quick Confirm Bar directly beneath the wheel (great on mobile & desktop!) */}
          <div className="w-full max-w-[460px] rounded-2xl border border-neutral-800 bg-neutral-950/90 px-3.5 py-2.5 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              {isMixMode && !hasPreview ? (
                <>
                  <span
                    className="h-8 w-8 rounded-xl border border-dashed border-neutral-600 bg-neutral-900 flex items-center justify-center text-xs text-neutral-400 shrink-0"
                    aria-hidden="true"
                  >
                    +
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-black text-neutral-200 truncate">
                      {draftBlend.length === 0 ? "No colour selected yet" : `Selected ${draftBlend.length}/3 in mix`}
                    </p>
                    <p className="text-[10px] text-neutral-400 truncate">
                      {draftBlend.length < 3
                        ? "Tap a slice on the wheel to preview, then press ✓"
                        : `3/3 confirmed — tap a slice to replace #${safeReplaceIdx + 1}`}
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <span
                    className="inline-flex rounded-xl bg-[#767676] p-0.5 border border-neutral-500/60 shrink-0"
                    aria-hidden="true"
                  >
                    <span
                      className="h-7 w-7 rounded-[10px] border border-black/25 block"
                      style={{
                        backgroundColor: hasPreview ? previewShadeHex : confirmedSingleHex,
                        forcedColorAdjust: "none",
                      }}
                    />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-black text-white truncate">
                      {previewBrandCodes.icc} · {previewBrandCodes.name}
                    </p>
                    <p className="text-[10px] text-neutral-400 truncate">
                      {isMixMode
                        ? safeEditingIdx !== null
                          ? `Editing Slot #${safeEditingIdx + 1} — press ✓ to confirm`
                          : draftBlend.length < 3
                            ? "Previewing — press ✓ to add & confirm"
                            : `Previewing — press ✓ to replace #${safeReplaceIdx + 1}`
                        : "Confirmed automatically — tap any slice to change"}
                    </p>
                  </div>
                </>
              )}
            </div>

            {isMixMode && (hasPreview || safeEditingIdx !== null) && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={!canAddToMix}
                  onClick={handleCommitPreviewToMix}
                  aria-label={mixPrimaryActionLabel}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black transition-all ${
                    canAddToMix
                      ? "bg-emerald-400 hover:bg-emerald-300 text-neutral-950 cursor-pointer shadow-xs"
                      : "bg-neutral-800 text-neutral-400 cursor-not-allowed"
                  }`}
                >
                  <span aria-hidden="true">✓</span>
                  <span className="hidden sm:inline">
                    {safeEditingIdx !== null
                      ? `Confirm #${safeEditingIdx + 1}`
                      : draftBlend.length < 3
                        ? "Confirm"
                        : `Replace #${safeReplaceIdx + 1}`}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="Cancel preview"
                  onClick={() => {
                    setEditingSlotIdx(null);
                    setPreviewSectorId(null);
                  }}
                  className="h-8 w-8 rounded-xl border border-neutral-700 bg-neutral-900 hover:bg-neutral-800 text-xs font-bold text-neutral-300 flex items-center justify-center cursor-pointer"
                >
                  ✕
                </button>
              </div>
            )}
          </div>

          {/* Filterable Tone Name Browser (ARIA button + panel for reliable accessibility tree) */}
          <div className="w-full max-w-[460px] rounded-2xl border border-neutral-800/80 bg-neutral-950/60 px-3.5 py-2.5">
            <button
              type="button"
              aria-expanded={browserOpen}
              aria-controls="wheel-tone-browser-panel"
              onClick={() => setBrowserOpen((prev) => !prev)}
              className="w-full text-xs font-bold text-neutral-200 cursor-pointer select-none flex items-center justify-between"
            >
              <span>
                {wheelColorMode === "HAIR_SHADE"
                  ? `Browse Level ${previewLevel} hair shade names (25)`
                  : "Browse all 25 brand wheel pigments"}
              </span>
              <span className="text-[10px] text-neutral-400 font-normal">
                {browserOpen ? "Collapse ▲" : "Expand ▼"}
              </span>
            </button>
            {browserOpen && (
            <div id="wheel-tone-browser-panel" className="space-y-2.5 pt-3">
              <div className="flex items-center gap-1 flex-wrap" role="group" aria-label="Filter tones by warmth">
                {(["ALL", "WARM", "COOL", "NEUTRAL"] as BrowserFilter[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={browserFilter === f}
                    onClick={() => setBrowserFilter(f)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-black cursor-pointer transition-colors ${
                      browserFilter === f
                        ? "bg-amber-400 text-neutral-950"
                        : "bg-neutral-900 text-neutral-300 border border-neutral-800 hover:bg-neutral-800"
                    }`}
                  >
                    {f === "ALL" ? "All (25)" : f[0] + f.slice(1).toLowerCase()}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(browserFilter === "ALL" || browserFilter === "NEUTRAL") && (
                  <button
                    type="button"
                    aria-pressed={previewSectorId === NATURAL_SECTOR_ID}
                    onClick={() => handleStageSector(NATURAL_SECTOR_ID)}
                    className={`px-2.5 py-1 rounded-xl text-[10px] font-bold flex items-center gap-1.5 transition-all cursor-pointer border ${
                      previewSectorId === NATURAL_SECTOR_ID
                        ? "bg-amber-400 text-neutral-950 border-amber-300 font-black"
                        : "bg-neutral-900 text-neutral-200 border-neutral-800 hover:bg-neutral-800"
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full ring-1 ring-white/30"
                      style={{ backgroundColor: naturalHex }}
                    />
                    <span>
                      {wheelColorMode === "HAIR_SHADE"
                        ? getHairLevelShadeName(previewLevel, NATURAL_SECTOR_ID, "Natural")
                        : "Natural"}
                    </span>
                    <span className="font-mono text-[9px] opacity-80">
                      {wheelColorMode === "HAIR_SHADE" ? `${previewLevel}.0` : ".0"}
                    </span>
                  </button>
                )}
                {filteredBrowserSectors.map((s) => {
                  const isPrev = previewSectorId === s.id;
                  const chipColor = getWheelSliceColor(s);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={isPrev}
                      onClick={() => handleStageSector(s.id)}
                      className={`px-2.5 py-1 rounded-xl text-[10px] font-bold flex items-center gap-1.5 transition-all cursor-pointer border ${
                        isPrev
                          ? "bg-amber-400 text-neutral-950 border-amber-300 font-black"
                          : "bg-neutral-900 text-neutral-200 border-neutral-800 hover:bg-neutral-800"
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full ring-1 ring-white/30"
                        style={{ backgroundColor: chipColor }}
                      />
                      <span>
                        {wheelColorMode === "HAIR_SHADE"
                          ? getHairLevelShadeName(previewLevel, s.id, s.nameEn.split(" / ")[0])
                          : s.nameEn.split(" / ")[0]}
                      </span>
                      <span className="font-mono text-[9px] opacity-80">
                        {wheelColorMode === "HAIR_SHADE" ? `${previewLevel}.${s.iccCode}` : `.${s.iccCode}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Cleanly Arranged Control Stack */}
        <div className="space-y-4">
          {/* Card 1: Preview & Explicit Confirm / Add Action Card */}
          <div className="rounded-2xl border border-neutral-800 bg-neutral-950/85 p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-black text-neutral-300 uppercase tracking-wider">
                {isMixMode
                  ? safeEditingIdx !== null
                    ? `Editing Slot #${safeEditingIdx + 1}`
                    : hasPreview && simulatedAfterBlend
                      ? `Before / After Mix Preview`
                      : hasPreview
                        ? "Previewed Colour"
                        : isMultiDraft
                          ? `Mixed Colour Result (${draftBlend.length}/3)`
                          : draftBlend.length === 1
                            ? "Selected Colour (1/3)"
                            : "Previewed Colour"
                  : previewMatchesSingle
                    ? "Confirmed Colour"
                    : "Preview Colour"}
              </span>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-400 text-neutral-950 font-black text-[10px] font-mono">
                {isMixMode
                  ? hasPreview && simulatedAfterSummary
                    ? `~L${simulatedAfterSummary.level} AFTER`
                    : hasPreview
                      ? previewBrandCodes.icc
                      : draftBlend.length > 0
                        ? isMultiDraft
                          ? `~L${blendSummary.level} MIX`
                          : getSlotBrandCodes(draftBlend[0], wheelColorMode).icc
                        : "PICK"
                  : previewBrandCodes.icc}
              </span>
            </div>

            {/* Swatch Display */}
            {isMixMode && hasPreview && simulatedAfterBlend && simulatedAfterHex && simulatedAfterSummary ? (
              <div className="rounded-xl border border-neutral-800 overflow-hidden">
                {/* 50/50 Half Bifurcation: Current Made Colour vs After Selecting New Colour */}
                <div className="grid grid-cols-2 h-28 sm:h-32">
                  <div
                    className="relative p-2.5 flex flex-col justify-between"
                    style={{ backgroundColor: resultantHex, forcedColorAdjust: "none" }}
                  >
                    <span className="self-start rounded-md bg-black/75 px-1.5 py-0.5 text-[9px] font-black text-white uppercase">
                      {draftBlend.length === 1 ? "Current (#1)" : `Current (${draftBlend.length}/3)`}
                    </span>
                    <span className="self-start rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white border border-white/10">
                      {resultantHex.toUpperCase()}
                    </span>
                  </div>
                  <div
                    className="relative p-2.5 flex flex-col justify-between border-l-2 border-amber-400"
                    style={{ backgroundColor: simulatedAfterHex, forcedColorAdjust: "none" }}
                  >
                    <span className="self-start rounded-md bg-amber-400 px-1.5 py-0.5 text-[9px] font-black text-neutral-950 uppercase">
                      {safeEditingIdx !== null
                        ? `After Edit #${safeEditingIdx + 1}`
                        : draftBlend.length < 3
                          ? `After +${previewBrandCodes.icc}`
                          : `After Replace #${safeReplaceIdx + 1}`}
                    </span>
                    <span className="self-end rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white border border-white/10">
                      {simulatedAfterHex.toUpperCase()}
                    </span>
                  </div>
                </div>

                {/* Proportional ratio bar for the simulated AFTER mix */}
                <div className="flex h-3 w-full border-t border-black/40" aria-label="After mix colour proportions">
                  {simulatedAfterBlend.map((slot) => {
                    const segHex = lightPhotoShade(
                      getHairPreviewShade({
                        level: slot.level,
                        primaryTone: slot.tone,
                        secondaryTone: slot.secondaryTone,
                        intensity: previewIntensity,
                      }),
                      lightingMode
                    ).base;
                    return (
                      <div
                        key={`after-seg-${slot.id}`}
                        style={{
                          width: `${slot.percentage}%`,
                          backgroundColor: segHex,
                          forcedColorAdjust: "none",
                        }}
                        title={`${slot.percentage}% L${slot.level} ${getSlotBrandCodes(slot, wheelColorMode).name}`}
                      />
                    );
                  })}
                </div>

                <div className="px-3 py-2 bg-neutral-900/95 border-t border-neutral-800/80 space-y-1">
                  <p className="text-[11px] font-bold text-amber-300 flex items-center gap-1.5 flex-wrap">
                    <span
                      className="h-2.5 w-2.5 rounded-full ring-1 ring-white/40 inline-block shrink-0"
                      style={{ backgroundColor: previewShadeHex, forcedColorAdjust: "none" }}
                    />
                    <span>
                      Selected: {previewBrandCodes.icc} {getSectorDisplayName(previewSector, previewLevel)}
                    </span>
                  </p>
                  <p className="text-xs font-black text-white leading-snug">
                    After: {simulatedAfterBlend.map((s) => `${s.percentage}% ${getSlotBrandCodes(s, wheelColorMode).name}`).join(" + ")}
                  </p>
                </div>
              </div>
            ) : isMixMode && !hasPreview && draftBlend.length >= 1 ? (
              <div className="rounded-xl border border-neutral-800 overflow-hidden">
                <div
                  className="relative h-24 sm:h-28 w-full p-2.5 flex flex-col justify-between"
                  style={{ backgroundColor: resultantHex, forcedColorAdjust: "none" }}
                >
                  <span className="self-start rounded-md px-2 py-0.5 text-[9px] font-black uppercase bg-black/75 text-amber-300 border border-amber-400/30">
                    {isMultiDraft
                      ? `${draftBlend.length}-Colour Blend · ~L${blendSummary.level}`
                      : `L${draftBlend[0].level} · ${previewIntensity}`}
                  </span>
                  <span className="self-end rounded-md bg-black/75 px-2 py-0.5 font-mono text-[10px] font-bold text-white border border-white/15">
                    {resultantHex.toUpperCase()}
                  </span>
                </div>

                {/* Proportional ratio bar showing each mixed colour */}
                <div className="flex h-3 w-full border-t border-black/40" aria-label="Mix colour proportions">
                  {draftBlend.map((slot) => {
                    const segHex = lightPhotoShade(
                      getHairPreviewShade({
                        level: slot.level,
                        primaryTone: slot.tone,
                        secondaryTone: slot.secondaryTone,
                        intensity: previewIntensity,
                      }),
                      lightingMode
                    ).base;
                    return (
                      <div
                        key={`seg-${slot.id}`}
                        style={{
                          width: `${slot.percentage}%`,
                          backgroundColor: segHex,
                          forcedColorAdjust: "none",
                        }}
                        title={`${slot.percentage}% L${slot.level} ${getSlotBrandCodes(slot, wheelColorMode).name}`}
                      />
                    );
                  })}
                </div>

                <div className="px-3 py-2 bg-neutral-900/95 border-t border-neutral-800/80 space-y-1">
                  <p className="text-xs font-black text-white leading-snug">
                    {draftBlend
                      .map((s) => `${s.percentage}% ${getSlotBrandCodes(s, wheelColorMode).name}`)
                      .join(" + ")}
                  </p>
                  <p className="text-[11px] text-neutral-400">
                    {isMultiDraft
                      ? `Kubelka-Munk blended result (~L${blendSummary.level} · ${LEVEL_METRICS[blendSummary.level].name}) — confirmed automatically.`
                      : `Tap another slice on the wheel to preview before/after mix`}
                  </p>
                </div>
              </div>
            ) : isMixMode && !hasPreview ? (
              <div className="rounded-xl border border-dashed border-neutral-700 bg-neutral-900/60 h-24 sm:h-28 flex flex-col items-center justify-center text-center px-4">
                <Palette className="h-5 w-5 text-neutral-400" aria-hidden="true" />
                <p className="text-xs font-bold text-neutral-200 mt-1">
                  Start from scratch: tap any slice on the wheel
                </p>
                <p className="text-[10px] text-neutral-400 mt-0.5">
                  Nothing is added until you click ✓
                </p>
              </div>
            ) : (
            <>
              <div className="rounded-xl border border-neutral-600/60 bg-[#767676] p-1.5 overflow-hidden">
                <div className="rounded-lg overflow-hidden border border-black/30">
              {!isMixMode && !previewMatchesSingle ? (
                <div className="grid grid-cols-2 h-24 sm:h-28">
                  <div
                    className="relative p-2 flex flex-col justify-between"
                    style={{ backgroundColor: confirmedSingleHex, forcedColorAdjust: "none" }}
                  >
                    <span className="self-start rounded-md bg-black/75 px-1.5 py-0.5 text-[9px] font-black text-white uppercase">
                      Current
                    </span>
                    <span className="self-start rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                      {confirmedBrandCodes.icc}
                    </span>
                  </div>
                  <div
                    className="relative p-2 flex flex-col justify-between border-l-2 border-white/80"
                    style={{ backgroundColor: previewShadeHex, forcedColorAdjust: "none" }}
                  >
                    <span className="self-start rounded-md bg-neutral-950 px-1.5 py-0.5 text-[9px] font-black text-amber-300 uppercase">
                      New Preview
                    </span>
                    <span className="self-start rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                      {previewBrandCodes.icc} · {previewShadeHex.toUpperCase()}
                    </span>
                  </div>
                </div>
              ) : (
                /* Dual Proofing Swatch: flat D65/active-light chip (left) + linear hair strand preview (right) */
                <div className="grid grid-cols-2 h-24 sm:h-28 w-full">
                  <div
                    className="relative p-2 flex flex-col justify-between"
                    style={{
                      backgroundColor: isMixMode ? previewShadeHex : confirmedSingleHex,
                      forcedColorAdjust: "none",
                    }}
                  >
                    <span className="self-start rounded-md px-1.5 py-0.5 text-[9px] font-black uppercase bg-black/70 text-white">
                      {isMixMode ? `L${previewLevel} Flat` : "✓ Flat Ref"}
                    </span>
                    <span className="self-start rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white border border-white/15">
                      {(isMixMode ? previewShadeHex : confirmedSingleHex).toUpperCase()}
                    </span>
                  </div>
                  <div className="relative border-l border-black/30 overflow-hidden bg-neutral-900">
                    <HairPhotoSwatch
                      source={HAIR_PHOTOS[strandTexture]}
                      coily={strandTexture === "COILY"}
                      shade={lightPhotoShade(
                        getHairPreviewShade({
                          level: hasPreview ? previewLevel : selectedLevel,
                          primaryTone: hasPreview ? previewTone : selectedPrimaryTone,
                          secondaryTone: hasPreview ? previewSecondaryTone : selectedSecondaryTone,
                          intensity: hasPreview ? previewIntensity : intensity,
                        }),
                        lightingMode
                      )}
                      silver={getGreyFibreColor(lightingMode)}
                      className="block h-full w-full object-cover"
                    />
                    <span className="absolute top-2 right-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[9px] font-black uppercase text-white">
                      Strand
                    </span>
                    <span className="absolute bottom-2 right-2 rounded-md bg-black/70 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white/90 border border-white/15">
                      {lightingMode === "WARM" ? "3000K" : lightingMode === "COOL" ? "4000K" : "D65"}
                    </span>
                  </div>
                </div>
              )}
                </div>
              </div>

              {wheelColorMode === "BRAND_PIGMENT" && !isPreviewNatural && (
                <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl border border-neutral-800 bg-neutral-900/70 text-[10px] text-neutral-300">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="h-3 w-3 rounded-full border border-white/30 shrink-0"
                      style={{
                        backgroundColor: BRAND_WHEEL_PIGMENTS[hasPreview && previewSectorId ? previewSectorId : confirmedSectorId] ?? "#767676",
                        forcedColorAdjust: "none",
                      }}
                    />
                    <span>Pure wheel pigment</span>
                  </span>
                  <span aria-hidden="true" className="text-neutral-500">→</span>
                  <span className="inline-flex items-center gap-1.5 font-bold text-white">
                    <span
                      className="h-3 w-3 rounded-sm border border-white/30 shrink-0"
                      style={{ backgroundColor: isMixMode ? previewShadeHex : confirmedSingleHex, forcedColorAdjust: "none" }}
                    />
                    <span>Result on L{hasPreview ? previewLevel : selectedLevel} hair</span>
                  </span>
                </div>
              )}

              <div className="rounded-xl border border-neutral-800 overflow-hidden">
              <div className="px-3 py-2 bg-neutral-900/95 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-black text-white truncate">
                    {hasPreview
                      ? getSectorDisplayName(previewSector, previewLevel)
                      : getSectorDisplayName(findSectorById(confirmedSectorId), selectedLevel)}
                  </p>
                  <p className="text-[11px] text-neutral-400">
                    Level {previewLevel} · {LEVEL_METRICS[previewLevel].name} · {previewIntensity[0] + previewIntensity.slice(1).toLowerCase()} · 18% grey mat
                  </p>
                </div>
              </div>
              </div>
            </>
            )}

            {/* Mix 2-3 single-tick confirmation (no separate Apply Mix button!) */}
            {isMixMode && (
              <div className="space-y-2">
                {safeEditingIdx === null && draftBlend.length >= 3 && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-neutral-800 bg-neutral-900/80 px-3 py-2">
                    <span className="text-[11px] font-bold text-neutral-300">
                      Mix is full (3/3). Replace slot:
                    </span>
                    <div className="flex items-center gap-1" role="group" aria-label="Choose slot to replace">
                      {draftBlend.map((slot, idx) => (
                        <button
                          key={`rep-${slot.id}`}
                          type="button"
                          aria-pressed={safeReplaceIdx === idx}
                          onClick={() => setReplaceTargetIdx(idx)}
                          className={`h-7 px-2.5 rounded-lg text-xs font-black cursor-pointer transition-colors ${
                            safeReplaceIdx === idx
                              ? "bg-amber-400 text-neutral-950"
                              : "bg-neutral-950 text-neutral-300 border border-neutral-700 hover:bg-neutral-800"
                          }`}
                        >
                          #{idx + 1}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!canAddToMix}
                    onClick={handleCommitPreviewToMix}
                    className={`flex-1 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-black transition-all ${
                      canAddToMix
                        ? "bg-emerald-400 hover:bg-emerald-300 text-neutral-950 shadow-sm cursor-pointer"
                        : "bg-neutral-800 text-neutral-400 cursor-not-allowed"
                    }`}
                  >
                    <span aria-hidden="true">✓</span>
                    <span>{mixPrimaryActionLabel}</span>
                  </button>
                  {(hasPreview || safeEditingIdx !== null) && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSlotIdx(null);
                        setPreviewSectorId(null);
                      }}
                      className="rounded-xl border border-neutral-700 bg-neutral-900 hover:bg-neutral-800 px-3.5 py-2.5 text-xs font-bold text-neutral-200 cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Card 2: Mix Bowl Builder (only in Mix 2-3 Mode) */}
          {isMixMode && (
            <div className="rounded-2xl border border-neutral-800 bg-neutral-950/85 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {draftBlend.length > 0 ? (
                    <span
                      className="h-6 w-6 rounded-lg border border-white/25 shrink-0"
                      style={{ backgroundColor: resultantHex, forcedColorAdjust: "none" }}
                      aria-hidden="true"
                    />
                  ) : (
                    <span
                      className="h-6 w-6 rounded-lg border border-dashed border-neutral-600 bg-neutral-900 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0">
                    <span className="text-[11px] font-black text-amber-300 uppercase tracking-wider block">
                      Mix Bowl ({draftBlend.length}/3)
                    </span>
                    <span className="text-[10px] font-mono text-neutral-400 truncate block">
                      {draftBlend.length === 0
                        ? "Empty — select colours from the wheel"
                        : `Result ~L${blendSummary.level} · ${resultantHex.toUpperCase()}`}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1 flex-wrap justify-end">
                  {draftBlend.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearMix}
                      className="px-2 py-0.5 rounded-md bg-neutral-900 hover:bg-rose-950/70 border border-neutral-700 hover:border-rose-500/40 text-[10px] font-bold text-neutral-300 hover:text-rose-200 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                  {draftBlend.length === 2 &&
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
                  {draftBlend.length === 3 &&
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
                </div>
              </div>

              <div className="space-y-2">
                {draftBlend.map((slot, idx) => {
                  const codes = getSlotBrandCodes(slot, wheelColorMode);
                  const slotHex = lightPhotoShade(
                    getHairPreviewShade({
                      level: slot.level,
                      primaryTone: slot.tone,
                      secondaryTone: slot.secondaryTone,
                      intensity: previewIntensity,
                    }),
                    lightingMode
                  ).base;
                  const maxSliderPct = draftBlend.length === 2 ? 90 : 80;
                  const isEditingThis = safeEditingIdx === idx;

                  return (
                    <div
                      key={slot.id}
                      className={`rounded-xl border p-2.5 space-y-2 transition-colors ${
                        isEditingThis
                          ? "border-amber-400 bg-amber-500/10"
                          : "border-neutral-800 bg-neutral-900/80"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`h-5 w-5 rounded-full border text-[10px] font-black flex items-center justify-center shrink-0 ${
                              isEditingThis
                                ? "bg-amber-400 border-white text-neutral-950"
                                : "bg-neutral-950 border-amber-400 text-amber-300"
                            }`}
                          >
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
                            {([1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as UniversalLevel[]).map((lvl) => (
                              <option key={lvl} value={lvl}>
                                L{lvl} · {LEVEL_METRICS[lvl].name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-xs font-mono font-black text-white">
                            {slot.percentage}%
                          </span>
                          <span className="text-[10px] font-mono text-emerald-300">
                            {blendSummary.grams[idx]}g
                          </span>
                          <button
                            type="button"
                            aria-label={`Change colour in slot ${idx + 1} (${codes.name})`}
                            onClick={() => handleStageSlotEdit(idx)}
                            className={`h-6 px-1.5 rounded-lg border text-[10px] font-bold flex items-center justify-center cursor-pointer ${
                              isEditingThis
                                ? "bg-amber-400 text-neutral-950 border-amber-300"
                                : "border-neutral-700 bg-neutral-950 hover:bg-neutral-800 text-neutral-200"
                            }`}
                            title="Change this colour on the wheel"
                          >
                            <Pencil className="h-3 w-3 shrink-0" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove ${codes.name} from mix`}
                            onClick={() => handleRemoveSlot(slot.id)}
                            className="h-6 w-6 rounded-lg border border-neutral-700 bg-neutral-950 hover:bg-rose-950 hover:border-rose-500/50 text-xs font-bold text-neutral-300 hover:text-rose-200 flex items-center justify-center cursor-pointer"
                          >
                            ×
                          </button>
                        </div>
                      </div>

                      {isMultiDraft && (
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
                          className="block w-full min-w-0 h-5 cursor-pointer accent-amber-400"
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              {draftBlend.length === 0 && (
                <p className="text-[11px] text-neutral-300 bg-neutral-900/70 border border-dashed border-neutral-700 rounded-xl px-3 py-3 text-center">
                  No colours in your mix yet. Tap a slice on the wheel and press <strong>✓ Confirm &amp; Add</strong>.
                </p>
              )}

              {draftBlend.length === 1 && (
                <p className="text-[11px] text-amber-200/90 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
                  Tap 1–2 more slices and press <strong>✓ Confirm &amp; Add</strong> — that tick confirms the whole mix.
                </p>
              )}

              {draftBlend.length >= 2 && (
                <p className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-3 py-2 font-semibold">
                  ✓ {draftBlend.length}-colour mix confirmed — adjust sliders or add/replace with ✓.
                </p>
              )}
            </div>
          )}

          {/* Card 3: Brand Shade Codes */}
          <div className="rounded-2xl border border-neutral-800 bg-neutral-950/85 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-neutral-400 uppercase tracking-wider">
                <Hash className="h-3.5 w-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                <span>Brand Shade Codes</span>
              </span>
              <span className="text-[10px] font-mono text-neutral-400">
                Matrix: <strong className="text-neutral-200">{matrixNumber}</strong>
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
              <div className="rounded-xl border border-neutral-800/80 bg-neutral-900/90 p-2">
                <span className="text-[9px] text-neutral-400 font-bold block uppercase">Universal</span>
                <span className={`${isMultiDraft ? "text-[11px]" : "text-sm"} font-black font-mono text-white block mt-0.5 break-words`}>{iccNumber}</span>
              </div>
              <div className="rounded-xl border border-neutral-800/80 bg-neutral-900/90 p-2">
                <span className="text-[9px] text-amber-400 font-bold block uppercase">Wella</span>
                <span className={`${isMultiDraft ? "text-[11px]" : "text-sm"} font-black font-mono text-amber-300 block mt-0.5 break-words`}>{wellaNumber}</span>
              </div>
              <div className="rounded-xl border border-neutral-800/80 bg-neutral-900/90 p-2">
                <span className="text-[9px] text-sky-400 font-bold block uppercase">L&apos;Oréal</span>
                <span className={`${isMultiDraft ? "text-[11px]" : "text-sm"} font-black font-mono text-sky-300 block mt-0.5 break-words`}>{lorealNumber}</span>
              </div>
              <div className="rounded-xl border border-neutral-800/80 bg-neutral-900/90 p-2">
                <span className="text-[9px] text-neutral-300 font-bold block uppercase">Schwarzkopf</span>
                <span className={`${isMultiDraft ? "text-[11px]" : "text-sm"} font-black font-mono text-neutral-100 block mt-0.5 break-words`}>{schwarzkopfNumber}</span>
              </div>
            </div>
          </div>

          {/* Card 4: Neutralization & Underlying Pigment (NRP) */}
          <details className="rounded-2xl border border-amber-500/25 bg-amber-500/5 p-4">
            <summary className="flex items-center justify-between text-xs font-bold text-amber-300 cursor-pointer select-none">
              <span className="flex items-center gap-1.5">
                <Scale className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Neutralization &amp; Underlying Pigment (NRP)</span>
              </span>
              <span className="font-mono text-[10px] text-neutral-300 bg-neutral-900 px-2 py-0.5 rounded border border-neutral-700">
                {isEmptyMixState
                  ? "Pick a colour"
                  : isMultiDraft && blendVector.isNeutralized
                    ? "Balanced .0"
                    : `Counter: ${oppIccNumber}`}
              </span>
            </summary>

            <div className="space-y-2.5 pt-3">
              {isEmptyMixState ? (
                <div className="rounded-xl border border-neutral-800 bg-neutral-950/90 p-2 text-center text-xs text-neutral-400">
                  Select a colour on the wheel to see its exact 180° neutralizing tone.
                </div>
              ) : isMultiDraft && blendVector.isNeutralized ? (
                <div className="rounded-xl border border-emerald-500/30 bg-neutral-950/90 p-2 text-center font-mono text-xs text-emerald-300 font-bold">
                  Complementary tones cancel out → Neutralized toward {displayLevel}.0 Natural Base
                </div>
              ) : (
                <div className="rounded-xl border border-neutral-800 bg-neutral-950/90 p-2 text-center font-mono text-xs flex items-center justify-center gap-1.5 flex-wrap">
                  <span className="text-amber-400 font-bold">
                    {isMultiDraft ? `Mix (~${raySector.nameEn.split(" / ")[0]} ${activeAngle}°)` : `${previewBrandCodes.icc} (${raySector.nameEn.split(" / ")[0]} ${activeAngle}°)`}
                  </span>
                  <span className="text-neutral-400">+</span>
                  <span className="text-sky-400 font-bold">
                    {oppIccNumber} ({raySector.oppositeNameEn.split(" / ")[0]} {oppositeAngle}°)
                  </span>
                  <span className="text-neutral-400">=</span>
                  <span className="text-emerald-400 font-bold">
                    {displayLevel}.0 (Neutral)
                  </span>
                </div>
              )}

              <p className="text-[11px] text-neutral-300 leading-relaxed">
                {isMultiDraft && blendVector.isNeutralized
                  ? "Selected colours sit across opposing sides of the wheel, cancelling excess warmth/coolness into a balanced natural tone."
                  : isPreviewNatural
                    ? "Natural base contains complete primary pigment balance. No counteracting reflect required."
                    : raySector.neutralizesWhatEn}
              </p>

              <div className="pt-2 border-t border-neutral-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 text-neutral-300">
                  <Dna className="h-3.5 w-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                  <span>NRP: <strong className="text-white">{levelMetric.eupName}</strong></span>
                </span>
                <span className="font-mono text-[10px] text-sky-400">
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
