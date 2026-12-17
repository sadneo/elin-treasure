// Step 1: verify the tile grid of the reference world map.
// (a) Boundary discontinuity: mean |pixel(x) - pixel(x+1)| per column/row, folded by x mod P.
//     At the true tile size P and offset, the seam columns stand out.
// (b) Exact-duplicate tiles: with the right grid, many 24x24 tiles are pixel-identical.
const { loadRGB } = require('./lib');
const img = loadRGB(process.argv[2] || 'assets/Elin_Global_Map.png');
const { w, h, data } = img;

const colDiff = new Float64Array(w - 1), rowDiff = new Float64Array(h - 1);
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  const i = (y * w + x) * 3;
  if (x < w - 1) colDiff[x] += Math.abs(data[i] - data[i + 3]) + Math.abs(data[i + 1] - data[i + 4]) + Math.abs(data[i + 2] - data[i + 5]);
  if (y < h - 1) { const j = i + w * 3; rowDiff[y] += Math.abs(data[i] - data[j]) + Math.abs(data[i + 1] - data[j + 1]) + Math.abs(data[i + 2] - data[j + 2]); }
}

function bestPeriod(diff, label) {
  const res = [];
  for (let P = 8; P <= 64; P++) {
    const fold = new Float64Array(P), cnt = new Float64Array(P);
    diff.forEach((v, x) => { fold[(x + 1) % P] += v; cnt[(x + 1) % P]++; }); // seam between x and x+1 -> boundary at x+1
    const avg = [...fold].map((v, i) => v / cnt[i]);
    const mean = avg.reduce((a, b) => a + b) / P;
    const max = Math.max(...avg), off = avg.indexOf(max);
    res.push({ P, off, contrast: max / mean });
  }
  res.sort((a, b) => b.contrast - a.contrast);
  console.log(`${label}: top periods by seam contrast`);
  res.slice(0, 6).forEach(r => console.log(`  P=${r.P} boundary offset=${r.off} contrast=${r.contrast.toFixed(3)}`));
}
bestPeriod(colDiff, 'columns (x)');
bestPeriod(rowDiff, 'rows (y)');

function dupStats(T, ox, oy) {
  const seen = new Map(); let n = 0;
  for (let ty = oy; ty + T <= h; ty += T) for (let tx = ox; tx + T <= w; tx += T) {
    let hsh = 2166136261 >>> 0;
    for (let y = 0; y < T; y++) { const row = ((ty + y) * w + tx) * 3; for (let k = 0; k < T * 3; k++) hsh = Math.imul(hsh ^ data[row + k], 16777619) >>> 0; }
    seen.set(hsh, (seen.get(hsh) || 0) + 1); n++;
  }
  let dupTiles = 0; for (const c of seen.values()) if (c > 1) dupTiles += c;
  return { T, ox, oy, tiles: n, unique: seen.size, inDupGroups: dupTiles, dupFrac: dupTiles / n };
}
console.log('exact-duplicate tiles (higher dupFrac = better grid):');
for (const [T, ox, oy] of [[24, 0, 0], [24, 12, 12], [24, 6, 0], [24, 0, 6], [16, 0, 0], [32, 0, 0], [48, 0, 0], [12, 0, 0]])
  console.log(' ', JSON.stringify(dupStats(T, ox, oy)));
