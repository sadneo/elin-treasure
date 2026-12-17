// Step 3: measure treasure-map geometry in each screenshot.
//  - parchment bounding box (tan pixels, largest dense rectangle via row/col coverage)
//  - red circle center (the treasure marker)
//  - visible-terrain fraction inside the map (pixels that are neither parchment nor circle)
// usage: node tools/treasure-geom.js test-maps/*.png   -> prints table, writes out/geom.json
const fs = require('fs');
const { loadRGB } = require('./lib');

const isParch = (r, g, b) => r > 150 && r - b > 45 && r >= g && g - b > 15;
const isRed = (r, g, b) => r > 110 && r - g > 70 && r - b > 60;

function geom(file) {
  const { w, h, data } = loadRGB(file);
  const rowCov = new Float64Array(h), colCov = new Float64Array(w);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3;
    if (isParch(data[i], data[i + 1], data[i + 2])) { rowCov[y]++; colCov[x]++; }
  }
  // the parchment's border is solid tan; take the outermost rows/cols with >50% tan coverage
  const span = (cov, len, other) => { let a = 0, b = len - 1; while (a < len && cov[a] < other * 0.5) a++; while (b > 0 && cov[b] < other * 0.5) b--; return [a, b]; };
  const [y0, y1] = span(rowCov, h, w), [x0, x1] = span(colCov, w, h);
  let rx = 0, ry = 0, rn = 0, vis = 0, tot = 0;
  // inner area: shrink by the decorative border (~6% each side)
  const mx = Math.round((x1 - x0) * 0.06), my = Math.round((y1 - y0) * 0.08);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = (y * w + x) * 3, r = data[i], g = data[i + 1], b = data[i + 2];
    if (isRed(r, g, b)) { rx += x; ry += y; rn++; continue; }
    if (x > x0 + mx && x < x1 - mx && y > y0 + my && y < y1 - my) { tot++; if (!isParch(r, g, b)) vis++; }
  }
  return { file: file.split('/').pop(), size: [w, h], parchment: { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 },
    circle: rn ? { x: Math.round(rx / rn), y: Math.round(ry / rn), px: rn } : null, visibleFrac: +(vis / tot).toFixed(3) };
}

const res = process.argv.slice(2).map(geom);
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/geom.json', JSON.stringify(res, null, 1));
console.log('file              size      parchment(x0,y0 wxh)   circle(x,y)  circle-rel-to-parchment-center  visible');
for (const r of res) {
  const p = r.parchment, c = r.circle;
  const rel = c ? `${c.x - (p.x0 + p.w / 2)},${c.y - (p.y0 + p.h / 2)}` : '-';
  console.log(`${r.file}  ${r.size.join('x').padEnd(8)}  ${p.x0},${p.y0} ${p.w}x${p.h}`.padEnd(48) + `${c ? c.x + ',' + c.y : '-'}`.padEnd(13) + rel.padEnd(32) + `${(r.visibleFrac * 100).toFixed(0)}%`);
}
