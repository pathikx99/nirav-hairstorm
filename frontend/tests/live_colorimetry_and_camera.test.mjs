import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const ts = require('typescript');

let tmpDir;
let hairColorimetry;
let hairSteps;
let clientHairPhoto;

before(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hairstorm-ts-test-'));
  const filesToCompile = [
    'services/hairShadeReferences.ts',
    'services/hairColorimetryService.ts',
    'services/hairStepsService.ts',
    'services/clientHairPhotoService.ts',
    'context/AppContext.tsx',
  ];

  // Minimal TSX/TS transpile to CJS in tmpDir so live frontend services execute directly in Node
  for (const rel of filesToCompile) {
    const srcPath = path.join(frontendDir, rel);
    const source = fs.readFileSync(srcPath, 'utf8');
    const out = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
      },
      fileName: srcPath,
    });
    const outPath = path.join(tmpDir, rel.replace(/\.tsx?$/, '.js'));
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, out.outputText, 'utf8');
  }

  hairColorimetry = require(path.join(tmpDir, 'services/hairColorimetryService.js'));
  hairSteps = require(path.join(tmpDir, 'services/hairStepsService.js'));
  clientHairPhoto = require(path.join(tmpDir, 'services/clientHairPhotoService.js'));
});

after(() => {
  if (tmpDir && fs.existsSync(tmpDir)) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Bradford Chromatic Adaptation & OKLab round-trip accuracy', () => {
  const hex = '#ab6440'; // Level 7 Copper
  const [okL, okA, okB] = hairColorimetry.hexToOklab(hex);
  const roundTrip = hairColorimetry.oklabToHex(okL, okA, okB);
  const rtDelta = hairColorimetry.ciede2000Hex(hex, roundTrip);
  assert.ok(rtDelta < 0.8, `OKLab roundtrip ΔE00 should be < 0.8, got ${rtDelta}`);

  const day = hairColorimetry.applyMetamerism(hex, 'DAYLIGHT');
  assert.equal(day, hex);
  const warm = hairColorimetry.applyMetamerism(hex, 'WARM');
  const cool = hairColorimetry.applyMetamerism(hex, 'COOL');
  assert.notEqual(warm, day);
  assert.notEqual(cool, day);

  const dWarm = hairColorimetry.estimateIlluminantShiftDeltaE(hex, 'WARM');
  const dCool = hairColorimetry.estimateIlluminantShiftDeltaE(hex, 'COOL');
  assert.ok(dWarm > 0.5 && dWarm < 18, `Warm 3000K shift should be realistic ΔE00, got ${dWarm}`);
  assert.ok(dCool > 0.5 && dCool < 18, `Cool 4000K shift should be realistic ΔE00, got ${dCool}`);
});

test('Hair steps developer lift and grey blending match backend engine rules', () => {
  const baseAssessment = {
    market: 'IN',
    history: {
      has_allergy_history: false,
      patch_test_completed_48h: true,
      scalp_condition: 'normal',
      previous_chemical_services: [],
      has_metallic_salts_or_henna: false,
      has_sodium_hydroxide_relaxer: false,
    },
    roots: {
      region: 'ROOTS',
      observed_level: 5,
      existing_artificial_colour: false,
      grey_percentage: 0,
      porosity: 'NORMAL',
      condition: 'HEALTHY',
      is_on_scalp: true,
    },
    mid_lengths: {
      region: 'MID_LENGTHS',
      observed_level: 5,
      existing_artificial_colour: false,
      grey_percentage: 0,
      porosity: 'NORMAL',
      condition: 'HEALTHY',
      is_on_scalp: false,
    },
    ends: {
      region: 'ENDS',
      observed_level: 5,
      existing_artificial_colour: false,
      grey_percentage: 0,
      porosity: 'NORMAL',
      condition: 'HEALTHY',
      is_on_scalp: false,
    },
  };

  // +2 Virgin lift (5 -> 7) must specify 30 Vol (9%) matching FormulationEngine
  const lift2 = hairSteps.calculateHairAchievementPlan(baseAssessment, {
    universal_level: 7,
    primary_tone: 'GOLD',
  });
  assert.equal(lift2.steps[0].developerRequired, '30 Vol (9%)');

  // 40% Grey -> 1/3 (33%) Natural Base rule
  const grey35Assessment = {
    ...baseAssessment,
    roots: { ...baseAssessment.roots, grey_percentage: 40 },
  };
  const plan35 = hairSteps.calculateHairAchievementPlan(grey35Assessment, {
    universal_level: 7,
    primary_tone: 'GOLD',
  });
  assert.ok(plan35.safetyAlerts.some((a) => a.en.includes('1/3 (33%)')));

  // 70% Grey -> 1/2 (50%) Natural Base + 20 Vol (6%)
  const grey70Assessment = {
    ...baseAssessment,
    roots: { ...baseAssessment.roots, grey_percentage: 70 },
  };
  const plan70 = hairSteps.calculateHairAchievementPlan(grey70Assessment, {
    universal_level: 7,
    primary_tone: 'GOLD',
  });
  assert.equal(plan70.steps[0].developerRequired, '20 Vol (6%)');
  assert.ok(plan70.safetyAlerts.some((a) => a.en.includes('1/2 (50%)')));
});

test('CIE L* photo level mapping and white-balance neutral calibration accuracy', () => {
  // Verify calibrated CIE L* -> Universal Level mapping
  assert.equal(clientHairPhoto.cielabLStarToUniversalLevel(12), 1);
  assert.equal(clientHairPhoto.cielabLStarToUniversalLevel(50), 7);
  assert.equal(clientHairPhoto.cielabLStarToUniversalLevel(81), 10);

  // Linearized sRGB luminance monotonically increases Universal Level
  const darkLvl = clientHairPhoto.luminanceToUniversalLevel(24);
  const midLvl = clientHairPhoto.luminanceToUniversalLevel(115);
  const brightLvl = clientHairPhoto.luminanceToUniversalLevel(215);
  assert.ok(darkLvl < midLvl && midLvl < brightLvl);

  // Synthetic 100x100 ImageData: warm incandescent color cast over neutral-brown hair + white reference patch
  const width = 100;
  const height = 100;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      // Neutral paper reference patch at top-left (x < 12, y < 12) tinted by warm 3000K cast
      if (x < 12 && y < 12) {
        data[idx] = 240;
        data[idx + 1] = 205;
        data[idx + 2] = 165;
        data[idx + 3] = 255;
      } else {
        // Textured Level 5 hair strands in center crown with vertical strand ripple
        const ripple = (x % 3) * 8;
        data[idx] = Math.min(255, 118 + ripple);
        data[idx + 1] = Math.min(255, 86 + ripple);
        data[idx + 2] = Math.min(255, 58 + ripple);
        data[idx + 3] = 255;
      }
    }
  }
  const fakeImgData = { width, height, data };
  const seg = clientHairPhoto.segmentHairFromImageData(fakeImgData);
  assert.ok(seg.hairPixelCount > 500, `Expected textured hair mask pixels, got ${seg.hairPixelCount}`);

  const uncal = clientHairPhoto.analyzeHairFromImageData(fakeImgData, seg.hairMask, seg.hairBounds);
  assert.equal(uncal.whiteBalanceStatus, 'UNCALIBRATED');
  assert.ok(uncal.lightingWarning && uncal.lightingWarning.includes('Uncalibrated'));

  const cal = clientHairPhoto.analyzeHairFromImageData(fakeImgData, seg.hairMask, seg.hairBounds, {
    whiteBalanceCardRoi: { x: 6, y: 6, radius: 4 },
    hasReferenceCard: true,
  });
  assert.equal(cal.whiteBalanceStatus, 'CALIBRATED');
  assert.ok(cal.roots.confidence > uncal.roots.confidence, 'Calibrated photo must carry higher confidence');
  // Blue channel gain should boost (> 1.0) and red channel attenuate (< 1.0) to cancel warm 3000K cast
  assert.ok(cal.neutralGain[2] > 1.1 && cal.neutralGain[0] < 0.95);
});

test('Multi-zone hairStepsService and buildPlanFromFormulation align 1:1 on complex Cases 3, 9, 10', () => {
  const baseHistory = {
    has_allergy_history: false,
    patch_test_completed_48h: true,
    scalp_condition: 'normal',
    previous_chemical_services: ['bleach'],
    has_metallic_salts_or_henna: false,
    has_sodium_hydroxide_relaxer: false,
  };

  // Case 3: Roots=5, Mids=8, Ends=10 -> Target 5 must trigger zonal repigmentation filler
  const case3Plan = hairSteps.calculateHairAchievementPlan(
    {
      market: 'IN',
      history: baseHistory,
      roots: { region: 'ROOTS', observed_level: 5, existing_artificial_colour: false, grey_percentage: 0, porosity: 'NORMAL', condition: 'HEALTHY', is_on_scalp: true },
      mid_lengths: { region: 'MID_LENGTHS', observed_level: 8, existing_artificial_colour: true, grey_percentage: 0, porosity: 'HIGH', condition: 'MODERATELY_DAMAGED', is_on_scalp: false },
      ends: { region: 'ENDS', observed_level: 10, existing_artificial_colour: true, grey_percentage: 0, porosity: 'HIGH', condition: 'MODERATELY_DAMAGED', is_on_scalp: false },
    },
    { universal_level: 5, primary_tone: 'GOLD', secondary_tone: 'NATURAL' },
  );
  assert.equal(case3Plan.actionType, 'REPIGMENTATION_DARKEN');
  assert.ok(case3Plan.steps[0].titleEn.includes('Filler') || case3Plan.steps[0].titleEn.includes('Repigmentation'));

  // Case 9: Hard Water must prepend Chelation Pre-Treatment
  const case9Plan = hairSteps.calculateHairAchievementPlan(
    {
      market: 'IN',
      history: { ...baseHistory, has_hard_water: true, previous_chemical_services: ['hard water'] },
      roots: { region: 'ROOTS', observed_level: 6, existing_artificial_colour: false, grey_percentage: 0, porosity: 'NORMAL', condition: 'HEALTHY', is_on_scalp: true },
      mid_lengths: { region: 'MID_LENGTHS', observed_level: 8, existing_artificial_colour: true, grey_percentage: 0, porosity: 'HIGH', condition: 'MODERATELY_DAMAGED', is_on_scalp: false },
      ends: { region: 'ENDS', observed_level: 9, existing_artificial_colour: true, grey_percentage: 0, porosity: 'HIGH', condition: 'MODERATELY_DAMAGED', is_on_scalp: false },
    },
    { universal_level: 8, primary_tone: 'GOLD', secondary_tone: 'COPPER' },
  );
  assert.ok(case9Plan.steps[0].titleEn.includes('Chelation') || case9Plan.steps[0].titleEn.includes('Metal Detox'));

  // Case 10: Severely Damaged Ends deposit-only must NEVER emit Bleach Cleansing
  const case10Plan = hairSteps.calculateHairAchievementPlan(
    {
      market: 'IN',
      history: baseHistory,
      roots: { region: 'ROOTS', observed_level: 6, existing_artificial_colour: false, grey_percentage: 0, porosity: 'NORMAL', condition: 'HEALTHY', is_on_scalp: true },
      mid_lengths: { region: 'MID_LENGTHS', observed_level: 7, existing_artificial_colour: true, grey_percentage: 0, porosity: 'HIGH', condition: 'MODERATELY_DAMAGED', is_on_scalp: false },
      ends: { region: 'ENDS', observed_level: 8, existing_artificial_colour: true, grey_percentage: 0, porosity: 'HIGH', condition: 'SEVERELY_DAMAGED', is_on_scalp: false },
    },
    { universal_level: 7, primary_tone: 'NATURAL', secondary_tone: 'GOLD' },
  );
  assert.equal(case10Plan.isBleachRequired, false);
  assert.ok(!case10Plan.steps.some((s) => /bleach/i.test(s.titleEn)));

  // buildPlanFromFormulation must mirror live backend stage products/developers verbatim
  const synced = hairSteps.buildPlanFromFormulation(
    null,
    { universal_level: 7, primary_tone: 'NATURAL', secondary_tone: 'GOLD' },
    {
      formulation_id: 'f1',
      status: 'REQUIRES_PROFESSIONAL_REVIEW',
      market: 'IN',
      engine_version: '1.0',
      service_classification: 'MULTI_STAGE_PROCESS',
      shared_regional_formulation: false,
      safety_checks: [],
      warnings: [],
      missing_information: [],
      predicted_result: { confidence: 'HIGH', guarantee_disclaimer: 'Test' },
      source_references: [],
      chemical_equivalence: 'NOT_ESTABLISHED',
      evaluated_at: '2026-12-11T00:00:00Z',
      stages: [
        {
          stage_number: 1,
          service_type: 'LIFTING',
          stage_description: 'Stage 1 — Bowl 1 (Roots)',
          target_regions: ['ROOTS'],
          products: [{ product_type: 'SHADE', product_name: '7/03', shade_code: '7/03', parts: 1, weight_grams: 60 }],
          developer: { developer_name: 'Welloxon 6%', concentration_percent: 6, volume_in_vol: 20, parts: 1, weight_grams: 60 },
          mixing_ratio_text: '1:1',
          development_time_minutes: 35,
          development_time_range: '30-35 min',
          heat_permitted: false,
          application_instructions: 'Apply to roots.',
          rules_applied: [],
          source_document_references: [],
        },
      ],
      regions: [],
    },
  );
  assert.equal(synced.steps.length, 1);
  assert.ok(synced.steps[0].instructionEn.includes('7/03 (60g)'));
  assert.equal(synced.steps[0].developerRequired, '20 Vol (6%)');
});
