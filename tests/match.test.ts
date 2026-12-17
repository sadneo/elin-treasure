// Regression on the real screenshots (needs assets/Elin_Global_Map.png and public/mask.png: `npm run assets`).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildReference } from '../src/core/match.ts';
import { findCircle, findParchment, normalizeParchment, PARCH_H, PARCH_W } from '../src/core/parchment.ts';
import { analyze } from '../src/core/pipeline.ts';
import { loadImage, loadMask } from '../scripts/node-image.ts';

const ready = existsSync('assets/Elin_Global_Map.png') && existsSync('public/mask.png');
const answers = JSON.parse(readFileSync('test-maps/answers.json', 'utf8')).maps as Record<string, { tile: [number, number] }>;
const shots = readdirSync('test-maps').filter(f => f.endsWith('.png')).sort();

describe('parchment', () => {
  for (const f of shots) it(`finds the parchment and centered circle in ${f}`, () => {
    const img = loadImage(`test-maps/${f}`), box = findParchment(img)!;
    expect(box).toBeTruthy();
    expect([box.w, box.h]).toEqual([PARCH_W, PARCH_H]);
    const c = findCircle(normalizeParchment(img, box).parch)!;
    expect(Math.abs(c.x - 286.5)).toBeLessThan(3);
    expect(Math.abs(c.y - 181)).toBeLessThan(3);
  });
});

describe.skipIf(!ready)('matching', () => {
  const ref = ready ? buildReference(loadImage('assets/Elin_Global_Map.png')) : null!;
  const { mask } = ready ? loadMask('public/mask.png') : { mask: null! };
  for (const [f, a] of Object.entries(answers)) it(`locates ${f} at ${a.tile}`, () => {
    const r = analyze(loadImage(`test-maps/${f}`), mask, ref).result;
    expect([r.candidates[0].tileX, r.candidates[0].tileY]).toEqual(a.tile);
    expect(r.confidence).toBe('high');
    expect(r.ms).toBeLessThan(1500);
  });
});
