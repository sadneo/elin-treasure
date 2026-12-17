# Web app: technical plan

> **Status: built (2026-12-17).** Everything below was the plan. Where the implementation differs, it's listed under [As built](#as-built) at the end.

## Requirements

- A static site with **no backend**. Screenshots never leave the browser, and nothing loads from the network after the first page load.
- Paste with Ctrl+V, drag and drop, or a file picker. Several screenshots per session.
- For each map: the top candidate locations with a confidence score, shown on the world map. The user can switch a map to its second or third candidate.
- A start position, set by clicking (v1) or detected from the screenshot (later).
- The best route through all the treasures, drawn on the map, with the total cost.
- Matching never freezes the page. The target is **under 100 ms per map**, and CI fails above 1.5 s. See [`optimization.md`](optimization.md).
- Hosted on **GitHub Pages**. That's what `optimization.md` assumes, and a local preview works too.

## Stack

| Concern | Choice | Why |
|---|---|---|
| Language | **TypeScript** | One core library runs in both the browser and Node (for tests and the CLI tools) |
| Build | **Vite** (development only) | Fast reload, bundles the Web Worker, outputs a plain `dist/` folder |
| UI | **Plain TS + DOM, no framework** | The UI is small: a drop zone, a list of maps and one map view. Easy to add Preact later if it grows |
| Map view | **Canvas 2D** with its own pan and zoom | One image plus markers and a line. Leaflet (`CRS.Simple`) would work but adds a dependency for little gain |
| Heavy work | **Web Worker** | Matching and pathfinding run off the main thread |
| Tests | **Vitest** | Runs the shared core against `test-maps/` and synthetic maps |
| Runtime dependencies | **None** | Image decoding uses `createImageBitmap` and `OffscreenCanvas`, both built into the browser |

The existing `tools/*.js` scripts become thin wrappers around the shared core, so the browser and the tests run the same code.

## Repo layout

```
src/
  core/            # pure TS, no DOM — shared by browser + node
    image.ts       # RGB buffers, box downsample, crop
    parchment.ts   # find parchment bbox, red circle, build validity mask
    match.ts       # per-channel weighted NCC, coarse→fine search, candidates
    tiles.ts       # tile grid, class→terrain mapping
    path.ts        # A* on tile grid, Held–Karp / 2-opt ordering
  worker.ts        # message API: addScreenshot → candidates; route → path
  ui/
    main.ts        # paste/drop/file, state, wiring
    mapview.ts     # canvas pan/zoom, markers, route
    list.ts        # per-map cards: thumbnail, candidates, confidence
  assets/          # generated at build (see below)
scripts/           # node: precompute assets, eval on test-maps + synthetic
docs/
```

## Precomputed assets

A Node script generates the small assets (mask, tiles, terrain) once. Downsampled versions of the world map are **not** shipped: the worker computes them from the world image at startup, in about 150 ms, to keep downloads small.

| Asset | Size (approx.) | Contents |
|---|---|---|
| `world.webp` | **361 KB** (lossless, checked to be pixel-identical to the 821 KB PNG) | The ylvapedia map, for display and as the matching source |
| *(made in the worker)* | 0 | Box-averaged reference map at 16, 8 and 2 px cells, for the coarse-to-fine search |
| `mask.png` | about 10 KB | The fixed parchment wear mask at 567 × 377, with the close button removed |
| `tiles.json` | about 30 KB | 128 × 112 tile class grid |
| `terrain.json` | small | Class → terrain type (water, grass, forest, mountain_gray, road, …) → travel cost. **Hand-edited** |

## Matching pipeline (in the worker)

1. **Decode** the screenshot into RGB.
2. **Find the parchment** by looking for the tan border rows and columns, as `treasure-geom` does now.
3. **Normalize the scale.** Measured scale = 1.75 × (parchment width / 567). This handles other screen resolutions and UI scaling: our 567 × 377 only holds at your current resolution. Resize the found parchment to 567 × 377 before applying the mask.
4. **Build the validity mask:** the fixed mask, minus red-circle pixels, minus the close button.
5. **Coarse search:** per-channel weighted cross-correlation over the whole map, in 16px cells. Measured: the same best answer as 8px on all 12 test maps, with the whole run going from 760 to 250 ms in Node. Further speed-ups are in `optimization.md`.
6. **Refine** at 8px and then 2px around the top peaks, then rank.
7. **Find the treasure tile** from the circle's position: origin + circle offset / scale, divided by 24.
8. **Confidence** = how far the best score is ahead of the second-best (a separate location).
9. Return the top 5 candidates, each with a score, tile coordinates and a margin.

**Snow and plain-terrain maps** (known weak spot): v1 shows them as low confidence and lets the user pick a candidate. v2 adds a full-resolution pass that gives tiles with a lot of detail (rocks, trees, mountains) extra weight.

## Pathfinding

- **Grid:** 128 × 112 tiles. Each tile's cost comes from `tiles.json` and `terrain.json`. Water and gray mountains are impassable, and bridges can be crossed.
- **Movement:** 8-directional with a cost of √2 on diagonals. This is an assumption until checked in-game, and it's a setting.
- **One leg:** A* with an octile-distance heuristic. 14k cells takes about a millisecond.
- **Visiting order:** first, A* between every pair of points (start plus *n* treasures). Then for n ≤ 12, use Held–Karp, which is exact and fast. Above that, use nearest-neighbor plus 2-opt improvement. Options: end at the last treasure, or return to the start.
- **Costs** stay editable in `terrain.json` until real travel times are known.

**Labeling the 117 tile classes with terrain types** is a one-time job. A script makes a first guess from each class's average color, and then I review it against `out/contact.png`. A small labeling page in the dev build can come later if needed.

## UI layout

```
┌──────────────────────────────┬───────────────┐
│                              │ Maps          │
│   World map (canvas)         │ ┌───────────┐ │
│   · candidates (numbered)    │ │thumb  #1 ●│ │
│   · start ★ (click to set)   │ │0.92  +0.34│ │
│   · route polyline           │ └───────────┘ │
│                              │ ...           │
│                              │ Route: 412 ⏱  │
└──────────────────────────────┴───────────────┘
   Ctrl+V / drop anywhere to add a treasure map
```

- On a phone or narrow screen, the map sits above the list.
- Each map card shows the parchment crop, its candidates (click one to make it the active choice), a confidence badge and a remove button.
- Hovering a card highlights its marker, and the reverse.
- The session (screenshots as small thumbnails, chosen candidates, start position) is saved to `localStorage`, so a reload keeps it. If storage isn't available, the app still works without saving.

## Privacy and offline

- A `<meta http-equiv="Content-Security-Policy">` with `connect-src 'none'` makes it impossible for the page to send data anywhere.
- All assets are same-origin. Later, a small service worker can cache them so the app works fully offline after the first visit.
- **Hosting:** run `npx vite preview` locally, or host on GitHub Pages or any static host. Opening `dist/index.html` directly from disk (file://) is not supported, because browsers block module workers there.

## Testing

- **Unit:** core functions (mask, NCC, A*, Held–Karp) on small examples.
- **Regression:** `test-maps/*.png` against `test-maps/answers.json`. Use the 6 current high-confidence results as provisional answers until they're confirmed in-game.
- **Synthetic:** about 500 random patches from the reference map with the real mask, tint and red circle applied. Report the rate at which the top answer is right and the rate at which the right answer is in the top 3, split by terrain type.
- **Performance:** fail CI if matching takes longer than 1.5 s in Node.

## Milestones

1. **Scaffold:** Vite + TS + Vitest. Port `quick-match`, `treasure-geom` and the mask builder into `src/core`. Regression tests pass on the 6 grass maps.
2. **Matching UI:** paste or drop, the worker, the map view with candidates, map cards. *This version is already useful.*
3. **Robustness:** scale normalization for other resolutions, the synthetic test suite, confidence reporting.
4. **Pathfinding:** terrain labels and costs, click to set the start, A*, visiting order, the route drawn on the map.
5. **Snow fix:** a detail-weighted full-resolution pass.
6. **Extras:** detect the start position from the screenshot background, offline caching, export the route as a list of tiles.

## Open questions for the user

- **Hosting:** GitHub Pages (decided; see `optimization.md`).
- **Framework:** plain TS (decided).
- **Travel rules:** does Elin allow diagonal movement on the world map, and do roads make travel faster? This only matters for route quality. The defaults are guesses that are easy to change.

## As built

| Area | Plan | What was built, and why |
|---|---|---|
| Terrain labels | Hand-label the 117 tile classes | Rules on each tile's pixel colors (`src/core/terrain.ts`): water, coast, snow, gray and brown mountain, road, forest, sand, plains, plus a bridge pass (a tile with water on two opposite sides). Labeling by hand wasn't needed, and `out/terrain-overlay.png` shows the result for checking |
| Leg search | A* between pairs | **Dijkstra from each point** to all tiles: one pass per point gives every distance. 14k tiles take a few ms |
| Assets | Generated, worker computes downsampled copies | As planned. `public/world.webp` (361 KB), `mask.png` and `terrain.json` are committed, so CI doesn't need ImageMagick to build. The worker builds the 16, 8 and 2 px reference levels once, in about 130 ms |
| Matching levels | 16 px coarse, refine 8 → 2 px | As planned. The 30 most distinct peaks are refined. About 95 ms per map |
| Circle | Found per map | It's always at the center (about 286.5, 181). It's still detected per map, using the densest window of red pixels |
| Validity mask | Wear mask minus circle and close button | Also minus the **30 px edge band** (dark border shading) and any pixel that looks like parchment in that particular screenshot |
| CSP | `connect-src 'none'` | `connect-src 'self'`: the worker has to fetch its own assets. Nothing can reach another origin. It's added in the build only, because Vite's dev server needs inline code and websockets |
| Offline | Later | `public/sw.js`: the page loads network-first, and everything else is served from cache while it refreshes in the background. Registered in production only |
| Persistence | localStorage | As planned: map thumbnails (WebP data URLs), the chosen candidates, the start position and settings |
| Tests | Vitest + synthetic | Vitest (path, parchment, matching regression); `scripts/eval-synthetic.ts`; and `scripts/e2e.ts` (puppeteer-core with system Chromium: uploads, results, route, no outside requests, no console errors) |
| Deploy | GitHub Pages | `.github/workflows/pages.yml`: test → build → deploy on pushes to `main`. CI installs ImageMagick 6 and downloads the reference PNG, so the matching tests run |
