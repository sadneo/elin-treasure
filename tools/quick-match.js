// Proof-of-concept matcher, used to confirm the scale measured in step 3.
// Template = parchment crop, with only "terrain shows through" pixels kept (consensus mask minus
// the red circle and the close button), resampled to reference resolution at SCALE.
// Score = per-channel weighted normalized cross-correlation (cancels the parchment's sepia tint),
// coarse search over the whole map, then refined around the best coarse hits.
// usage: node tools/quick-match.js test-maps/X.png [scale=1.75]
const geomAll = require('../out/geom.json');
const { loadRGB } = require('./lib');

const file = process.argv[2], SCALE = +(process.argv[3] || 1.75);
const gm = geomAll.find(g => file.endsWith(g.file));
const shot = loadRGB(file), mask = loadRGB('out/parchment-mask.png'), ref = loadRGB('assets/Elin_Global_Map.png');
const MW = mask.w, MH = mask.h;
const isRed = (r, g, b) => r > 110 && r - g > 70 && r - b > 60;

// template pixels in parchment coords
function templateCells(F) { // F = cell size in ref px
  const cs = F * SCALE, cw = Math.floor(MW / cs), ch = Math.floor(MH / cs);
  const cells = [];
  for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
    let r = 0, g = 0, b = 0, n = 0, tot = 0;
    for (let v = Math.floor(cy * cs); v < Math.floor((cy + 1) * cs); v++) for (let u = Math.floor(cx * cs); u < Math.floor((cx + 1) * cs); u++) {
      tot++;
      if (mask.data[(v * MW + u) * 3] > 128) continue;           // parchment
      if (u > MW - 60 && v < 60) continue;                         // close button
      const sx = gm.parchment.x0 + u, sy = gm.parchment.y0 + v; if (sx >= shot.w || sy >= shot.h) continue;
      const i = (sy * shot.w + sx) * 3, R = shot.data[i], G = shot.data[i + 1], B = shot.data[i + 2];
      if (isRed(R, G, B)) continue;
      r += R; g += G; b += B; n++;
    }
    if (n / tot > 0.25) cells.push({ cx, cy, w: n / tot, c: [r / n, g / n, b / n] });
  }
  return { cells, cw, ch };
}
function refGrid(F) { // box-averaged reference at cell size F
  const w = Math.floor(ref.w / F), h = Math.floor(ref.h / F), d = new Float32Array(w * h * 3);
  for (let y = 0; y < h * F; y++) for (let x = 0; x < w * F; x++) { const i = (y * ref.w + x) * 3, j = (Math.floor(y / F) * w + Math.floor(x / F)) * 3; d[j] += ref.data[i]; d[j + 1] += ref.data[i + 1]; d[j + 2] += ref.data[i + 2]; }
  for (let k = 0; k < d.length; k++) d[k] /= F * F;
  return { w, h, d };
}
function score(T, R, X, Y) { // X,Y in grid cells of R; per-channel weighted NCC averaged
  let W = 0; const sa = [0, 0, 0], sb = [0, 0, 0], saa = [0, 0, 0], sbb = [0, 0, 0], sab = [0, 0, 0];
  for (const c of T.cells) {
    const j = ((Y + c.cy) * R.w + X + c.cx) * 3; W += c.w;
    for (let k = 0; k < 3; k++) { const a = c.c[k], b = R.d[j + k]; sa[k] += c.w * a; sb[k] += c.w * b; saa[k] += c.w * a * a; sbb[k] += c.w * b * b; sab[k] += c.w * a * b; }
  }
  let s = 0;
  for (let k = 0; k < 3; k++) {
    const ma = sa[k] / W, mb = sb[k] / W, va = saa[k] / W - ma * ma, vb = sbb[k] / W - mb * mb, cv = sab[k] / W - ma * mb;
    s += cv / Math.sqrt(Math.max(va, 1) * Math.max(vb, 1));
  }
  return s / 3;
}

const t0 = Date.now();
const F1 = 8, T1 = templateCells(F1), R1 = refGrid(F1);
let hits = [];
for (let Y = 0; Y + T1.ch <= R1.h; Y++) for (let X = 0; X + T1.cw <= R1.w; X++) hits.push({ X, Y, s: score(T1, R1, X, Y) });
hits.sort((a, b) => b.s - a.s);
// keep distinct coarse peaks (non-maximum suppression, 2 tiles)
const peaks = []; for (const h of hits) { if (peaks.length >= 15) break; if (peaks.every(p => Math.abs(p.X - h.X) > 6 || Math.abs(p.Y - h.Y) > 6)) peaks.push(h); }
// refine at F=2 within +-8 ref px
const F2 = 2, T2 = templateCells(F2), R2 = refGrid(F2);
const refined = peaks.map(p => {
  let best = null;
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const X = p.X * (F1 / F2) + dx, Y = p.Y * (F1 / F2) + dy;
    if (X < 0 || Y < 0 || X + T2.cw > R2.w || Y + T2.ch > R2.h) continue;
    const s = score(T2, R2, X, Y); if (!best || s > best.s) best = { px: X * F2, py: Y * F2, s };
  }
  return best;
}).filter(Boolean).sort((a, b) => b.s - a.s);
const c = gm.circle, cxRel = c.x - gm.parchment.x0, cyRel = c.y - gm.parchment.y0;
console.log(`${gm.file} scale=${SCALE}  (${Date.now() - t0} ms, ${T1.cells.length} coarse cells)`);
refined.slice(0, 5).forEach((r, i) => {
  const tx = Math.floor((r.px + cxRel / SCALE) / 24), ty = Math.floor((r.py + cyRel / SCALE) / 24);
  console.log(`  #${i + 1} score=${r.s.toFixed(3)} map-origin=(${r.px},${r.py})px  treasure tile=(${tx},${ty})`);
});
