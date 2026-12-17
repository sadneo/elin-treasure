// Node-only image IO via ImageMagick (dev/test tooling; the browser uses canvas instead).
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fromRGBA, type RGB } from '../src/core/image.ts';

// ImageMagick 7 ships `magick`; IM6 (e.g. Ubuntu CI runners) only has `convert`/`identify`.
let im7: boolean | undefined;
const hasIM7 = () => (im7 ??= (() => { try { execFileSync('magick', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })());
export const convert = (args: string[], opts: Parameters<typeof execFileSync>[2] = {}) =>
  hasIM7() ? execFileSync('magick', args, opts) : execFileSync('convert', args, opts);
const identify = (args: string[]) => (hasIM7() ? execFileSync('magick', ['identify', ...args]) : execFileSync('identify', args));

export function loadImage(path: string): RGB {
  const [w, h] = identify(['-format', '%w %h', `${path}[0]`]).toString().trim().split(' ').map(Number);
  const rgba = convert([path, '-depth', '8', 'rgba:-'], { maxBuffer: 1 << 28 }) as Buffer;
  return fromRGBA(w, h, rgba);
}

export function savePNG(path: string, img: RGB): void {
  convert(['-size', `${img.w}x${img.h}`, '-depth', '8', 'rgb:-', path], { input: img.data });
}

/** Load a 0/1 mask stored as a grayscale PNG (white = 1). */
export function loadMask(path: string): { w: number; h: number; mask: Uint8Array } {
  const img = loadImage(path);
  const mask = new Uint8Array(img.w * img.h);
  for (let k = 0; k < mask.length; k++) mask[k] = img.data[k * 3] > 127 ? 1 : 0;
  return { w: img.w, h: img.h, mask };
}

export function saveMask(path: string, w: number, h: number, mask: Uint8Array): void {
  convert(['-size', `${w}x${h}`, '-depth', '8', 'gray:-', '-type', 'Bilevel', path], {
    input: Buffer.from(mask.map(v => (v ? 255 : 0))),
  });
}

/** The reference map: the source PNG if downloaded, else the committed lossless WebP (pixel-identical). */
export const WORLD_PATHS = ['assets/Elin_Global_Map.png', 'public/world.webp'];
export function worldPath(): string | null {
  return WORLD_PATHS.find(p => existsSync(p)) ?? null;
}
