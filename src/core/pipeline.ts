// Screenshot → match result. Shared by the worker, tests and eval scripts.
import type { RGB } from './image.ts';
import { match, type MatchResult, type Reference } from './match.ts';
import { findCircle, findParchment, normalizeParchment, validity, type Box } from './parchment.ts';

export interface Analysis {
  box: Box;
  uiScale: number;
  circle: { x: number; y: number };
  parch: RGB;
  visibleFrac: number;
  result: MatchResult;
}

export class AnalysisError extends Error {}

export function analyze(img: RGB, wear: Uint8Array, ref: Reference): Analysis {
  const box = findParchment(img);
  if (!box) throw new AnalysisError('No treasure map found in this image.');
  const { parch, uiScale } = normalizeParchment(img, box);
  const circle = findCircle(parch);
  if (!circle) throw new AnalysisError('Found a parchment but no red treasure circle.');
  const valid = validity(parch, wear);
  let vis = 0;
  for (const v of valid) vis += v;
  const visibleFrac = vis / valid.length;
  if (visibleFrac < 0.05) throw new AnalysisError('Almost no terrain is visible on this map.');
  const result = match(ref, parch, valid, circle);
  return { box, uiScale, circle, parch, visibleFrac, result };
}
