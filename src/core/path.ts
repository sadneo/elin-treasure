// Shortest paths on the tile grid and the best visiting order.

export interface Pt {
  x: number;
  y: number;
}

export interface Grid {
  cols: number;
  rows: number;
  /** cost of entering each tile; Infinity = impassable */
  cost: Float32Array;
}

class Heap {
  private k: number[] = [];
  private v: number[] = [];
  get size() {
    return this.k.length;
  }
  push(key: number, val: number) {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p];
      v[i] = v[p];
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  pop(): [number, number] {
    const k = this.k, v = this.v;
    const top: [number, number] = [k[0], v[0]];
    const lk = k.pop()!, lv = v.pop()!;
    if (k.length) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i, mk = lk;
        if (l < k.length && k[l] < mk) { m = l; mk = k[l]; }
        if (r < k.length && k[r] < mk) { m = r; mk = k[r]; }
        if (m === i) break;
        k[i] = k[m];
        v[i] = v[m];
        i = m;
      }
      k[i] = lk;
      v[i] = lv;
    }
    return top;
  }
}

const DIRS = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
] as const;

/** Dijkstra from one source over the whole grid. Moving a→b costs mean(cost a, cost b) × step length.
 *  Diagonals may not cut corners past impassable tiles. */
export function dijkstra(g: Grid, src: Pt, diagonal: boolean): { dist: Float64Array; prev: Int32Array } {
  const n = g.cols * g.rows, dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1);
  const s = src.y * g.cols + src.x;
  dist[s] = 0;
  const h = new Heap();
  h.push(0, s);
  const nd = diagonal ? 8 : 4;
  while (h.size) {
    const [d, u] = h.pop();
    if (d > dist[u]) continue;
    const ux = u % g.cols, uy = (u - ux) / g.cols, cu = g.cost[u];
    for (let i = 0; i < nd; i++) {
      const [dx, dy, len] = DIRS[i];
      const vx = ux + dx, vy = uy + dy;
      if (vx < 0 || vy < 0 || vx >= g.cols || vy >= g.rows) continue;
      const v = vy * g.cols + vx, cv = g.cost[v];
      if (!Number.isFinite(cv)) continue;
      if (dx && dy && (!Number.isFinite(g.cost[uy * g.cols + vx]) || !Number.isFinite(g.cost[vy * g.cols + ux]))) continue;
      const nd2 = d + ((Number.isFinite(cu) ? cu : cv) + cv) / 2 * len;
      if (nd2 < dist[v]) {
        dist[v] = nd2;
        prev[v] = u;
        h.push(nd2, v);
      }
    }
  }
  return { dist, prev };
}

function trace(prev: Int32Array, cols: number, dst: number): Pt[] {
  const out: Pt[] = [];
  for (let u = dst; u >= 0; u = prev[u]) out.push({ x: u % cols, y: Math.floor(u / cols) });
  return out.reverse();
}

/** Exact shortest open path (start fixed, any end) or tour (returns to start), Held–Karp.
 *  d[i][j] = distance between points; point 0 is the start. Returns visiting order of points 1..n. */
export function heldKarp(d: number[][], returnToStart: boolean): number[] {
  const n = d.length - 1;
  if (n <= 0) return [];
  const full = (1 << n) - 1, INF = Infinity;
  const dp = new Float64Array((1 << n) * n).fill(INF), par = new Int8Array((1 << n) * n).fill(-1);
  for (let j = 0; j < n; j++) dp[(1 << j) * n + j] = d[0][j + 1];
  for (let m = 1; m <= full; m++) for (let j = 0; j < n; j++) {
    if (!(m & (1 << j))) continue;
    const cur = dp[m * n + j];
    if (cur === INF) continue;
    for (let k = 0; k < n; k++) {
      if (m & (1 << k)) continue;
      const nm = m | (1 << k), v = cur + d[j + 1][k + 1];
      if (v < dp[nm * n + k]) { dp[nm * n + k] = v; par[nm * n + k] = j; }
    }
  }
  let best = INF, last = 0;
  for (let j = 0; j < n; j++) {
    const v = dp[full * n + j] + (returnToStart ? d[j + 1][0] : 0);
    if (v < best) { best = v; last = j; }
  }
  const order: number[] = [];
  for (let m = full, j = last; j >= 0;) {
    order.push(j + 1);
    const pj = par[m * n + j];
    m &= ~(1 << j);
    j = pj;
  }
  return order.reverse();
}

/** Nearest neighbour + 2-opt, for many stops. */
export function heuristicOrder(d: number[][], returnToStart: boolean): number[] {
  const n = d.length - 1, left = new Set(Array.from({ length: n }, (_, i) => i + 1)), order: number[] = [];
  let cur = 0;
  while (left.size) {
    let best = -1;
    for (const j of left) if (best < 0 || d[cur][j] < d[cur][best]) best = j;
    order.push(best);
    left.delete(best);
    cur = best;
  }
  const len = (o: number[]) => {
    let s = d[0][o[0]];
    for (let i = 1; i < o.length; i++) s += d[o[i - 1]][o[i]];
    return s + (returnToStart ? d[o[o.length - 1]][0] : 0);
  };
  let improved = true, bestLen = len(order);
  while (improved) {
    improved = false;
    for (let i = 0; i < order.length - 1; i++) for (let k = i + 1; k < order.length; k++) {
      const cand = [...order.slice(0, i), ...order.slice(i, k + 1).reverse(), ...order.slice(k + 1)];
      const l = len(cand);
      if (l < bestLen - 1e-9) { order.splice(0, order.length, ...cand); bestLen = l; improved = true; }
    }
  }
  return order;
}

export interface Route {
  /** indices into `stops`, in visiting order */
  order: number[];
  /** tile path per leg (start→first, …, [last→start]) */
  legs: Pt[][];
  legCosts: number[];
  total: number;
  /** stops that can't be reached */
  unreachable: number[];
}

export function planRoute(g: Grid, start: Pt, stops: Pt[], opts: { diagonal: boolean; returnToStart: boolean }): Route {
  // Make the start and stops enterable even if they sit on an impassable tile.
  const cost = g.cost.slice();
  for (const p of [start, ...stops]) {
    const k = p.y * g.cols + p.x;
    if (!Number.isFinite(cost[k])) cost[k] = 2;
  }
  const grid = { ...g, cost };
  const pts = [start, ...stops];
  const runs = pts.map(p => dijkstra(grid, p, opts.diagonal));
  const d = pts.map((_, i) => pts.map(q => runs[i].dist[q.y * g.cols + q.x]));
  const unreachable = stops.map((_, i) => i).filter(i => !Number.isFinite(d[0][i + 1]));
  // Plan over reachable stops only
  const keep = [0, ...stops.map((_, i) => i + 1).filter(i => Number.isFinite(d[0][i]))];
  const dk = keep.map(i => keep.map(j => d[i][j]));
  const sub = keep.length - 1 <= 12 ? heldKarp(dk, opts.returnToStart) : heuristicOrder(dk, opts.returnToStart);
  const seq = sub.map(i => keep[i]);
  const hops = [0, ...seq, ...(opts.returnToStart && seq.length ? [0] : [])];
  const legs: Pt[][] = [], legCosts: number[] = [];
  for (let i = 1; i < hops.length; i++) {
    const a = hops[i - 1], b = hops[i];
    legs.push(trace(runs[a].prev, g.cols, pts[b].y * g.cols + pts[b].x));
    legCosts.push(d[a][b]);
  }
  return { order: seq.map(i => i - 1), legs, legCosts, total: legCosts.reduce((s, x) => s + x, 0), unreachable };
}
