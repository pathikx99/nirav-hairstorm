/**
 * Visual Colorimetry & CIEDE2000 Parity Test
 * Compiles and executes the live production TypeScript service (hairColorimetryService.ts)
 * directly against physical spectrophotometer measurements.
 */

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

before(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hairstorm-colorimetry-'));
  const files = ['services/hairColorimetryService.ts'];

  for (const rel of files) {
    const srcPath = path.join(frontendDir, rel);
    const source = fs.readFileSync(srcPath, 'utf8');
    const out = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
      fileName: srcPath,
    });
    const outPath = path.join(tmpDir, rel.replace(/\.ts$/, '.js'));
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, out.outputText, 'utf8');
  }

  hairColorimetry = require(path.join(tmpDir, 'services/hairColorimetryService.js'));
});

after(() => {
  if (tmpDir && fs.existsSync(tmpDir)) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Production Bradford metamerism & lightness monotonicity behave physically', () => {
  const {
    TONE_CURVES,
    applyMetamerism,
    ciede2000Hex,
    estimateIlluminantShiftDeltaE,
    hexToCielab,
  } = hairColorimetry;

  // 1. Natural level curve L* must strictly increase from Level 1 to Level 10
  let prevL = -1;
  for (let lvl = 1; lvl <= 10; lvl++) {
    const [L] = hexToCielab(TONE_CURVES.NATURAL.levels[lvl].base);
    assert.ok(L > prevL, `Level ${lvl} L* (${L.toFixed(2)}) must exceed Level ${lvl - 1} (${prevL.toFixed(2)})`);
    prevL = L;
  }

  // 2. Live Bradford metamerism under DAYLIGHT, WARM (3000K), and COOL (4000K LED)
  const testHexes = [
    TONE_CURVES.GOLD.levels[7].base,
    TONE_CURVES.COPPER.levels[7].base,
    TONE_CURVES.ASH.levels[6].base,
    TONE_CURVES.ASH.levels[8].base,
    TONE_CURVES.NATURAL.levels[5].base,
  ];

  for (const hex of testHexes) {
    assert.equal(applyMetamerism(hex, 'DAYLIGHT'), hex);

    const warmHex = applyMetamerism(hex, 'WARM');
    const coolHex = applyMetamerism(hex, 'COOL');
    const warmDe = estimateIlluminantShiftDeltaE(hex, 'WARM');
    const coolDe = estimateIlluminantShiftDeltaE(hex, 'COOL');

    assert.ok(warmDe >= 0.4 && warmDe <= 12.0, `Unexpected WARM shift ΔE00=${warmDe} for ${hex}`);
    assert.ok(coolDe >= 0.4 && coolDe <= 12.0, `Unexpected COOL shift ΔE00=${coolDe} for ${hex}`);
    assert.ok(ciede2000Hex(warmHex, coolHex) > 0.8, `WARM (${warmHex}) and COOL (${coolHex}) should diverge noticeably`);
  }
});

test('Production TONE_CURVES & compound blend match physical spectrophotometric measurements (CIEDE2000 <= 1.0)', () => {
  const swatchesPath = path.resolve(frontendDir, '../data/validation/physical_swatches.json');
  const data = JSON.parse(fs.readFileSync(swatchesPath, 'utf8'));
  const { TONE_CURVES, getHairPreviewShade, hexToCielab, ciede2000Lab } = hairColorimetry;

  const deltaEs = [];

  for (const s of data.swatches) {
    let modelHex;
    if (s.secondary_tone) {
      // Compound tone swatch (e.g. 7/43 Red-Gold): use production primary+secondary curve blend
      modelHex = getHairPreviewShade({
        level: s.uhcr_level,
        primaryTone: s.primary_tone,
        secondaryTone: s.secondary_tone,
      }).base;
    } else {
      const curve = TONE_CURVES[s.primary_tone];
      assert.ok(curve, `Missing TONE_CURVES entry for ${s.primary_tone}`);
      const swatchEntry = curve.levels[s.uhcr_level];
      assert.ok(swatchEntry, `Missing level ${s.uhcr_level} in ${s.primary_tone}`);
      modelHex = swatchEntry.base;
    }

    const [cL, ca, cb] = hexToCielab(modelHex);
    const t = s.cielab;
    const dE00 = ciede2000Lab(t.l_star, t.a_star, t.b_star, cL, ca, cb);
    deltaEs.push(dE00);

    assert.ok(
      dE00 <= 1.0,
      `Swatch ${s.swatch_id} (${s.shade_name}) CIEDE2000=${dE00.toFixed(3)} exceeds 1.0`
    );
  }

  const meanDe00 = deltaEs.reduce((a, b) => a + b, 0) / deltaEs.length;
  assert.ok(meanDe00 <= 0.35, `Mean physical CIEDE2000 (${meanDe00.toFixed(3)}) exceeds 0.35`);
});

test('cielabD65ToHex round-trips accurately and getDisplayedHairColor applies no darkening bias', () => {
  const { TONE_CURVES, cielabD65ToHex, hexToCielab, ciede2000Lab, getDisplayedHairColor } = hairColorimetry;

  for (const tone of ['NATURAL', 'GOLD', 'COPPER', 'RED', 'VIOLET', 'ASH']) {
    for (const lvl of [2, 4, 6, 8, 10]) {
      const hex = TONE_CURVES[tone].levels[lvl].base;
      const [L, a, b] = hexToCielab(hex);
      const roundTripped = cielabD65ToHex(L, a, b);
      const [L2, a2, b2] = hexToCielab(roundTripped);
      const err = ciede2000Lab(L, a, b, L2, a2, b2);
      assert.ok(err <= 0.5, `Round-trip CIEDE2000=${err.toFixed(3)} too high for ${tone} L${lvl} (${hex} -> ${roundTripped})`);
      assert.equal(getDisplayedHairColor(hex, 'DAYLIGHT', false), hex);
    }
  }
});
