// Find the repeating tile period in a screenshot region via autocorrelation of luminance.
// Only pixels passing a mask (e.g. "is grass-colored") are used; pairs where either is masked out are skipped.
// usage: node tools/period.js file x y w h mask(grass|any) axis(x|y)
const { loadRGB } = require('./lib');
const [file, X, Y, W, H, mask = 'any', axis = 'x'] = process.argv.slice(2);
const img = loadRGB(file);
const x0 = +X, y0 = +Y, w = +W, h = +H;
const lum = (x, y) => { const i = (y * img.w + x) * 3; return 0.3 * img.data[i] + 0.59 * img.data[i + 1] + 0.11 * img.data[i + 2]; };
const ok = (x, y) => {
  if (mask === "any") return true;
  if (mask === "notparch") { const i = (y * img.w + x) * 3, r = img.data[i], g = img.data[i + 1], b = img.data[i + 2]; return r - b < 25; }
  const i = (y * img.w + x) * 3, r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
  return g > r && g > b + 20; // greenish (grass), excludes parchment (r>g)
};
let sum = 0, n = 0;
for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (ok(x, y)) { sum += lum(x, y); n++; }
const mean = sum / n;
const out = [];
for (let lag = 2; lag <= 64; lag++) {
  let num = 0, den = 0, c = 0;
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    const x2 = axis === 'x' ? x + lag : x, y2 = axis === 'y' ? y + lag : y;
    if (x2 >= x0 + w || y2 >= y0 + h || !ok(x, y) || !ok(x2, y2)) continue;
    const a = lum(x, y) - mean, b = lum(x2, y2) - mean; num += a * b; den += (a * a + b * b) / 2; c++;
  }
  out.push({ lag, r: num / den, c });
}
console.log(`${file} [${x0},${y0} ${w}x${h}] mask=${mask} axis=${axis} pixels=${n}`);
const peaks = out.filter((o, i) => i > 0 && i < out.length - 1 && o.r > out[i - 1].r && o.r >= out[i + 1].r).sort((a, b) => b.r - a.r);
console.log('  top peaks:', peaks.slice(0, 6).map(p => `${p.lag}:${p.r.toFixed(3)}`).join('  '));
