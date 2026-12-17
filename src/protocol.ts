// Messages between the UI thread and the worker.
import type { MatchResult } from './core/match.ts';
import type { Pt, Route } from './core/path.ts';
import type { Terrain } from './core/terrain.ts';

/** Cost per terrain; null = impassable (JSON can't carry Infinity). */
export type Costs = Record<Terrain, number | null>;

export type ToWorker =
  | { type: 'init'; base: string }
  | { type: 'match'; id: string; blob: Blob }
  | { type: 'route'; id: string; start: Pt; stops: Pt[]; costs: Costs; diagonal: boolean; returnToStart: boolean };

export type FromWorker =
  | { type: 'ready'; ms: number; terrain: { cols: number; rows: number; grid: Uint8Array } }
  | { type: 'matched'; id: string; thumb: Blob; result: MatchResult; uiScale: number; visibleFrac: number }
  | { type: 'routed'; id: string; route: Route; ms: number }
  | { type: 'error'; id?: string; message: string };
