/**
 * Unit tests for 2-3 Colour Wheel Blending, Kubelka-Munk pigment mixing,
 * percentage ratio rebalancing, and resultant neutralization vectors.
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
let wheelBlend;

before(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hairstorm-wheel-blend-'));
  const files = [
    'services/hairColorimetryService.ts',
    'services/wheelBlendService.ts',
  ];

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
  wheelBlend = require(path.join(tmpDir, 'services/wheelBlendService.js'));
});

after(() => {
  if (tmpDir && fs.existsSync(tmpDir)) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('toggleWheelBlendSelection supports 1 -> 2 -> 3 colours, removal, and 3rd-slot swap', () => {
  const { toggleWheelBlendSelection } = wheelBlend;

  const first = [{ id: 'sector-copper', level: 7, tone: 'COPPER', secondaryTone: null, percentage: 100 }];

  // Removing the only selection keeps it intact
  const stillOne = toggleWheelBlendSelection(first, first[0], 3);
  assert.equal(stillOne.length, 1);
  assert.equal(stillOne[0].percentage, 100);

  // Adding 2nd colour yields 50 / 50
  const two = toggleWheelBlendSelection(
    first,
    { id: 'sector-gold', level: 7, tone: 'GOLD', secondaryTone: null },
    3
  );
  assert.equal(two.length, 2);
  assert.deepEqual(two.map((s) => s.percentage), [50, 50]);

  // Adding 3rd colour yields 34 / 33 / 33
  const three = toggleWheelBlendSelection(
    two,
    { id: 'sector-violet', level: 7, tone: 'VIOLET', secondaryTone: null },
    3
  );
  assert.equal(three.length, 3);
  assert.deepEqual(three.map((s) => s.percentage), [34, 33, 33]);
  assert.equal(three.reduce((a, b) => a + b.percentage, 0), 100);

  // Adding 4th colour swaps the 3rd slot while keeping 3 items summing to 100
  const swapped = toggleWheelBlendSelection(
    three,
    { id: 'sector-ash', level: 7, tone: 'ASH', secondaryTone: null },
    3
  );
  assert.equal(swapped.length, 3);
  assert.equal(swapped[2].id, 'sector-ash');
  assert.equal(swapped.reduce((a, b) => a + b.percentage, 0), 100);

  // Toggling an existing colour removes it and rebalances remaining to 100
  const backToTwo = toggleWheelBlendSelection(
    swapped,
    { id: 'sector-gold', level: 7, tone: 'GOLD', secondaryTone: null },
    3
  );
  assert.equal(backToTwo.length, 2);
  assert.equal(backToTwo.reduce((a, b) => a + b.percentage, 0), 100);
});

test('setWheelBlendSlotPercentage always sums to 100 with >= 10% per colour', () => {
  const { setWheelBlendSlotPercentage } = wheelBlend;

  const three = [
    { id: 'sector-copper', level: 7, tone: 'COPPER', secondaryTone: null, percentage: 34 },
    { id: 'sector-gold', level: 7, tone: 'GOLD', secondaryTone: null, percentage: 33 },
    { id: 'sector-violet', level: 7, tone: 'VIOLET', secondaryTone: null, percentage: 33 },
  ];

  // Try extreme slider value (95% on 3-colour mix should clamp to 80%)
  const adjusted = setWheelBlendSlotPercentage(three, 0, 95);
  assert.equal(adjusted[0].percentage, 80);
  assert.ok(adjusted[1].percentage >= 10 && adjusted[2].percentage >= 10);
  assert.equal(adjusted.reduce((a, b) => a + b.percentage, 0), 100);

  // Moderate slider value
  const mid = setWheelBlendSlotPercentage(three, 1, 50);
  assert.equal(mid[1].percentage, 50);
  assert.equal(mid.reduce((a, b) => a + b.percentage, 0), 100);
});

test('computeWheelBlendVector resolves intermediate angle and 180-degree complementary cancellation', () => {
  const { computeWheelBlendVector } = wheelBlend;
  const angles = {
    'sector-gold': 0,
    'sector-copper': 60,
    'sector-ash': 240,
    'sector-violet': 180,
  };

  // Equal 50/50 Gold (0°) + Copper (60°) -> 30° Amber, opposite 210°
  const amber = computeWheelBlendVector(
    [
      { id: 'sector-gold', level: 7, tone: 'GOLD', secondaryTone: null, percentage: 50 },
      { id: 'sector-copper', level: 7, tone: 'COPPER', secondaryTone: null, percentage: 50 },
    ],
    angles
  );
  assert.equal(amber.isNeutralized, false);
  assert.equal(amber.resultantAngleDeg, 30);
  assert.equal(amber.oppositeAngleDeg, 210);

  // Equal 50/50 Copper (60°) + Ash (240°) -> neutralized at center
  const cancelled = computeWheelBlendVector(
    [
      { id: 'sector-copper', level: 7, tone: 'COPPER', secondaryTone: null, percentage: 50 },
      { id: 'sector-ash', level: 7, tone: 'ASH', secondaryTone: null, percentage: 50 },
    ],
    angles
  );
  assert.equal(cancelled.isNeutralized, true);
});

test('mixHairShades & summarizeWheelBlend compute Kubelka-Munk blended shade and 60g bowl formula', () => {
  const { getHairPreviewShade, ciede2000Hex } = hairColorimetry;
  const { summarizeWheelBlend, toBlendShadeSpecs } = wheelBlend;

  const mix = [
    { id: 'sector-copper', level: 7, tone: 'COPPER', secondaryTone: null, percentage: 50 },
    { id: 'sector-gold', level: 7, tone: 'GOLD', secondaryTone: null, percentage: 30 },
    { id: 'sector-violet', level: 8, tone: 'VIOLET', secondaryTone: null, percentage: 20 },
  ];

  const summary = summarizeWheelBlend(mix, 'STANDARD', 60);
  assert.equal(summary.isMultiBlend, true);
  assert.equal(summary.primaryTone, 'COPPER');
  assert.equal(summary.secondaryTone, 'GOLD');
  assert.equal(summary.grams.reduce((a, b) => a + b, 0), 60);
  assert.deepEqual(summary.grams, [30, 18, 12]);
  assert.match(summary.notes, /Custom Wheel Mix \(60g\):/);

  const blendedShade = getHairPreviewShade({
    level: summary.level,
    primaryTone: summary.primaryTone,
    secondaryTone: summary.secondaryTone,
    blendShades: toBlendShadeSpecs(mix, 'STANDARD'),
  });
  const pureCopper = getHairPreviewShade({ level: 7, primaryTone: 'COPPER' });
  const pureViolet = getHairPreviewShade({ level: 8, primaryTone: 'VIOLET' });

  // Blended shade should lie measurably distinct from its extremes
  assert.ok(ciede2000Hex(blendedShade.base, pureCopper.base) > 1.0);
  assert.ok(ciede2000Hex(blendedShade.base, pureViolet.base) > 2.0);
});

test('multi-level wheel blending supports same tone at different levels and independent slot level updates', () => {
  const {
    makeBlendSelectionId,
    setWheelBlendSlotLevel,
    toggleWheelBlendSelection,
    computeWheelBlendVector,
    summarizeWheelBlend,
  } = wheelBlend;

  const l5Copper = {
    id: makeBlendSelectionId('sector-copper', 5),
    sectorId: 'sector-copper',
    level: 5,
    tone: 'COPPER',
    secondaryTone: null,
    percentage: 100,
  };

  // Add same tone (Copper) at Level 9 -> both should coexist as 2 distinct colours
  const twoLevels = toggleWheelBlendSelection(
    [l5Copper],
    {
      id: makeBlendSelectionId('sector-copper', 9),
      sectorId: 'sector-copper',
      level: 9,
      tone: 'COPPER',
      secondaryTone: null,
    },
    3
  );
  assert.equal(twoLevels.length, 2);
  assert.equal(twoLevels[0].level, 5);
  assert.equal(twoLevels[1].level, 9);

  // Add Level 3 Gold as 3rd colour
  const threeLevels = toggleWheelBlendSelection(
    twoLevels,
    {
      id: makeBlendSelectionId('sector-gold', 3),
      sectorId: 'sector-gold',
      level: 3,
      tone: 'GOLD',
      secondaryTone: null,
    },
    3
  );
  assert.equal(threeLevels.length, 3);
  assert.deepEqual(threeLevels.map((s) => s.level), [5, 9, 3]);

  // Adjust slot 1's level independently from L9 -> L8
  const updatedSlot = setWheelBlendSlotLevel(threeLevels, 1, 8);
  assert.equal(updatedSlot[1].level, 8);
  assert.equal(updatedSlot[0].level, 5);
  assert.equal(updatedSlot[2].level, 3);

  const vector = computeWheelBlendVector(updatedSlot, {
    'sector-copper': 60,
    'sector-gold': 0,
  });
  assert.equal(vector.isNeutralized, false);

  const summary = summarizeWheelBlend(updatedSlot, 'STANDARD', 60);
  assert.equal(summary.level, 5); // weighted round(5*0.34 + 8*0.33 + 3*0.33) = round(5.33) = 5
  assert.match(summary.notes, /L5 COPPER.*L8 COPPER.*L3 GOLD/);
});

test('replaceWheelBlendSlot updates any slot safely and areWheelBlendsEqual detects draft changes', () => {
  const {
    makeBlendSelectionId,
    replaceWheelBlendSlot,
    areWheelBlendsEqual,
    setWheelBlendSlotPercentage,
  } = wheelBlend;

  const initial = [
    {
      id: makeBlendSelectionId('sector-copper', 7),
      sectorId: 'sector-copper',
      level: 7,
      tone: 'COPPER',
      secondaryTone: null,
      percentage: 50,
    },
    {
      id: makeBlendSelectionId('sector-gold', 8),
      sectorId: 'sector-gold',
      level: 8,
      tone: 'GOLD',
      secondaryTone: null,
      percentage: 30,
    },
    {
      id: makeBlendSelectionId('sector-violet', 9),
      sectorId: 'sector-violet',
      level: 9,
      tone: 'VIOLET',
      secondaryTone: null,
      percentage: 20,
    },
  ];

  // Replace slot #1 (middle slot) preserving its 30% share and keeping total 100%
  const replacedMiddle = replaceWheelBlendSlot(initial, 1, {
    id: makeBlendSelectionId('sector-blue', 6),
    sectorId: 'sector-blue',
    level: 6,
    tone: 'BLUE',
    secondaryTone: null,
  });
  assert.equal(replacedMiddle.length, 3);
  assert.equal(replacedMiddle[1].tone, 'BLUE');
  assert.equal(replacedMiddle[1].level, 6);
  assert.equal(replacedMiddle[1].percentage, 30);
  assert.equal(replacedMiddle[0].tone, 'COPPER');
  assert.equal(replacedMiddle[2].tone, 'VIOLET');
  assert.equal(replacedMiddle.reduce((s, item) => s + item.percentage, 0), 100);
  assert.equal(areWheelBlendsEqual(initial, replacedMiddle), false);

  // Replacing slot #2 with an existing sector+level produces a collision-safe id
  const collisionSafe = replaceWheelBlendSlot(initial, 2, {
    id: makeBlendSelectionId('sector-copper', 7),
    sectorId: 'sector-copper',
    level: 7,
    tone: 'COPPER',
    secondaryTone: null,
  });
  assert.notEqual(collisionSafe[0].id, collisionSafe[2].id);
  assert.equal(new Set(collisionSafe.map((i) => i.id)).size, 3);

  // Percentage change marks blend as unequal; matching clone is equal
  const cloned = initial.map((item) => ({ ...item }));
  assert.equal(areWheelBlendsEqual(initial, cloned), true);
  const adjustedPct = setWheelBlendSlotPercentage(initial, 0, 60);
  assert.equal(areWheelBlendsEqual(initial, adjustedPct), false);
});

test('getSalonShadeCode differentiates standalone BLUE (7/11) from ASH (7/1)', () => {
  const { getSalonShadeCode } = hairColorimetry;
  assert.equal(getSalonShadeCode(7, 'BLUE', null).code, '7/11');
  assert.equal(getSalonShadeCode(7, 'ASH', null).code, '7/1');
  assert.equal(getSalonShadeCode(7, 'ASH', 'BLUE').code, '7/1');
  assert.equal(getSalonShadeCode(7, 'BLUE', 'GREEN').code, '7/17');
});

test('HairColourWheel universal badge uses slash notation matching getSalonShadeCode', () => {
  const src = fs.readFileSync(
    path.join(frontendDir, 'components', 'visual', 'HairColourWheel.tsx'),
    'utf8'
  );
  assert.match(src, /icc:\s*`\$\{level\}\/0`/);
  assert.match(src, /icc:\s*`\$\{level\}\/\$\{sec\.iccCode\}`/);
  // Brand-specific L'Oréal dot format stays preserved
  assert.match(src, /loreal:\s*`\$\{level\}\.\$\{sec\.lorealCode\}`/);
});

test('HairColourWheel maps COPPER/GOLD and RED/GOLD to .43 sector-honey-copper and syncs strandTexture', () => {
  const src = fs.readFileSync(
    path.join(frontendDir, 'components', 'visual', 'HairColourWheel.tsx'),
    'utf8'
  );
  assert.match(src, /\(tone === "COPPER" \|\| tone === "RED"\) && secondaryTone === "GOLD"/);
  assert.match(src, /sector-honey-copper/);
  assert.match(src, /source=\{HAIR_PHOTOS\[strandTexture\]\}/);
  assert.match(src, /coily=\{strandTexture === "COILY"\}/);
});
