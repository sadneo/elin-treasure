import type { Candidate } from '../core/match.ts';
import type { Pt, Route } from '../core/path.ts';
import { DEFAULT_COSTS, TERRAIN, type Terrain } from '../core/terrain.ts';
import type { Costs, FromWorker, ToWorker } from '../protocol.ts';
import { MapView, type Marker } from './mapview.ts';
import './style.css';

// ---------- state ----------
interface MapEntry {
  id: string;
  name: string;
  thumb: string | null; // data URL of the normalized parchment
  status: 'pending' | 'done' | 'error';
  error?: string;
  candidates?: Candidate[];
  confidence?: 'high' | 'medium' | 'low';
  margin?: number;
  ms?: number;
  chosen: number;
}
interface Settings {
  diagonal: boolean;
  returnToStart: boolean;
  costs: Costs;
}
interface State {
  maps: MapEntry[];
  start: Pt | null;
  settings: Settings;
  selected: string | null;
  showTerrain: boolean;
}

const defaultCosts = (): Costs =>
  Object.fromEntries(TERRAIN.map(t => [t, Number.isFinite(DEFAULT_COSTS[t]) ? DEFAULT_COSTS[t] : null])) as Costs;

const STORE = 'elin-treasure:v1';
const state: State = load() ?? {
  maps: [],
  start: null,
  settings: { diagonal: true, returnToStart: false, costs: defaultCosts() },
  selected: null,
  showTerrain: false,
};
let route: Route | null = null;
let routeMs = 0;

function load(): State | null {
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return null;
    const s = JSON.parse(raw) as State;
    s.maps = s.maps.filter(m => m.status === 'done'); // pending/error ones lost their source image
    s.settings.costs = { ...defaultCosts(), ...s.settings.costs };
    return s;
  } catch {
    return null;
  }
}
let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(state));
    } catch {
      /* storage full or unavailable: the app works without persistence */
    }
  }, 300);
}

// ---------- worker ----------
const worker = new Worker(new URL('../worker.ts', import.meta.url), { type: 'module' });
const send = (m: ToWorker) => worker.postMessage(m);
const base = new URL('./', document.baseURI).href;
send({ type: 'init', base });
let routeReq = '';

worker.onmessage = async (e: MessageEvent<FromWorker>) => {
  const m = e.data;
  if (m.type === 'ready') {
    view.setTerrain(m.terrain);
    $('#status').textContent = '';
  } else if (m.type === 'matched') {
    const entry = state.maps.find(x => x.id === m.id);
    if (!entry) return;
    entry.thumb = await blobToDataURL(m.thumb);
    entry.status = 'done';
    entry.candidates = m.result.candidates;
    entry.confidence = m.result.confidence;
    entry.margin = m.result.margin;
    entry.ms = m.result.ms;
    entry.chosen = 0;
    changed();
    if (!state.maps.some(x => x.status === 'pending')) fitAll();
  } else if (m.type === 'routed') {
    if (m.id !== routeReq) return;
    route = m.route;
    routeMs = m.ms;
    render();
  } else if (m.type === 'error') {
    const entry = state.maps.find(x => x.id === m.id);
    if (entry) {
      entry.status = 'error';
      entry.error = m.message;
      render();
    } else {
      $('#status').textContent = m.message;
    }
  }
};

// ---------- map view ----------
const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const view = new MapView($<HTMLCanvasElement>('#map'));
fetch(new URL('world.webp', base))
  .then(r => r.blob())
  .then(b => createImageBitmap(b))
  .then(img => view.setWorld(img))
  .catch(() => ($('#status').textContent = 'Could not load the world map.'));

view.onTileClick = p => {
  state.start = p;
  changed();
};
view.onMarkerClick = key => {
  const [id, ci] = key.split(':');
  const entry = state.maps.find(m => m.id === id);
  if (!entry) return;
  if (ci !== undefined && state.selected === id) entry.chosen = Number(ci);
  state.selected = id;
  changed();
  document.getElementById(`card-${id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
};
view.onHover = p => {
  $('#coords').textContent = p ? `tile ${p.x}, ${p.y}` : '';
};

// ---------- input: paste / drop / pick ----------
function addFiles(files: Iterable<File>) {
  let n = 0;
  for (const f of files) {
    if (!f.type.startsWith('image/')) continue;
    const id = Math.random().toString(36).slice(2, 10);
    state.maps.push({ id, name: f.name && f.name !== 'image.png' ? f.name.replace(/\.\w+$/, '') : `Map ${state.maps.length + 1}`, thumb: null, status: 'pending', chosen: 0 });
    send({ type: 'match', id, blob: f });
    n++;
  }
  if (n) render();
}
document.addEventListener('paste', e => {
  const files = [...(e.clipboardData?.items ?? [])].filter(i => i.kind === 'file').map(i => i.getAsFile()!).filter(Boolean);
  if (files.length) {
    e.preventDefault();
    addFiles(files);
  }
});
let dragDepth = 0;
document.addEventListener('dragenter', e => {
  if (e.dataTransfer?.types.includes('Files')) { dragDepth++; document.body.classList.add('dragging'); }
});
document.addEventListener('dragleave', () => {
  if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); }
});
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => {
  e.preventDefault();
  dragDepth = 0;
  document.body.classList.remove('dragging');
  if (e.dataTransfer?.files.length) addFiles(e.dataTransfer.files);
});
$<HTMLInputElement>('#file').addEventListener('change', e => {
  const input = e.target as HTMLInputElement;
  if (input.files) addFiles(input.files);
  input.value = '';
});

// ---------- controls ----------
$('#zoom-in').onclick = () => view.zoomBy(1.5);
$('#zoom-out').onclick = () => view.zoomBy(1 / 1.5);
$('#zoom-fit').onclick = () => view.fit();
$<HTMLInputElement>('#show-terrain').checked = state.showTerrain;
$<HTMLInputElement>('#show-terrain').onchange = e => {
  state.showTerrain = (e.target as HTMLInputElement).checked;
  changed({ noRoute: true });
};
$<HTMLInputElement>('#diagonal').checked = state.settings.diagonal;
$<HTMLInputElement>('#diagonal').onchange = e => {
  state.settings.diagonal = (e.target as HTMLInputElement).checked;
  changed();
};
$<HTMLInputElement>('#return').checked = state.settings.returnToStart;
$<HTMLInputElement>('#return').onchange = e => {
  state.settings.returnToStart = (e.target as HTMLInputElement).checked;
  changed();
};
$('#clear-start').onclick = () => {
  state.start = null;
  changed();
};
$('#clear-all').onclick = () => {
  if (!state.maps.length || confirm(`Remove all ${state.maps.length} maps?`)) {
    state.maps = [];
    state.selected = null;
    changed();
  }
};
$('#reset-costs').onclick = () => {
  state.settings.costs = defaultCosts();
  renderCosts();
  changed();
};

function renderCosts() {
  const box = $('#costs');
  box.replaceChildren(
    ...TERRAIN.filter(t => t !== 'void').map(t => {
      const label = document.createElement('label');
      label.className = 'cost';
      const sw = document.createElement('span');
      sw.className = `swatch t-${t}`;
      const name = document.createElement('span');
      name.textContent = t.replace('_', ' ');
      const input = document.createElement('input');
      input.type = 'number';
      input.min = '0.1';
      input.step = '0.1';
      input.placeholder = '∞';
      input.title = 'Travel cost per tile. Leave empty for impassable.';
      input.value = state.settings.costs[t] === null ? '' : String(state.settings.costs[t]);
      input.onchange = () => {
        const v = parseFloat(input.value);
        state.settings.costs[t as Terrain] = Number.isFinite(v) && v > 0 ? v : null;
        changed();
      };
      label.append(sw, name, input);
      return label;
    }),
  );
}

// ---------- rendering ----------
const COLORS = ['#ffd54f', '#4fc3f7', '#ef5350', '#81c784', '#ba68c8', '#ff8a65', '#4db6ac', '#f06292', '#aed581', '#9575cd', '#ffb74d', '#64b5f6'];
const colorOf = (i: number) => COLORS[i % COLORS.length];
const doneMaps = () => state.maps.filter(m => m.status === 'done' && m.candidates?.length);

function changed(opts: { focus?: MapEntry; noRoute?: boolean } = {}) {
  save();
  if (!opts.noRoute) requestRoute();
  render();
  if (opts.focus?.candidates) {
    const c = opts.focus.candidates[opts.focus.chosen];
    view.focus(c.px, c.py, 0.75);
  }
}

/** Zoom to show every located treasure (and the start). */
function fitAll() {
  const pts = doneMaps().map(m => m.candidates![m.chosen]).map(c => [c.px, c.py]);
  if (state.start) pts.push([state.start.x * 24 + 12, state.start.y * 24 + 12]);
  if (!pts.length) return;
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  view.fitBounds(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
}

function requestRoute() {
  const maps = doneMaps();
  route = null;
  if (!state.start || !maps.length) {
    routeReq = '';
    return;
  }
  routeReq = Math.random().toString(36).slice(2);
  send({
    type: 'route',
    id: routeReq,
    start: state.start,
    stops: maps.map(m => ({ x: m.candidates![m.chosen].tileX, y: m.candidates![m.chosen].tileY })),
    costs: state.settings.costs,
    diagonal: state.settings.diagonal,
    returnToStart: state.settings.returnToStart,
  });
}

function render() {
  const maps = doneMaps();
  // map markers
  const markers: Marker[] = [];
  state.maps.forEach((m, i) => {
    if (m.status !== 'done' || !m.candidates) return;
    if (state.selected === m.id)
      m.candidates.forEach((c, ci) => {
        if (ci !== m.chosen) markers.push({ key: `${m.id}:${ci}`, label: String(ci + 1), px: c.px, py: c.py, color: colorOf(i), kind: 'alt' });
      });
    const c = m.candidates[m.chosen];
    markers.push({ key: m.id, label: String(i + 1), px: c.px, py: c.py, color: colorOf(i), kind: 'primary', dim: m.confidence === 'low' && state.selected !== m.id });
  });
  view.set({ markers, start: state.start, route: route?.legs ?? [], showTerrain: state.showTerrain, highlight: state.selected });

  // cards
  const list = $('#maps');
  $('#empty').hidden = state.maps.length > 0;
  list.replaceChildren(...state.maps.map((m, i) => card(m, i)));

  // route summary
  const sum = $('#route');
  if (!state.start) {
    sum.innerHTML = maps.length ? '<p class="hint">Click the map where you are to plan a route.</p>' : '';
  } else if (!maps.length) {
    sum.innerHTML = '<p class="hint">Start set. Add treasure maps to plan a route.</p>';
  } else if (!route) {
    sum.innerHTML = '<p class="hint">Planning…</p>';
  } else {
    const idx = (stop: number) => state.maps.indexOf(maps[stop]);
    const steps = route.order.map((s, k) => {
      const m = maps[s], c = m.candidates![m.chosen];
      return `<li><span class="dot" style="background:${colorOf(idx(s))}">${idx(s) + 1}</span> ${esc(m.name)} <span class="muted">(${c.tileX}, ${c.tileY}) · ${route!.legCosts[k].toFixed(1)}</span></li>`;
    });
    if (state.settings.returnToStart && route.order.length) steps.push(`<li><span class="dot start"></span> back to start <span class="muted">· ${route.legCosts.at(-1)!.toFixed(1)}</span></li>`);
    const warn = route.unreachable.length
      ? `<p class="warn">Unreachable with current costs: ${route.unreachable.map(s => `#${idx(s) + 1}`).join(', ')}</p>`
      : '';
    sum.innerHTML = `<h2>Route <span class="muted">total ${route.total.toFixed(1)} · ${routeMs.toFixed(0)} ms</span></h2>
      <ol class="steps"><li><span class="dot start"></span> start <span class="muted">(${state.start.x}, ${state.start.y})</span></li>${steps.join('')}</ol>${warn}`;
  }
  $('#clear-start').hidden = !state.start;
  $('#clear-all').hidden = !state.maps.length;
}

function card(m: MapEntry, i: number): HTMLElement {
  const el = document.createElement('article');
  el.className = `card ${state.selected === m.id ? 'selected' : ''} ${m.status}`;
  el.id = `card-${m.id}`;
  el.tabIndex = 0;
  const head = document.createElement('header');
  head.innerHTML = `<span class="dot" style="background:${colorOf(i)}">${i + 1}</span><span class="name">${esc(m.name)}</span>`;
  if (m.status === 'done') {
    const b = document.createElement('span');
    b.className = `badge ${m.confidence}`;
    b.textContent = m.confidence!;
    b.title = `Score lead over the next location: ${m.margin!.toFixed(3)}`;
    head.append(b);
  }
  const rm = document.createElement('button');
  rm.className = 'icon remove';
  rm.title = 'Remove';
  rm.setAttribute('aria-label', `Remove ${m.name}`);
  rm.textContent = '×';
  rm.onclick = ev => {
    ev.stopPropagation();
    state.maps = state.maps.filter(x => x.id !== m.id);
    if (state.selected === m.id) state.selected = null;
    changed();
  };
  head.append(rm);
  el.append(head);

  if (m.thumb) {
    const img = document.createElement('img');
    img.src = m.thumb;
    img.alt = `Treasure map ${i + 1}`;
    img.className = 'thumb';
    el.append(img);
  }
  if (m.status === 'pending') {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'Matching…';
    el.append(p);
  } else if (m.status === 'error') {
    const p = document.createElement('p');
    p.className = 'warn';
    p.textContent = m.error ?? 'Failed';
    el.append(p);
  } else if (m.candidates) {
    const c = m.candidates[m.chosen];
    const info = document.createElement('p');
    info.className = 'tile';
    info.innerHTML = `Tile <b>${c.tileX}, ${c.tileY}</b> <span class="muted">score ${c.score.toFixed(2)} · ${m.ms!.toFixed(0)} ms</span>`;
    el.append(info);
    if (m.confidence !== 'high' || state.selected === m.id) {
      const alts = document.createElement('div');
      alts.className = 'alts';
      alts.setAttribute('role', 'radiogroup');
      alts.setAttribute('aria-label', 'Candidate locations');
      m.candidates.forEach((cc, ci) => {
        const b = document.createElement('button');
        b.className = ci === m.chosen ? 'on' : '';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(ci === m.chosen));
        b.textContent = `${ci + 1} · ${cc.tileX},${cc.tileY} · ${cc.score.toFixed(2)}`;
        b.onclick = ev => {
          ev.stopPropagation();
          m.chosen = ci;
          state.selected = m.id;
          changed();
          view.focus(cc.px, cc.py, 0.75);
        };
        alts.append(b);
      });
      el.append(alts);
    }
    if (m.confidence === 'low') {
      const p = document.createElement('p');
      p.className = 'hint';
      p.textContent = 'Low confidence: little distinctive terrain visible. Check the candidates.';
      el.append(p);
    }
  }
  el.onclick = () => {
    state.selected = state.selected === m.id ? null : m.id;
    render();
    if (m.candidates) {
      const c = m.candidates[m.chosen];
      view.focus(c.px, c.py, 0.75);
    }
  };
  el.onmouseenter = () => view.set({ highlight: m.id });
  el.onmouseleave = () => view.set({ highlight: state.selected });
  return el;
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const blobToDataURL = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });

renderCosts();
changed({ noRoute: false });

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(new URL('sw.js', base)).catch(() => {});
}
