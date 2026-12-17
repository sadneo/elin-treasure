// Step 2: build a tile dictionary from the reference map.
// Each 24x24 tile -> descriptor (4x4-px average pooled, 6x6x3 = 108 dims).
// Greedy "leader" clustering on descriptor distance, then a refinement pass assigning
// every tile to its nearest cluster center. Outputs:
//   out/tiles.json     { T, cols, rows, classes:[{id,count,mean:[r,g,b]}], grid:[classId...] }
//   out/contact.png    one sample per class (largest first), labeled grid
//   out/classmap.png   world map recolored by class mean color (sanity check)
const fs = require('fs');
const { loadRGB, savePNG } = require('./lib');
const { execFileSync } = require('child_process');

const T = 24, P = 4, D = T / P; // pooled 6x6
const THRESH = +(process.argv[2] || 14); // mean abs diff per channel to join a cluster
const img = loadRGB('assets/Elin_Global_Map.png');
const cols = img.w / T, rows = img.h / T, N = cols * rows;

function descriptor(tx, ty) {
  const d = new Float32Array(D * D * 3);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const i = ((ty * T + y) * img.w + tx * T + x) * 3, j = ((Math.floor(y / P) * D) + Math.floor(x / P)) * 3;
    d[j] += img.data[i]; d[j + 1] += img.data[i + 1]; d[j + 2] += img.data[i + 2];
  }
  for (let k = 0; k < d.length; k++) d[k] /= P * P;
  return d;
}
const dist = (a, b) => { let s = 0; for (let k = 0; k < a.length; k++) s += Math.abs(a[k] - b[k]); return s / a.length; };

const desc = []; for (let ty = 0; ty < rows; ty++) for (let tx = 0; tx < cols; tx++) desc.push(descriptor(tx, ty));

// leader clustering
let centers = [];
for (const d of desc) {
  let best = -1, bd = Infinity;
  for (let c = 0; c < centers.length; c++) { const v = dist(d, centers[c]); if (v < bd) { bd = v; best = c; } }
  if (bd > THRESH) centers.push(d);
}
// refine: 3 rounds of k-means style reassignment
let assign = new Int32Array(N);
for (let round = 0; round < 3; round++) {
  for (let n = 0; n < N; n++) {
    let best = 0, bd = Infinity;
    for (let c = 0; c < centers.length; c++) { const v = dist(desc[n], centers[c]); if (v < bd) { bd = v; best = c; } }
    assign[n] = best;
  }
  const sums = centers.map(() => new Float32Array(D * D * 3)), cnt = new Int32Array(centers.length);
  for (let n = 0; n < N; n++) { const s = sums[assign[n]]; for (let k = 0; k < s.length; k++) s[k] += desc[n][k]; cnt[assign[n]]++; }
  centers = centers.map((c, i) => cnt[i] ? sums[i].map(v => v / cnt[i]) : c);
}
// order classes by size
const counts = new Map(); for (const a of assign) counts.set(a, (counts.get(a) || 0) + 1);
const order = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));
const remap = new Map(order.map((c, i) => [c, i]));
const grid = [...assign].map(a => remap.get(a));
const classes = order.map((c, i) => {
  const m = [0, 0, 0]; const cc = centers[c];
  for (let k = 0; k < cc.length; k += 3) { m[0] += cc[k]; m[1] += cc[k + 1]; m[2] += cc[k + 2]; }
  return { id: i, count: counts.get(c), mean: m.map(v => Math.round(v / (D * D))) };
});
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/tiles.json', JSON.stringify({ T, cols, rows, thresh: THRESH, classes, grid }));

// contact sheet: medoid-ish sample (first tile nearest to center) per class, 2x scale, 16 per row
const per = 16, S = T + 4, sheetW = per * S, sheetH = Math.ceil(classes.length / per) * S;
const sheet = { w: sheetW, h: sheetH, data: Buffer.alloc(sheetW * sheetH * 3, 40) };
order.forEach((c, i) => {
  let best = -1, bd = Infinity;
  for (let n = 0; n < N; n++) if (assign[n] === c) { const v = dist(desc[n], centers[c]); if (v < bd) { bd = v; best = n; } }
  const tx = best % cols, ty = Math.floor(best / cols), ox = (i % per) * S + 2, oy = Math.floor(i / per) * S + 2;
  for (let y = 0; y < T; y++) img.data.copy(sheet.data, ((oy + y) * sheetW + ox) * 3, ((ty * T + y) * img.w + tx * T) * 3, ((ty * T + y) * img.w + tx * T + T) * 3);
});
savePNG('out/contact.png', sheet);
execFileSync('magick', ['out/contact.png', '-scale', '200%', 'out/contact.png']);

// class map: each tile filled with its class's mean color
const cm = { w: cols, h: rows, data: Buffer.alloc(N * 3) };
grid.forEach((g, n) => { const m = classes[g].mean; cm.data[n * 3] = m[0]; cm.data[n * 3 + 1] = m[1]; cm.data[n * 3 + 2] = m[2]; });
savePNG('out/classmap.png', cm);
execFileSync('magick', ['out/classmap.png', '-scale', '800%', 'out/classmap.png']);

const cum = []; let acc = 0; for (const c of classes) { acc += c.count; cum.push(acc / N); }
console.log(`thresh=${THRESH}: ${classes.length} classes; top 10 cover ${(cum[9] * 100).toFixed(1)}%, top 50 cover ${(cum[Math.min(49, cum.length - 1)] * 100).toFixed(1)}%`);
console.log('singleton classes:', classes.filter(c => c.count === 1).length);
