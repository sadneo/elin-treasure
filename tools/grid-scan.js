// Scan every (ox,oy) offset for tile size T; fewer unique tiles = grid aligned with the art.
const { loadRGB } = require('./lib');
const T = +(process.argv[2] || 24);
const { w, h, data } = loadRGB('assets/Elin_Global_Map.png');
const res = [];
for (let oy = 0; oy < T; oy++) for (let ox = 0; ox < T; ox++) {
  const seen = new Set(); let n = 0;
  for (let ty = oy; ty + T <= h; ty += T) for (let tx = ox; tx + T <= w; tx += T) {
    let hsh = 2166136261 >>> 0, h2 = 0;
    for (let y = 0; y < T; y++) { const row = ((ty + y) * w + tx) * 3; for (let k = 0; k < T * 3; k++) { hsh = Math.imul(hsh ^ data[row + k], 16777619) >>> 0; h2 = (h2 * 31 + data[row + k]) | 0; } }
    seen.add(hsh + ':' + h2); n++;
  }
  res.push({ ox, oy, unique: seen.size, n, frac: seen.size / n });
}
res.sort((a, b) => a.frac - b.frac);
console.log(`T=${T} best offsets (unique/total):`);
res.slice(0, 8).forEach(r => console.log(`  (${r.ox},${r.oy}) ${r.unique}/${r.n} = ${r.frac.toFixed(4)}`));
console.log('  worst:', res.at(-1));
