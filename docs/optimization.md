# Performance and optimization

The targets:
- The first visit is usable in about 1 second on an ordinary connection.
- Repeat visits open instantly, and the app works offline.
- A pasted treasure map is matched in **under 100 ms**, so it feels instant.
- The page never freezes while matching.

The app's own code is small, about 20–30 KB. What actually sets the speed is the **size of the world map image** and **the matching algorithm**. Choosing between frameworks barely matters, so there is no framework.

## 1. Page load

| Technique | Why | Notes |
|---|---|---|
| Plain TS → JS, **no framework** | Smallest possible JS | Compiled with esbuild, either directly or through Vite. Both produce the same plain JS |
| **Inline the critical CSS and startup JS** in `index.html` | The first screen needs one request | The worker and the rest of the code load as one bundle after that |
| **World map as lossless WebP** | The 800 KB PNG is the largest file. Pixel art with few colors compresses very well | **Measured: 821 KB → 361 KB** (`-define webp:lossless=true -define webp:method=6`), with 0 pixels different. Not yet compared with `oxipng -o max`. Keep the PNG as the source file |
| `<link rel="preload">` for the map image | The image starts downloading while the JS is still parsing | The interface appears immediately, and the map fades in when it arrives |
| **Service worker**, cache-first, versioned by content hash | Instant repeat visits and offline use | **Needed on GitHub Pages**: it fixes `Cache-Control: max-age=600` and you can't change that. GH Pages compresses with gzip, not Brotli |
| Content hashes in file names (`app.3f9a.js`) | Cached files can be kept indefinitely, and updates are never stale | Vite does this by default |
| Decode with `createImageBitmap` | Decoding happens off the main thread | Works the same for the world map and pasted screenshots |
| `imageSmoothingEnabled = false` on the map canvas | Pixel art stays sharp when zoomed in | Also cheaper to draw than smoothed scaling |

**Expected:** about 0.5 MB on a first visit, mostly the map image, and almost nothing after that.

## 2. Matching

### Current baseline
`tools/quick-match.js` tries every position at 8px cells: about 384 × 336 positions × about 660 template cells × 3 color channels, which is about 250 million operations. That takes **about 0.8 s** in Node. Then it refines at 2px around the 15 best results.

### Options, from easiest to hardest

1. **Coarse-to-fine search** (try first, it's very simple). Do the full search at **16px cells** instead of 8px. That means about 4× fewer positions and about 4× fewer template cells, so roughly **16× faster, about 50 ms**. Then refine the best 20–30 results at 8px and then 2px. Risk: plain snow areas lose even more detail at 16px. The synthetic tests (see `project.md`) will show whether accuracy drops. **Measured (2026-12-17):** a 16px coarse pass gives the same best answer as 8px on all 12 test maps. The whole run, including building the reference grids and refining at 2px, went from about 760 to 250 ms. Most of the remaining time is spent rebuilding the reference grids, which option 3 removes.
2. **Skip positions that can't match.** Only search positions where the treasure map would lie mostly over playable map, which skips the ocean and the frame. A precomputed mask does this. Probably 30–40% fewer positions.
3. **Precompute the world map's statistics.** Store the world map's 8px and 16px versions once, either at build time or in the worker at startup (about 150 ms). Each screenshot then only processes itself.
4. **FFT-based masked correlation** (Padfield, 2012). Computes the score for every position at once in O(N log N). That's about 6 FFT multiplications per color channel on a 512 × 512 grid, a few milliseconds each in JS, so **about 20–50 ms at full 8px detail**. Use this if option 1 costs accuracy. It needs a small FFT routine of about 150 lines, or a library such as `fft.js` (very small, no dependencies).
5. **Fast inner loops:** `Float32Array` everywhere, no memory allocation inside loops, and data laid out by color channel (structure of arrays). Plain JS is then within about 2× of native speed.
6. **Several screenshots at once:** a small pool of workers (`navigator.hardwareConcurrency − 1`), one screenshot each, running in parallel. Pathfinding (A* on 14k cells plus Held–Karp for 12 or fewer stops) takes milliseconds and doesn't need optimizing.

### Not worth it (for now)
- **Rust or C compiled to WebAssembly:** maybe 2–4× faster than well-written JS for this math. Options 1 and 4 already reach the target, and WASM adds a toolchain and more to download. Reconsider only if matching at full resolution, for snow maps, turns out slow.
- **WebGPU:** very fast, but complicated and not supported in every browser. Far more than this needs.
- **A framework or server-side rendering:** only adds weight here.

## 3. Interaction

- **Matching starts the moment a screenshot is pasted.** Show the parchment preview right away, then the candidates when they're ready.
- **Show candidates in stages:** draw the coarse best guess first, then update after refinement.
- **Map pan and zoom** use transforms on one canvas. Redraw markers and routes on a second canvas layered above, so the map image is never redrawn.
- **Save the session** (thumbnails, chosen candidates, start position) to `localStorage` after an idle moment, not on every change.

## 4. Measuring

- `hyperfine 'node tools/quick-match.js test-maps/X.png'` for whole-run timing in Node. In the browser, `performance.now()` around each matching stage, shown in a debug panel.
- **Fail CI if matching takes longer than 1.5 s in Node.** The target is under 100 ms once options 1 and 3 are done.
- Lighthouse on the deployed GitHub Pages site. Aim for a performance score of 95 or more.

## Measured (2026-12-17, as built)

- **Matching: about 95 ms per map** in Node, so the under-100 ms target is met. Options 1 (16 px coarse pass), 3 (reference levels precomputed once in the worker, about 130 ms) and 5 (typed arrays, no allocation in the inner loop) are done. FFT (4) wasn't needed.
- **Download:** `world.webp` 361 KB, plus about 25 KB of JS and 7 KB of CSS before compression. Ready about 1.1 s after a cold start in headless Chromium on localhost.
- **Route** for 4 stops: about 20 ms in the worker.

## Order of work

Build the prototype with the simple matcher first. Then add, in this order: coarse-to-fine search (1) → skipping impossible positions (2) → precomputed statistics (3) → WebP map and service worker. Add FFT (4) only if the synthetic tests show coarse-to-fine loses accuracy.
