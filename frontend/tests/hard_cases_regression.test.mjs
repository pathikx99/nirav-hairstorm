import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');

let tmpDir;
let hairColorimetry;
let hairSteps;
let wheelBlend;
let storage;

before(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hairstorm-hard-fe-'));
  const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  for (const rel of [
    'types/uhcr.ts',
    'services/consultationStorage.ts',
    'services/hairColorimetryService.ts',
    'services/hairStepsService.ts',
    'services/wheelBlendService.ts',
  ]) {
    const srcPath = path.join(frontendDir, rel);
    const out = ts.transpileModule(fs.readFileSync(srcPath, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
      fileName: srcPath,
    });
    const outPath = path.join(tmpDir, rel.replace(/\.tsx?$/, '.js'));
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, out.outputText, 'utf8');
  }
  storage = require(path.join(tmpDir, 'services/consultationStorage.js'));
  hairColorimetry = require(path.join(tmpDir, 'services/hairColorimetryService.js'));
  hairSteps = require(path.join(tmpDir, 'services/hairStepsService.js'));
  wheelBlend = require(path.join(tmpDir, 'services/wheelBlendService.js'));
});

after(() => {
  if (tmpDir) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('All 140 Tone x Level shades remain strictly OKLab L*-monotonic', () => {
  const tones = [
    'NATURAL', 'ASH', 'BLUE', 'GREEN', 'VIOLET', 'PEARL', 'BEIGE',
    'GOLD', 'YELLOW', 'COPPER', 'ORANGE', 'RED', 'MAHOGANY', 'PINK',
  ];
  for (const tone of tones) {
    let prevL = -1;
    for (let lvl = 1; lvl <= 10; lvl++) {
      const res = hairColorimetry.computeHairColorimetry(lvl, tone, null);
      assert.match(res.baseHex, /^#[0-9a-f]{6}$/i);
      const [L] = hairColorimetry.hexToOklab(res.baseHex);
      assert.ok(L > prevL, `${tone}-${lvl} L=${L} <= prev ${prevL}`);
      prevL = L;
    }
  }
});

test('Wheel blend rejects NaN/out-of-range percentages while preserving 100% invariant', () => {
  const base = [
    { id: 's1@L7', sectorId: 's1', level: 7, tone: 'COPPER', secondaryTone: null, percentage: 50 },
    { id: 's2@L7', sectorId: 's2', level: 7, tone: 'GOLD', secondaryTone: null, percentage: 50 },
  ];
  const rNaN = wheelBlend.setWheelBlendSlotPercentage(base, 0, Number.NaN);
  assert.ok(rNaN.every((x) => Number.isFinite(x.percentage) && x.percentage >= 10));
  assert.equal(rNaN.reduce((s, x) => s + x.percentage, 0), 100);
});

test('hairStepsService flags henna variants and permed multi-stage lift safely', () => {
  const plan = hairSteps.calculateHairAchievementPlan(
    {
      market: 'IN',
      history: {
        has_allergy_history: false,
        patch_test_completed_48h: true,
        scalp_condition: 'normal',
        previous_chemical_services: ['black henna'],
        has_metallic_salts_or_henna: false,
        has_sodium_hydroxide_relaxer: false,
      },
      roots: { region: 'ROOTS', observed_level: 3, existing_artificial_colour: false, grey_percentage: 0, porosity: 'NORMAL', condition: 'HEALTHY', is_on_scalp: true },
      mid_lengths: { region: 'MID_LENGTHS', observed_level: 3, existing_artificial_colour: false, grey_percentage: 0, porosity: 'NORMAL', condition: 'HEALTHY', is_on_scalp: false },
      ends: { region: 'ENDS', observed_level: 3, existing_artificial_colour: false, grey_percentage: 0, porosity: 'NORMAL', condition: 'HEALTHY', is_on_scalp: false },
    },
    { universal_level: 8, primary_tone: 'ASH', secondary_tone: null, tone_intensity: 'STANDARD' }
  );
  assert.ok(plan.safetyAlerts.some((a) => a.severity === 'BLOCKED'));
});

test('hairStepsService blocks permanent wave and relaxer string synonyms', () => {
  const planPerm = hairSteps.calculateHairAchievementPlan(
    {
      market: 'IN',
      history: {
        has_allergy_history: false,
        patch_test_completed_48h: true,
        scalp_condition: 'normal',
        previous_chemical_services: ['permanent wave'],
        has_metallic_salts_or_henna: false,
        has_sodium_hydroxide_relaxer: false,
      },
      roots: { region: 'ROOTS', observed_level: 4, existing_artificial_colour: false, grey_percentage: 0, porosity: 'NORMAL', condition: 'HEALTHY', is_on_scalp: true },
      mid_lengths: { region: 'MID_LENGTHS', observed_level: 4, existing_artificial_colour: false, grey_percentage: 0, porosity: 'NORMAL', condition: 'HEALTHY', is_on_scalp: false },
      ends: { region: 'ENDS', observed_level: 4, existing_artificial_colour: false, grey_percentage: 0, porosity: 'NORMAL', condition: 'HEALTHY', is_on_scalp: false },
    },
    { universal_level: 8, primary_tone: 'ASH', secondary_tone: null, tone_intensity: 'STANDARD' }
  );
  assert.ok(planPerm.safetyAlerts.some((a) => a.severity === 'BLOCKED'));

  const planRelaxer = hairSteps.calculateHairAchievementPlan(
    {
      market: 'IN',
      history: {
        has_allergy_history: false,
        patch_test_completed_48h: true,
        scalp_condition: 'normal',
        previous_chemical_services: ['relaxer'],
        has_metallic_salts_or_henna: false,
        has_sodium_hydroxide_relaxer: false,
      },
      roots: { region: 'ROOTS', observed_level: 4, existing_artificial_colour: false, grey_percentage: 0, porosity: 'NORMAL', condition: 'HEALTHY', is_on_scalp: true },
      mid_lengths: { region: 'MID_LENGTHS', observed_level: 4, existing_artificial_colour: false, grey_percentage: 0, porosity: 'NORMAL', condition: 'HEALTHY', is_on_scalp: false },
      ends: { region: 'ENDS', observed_level: 4, existing_artificial_colour: false, grey_percentage: 0, porosity: 'NORMAL', condition: 'HEALTHY', is_on_scalp: false },
    },
    { universal_level: 7, primary_tone: 'GOLD', secondary_tone: null, tone_intensity: 'STANDARD' }
  );
  assert.ok(planRelaxer.safetyAlerts.some((a) => a.severity === 'BLOCKED'));

  const planUni = hairSteps.calculateHairAchievementPlan(
    {
      market: 'IN',
      history: {
        has_allergy_history: false,
        patch_test_completed_48h: true,
        scalp_condition: 'normal',
        previous_chemical_services: ['h\u200benna', '\uff50\uff45\uff52\uff4d'],
        has_metallic_salts_or_henna: false,
        has_sodium_hydroxide_relaxer: false,
      },
      roots: { region: 'ROOTS', observed_level: 3, existing_artificial_colour: false, grey_percentage: 0, porosity: 'NORMAL', condition: 'HEALTHY', is_on_scalp: true },
      mid_lengths: { region: 'MID_LENGTHS', observed_level: 3, existing_artificial_colour: false, grey_percentage: 0, porosity: 'NORMAL', condition: 'HEALTHY', is_on_scalp: false },
      ends: { region: 'ENDS', observed_level: 3, existing_artificial_colour: false, grey_percentage: 0, porosity: 'NORMAL', condition: 'HEALTHY', is_on_scalp: false },
    },
    { universal_level: 8, primary_tone: 'ASH', secondary_tone: null, tone_intensity: 'STANDARD' }
  );
  assert.ok(planUni.safetyAlerts.some((a) => a.severity === 'BLOCKED'));

  const vecDefault = wheelBlend.computeWheelBlendVector([
    { id: 'RED@7', sectorId: 'RED', level: 7, tone: 'RED', secondaryTone: null, percentage: 100 },
  ]);
  assert.equal(typeof vecDefault.magnitude, 'number');
});

test('Saved consultations must contain valid zones, safety history and target', () => {
  for (const bad of [null, '{', '[]', '{}', '[{"bad":true}]']) {
    assert.equal(storage.readAssessment(bad), null);
    assert.equal(storage.readTarget(bad), null);
  }
  const zone = region => ({
    region, observed_level: 7, grey_percentage: 0, existing_artificial_colour: true,
    condition: 'SEVERELY_DAMAGED', porosity: 'NORMAL', is_on_scalp: region === 'ROOTS',
  });
  const assessment = {
    market: 'IN', roots: zone('ROOTS'), mid_lengths: zone('MID_LENGTHS'), ends: zone('ENDS'),
    history: {
      has_allergy_history: false, patch_test_completed_48h: false,
      has_metallic_salts_or_henna: true, has_sodium_hydroxide_relaxer: false,
      scalp_condition: 'normal', previous_chemical_services: [],
    },
  };
  assert.deepEqual(storage.readAssessment(JSON.stringify(assessment)), assessment);
  for (const patch of [{ history: {} }, { ends: null }, { roots: zone('ENDS') },
    { roots: { ...assessment.roots, observed_level: 11 } }]) {
    assert.equal(storage.readAssessment(JSON.stringify({ ...assessment, ...patch })), null);
  }
  const target = { universal_level: 7, primary_tone: 'ASH', tone_intensity: 'STANDARD' };
  assert.deepEqual(storage.readTarget(JSON.stringify(target)), target);
  assert.equal(storage.readTarget(JSON.stringify({ ...target, primary_tone: 'bad' })), null);
});

test('Malformed blends, invalid technique and unsafe notes cannot reach the renderer', () => {
  const gold = { id: 'gold', level: 7, tone: 'GOLD', percentage: 60 };
  const ash = { id: 'ash', level: 7, tone: 'ASH', percentage: 40 };
  assert.deepEqual(storage.readBlend(JSON.stringify([gold, ash])), [gold, ash]);
  for (const patch of [{ id: 'gold' }, { level: 0 }, { level: 7.2 }, { tone: 'bad' },
    { secondaryTone: {} }, { percentage: 10 }, { sectorId: [] }]) {
    assert.deepEqual(storage.readBlend(JSON.stringify([gold, { ...ash, ...patch }])), []);
  }
  assert.deepEqual(storage.readBlend('[{"bad":true}]'), []);
  assert.equal(storage.readTechnique('ROOT_TOUCH_UP'), 'ROOT_TOUCH_UP');
  assert.equal(storage.readTechnique('invalid'), null);
  assert.equal(storage.readTarget(JSON.stringify({
    universal_level: 7, primary_tone: 'ASH', tone_intensity: 'STANDARD', notes: {},
  })), null);
});
