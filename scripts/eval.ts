// Run the full pipeline on test-maps/*.png and compare with test-maps/answers.json (if present).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { buildReference } from '../src/core/match.ts';
import { analyze } from '../src/core/pipeline.ts';
import { loadImage, loadMask, worldPath } from './node-image.ts';

const world = loadImage(worldPath() ?? 'assets/Elin_Global_Map.png');
let t = performance.now();
const ref = buildReference(world);
console.log(`reference built in ${(performance.now() - t).toFixed(0)} ms`);
const { mask } = loadMask('public/mask.png');
const answers: Record<string, { tile: [number, number] }> = existsSync('test-maps/answers.json')
  ? JSON.parse(readFileSync('test-maps/answers.json', 'utf8')).maps : {};
const files = (process.argv[2] ? [process.argv[2]] : readdirSync('test-maps').filter(f => f.endsWith('.png')).sort().map(f => `test-maps/${f}`));
let ok = 0, known = 0;
for (const f of files) {
  const name = f.split('/').pop()!;
  const a = analyze(loadImage(f), mask, ref), r = a.result, c = r.candidates;
  const exp = answers[name]?.tile;
  const mark = exp ? (c[0].tileX === exp[0] && c[0].tileY === exp[1] ? 'OK ' : 'BAD') : '   ';
  if (exp) { known++; if (mark === 'OK ') ok++; }
  console.log(`${mark} ${name}  tile=(${c[0].tileX},${c[0].tileY}) score=${c[0].score.toFixed(3)} 2nd=${c[1]?.score.toFixed(3)} (${c[1]?.tileX},${c[1]?.tileY}) margin=${r.margin.toFixed(3)} ${r.confidence.padEnd(6)} ${r.ms.toFixed(0)} ms`);
}
if (known) console.log(`${ok}/${known} match answers.json`);
