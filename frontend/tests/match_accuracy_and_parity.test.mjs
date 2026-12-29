/**
 * Canonical Match % Formula & Per-Tube Swatch Contract Parity Test.
 * Verifies frontend `deltaEToMatchPercent` matches backend `delta_e00_to_match_int` bit-for-bit.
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
let matchAccuracy;

before(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hairstorm-match-acc-'));
  const srcPath = path.join(frontendDir, 'services/matchAccuracy.ts');
  const source = fs.readFileSync(srcPath, 'utf8');
  const out = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: srcPath,
  });
  const outPath = path.join(tmpDir, 'matchAccuracy.js');
  fs.writeFileSync(outPath, out.outputText, 'utf8');
  matchAccuracy = require(outPath);
});

after(() => {
  if (tmpDir && fs.existsSync(tmpDir)) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('deltaEToMatchPercent matches backend perceptual curve exactly with no exact-code override', () => {
  const { deltaEToMatchPercent } = matchAccuracy;
  assert.equal(deltaEToMatchPercent(null), null);
  assert.equal(deltaEToMatchPercent(undefined), null);
  assert.equal(deltaEToMatchPercent(0.0), 100);
  assert.equal(deltaEToMatchPercent(0.04), 100);
  // No unfair exact override: exact=true at ΔE00=0.8 must still equal 97% (same as non-exact)
  assert.equal(deltaEToMatchPercent(0.8, { exact: true }), 97);
  assert.equal(deltaEToMatchPercent(0.8, { exact: false }), 97);
  assert.equal(deltaEToMatchPercent(1.0), 96);
  assert.equal(deltaEToMatchPercent(2.0), 90);
  assert.equal(deltaEToMatchPercent(3.5), 78);
  assert.equal(deltaEToMatchPercent(5.0), 67);
  assert.equal(deltaEToMatchPercent(8.0), 49);
  assert.equal(deltaEToMatchPercent(12.0), 33);

  // Strictly non-increasing
  let prev = 100;
  for (const de of [0.0, 0.1, 0.5, 1.0, 2.0, 3.5, 5.0, 8.0, 12.0, 20.0]) {
    const pct = deltaEToMatchPercent(de);
    assert.ok(pct !== null && pct <= prev, `Expected monotonic decrease at ΔE00=${de}, got ${pct} > ${prev}`);
    prev = pct;
  }
});
