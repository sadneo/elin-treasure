import { describe, expect, it } from 'vitest';
import { dijkstra, heldKarp, heuristicOrder, planRoute, type Grid } from '../src/core/path.ts';

function grid(rows: string[]): Grid {
  const cost = new Float32Array(rows.length * rows[0].length);
  rows.forEach((r, y) => [...r].forEach((ch, x) => (cost[y * r.length + x] = ch === '#' ? Infinity : Number(ch))));
  return { cols: rows[0].length, rows: rows.length, cost };
}

const tourLen = (d: number[][], o: number[], ret: boolean) => o.reduce((s, v, i) => s + d[i ? o[i - 1] : 0][v], 0) + (ret && o.length ? d[o[o.length - 1]][0] : 0);
function* perms(a: number[]): Generator<number[]> {
  if (a.length <= 1) { yield a; return; }
  for (let i = 0; i < a.length; i++) for (const p of perms([...a.slice(0, i), ...a.slice(i + 1)])) yield [a[i], ...p];
}

describe('dijkstra', () => {
  it('goes around walls and does not cut corners', () => {
    const g = grid(['111', '1#1', '111']);
    const { dist } = dijkstra(g, { x: 0, y: 0 }, true);
    expect(dist[2 * 3 + 2]).toBeCloseTo(4); // around the wall, no diagonal past '#'
    expect(dist[4]).toBe(Infinity);
  });
  it('uses diagonals when allowed', () => {
    const g = grid(['111', '111', '111']);
    expect(dijkstra(g, { x: 0, y: 0 }, true).dist[8]).toBeCloseTo(2 * Math.SQRT2);
    expect(dijkstra(g, { x: 0, y: 0 }, false).dist[8]).toBeCloseTo(4);
  });
});

describe('visiting order', () => {
  for (const ret of [false, true]) {
    it(`Held–Karp is optimal (returnToStart=${ret})`, () => {
      let seed = 7;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let trial = 0; trial < 20; trial++) {
        const n = 2 + (trial % 6), pts = Array.from({ length: n + 1 }, () => [rnd() * 100, rnd() * 100]);
        const d = pts.map(a => pts.map(b => Math.hypot(a[0] - b[0], a[1] - b[1])));
        let best = Infinity;
        for (const p of perms(Array.from({ length: n }, (_, i) => i + 1))) best = Math.min(best, tourLen(d, p, ret));
        expect(tourLen(d, heldKarp(d, ret), ret)).toBeCloseTo(best, 6);
        expect(tourLen(d, heuristicOrder(d, ret), ret)).toBeLessThanOrEqual(best * 1.3);
      }
    });
  }
});

describe('planRoute', () => {
  it('visits all reachable stops and reports unreachable ones', () => {
    const g = grid(['11111', '1###1', '11111', '#####', '11111']);
    const r = planRoute(g, { x: 0, y: 0 }, [{ x: 4, y: 2 }, { x: 0, y: 4 }, { x: 2, y: 0 }], { diagonal: true, returnToStart: false });
    expect(r.unreachable).toEqual([1]);
    expect(r.order).toEqual([2, 0]);
    expect(r.legs[0][0]).toEqual({ x: 0, y: 0 });
    expect(r.legs.at(-1)!.at(-1)).toEqual({ x: 4, y: 2 });
  });
});
