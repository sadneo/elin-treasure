// Shared helpers: load PNGs as raw RGB via ImageMagick (no npm deps).
const { execFileSync } = require('child_process');

function loadRGB(path) {
  const size = execFileSync('magick', ['identify', '-format', '%w %h', path]).toString().trim().split(' ').map(Number);
  const buf = execFileSync('magick', [path, '-alpha', 'off', '-depth', '8', 'rgb:-'], { maxBuffer: 1 << 28 });
  return { w: size[0], h: size[1], data: buf };
}

function savePNG(path, img) {
  execFileSync('magick', ['-size', `${img.w}x${img.h}`, '-depth', '8', 'rgb:-', path], { input: img.data });
}

module.exports = { loadRGB, savePNG };
