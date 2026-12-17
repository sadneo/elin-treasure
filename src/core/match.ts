// Locate a normalized parchment on the reference world map.
// Score = per-channel weighted normalized cross-correlation (cancels the parchment's sepia tint),
// searched coarse-to-fine: full scan at 16 px cells, refine at 8 px, then 2 px.
import { boxDownsample, type Planar, type RGB } from './image.ts';
import { PARCH_H, PARCH_W, SCALE } from './parchment.ts';

export const TILE = 24;
const LEVELS = [16, 8, 2] as const;

export interface Reference {
  w: number;
  h: number;
  levels: Map<number, Planar>;
}

export function buildReference(world: RGB): Reference {
  const levels = new Map<number, Planar>();
  for (const F of LEVELS) levels.set(F, boxDownsample(world, F));
  return { w: world.w, h: world.h, levels };
}

/** Template: averaged visible pixels per cell, at a given reference cell size F. */
interface Template {
  F: number;
  cw: number;
  ch: number;
  n: number;
  dx: Int32Array; // cell offsets (in grid cells)
  dy: Int32Array;
  wt: Float32Array; // weights (visible fraction)
  a: [Float32Array, Float32Array, Float32Array]; // centered template values per channel
  sdA: [number, number, number]; // weighted std of template per channel
  W: number;
}

function buildTemplate(parch: RGB, valid: Uint8Array, F: number, minFrac = 0.25): Template {
  const cs = F * SCALE, cw = Math.floor(PARCH_W / cs), ch = Math.floor(PARCH_H / cs);
  const dx: number[] = [], dy: number[] = [], wt: number[] = [], vals: [number[], number[], number[]] = [[], [], []];
  for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
    let r = 0, g = 0, b = 0, n = 0, tot = 0;
    const u0 = Math.floor(cx * cs), u1 = Math.floor((cx + 1) * cs), v0 = Math.floor(cy * cs), v1 = Math.floor((cy + 1) * cs);
    for (let v = v0; v < v1; v++) for (let u = u0; u < u1; u++) {
      tot++;
      const k = v * PARCH_W + u;
      if (!valid[k]) continue;
      r += parch.data[k * 3];
      g += parch.data[k * 3 + 1];
      b += parch.data[k * 3 + 2];
      n++;
    }
    if (tot === 0 || n / tot < minFrac) continue;
    dx.push(cx);
    dy.push(cy);
    wt.push(n / tot);
    vals[0].push(r / n);
    vals[1].push(g / n);
    vals[2].push(b / n);
  }
  const W = wt.reduce((s, x) => s + x, 0);
  const a = vals.map(() => new Float32Array(wt.length)) as Template['a'];
  const sdA: Template['sdA'] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    let m = 0;
    for (let i = 0; i < wt.length; i++) m += wt[i] * vals[c][i];
    m /= W || 1;
    let v = 0;
    for (let i = 0; i < wt.length; i++) {
      a[c][i] = vals[c][i] - m;
      v += wt[i] * a[c][i] * a[c][i];
    }
    sdA[c] = Math.sqrt(Math.max(v / (W || 1), 1));
  }
  return { F, cw, ch, n: wt.length, dx: Int32Array.from(dx), dy: Int32Array.from(dy), wt: Float32Array.from(wt), a, sdA, W };
}

/** Score at grid position (X,Y). Template is pre-centered, so cov = Σ w·a·b / W. */
function score(t: Template, R: Planar, X: number, Y: number, offs: Int32Array): number {
  const base = Y * R.w + X;
  let sb0 = 0, sb1 = 0, sb2 = 0, sbb0 = 0, sbb1 = 0, sbb2 = 0, sab0 = 0, sab1 = 0, sab2 = 0;
  const { wt, a } = t, a0 = a[0], a1 = a[1], a2 = a[2], r = R.r, g = R.g, b = R.b;
  for (let i = 0; i < t.n; i++) {
    const j = base + offs[i], w = wt[i];
    const v0 = r[j], v1 = g[j], v2 = b[j];
    sb0 += w * v0; sbb0 += w * v0 * v0; sab0 += w * a0[i] * v0;
    sb1 += w * v1; sbb1 += w * v1 * v1; sab1 += w * a1[i] * v1;
    sb2 += w * v2; sbb2 += w * v2 * v2; sab2 += w * a2[i] * v2;
  }
  const W = t.W;
  const ncc = (sb: number, sbb: number, sab: number, sdA: number) => {
    const mb = sb / W, vb = sbb / W - mb * mb;
    return sab / W / (sdA * Math.sqrt(Math.max(vb, 1)));
  };
  return (ncc(sb0, sbb0, sab0, t.sdA[0]) + ncc(sb1, sbb1, sab1, t.sdA[1]) + ncc(sb2, sbb2, sab2, t.sdA[2])) / 3;
}

function offsets(t: Template, R: Planar): Int32Array {
  const o = new Int32Array(t.n);
  for (let i = 0; i < t.n; i++) o[i] = t.dy[i] * R.w + t.dx[i];
  return o;
}

export interface Candidate {
  /** Parchment top-left in reference px. */
  originX: number;
  originY: number;
  score: number;
  /** Treasure position in reference px and as a tile. */
  px: number;
  py: number;
  tileX: number;
  tileY: number;
}

export interface MatchResult {
  candidates: Candidate[];
  /** best score − best score at a clearly different location */
  margin: number;
  confidence: 'high' | 'medium' | 'low';
  ms: number;
}

export interface MatchOptions {
  /** Number of coarse peaks to refine. */
  peaks?: number;
  /** Candidates returned. */
  top?: number;
}

/** Search the whole map. `circle` is the red circle center in normalized parchment px. */
export function match(ref: Reference, parch: RGB, valid: Uint8Array, circle: { x: number; y: number }, opts: MatchOptions = {}): MatchResult {
  const t0 = performance.now();
  const P = opts.peaks ?? 30, TOP = opts.top ?? 5;
  const [F0, F1, F2] = LEVELS;
  const R0 = ref.levels.get(F0)!, R1 = ref.levels.get(F1)!, R2 = ref.levels.get(F2)!;
  const T0 = buildTemplate(parch, valid, F0), T1 = buildTemplate(parch, valid, F1), T2 = buildTemplate(parch, valid, F2);
  const o0 = offsets(T0, R0), o1 = offsets(T1, R1), o2 = offsets(T2, R2);

  // 1. full scan at F0
  const nx = R0.w - T0.cw + 1, ny = R0.h - T0.ch + 1;
  const S = new Float32Array(nx * ny);
  for (let Y = 0; Y < ny; Y++) for (let X = 0; X < nx; X++) S[Y * nx + X] = score(T0, R0, X, Y, o0);
  // 2. non-maximum suppression: distinct peaks ≥ 2 tiles apart
  const order = Array.from(S.keys()).sort((p, q) => S[q] - S[p]);
  const sep = Math.ceil((2 * TILE) / F0);
  const peaks: { X: number; Y: number }[] = [];
  for (const k of order) {
    if (peaks.length >= P) break;
    const X = k % nx, Y = Math.floor(k / nx);
    if (peaks.every(p => Math.abs(p.X - X) >= sep || Math.abs(p.Y - Y) >= sep)) peaks.push({ X, Y });
  }
  // 3. refine each peak at F1 then F2
  const refine = (T: Template, R: Planar, o: Int32Array, cx: number, cy: number, rad: number) => {
    let best = { X: cx, Y: cy, s: -Infinity };
    for (let Y = cy - rad; Y <= cy + rad; Y++) for (let X = cx - rad; X <= cx + rad; X++) {
      if (X < 0 || Y < 0 || X + T.cw > R.w || Y + T.ch > R.h) continue;
      const s = score(T, R, X, Y, o);
      if (s > best.s) best = { X, Y, s };
    }
    return best;
  };
  const refined = peaks.map(p => {
    const a = refine(T1, R1, o1, p.X * (F0 / F1), p.Y * (F0 / F1), 2);
    const b = refine(T2, R2, o2, a.X * (F1 / F2), a.Y * (F1 / F2), 4);
    const originX = b.X * F2, originY = b.Y * F2;
    const px = originX + circle.x / SCALE, py = originY + circle.y / SCALE;
    return { originX, originY, score: b.s, px, py, tileX: Math.floor(px / TILE), tileY: Math.floor(py / TILE) };
  });
  refined.sort((p, q) => q.score - p.score);
  // distinct by treasure tile (≥ 2 tiles apart)
  const cands: Candidate[] = [];
  for (const c of refined) {
    if (cands.every(d => Math.abs(d.tileX - c.tileX) >= 2 || Math.abs(d.tileY - c.tileY) >= 2)) cands.push(c);
  }
  const margin = cands.length > 1 ? cands[0].score - cands[1].score : 1;
  const confidence = margin >= 0.15 && cands[0].score >= 0.45 ? 'high' : margin >= 0.06 ? 'medium' : 'low';
  return { candidates: cands.slice(0, TOP), margin, confidence, ms: performance.now() - t0 };
}
