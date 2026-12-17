/// <reference lib="webworker" />
// Heavy lifting off the main thread: decoding, matching, pathfinding.
import { fromRGBA, toRGBA, type RGB } from './core/image.ts';
import { buildReference, type Reference } from './core/match.ts';
import { PARCH_H, PARCH_W } from './core/parchment.ts';
import { costGrid, TERRAIN, type Terrain, type TerrainGrid } from './core/terrain.ts';
import { planRoute } from './core/path.ts';
import { analyze } from './core/pipeline.ts';
import type { ToWorker, FromWorker } from './protocol.ts';

declare const self: DedicatedWorkerGlobalScope;

let ref: Reference, wear: Uint8Array, terrain: TerrainGrid;
let ready: Promise<void> | null = null;

async function decode(blob: Blob): Promise<RGB> {
  const bmp = await createImageBitmap(blob);
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return fromRGBA(c.width, c.height, ctx.getImageData(0, 0, c.width, c.height).data);
}

async function fetchBlob(base: string, name: string): Promise<Blob> {
  const r = await fetch(new URL(name, base));
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  return r.blob();
}

async function init(base: string) {
  const t0 = performance.now();
  const [world, mask, terr] = await Promise.all([
    fetchBlob(base, 'world.webp').then(decode),
    fetchBlob(base, 'mask.png').then(decode),
    fetchBlob(base, 'terrain.json').then(b => b.text()).then(JSON.parse),
  ]);
  ref = buildReference(world);
  wear = new Uint8Array(PARCH_W * PARCH_H);
  for (let k = 0; k < wear.length; k++) wear[k] = mask.data[k * 3] > 127 ? 1 : 0;
  const types: string[] = terr.types;
  terrain = {
    cols: terr.cols,
    rows: terr.rows,
    grid: Uint8Array.from(terr.grid as string, (ch: string) => TERRAIN.indexOf(types[ch.charCodeAt(0) - 97] as Terrain)),
  };
  post({ type: 'ready', ms: performance.now() - t0, terrain: { cols: terrain.cols, rows: terrain.rows, grid: terrain.grid } });
}

async function thumb(img: RGB): Promise<Blob> {
  const c = new OffscreenCanvas(img.w, img.h);
  c.getContext('2d')!.putImageData(new ImageData(toRGBA(img) as ImageDataArray, img.w, img.h), 0, 0);
  return c.convertToBlob({ type: 'image/webp', quality: 0.8 });
}

function post(msg: FromWorker) {
  self.postMessage(msg);
}

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  try {
    if (m.type === 'init') {
      ready = init(m.base);
      await ready;
    } else if (m.type === 'match') {
      await ready;
      const img = await decode(m.blob);
      const a = analyze(img, wear, ref);
      post({ type: 'matched', id: m.id, thumb: await thumb(a.parch), result: a.result, uiScale: a.uiScale, visibleFrac: a.visibleFrac });
    } else if (m.type === 'route') {
      await ready;
      const costs = Object.fromEntries(TERRAIN.map(t => [t, m.costs[t] ?? Infinity])) as Record<Terrain, number>;
      const t0 = performance.now();
      const route = planRoute({ cols: terrain.cols, rows: terrain.rows, cost: costGrid(terrain, costs) }, m.start, m.stops, {
        diagonal: m.diagonal,
        returnToStart: m.returnToStart,
      });
      post({ type: 'routed', id: m.id, route, ms: performance.now() - t0 });
    }
  } catch (err) {
    post({ type: 'error', id: 'id' in m ? m.id : undefined, message: err instanceof Error ? err.message : String(err) });
  }
};
