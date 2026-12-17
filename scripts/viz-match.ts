// For each screenshot: parchment (top) vs the matched reference area scaled ×1.75 (bottom),
// red cross at the treasure. Writes out/match-<name>.png.
import { readdirSync } from 'node:fs';
import { crop, resize } from '../src/core/image.ts';
import { buildReference } from '../src/core/match.ts';
import { PARCH_H, PARCH_W, SCALE } from '../src/core/parchment.ts';
import { analyze } from '../src/core/pipeline.ts';
import { loadImage, loadMask, savePNG, worldPath } from './node-image.ts';

const world = loadImage(worldPath() ?? 'assets/Elin_Global_Map.png');
const ref = buildReference(world);
const { mask } = loadMask('public/mask.png');
const files = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync('test-maps').filter(f => f.endsWith('.png')).map(f => `test-maps/${f}`);
for (const f of files) {
  const a = analyze(loadImage(f), mask, ref), c = a.result.candidates[0];
  const area = resize(crop(world, Math.round(c.originX), Math.round(c.originY), Math.round(PARCH_W / SCALE), Math.round(PARCH_H / SCALE)), PARCH_W, PARCH_H);
  const out = { w: PARCH_W, h: PARCH_H * 2 + 4, data: new Uint8Array(PARCH_W * (PARCH_H * 2 + 4) * 3) };
  out.data.set(a.parch.data, 0);
  out.data.set(area.data, PARCH_W * (PARCH_H + 4) * 3);
  const cx = Math.round(a.circle.x), cy = Math.round(a.circle.y) + PARCH_H + 4;
  for (let d = -8; d <= 8; d++) for (const [x, y] of [[cx + d, cy], [cx, cy + d]]) out.data.set([255, 0, 0], (y * PARCH_W + x) * 3);
  const name = f.split('/').pop()!.replace('.png', '');
  savePNG(`out/match-${name}.png`, out);
  console.log(`out/match-${name}.png tile=(${c.tileX},${c.tileY})`);
}
