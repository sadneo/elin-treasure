// Compare parchment masks between screenshots, aligned on the parchment bbox.
const geom = require('../out/geom.json');
const { loadRGB } = require('./lib');
const isParch = (r, g, b) => r > 150 && r - b > 45 && r >= g && g - b > 15;
const W = 566, H = 376;
const masks = geom.map(gm => {
  const { w, data } = loadRGB('test-maps/' + gm.file); const m = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = ((gm.parchment.y0 + y) * w + gm.parchment.x0 + x) * 3; m[y * W + x] = isParch(data[i], data[i + 1], data[i + 2]) ? 1 : 0; }
  return m;
});
const names = geom.map(g => g.file.slice(6, 10));
console.log('pairwise mask agreement (%)\n      ' + names.join('  '));
masks.forEach((a, i) => console.log(names[i] + '  ' + masks.map(b => { let s = 0; for (let k = 0; k < a.length; k++) s += a[k] === b[k]; return (100 * s / a.length).toFixed(0).padStart(4); }).join('  ')));
