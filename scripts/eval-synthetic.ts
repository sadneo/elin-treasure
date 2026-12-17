// Synthetic accuracy test: cut random parchment-sized patches from the reference map, make them look
// like treasure maps (scale ×1.75, sepia tint fitted on real maps, the real wear mask, a red circle,
// noise), run the full pipeline, and score against the known location.
//   node scripts/eval-synthetic.ts [n=300] [seed=1]
import { crop, resize, type RGB } from '../src/core/image.ts';
import { buildReference, TILE } from '../src/core/match.ts';
import { PARCH_H, PARCH_W, SCALE } from '../src/core/parchment.ts';
import { analyze } from '../src/core/pipeline.ts';
import { classifyTiles, PLAYABLE, TERRAIN } from '../src/core/terrain.ts';
import { loadImage, loadMask, worldPath } from './node-image.ts';

const N = Number(process.argv[2] ?? 300);
let seed = Number(process.argv[3] ?? 1);
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const world = loadImage(worldPath() ?? 'assets/Elin_Global_Map.png');
const ref = buildReference(world);
const terrain = classifyTiles(world);
const { mask } = loadMask('public/mask.png');
const TINT = [[0.65, 46], [0.74, 26], [0.65, 0]] as const;
const CX = 286.5, CY = 181;

export function synth(ox: number, oy: number): RGB {
  const patch = resize(crop(world, ox, oy, Math.round(PARCH_W / SCALE), Math.round(PARCH_H / SCALE)), PARCH_W, PARCH_H);
  const pad = 40, W = PARCH_W + 2 * pad, H = PARCH_H + 2 * pad;
  const img: RGB = { w: W, h: H, data: new Uint8Array(W * H * 3) };
  for (let k = 0; k < W * H; k++) img.data.set([70, 120, 50], k * 3); // grassy game background
  for (let y = 0; y < PARCH_H; y++) for (let x = 0; x < PARCH_W; x++) {
    const k = y * PARCH_W + x, d = ((y + pad) * W + x + pad) * 3, n = (rnd() - 0.5) * 12;
    const rx = (x - CX) / 22, ry = (y - CY) / 15, ring = Math.abs(Math.hypot(rx, ry) - 1) < 0.12;
    if (ring) img.data.set([150, 20, 25], d);
    else if (!mask[k]) img.data.set([215 + n, 182 + n, 122 + n].map(v => Math.max(0, Math.min(255, v))), d);
    else for (let c = 0; c < 3; c++) img.data[d + c] = Math.max(0, Math.min(255, TINT[c][0] * patch.data[k * 3 + c] + TINT[c][1] + n));
  }
  return img;
}

const byTerrain = new Map<string, { n: number; exact: number; near: number; top3: number }>();
let exact = 0, near = 0, top3 = 0, ms = 0, highWrong = 0, highN = 0;
const t0 = performance.now();
for (let i = 0; i < N; i++) {
  const ox = Math.round(PLAYABLE.x0 + rnd() * (PLAYABLE.x1 - PLAYABLE.x0 - PARCH_W / SCALE));
  const oy = Math.round(PLAYABLE.y0 + rnd() * (PLAYABLE.y1 - PLAYABLE.y0 - PARCH_H / SCALE));
  const tx = Math.floor((ox + CX / SCALE) / TILE), ty = Math.floor((oy + CY / SCALE) / TILE);
  const t = TERRAIN[terrain.grid[ty * terrain.cols + tx]];
  if (t === 'water') { i--; continue; } // treasure is never in open water
  const r = analyze(synth(ox, oy), mask, ref).result;
  const d = (c: { tileX: number; tileY: number }) => Math.max(Math.abs(c.tileX - tx), Math.abs(c.tileY - ty));
  const e = d(r.candidates[0]) === 0, nr = d(r.candidates[0]) <= 1, t3 = r.candidates.slice(0, 3).some(c => d(c) <= 1);
  exact += +e; near += +nr; top3 += +t3; ms += r.ms;
  if (r.confidence === 'high') { highN++; if (!nr) highWrong++; }
  const key = t.startsWith('snow') ? 'snow*' : t;
  const b = byTerrain.get(key) ?? { n: 0, exact: 0, near: 0, top3: 0 };
  b.n++; b.exact += +e; b.near += +nr; b.top3 += +t3;
  byTerrain.set(key, b);
}
const pct = (a: number, n: number) => `${((100 * a) / n).toFixed(1)}%`.padStart(6);
console.log(`n=${N}  exact tile ${pct(exact, N)}  within 1 tile ${pct(near, N)}  in top 3 ${pct(top3, N)}  avg ${(ms / N).toFixed(0)} ms/map  (total ${((performance.now() - t0) / 1000).toFixed(1)} s)`);
console.log(`"high" confidence: ${highN} maps, ${highWrong} wrong (${pct(highWrong, Math.max(1, highN))})`);
for (const [k, b] of [...byTerrain].sort((a, b) => b[1].n - a[1].n))
  console.log(`  ${k.padEnd(14)} n=${String(b.n).padStart(3)}  exact ${pct(b.exact, b.n)}  ±1 ${pct(b.near, b.n)}  top3 ${pct(b.top3, b.n)}`);
