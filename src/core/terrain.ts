// Per-tile terrain classification of the reference map, and travel costs.
import type { RGB } from './image.ts';
import { TILE } from './match.ts';

export const TERRAIN = [
  'void', 'water', 'plains', 'road', 'bridge', 'forest', 'sand', 'coast', 'mountain', 'mountain_gray', 'snow', 'snow_forest',
] as const;
export type Terrain = (typeof TERRAIN)[number];

/** Default travel cost per tile; Infinity = impassable. Guesses until measured in-game. */
export const DEFAULT_COSTS: Record<Terrain, number> = {
  void: Infinity,
  water: Infinity,
  plains: 1,
  road: 0.6,
  bridge: 0.6,
  forest: 2,
  sand: 1.2,
  coast: 1.2,
  mountain: 4,
  mountain_gray: Infinity,
  snow: 1.5,
  snow_forest: 2.5,
};

export const TERRAIN_COLORS: Record<Terrain, string> = {
  void: '#000000',
  water: '#1d3557',
  plains: '#7cb342',
  road: '#e0c080',
  bridge: '#ff9800',
  forest: '#2e6b2e',
  sand: '#f2dc9b',
  coast: '#8d6e63',
  mountain: '#a0522d',
  mountain_gray: '#707070',
  snow: '#eeeeee',
  snow_forest: '#9fc5b0',
};

export interface TerrainGrid {
  cols: number;
  rows: number;
  /** Index into TERRAIN per tile, row-major. */
  grid: Uint8Array;
}

/** Playable area of the ylvapedia render (outside: transparent margin or decorative frame). */
export const PLAYABLE = { x0: 96, y0: 0, x1: 3008, y1: 2506 };

type Px = 'water' | 'dirt' | 'grass' | 'snow' | 'gray' | 'brown' | 'tan' | 'tree' | 'black' | 'other';
function pixelClass(r: number, g: number, b: number): Px {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (mx === 0) return 'black';
  if (b > r + 8 && b >= g - 4 && r < 95 && mx < 140) return 'water';
  if (r > 150 && g > 150 && b > 150 && mx - mn < 32) return 'snow';
  if (g > r && g > b && mx < 100) return 'tree';
  if (g > r + 12 && g > b + 25) return 'grass';
  if (r > 165 && g > 135 && r - b > 40) return 'tan';
  if (r >= 125 && r <= 175 && g >= 105 && g <= 150 && b <= 115 && r - g >= 8 && r - g <= 35 && r - b >= 40) return 'dirt';
  if (mx - mn < 22 && mx >= 70 && mx <= 160) return 'gray';
  if (r > g && g > b && r - b > 30) return 'brown';
  return 'other';
}

export function classifyTiles(world: RGB): TerrainGrid {
  const cols = Math.floor(world.w / TILE), rows = Math.floor(world.h / TILE);
  const grid = new Uint8Array(cols * rows);
  const idx = (t: Terrain) => TERRAIN.indexOf(t);
  for (let ty = 0; ty < rows; ty++) for (let tx = 0; tx < cols; tx++) {
    const x0 = tx * TILE, y0 = ty * TILE;
    if (x0 < PLAYABLE.x0 || y0 < PLAYABLE.y0 || x0 + TILE > PLAYABLE.x1 || y0 + TILE > PLAYABLE.y1) {
      grid[ty * cols + tx] = idx('void');
      continue;
    }
    const c: Record<Px, number> = { water: 0, dirt: 0, grass: 0, snow: 0, gray: 0, brown: 0, tan: 0, tree: 0, black: 0, other: 0 };
    for (let y = y0; y < y0 + TILE; y++) for (let x = x0; x < x0 + TILE; x++) {
      const i = (y * world.w + x) * 3;
      c[pixelClass(world.data[i], world.data[i + 1], world.data[i + 2])]++;
    }
    const n = TILE * TILE, f = (k: Px) => c[k] / n;
    let t: Terrain;
    if (f('black') > 0.3) t = 'void';
    else if (f('water') > 0.6) t = 'water';
    else if (f('water') > 0.15) t = 'coast';
    else if (f('snow') > 0.35) t = f('gray') > 0.12 ? 'mountain_gray' : f('tree') + f('grass') > 0.08 ? 'snow_forest' : 'snow';
    else if (f('gray') > 0.15) t = 'mountain_gray';
    else if (f('tan') > 0.45) t = 'sand';
    else if (f('brown') > 0.25) t = 'mountain';
    else if (f('tan') + f('dirt') > 0.1 && f('grass') > 0.3) t = 'road';
    else if (f('tree') > 0.12) t = 'forest';
    else t = 'plains';
    grid[ty * cols + tx] = idx(t);
  }
  // Bridges: a non-water tile with water on two opposite sides (planks over a channel).
  const W = idx('water'), at = (x: number, y: number) => (x < 0 || y < 0 || x >= cols || y >= rows ? -1 : grid[y * cols + x]);
  const bridges: number[] = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const v = grid[y * cols + x];
    if (v === W || v === idx('void')) continue;
    if ((at(x - 1, y) === W && at(x + 1, y) === W) || (at(x, y - 1) === W && at(x, y + 1) === W)) bridges.push(y * cols + x);
  }
  for (const k of bridges) grid[k] = idx('bridge');
  return { cols, rows, grid };
}

export function costGrid(t: TerrainGrid, costs: Record<Terrain, number>): Float32Array {
  const out = new Float32Array(t.grid.length);
  for (let k = 0; k < out.length; k++) out[k] = costs[TERRAIN[t.grid[k]]];
  return out;
}
