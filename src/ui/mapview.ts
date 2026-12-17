// Canvas world map with pan/zoom, candidate markers, start flag, route and terrain overlay.
import type { Pt } from '../core/path.ts';
import { TERRAIN, TERRAIN_COLORS } from '../core/terrain.ts';

const TILE = 24;

export interface Marker {
  key: string;
  label: string;
  px: number;
  py: number;
  color: string;
  /** primary = chosen candidate; alt = other candidates of the selected map */
  kind: 'primary' | 'alt';
  dim?: boolean;
}

export interface ViewData {
  markers: Marker[];
  start: Pt | null;
  route: Pt[][];
  showTerrain: boolean;
  highlight: string | null;
}

export class MapView {
  private ctx: CanvasRenderingContext2D;
  private world: ImageBitmap | null = null;
  private terrainLayer: HTMLCanvasElement | null = null;
  private scale = 1;
  private tx = 0;
  private ty = 0;
  private data: ViewData = { markers: [], start: null, route: [], showTerrain: false, highlight: null };
  private hover: Pt | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private drag: { x: number; y: number; moved: boolean } | null = null;
  private pinch: { d: number; scale: number } | null = null;
  private raf = 0;
  private fitted = false;

  onTileClick: (p: Pt) => void = () => {};
  onMarkerClick: (key: string) => void = () => {};
  onHover: (p: Pt | null) => void = () => {};

  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(canvas);
    canvas.addEventListener('wheel', e => this.wheel(e), { passive: false });
    canvas.addEventListener('pointerdown', e => this.down(e));
    canvas.addEventListener('pointermove', e => this.move(e));
    canvas.addEventListener('pointerup', e => this.up(e));
    canvas.addEventListener('pointercancel', e => this.up(e));
    canvas.addEventListener('pointerleave', () => { this.hover = null; this.onHover(null); this.request(); });
    canvas.addEventListener('dblclick', e => { const p = this.local(e); this.zoomAt(p.x, p.y, 2); });
  }

  setWorld(img: ImageBitmap) {
    this.world = img;
    this.fit();
  }

  setTerrain(t: { cols: number; rows: number; grid: Uint8Array }) {
    const c = document.createElement('canvas');
    c.width = t.cols;
    c.height = t.rows;
    const ctx = c.getContext('2d')!, id = ctx.createImageData(t.cols, t.rows);
    const rgb = TERRAIN.map(n => [1, 3, 5].map(o => parseInt(TERRAIN_COLORS[n].slice(o, o + 2), 16)));
    t.grid.forEach((v, k) => {
      id.data.set([...rgb[v], TERRAIN[v] === 'void' ? 0 : 255], k * 4);
    });
    ctx.putImageData(id, 0, 0);
    this.terrainLayer = c;
    this.request();
  }

  set(data: Partial<ViewData>) {
    Object.assign(this.data, data);
    this.request();
  }

  /** Center the view on a reference-px location, zooming in if far out. */
  focus(px: number, py: number, minScale = 1) {
    const r = this.canvas.getBoundingClientRect();
    this.scale = Math.max(this.scale, minScale);
    this.tx = r.width / 2 - px * this.scale;
    this.ty = r.height / 2 - py * this.scale;
    this.request();
  }

  /** Fit a reference-px rectangle into view (with padding in screen px). */
  fitBounds(x0: number, y0: number, x1: number, y1: number, pad = 60) {
    const r = this.canvas.getBoundingClientRect();
    const w = Math.max(x1 - x0, 24 * 12), h = Math.max(y1 - y0, 24 * 12);
    this.scale = Math.min(4, Math.max(0.1, Math.min((r.width - 2 * pad) / w, (r.height - 2 * pad) / h)));
    this.tx = r.width / 2 - ((x0 + x1) / 2) * this.scale;
    this.ty = r.height / 2 - ((y0 + y1) / 2) * this.scale;
    this.request();
  }

  fit() {
    if (!this.world) return;
    const r = this.canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.scale = Math.min(r.width / this.world.width, r.height / this.world.height);
    this.tx = (r.width - this.world.width * this.scale) / 2;
    this.ty = (r.height - this.world.height * this.scale) / 2;
    this.fitted = true;
    this.request();
  }

  zoomBy(f: number) {
    const r = this.canvas.getBoundingClientRect();
    this.zoomAt(r.width / 2, r.height / 2, f);
  }

  private resize() {
    const dpr = devicePixelRatio || 1, r = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    if (!this.fitted) this.fit();
    this.request();
  }

  private local(e: { clientX: number; clientY: number }) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private toWorld(x: number, y: number) {
    return { x: (x - this.tx) / this.scale, y: (y - this.ty) / this.scale };
  }

  private zoomAt(x: number, y: number, f: number) {
    const ns = Math.min(8, Math.max(0.1, this.scale * f));
    const w = this.toWorld(x, y);
    this.scale = ns;
    this.tx = x - w.x * ns;
    this.ty = y - w.y * ns;
    this.request();
  }

  private wheel(e: WheelEvent) {
    e.preventDefault();
    const p = this.local(e);
    this.zoomAt(p.x, p.y, Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)));
  }

  private down(e: PointerEvent) {
    this.canvas.setPointerCapture(e.pointerId);
    const p = this.local(e);
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 1) this.drag = { ...p, moved: false };
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), scale: this.scale };
      if (this.drag) this.drag.moved = true;
    }
  }

  private move(e: PointerEvent) {
    const p = this.local(e);
    if (this.pointers.has(e.pointerId)) {
      const prev = this.pointers.get(e.pointerId)!;
      this.pointers.set(e.pointerId, p);
      if (this.pinch && this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        this.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, (this.pinch.scale * (d / this.pinch.d)) / this.scale);
        return;
      }
      if (this.drag) {
        if (Math.hypot(p.x - this.drag.x, p.y - this.drag.y) > 4) this.drag.moved = true;
        if (this.drag.moved) {
          this.tx += p.x - prev.x;
          this.ty += p.y - prev.y;
          this.canvas.style.cursor = 'grabbing';
          this.request();
        }
      }
    }
    const w = this.toWorld(p.x, p.y);
    const t = { x: Math.floor(w.x / TILE), y: Math.floor(w.y / TILE) };
    const inside = this.world && w.x >= 0 && w.y >= 0 && w.x < this.world.width && w.y < this.world.height;
    const nh = inside ? t : null;
    if (nh?.x !== this.hover?.x || nh?.y !== this.hover?.y) {
      this.hover = nh;
      this.onHover(nh);
      this.request();
    }
    this.canvas.style.cursor = this.drag?.moved ? 'grabbing' : this.markerAt(p.x, p.y) ? 'pointer' : 'crosshair';
  }

  private up(e: PointerEvent) {
    const wasClick = this.drag && !this.drag.moved && this.pointers.size === 1;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (wasClick && e.type === 'pointerup') {
      const p = this.local(e), m = this.markerAt(p.x, p.y);
      if (m) this.onMarkerClick(m.key);
      else {
        const w = this.toWorld(p.x, p.y);
        if (this.world && w.x >= 0 && w.y >= 0 && w.x < this.world.width && w.y < this.world.height) {
          this.onTileClick({ x: Math.floor(w.x / TILE), y: Math.floor(w.y / TILE) });
        }
      }
    }
    if (!this.pointers.size) this.drag = null;
    this.canvas.style.cursor = 'crosshair';
  }

  private markerAt(x: number, y: number): Marker | null {
    for (const m of [...this.data.markers].reverse()) {
      const sx = m.px * this.scale + this.tx, sy = m.py * this.scale + this.ty;
      if (Math.hypot(sx - x, sy - y - (m.kind === 'primary' ? 14 : 0)) < (m.kind === 'primary' ? 14 : 9)) return m;
    }
    return null;
  }

  private request() {
    if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); });
  }

  private draw() {
    const { ctx, canvas } = this, dpr = devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!this.world) return;
    const s = this.scale * dpr;
    ctx.setTransform(s, 0, 0, s, this.tx * dpr, this.ty * dpr);
    ctx.imageSmoothingEnabled = this.scale < 1;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.world, 0, 0);
    if (this.data.showTerrain && this.terrainLayer) {
      ctx.imageSmoothingEnabled = false;
      ctx.globalAlpha = 0.5;
      ctx.drawImage(this.terrainLayer, 0, 0, this.terrainLayer.width * TILE, this.terrainLayer.height * TILE);
      ctx.globalAlpha = 1;
    }
    const px = 1 / this.scale; // one screen px in world units

    if (this.hover) {
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 1.5 * px;
      ctx.strokeRect(this.hover.x * TILE, this.hover.y * TILE, TILE, TILE);
    }

    // route
    for (const leg of this.data.route) {
      if (leg.length < 2) continue;
      for (const [w, c] of [[6, 'rgba(0,0,0,0.55)'], [3, '#ffd54f']] as const) {
        ctx.beginPath();
        leg.forEach((p, i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, p.x * TILE + TILE / 2, p.y * TILE + TILE / 2));
        ctx.strokeStyle = c;
        ctx.lineWidth = w * px;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke();
      }
    }

    // screen-space overlays
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const scr = (x: number, y: number) => [x * this.scale + this.tx, y * this.scale + this.ty] as const;
    if (this.data.start) {
      const [x, y] = scr(this.data.start.x * TILE + TILE / 2, this.data.start.y * TILE + TILE / 2);
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#111';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#111';
      ctx.fill();
    }
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const m of this.data.markers) {
      const [x, y] = scr(m.px, m.py);
      const hl = this.data.highlight === m.key;
      ctx.globalAlpha = m.dim ? 0.45 : 1;
      if (m.kind === 'alt') {
        ctx.beginPath();
        ctx.arc(x, y, 8, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = m.color;
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = '600 10px system-ui, sans-serif';
        ctx.fillText(m.label, x, y + 0.5);
        ctx.font = '600 12px system-ui, sans-serif';
      } else {
        // pin: circle above the point with a tail
        const r = hl ? 13 : 11;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.arc(x, y - r - 4, r, Math.PI * 0.75, Math.PI * 0.25);
        ctx.closePath();
        ctx.fillStyle = m.color;
        ctx.fill();
        ctx.lineWidth = hl ? 3 : 2;
        ctx.strokeStyle = hl ? '#fff' : 'rgba(0,0,0,0.7)';
        ctx.stroke();
        ctx.fillStyle = '#111';
        ctx.fillText(m.label, x, y - r - 3.5);
      }
      ctx.globalAlpha = 1;
    }
  }
}
