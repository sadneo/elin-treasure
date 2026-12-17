// Locate the treasure-map parchment in a screenshot, normalize it, find the red circle,
// and decide which pixels show terrain.
import { crop, resize, type RGB } from './image.ts';

/** Parchment size at the reference capture resolution (all test screenshots). */
export const PARCH_W = 567;
export const PARCH_H = 377;
/** Screenshot px per reference-map px at that resolution (42 px per 24 px tile). */
export const SCALE = 1.75;
/** Close button (✕) region, in normalized parchment coords: x > PARCH_W - CLOSE, y < CLOSE. */
const CLOSE = 60;
/** The parchment's outer band (dark border shading, ragged edge) never shows terrain. */
const EDGE = 30;
const inEdge = (x: number, y: number) => x < EDGE || y < EDGE || x >= PARCH_W - EDGE || y >= PARCH_H - EDGE;

export const isParch = (r: number, g: number, b: number) => r > 150 && r - b > 45 && r >= g && g - b > 15;
export const isRed = (r: number, g: number, b: number) => r > 110 && r - g > 70 && r - b > 60;

export interface Box {
  x0: number;
  y0: number;
  w: number;
  h: number;
}

/** Longest run of indices whose value ≥ thresh, bridging gaps of up to `gap` indices. */
function longestRun(cov: Float64Array, lo: number, hi: number, thresh: number, gap = 4): [number, number] | null {
  let best: [number, number] | null = null, start = -1, last = -1;
  for (let i = lo; i <= hi + gap + 1; i++) {
    const on = i <= hi && cov[i] >= thresh;
    if (on) {
      if (start < 0) start = i;
      last = i;
    } else if (start >= 0 && i - last > gap) {
      if (!best || last - start > best[1] - best[0]) best = [start, last];
      start = -1;
    }
  }
  return best;
}

/** Find the parchment's bounding box from tan-pixel row/column coverage. Works for tight crops and
 *  for full-window screenshots (the parchment is the largest tan block). */
export function findParchment(img: RGB): Box | null {
  const { w, h, data } = img;
  const tan = new Uint8Array(w * h);
  for (let k = 0, i = 0; k < w * h; k++, i += 3) tan[k] = isParch(data[i], data[i + 1], data[i + 2]) ? 1 : 0;
  let x0 = 0, x1 = w - 1, y0 = 0, y1 = h - 1;
  for (let iter = 0; iter < 3; iter++) {
    const rowCov = new Float64Array(h), colCov = new Float64Array(w);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (tan[y * w + x]) { rowCov[y]++; colCov[x]++; }
    // every parchment row/col has ≥ ~12% tan (its side borders alone); background rows have little
    const rmax = Math.max(...rowCov.subarray(y0, y1 + 1)), cmax = Math.max(...colCov.subarray(x0, x1 + 1));
    if (rmax < 50 || cmax < 50) return null;
    const rr = longestRun(rowCov, y0, y1, rmax * 0.12), cc = longestRun(colCov, x0, x1, cmax * 0.12);
    if (!rr || !cc) return null;
    [y0, y1] = rr;
    [x0, x1] = cc;
  }
  // Tighten from the ragged outer edge to the solid border: outermost rows/cols that are ≥ 50% tan.
  {
    const rowCov = new Float64Array(h), colCov = new Float64Array(w);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (tan[y * w + x]) { rowCov[y]++; colCov[x]++; }
    const bw0 = x1 - x0 + 1, bh0 = y1 - y0 + 1;
    while (y0 < y1 && rowCov[y0] < bw0 * 0.5) y0++;
    while (y1 > y0 && rowCov[y1] < bw0 * 0.5) y1--;
    while (x0 < x1 && colCov[x0] < bh0 * 0.5) x0++;
    while (x1 > x0 && colCov[x1] < bh0 * 0.5) x1--;
  }
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  if (bw < 150 || bh < 100) return null;
  const aspect = bw / bh;
  if (Math.abs(aspect / (PARCH_W / PARCH_H) - 1) > 0.08) return null;
  return { x0, y0, w: bw, h: bh };
}

/** Crop the parchment and resample it to PARCH_W×PARCH_H (no-op resample at native resolution). */
export function normalizeParchment(img: RGB, box: Box): { parch: RGB; uiScale: number } {
  const uiScale = box.w / PARCH_W;
  if (Math.abs(box.w - PARCH_W) <= 2 && Math.abs(box.h - PARCH_H) <= 2) {
    return { parch: crop(img, box.x0, box.y0, PARCH_W, PARCH_H), uiScale };
  }
  return { parch: resize(crop(img, box.x0, box.y0, box.w, box.h), PARCH_W, PARCH_H), uiScale };
}

/** Center of the red treasure circle: the 48×40 window with the most red pixels, then its centroid. */
export function findCircle(parch: RGB): { x: number; y: number } | null {
  const { w, h, data } = parch;
  const S = new Int32Array((w + 1) * (h + 1)); // integral image of red pixels
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      row += isRed(data[i], data[i + 1], data[i + 2]) ? 1 : 0;
      S[(y + 1) * (w + 1) + x + 1] = S[y * (w + 1) + x + 1] + row;
    }
  }
  const WW = 48, WH = 40;
  let best = 0, bx = 0, by = 0;
  for (let y = 0; y + WH <= h; y++) for (let x = 0; x + WW <= w; x++) {
    const s = S[(y + WH) * (w + 1) + x + WW] - S[y * (w + 1) + x + WW] - S[(y + WH) * (w + 1) + x] + S[y * (w + 1) + x];
    if (s > best) { best = s; bx = x; by = y; }
  }
  if (best < 30) return null;
  let sx = 0, sy = 0, n = 0;
  for (let y = by; y < by + WH; y++) for (let x = bx; x < bx + WW; x++) {
    const i = (y * w + x) * 3;
    if (isRed(data[i], data[i + 1], data[i + 2])) { sx += x; sy += y; n++; }
  }
  return { x: sx / n, y: sy / n };
}

/** Per-pixel validity (1 = terrain visible) for a normalized parchment: the fixed wear mask,
 *  minus red pixels (circle) and the close button. `wear` is PARCH_W×PARCH_H, 1 = terrain. */
export function validity(parch: RGB, wear: Uint8Array): Uint8Array {
  const v = new Uint8Array(PARCH_W * PARCH_H);
  for (let y = 0; y < PARCH_H; y++) for (let x = 0; x < PARCH_W; x++) {
    const k = y * PARCH_W + x, i = k * 3;
    if (!wear[k] || inEdge(x, y)) continue;
    if (x > PARCH_W - CLOSE && y < CLOSE) continue;
    const r = parch.data[i], g = parch.data[i + 1], b = parch.data[i + 2];
    if (isRed(r, g, b) || isParch(r, g, b)) continue;
    v[k] = 1;
  }
  return v;
}

/** Build the consensus wear mask from several screenshots (majority vote of "not tan"). */
export function buildWearMask(parches: RGB[]): Uint8Array {
  const votes = new Uint16Array(PARCH_W * PARCH_H);
  for (const p of parches) for (let k = 0; k < PARCH_W * PARCH_H; k++) {
    const i = k * 3;
    if (!isParch(p.data[i], p.data[i + 1], p.data[i + 2])) votes[k]++;
  }
  const m = new Uint8Array(PARCH_W * PARCH_H);
  for (let k = 0; k < m.length; k++) {
    const y = Math.floor(k / PARCH_W), x = k % PARCH_W;
    m[k] = votes[k] * 2 > parches.length && !(x > PARCH_W - CLOSE && y < CLOSE) && !inEdge(x, y) ? 1 : 0;
  }
  return m;
}
