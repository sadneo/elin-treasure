// Build the consensus parchment mask (majority vote over all screenshots, aligned to the parchment bbox).
// out/parchment-mask.png: white = parchment (hidden), black = terrain shows through.
const fs = require('fs');
const geom = require('../out/geom.json');
const { loadRGB, savePNG } = require('./lib');
const isParch = (r, g, b) => r > 150 && r - b > 45 && r >= g && g - b > 15;
const W = 567, H = 377, votes = new Uint16Array(W * H);
const imgs = geom.map(gm => ({ gm, img: loadRGB('test-maps/' + gm.file) }));
for (const { gm, img } of imgs) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const yy = gm.parchment.y0 + y, xx = gm.parchment.x0 + x; if (yy >= img.h || xx >= img.w) continue;
  const i = (yy * img.w + xx) * 3; if (isParch(img.data[i], img.data[i + 1], img.data[i + 2])) votes[y * W + x]++;
}
const out = { w: W, h: H, data: Buffer.alloc(W * H * 3) }; let hidden = 0;
for (let k = 0; k < W * H; k++) { const p = votes[k] * 2 > imgs.length; if (p) hidden++; out.data.fill(p ? 255 : 0, k * 3, k * 3 + 3); }
savePNG('out/parchment-mask.png', out);
console.log(`mask ${W}x${H}: ${(100 * (1 - hidden / (W * H))).toFixed(1)}% of the parchment rectangle shows terrain`);
// content similarity between screenshots on visible pixels
const names = geom.map(g => g.file.slice(6, 10));
console.log('mean abs RGB diff on visible pixels:\n      ' + names.join('  '));
for (const a of imgs) console.log(a.gm.file.slice(6, 10) + '  ' + imgs.map(b => {
  let s = 0, n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (votes[y * W + x] * 2 > imgs.length) continue;
    const ia = ((a.gm.parchment.y0 + y) * a.img.w + a.gm.parchment.x0 + x) * 3, ib = ((b.gm.parchment.y0 + y) * b.img.w + b.gm.parchment.x0 + x) * 3;
    if (ia + 2 >= a.img.data.length || ib + 2 >= b.img.data.length) continue;
    for (let c = 0; c < 3; c++) s += Math.abs(a.img.data[ia + c] - b.img.data[ib + c]); n += 3; }
  return (s / n).toFixed(0).padStart(4); }).join('  '));
