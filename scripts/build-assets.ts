// Generate the web app's static assets into public/.
//   public/world.webp   lossless copy of the reference map (display + matching source)
//   public/mask.png     consensus parchment wear mask (white = terrain visible), 567×377
//   public/terrain.json per-tile terrain classes for pathfinding
// Inputs: assets/Elin_Global_Map.png (downloaded if missing), test-maps/*.png (for the mask).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { buildWearMask, findParchment, normalizeParchment, PARCH_H, PARCH_W } from '../src/core/parchment.ts';
import { classifyTiles, TERRAIN, TERRAIN_COLORS } from '../src/core/terrain.ts';
import { convert, loadImage, saveMask, savePNG } from './node-image.ts';

const SRC = 'assets/Elin_Global_Map.png';
const URL = 'https://ylvapedia.wiki/images/f/fb/Elin_Global_Map.png';
mkdirSync('public', { recursive: true });
if (!existsSync(SRC)) {
  mkdirSync('assets', { recursive: true });
  console.log(`downloading ${URL}`);
  execFileSync('curl', ['-fsSL', '--retry', '3', '-o', SRC, URL]);
}

convert([SRC, '-define', 'webp:lossless=true', '-define', 'webp:method=6', 'public/world.webp']);
console.log('public/world.webp');

const world = loadImage(SRC);
const shots = readdirSync('test-maps').filter(f => f.endsWith('.png')).sort();
const parches = shots.flatMap(f => {
  const img = loadImage(`test-maps/${f}`), box = findParchment(img);
  if (!box) { console.warn(`  no parchment in ${f}`); return []; }
  return [normalizeParchment(img, box).parch];
});
const mask = buildWearMask(parches);
saveMask('public/mask.png', PARCH_W, PARCH_H, mask);
console.log(`public/mask.png from ${parches.length} screenshots, ${((100 * mask.reduce((s, v) => s + v, 0)) / mask.length).toFixed(1)}% visible`);

const t = classifyTiles(world);
const counts = TERRAIN.map((name, i) => [name, t.grid.filter(v => v === i).length] as const);
writeFileSync('public/terrain.json', JSON.stringify({ cols: t.cols, rows: t.rows, types: TERRAIN, grid: Array.from(t.grid, v => String.fromCharCode(97 + v)).join('') }));
console.log('public/terrain.json', Object.fromEntries(counts));

// Debug overlay: terrain colors blended over the map (out/terrain-overlay.png)
mkdirSync('out', { recursive: true });
const ov = { w: world.w, h: world.h, data: Uint8Array.from(world.data) };
const rgb = TERRAIN.map(n => [1, 3, 5].map(o => parseInt(TERRAIN_COLORS[n].slice(o, o + 2), 16)));
for (let y = 0; y < world.h; y++) for (let x = 0; x < world.w; x++) {
  const k = Math.floor(y / 24) * t.cols + Math.floor(x / 24), c = rgb[t.grid[k]], i = (y * world.w + x) * 3;
  const edge = x % 24 === 0 || y % 24 === 0;
  for (let ch = 0; ch < 3; ch++) ov.data[i + ch] = edge ? 0 : Math.round(ov.data[i + ch] * 0.45 + c[ch] * 0.55);
}
savePNG('out/terrain-overlay.png', ov);
console.log('out/terrain-overlay.png');
