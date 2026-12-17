// Minimal RGB image helpers shared by the browser and Node.

/** 8-bit RGB image, 3 bytes per pixel, row-major. */
export interface RGB {
  w: number;
  h: number;
  data: Uint8Array;
}

/** Convert RGBA (canvas ImageData / magick rgba) to RGB. Fully transparent pixels become black so
 *  browser (premultiplied) and Node decoding agree. */
export function fromRGBA(w: number, h: number, rgba: Uint8Array | Uint8ClampedArray): RGB {
  const data = new Uint8Array(w * h * 3);
  for (let i = 0, j = 0; i < w * h * 4; i += 4, j += 3) {
    if (rgba[i + 3] === 0) continue;
    data[j] = rgba[i];
    data[j + 1] = rgba[i + 1];
    data[j + 2] = rgba[i + 2];
  }
  return { w, h, data };
}

export function toRGBA(img: RGB): Uint8ClampedArray {
  const out = new Uint8ClampedArray(img.w * img.h * 4);
  for (let i = 0, j = 0; j < img.w * img.h * 3; i += 4, j += 3) {
    out[i] = img.data[j];
    out[i + 1] = img.data[j + 1];
    out[i + 2] = img.data[j + 2];
    out[i + 3] = 255;
  }
  return out;
}

/** Crop; areas outside the source are left black. */
export function crop(img: RGB, x0: number, y0: number, w: number, h: number): RGB {
  const data = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const sy = y0 + y;
    if (sy < 0 || sy >= img.h) continue;
    for (let x = 0; x < w; x++) {
      const sx = x0 + x;
      if (sx < 0 || sx >= img.w) continue;
      const s = (sy * img.w + sx) * 3, d = (y * w + x) * 3;
      data[d] = img.data[s];
      data[d + 1] = img.data[s + 1];
      data[d + 2] = img.data[s + 2];
    }
  }
  return { w, h, data };
}

/** Bilinear resize (used to normalize parchments captured at other UI scales). */
export function resize(img: RGB, w: number, h: number): RGB {
  const data = new Uint8Array(w * h * 3);
  const sx = img.w / w, sy = img.h / h;
  for (let y = 0; y < h; y++) {
    const fy = Math.min(img.h - 1, Math.max(0, (y + 0.5) * sy - 0.5));
    const y0 = Math.floor(fy), y1 = Math.min(img.h - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(img.w - 1, Math.max(0, (x + 0.5) * sx - 0.5));
      const x0 = Math.floor(fx), x1 = Math.min(img.w - 1, x0 + 1), tx = fx - x0;
      for (let c = 0; c < 3; c++) {
        const a = img.data[(y0 * img.w + x0) * 3 + c], b = img.data[(y0 * img.w + x1) * 3 + c];
        const d = img.data[(y1 * img.w + x0) * 3 + c], e = img.data[(y1 * img.w + x1) * 3 + c];
        data[(y * w + x) * 3 + c] = Math.round((a * (1 - tx) + b * tx) * (1 - ty) + (d * (1 - tx) + e * tx) * ty);
      }
    }
  }
  return { w, h, data };
}

/** Planar float image, box-averaged at cell size F (one value per F×F block per channel). */
export interface Planar {
  w: number;
  h: number;
  F: number;
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
}

export function boxDownsample(img: RGB, F: number): Planar {
  const w = Math.floor(img.w / F), h = Math.floor(img.h / F), n = w * h;
  const r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n);
  for (let y = 0; y < h * F; y++) {
    const row = Math.floor(y / F) * w;
    for (let x = 0; x < w * F; x++) {
      const i = (y * img.w + x) * 3, j = row + Math.floor(x / F);
      r[j] += img.data[i];
      g[j] += img.data[i + 1];
      b[j] += img.data[i + 2];
    }
  }
  const k = 1 / (F * F);
  for (let j = 0; j < n; j++) {
    r[j] *= k;
    g[j] *= k;
    b[j] *= k;
  }
  return { w, h, F, r, g, b };
}
