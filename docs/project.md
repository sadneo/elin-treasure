# Elin Treasure Map Finder

Paste a screenshot of an Elin treasure map and get its location on the world map.

## Goal

- Input: one or more screenshots, each containing a treasure map.
- Output:
  - Each treasure map's location on the world map, as a tile, with a ranked list of candidates when the map is ambiguous.
  - **The best route** from a starting position through all the treasure locations.
- Runs entirely on the local machine. Nothing leaves the PC.
- No LLMs or other AI at runtime. The algorithm should be plain, deterministic image processing and graph search.

## Tile-based design

The world map is a grid of **24 × 24 px tiles, 128 × 112 = 14,336 cells**. This is verified; see [`tiles.md`](tiles.md).

- **Reference map:** turned once into a 128 × 112 grid of tile classes, such as `water`, `grass`, conifers, `mountain_gray` and roads. The class names don't need to mean anything; consistent IDs are enough.
- **Matching:** per-channel color correlation of the visible parchment pixels against the reference map (see Status). Sorting the treasure map's own tiles into classes turned out to be unnecessary for grass maps. It may come back for snow maps.
- **Pathfinding:** the class grid, with a travel cost per class, is the graph.

## Pathfinding

- **Start position:** either click a tile on the map, or detect it automatically. Every screenshot shows the in-game world map around the player, behind the parchment. Matching that visible area, the same way treasure maps are matched, would give the player's current tile. That area is unobscured and at native scale, so it should be easier to match than the treasure map.
- **Per-leg cost:** A* or Dijkstra over tiles, with a cost for each terrain type, such as road < plains < forest < mountain. Gray mountains and water are impassable. Bridges cross water.
- **Visiting order:** with *n* treasures this is a small traveling-salesman problem. Up to about 10, checking every order exactly (brute force or Held–Karp) is instant. A heuristic is only needed beyond that.
- **Uncertain locations:** plan with each map's best candidate, but flag any low-confidence stop so the user can switch it to another candidate.
- **Unknowns:** Elin's real travel cost per terrain type. Get it from ylvapedia or the game data, or measure it in-game. Until then, use guessed weights that are easy to change. Also unknown: whether diagonal moves are allowed.

## Why it isn't trivial

A treasure map is a crop of the world map, but it doesn't match pixel for pixel:

- **Different scale** from the world map.
- **Paper texture** is laid over it, which adds noise and fake detail.

## World map

Use the unlabeled ylvapedia map:

- URL: https://ylvapedia.wiki/images/f/fb/Elin_Global_Map.png
- 3072 × 2688 PNG, lossless, about 800 KB, no location labels.
- From January 2025, so some terrain may have changed since.

What the map looks like: tile-based terrain in a small set of flat colors.

- Dark navy water with a fine wave texture
- Light grey snowfields in the north
- Green grassland with scattered tree, rock and flower sprites
- Brown cliff edges along coastlines and lakes
- Tan sand beaches and tan roads drawn as thin lines
- A light grey frame around the map edge

The limited palette supports the terrain-classification approach below.

## Candidate approaches

They're listed in the order they came up, as planned before any measurements. **What actually worked** was simpler than all of them: one fixed scale (1.75), a fixed parchment mask, and per-channel normalized color correlation. See Status below.

| Approach | Handles | Difficulty |
|---|---|---|
| Template matching (OpenCV `matchTemplate`) | Same scale and appearance | Easy |
| Multi-scale template matching | Different zoom levels | Easy |
| SIFT + RANSAC feature matching | Scale, rotation, partial obstruction | Moderate |
| Terrain classification + masked matching | Scale and paper texture | Moderate |

### 1. Multi-scale matching on edges

1. Convert both images to grayscale.
2. Blur with a Gaussian to suppress the paper texture.
3. Run Canny edge detection to keep coastlines, rivers, roads and mountains.
4. Resize the treasure map across a range of scales.
5. Run `matchTemplate()` (normalized cross-correlation) at each scale.
6. Return the best-scoring locations, possibly the top 3 with confidence scores.

The idea is that terrain shapes keep their geometry under the parchment effect. **Concern:** after seeing a real treasure map, the paper texture appeared to create many fake edges, which makes edge detection a poor fit.

### 2. SIFT + RANSAC

This is the fallback if template matching fails. It finds distinctive features in both images and checks that their relative positions agree.

### 3. Terrain classification + masked matching (current favorite)

1. Sort each pixel of both images into a terrain class: water, grass, sand, mountain or cliff, trees, snow, and **unknown** for paper or noise.
2. Match the classified treasure map against the classified world map, **ignoring unknown pixels**.

This turns the job into matching discrete terrain labels instead of raw colors, which should hold up much better against the parchment texture.

### Optimization

If every treasure map is drawn at the same scale, find the scale once and hard-code it. Each search after that only needs one pass.

## What "elegant" means for this project

- A single static webpage
- Paste a screenshot with Ctrl+V
- The treasure map is found and cropped from the screenshot automatically
- The predicted location is highlighted on the world map
- Several screenshots can be added, and the best route through all of them is drawn
- Matching feels instant: the target is under 100 ms (see [`optimization.md`](optimization.md))
- No network requests after the page first loads
- No AI at runtime
- Minimal dependencies

Prototyping in Python + OpenCV + NumPy was also mentioned. The goal is still a self-contained page, using OpenCV.js or plain JS/canvas.

## Test screenshots

`test-maps/` holds 12 screenshots, named by Unix timestamp, each about 575–627 × 391–431 px. **Their true locations are unknown.** What they show:

- **Layout:** a parchment map, exactly 567 × 377 px, with a close button (✕) at the top right. A red circle marks the treasure. It's near the center but often off-center. Around the edges, the game's world map is visible behind the parchment.
- **The same background in all 12:** trees on the left, water on the right, a road at the top. All were taken from one player position, so they're a good first test case for detecting the start automatically.
- **Heavy obscuring:** about 55% of the parchment rectangle is hidden, in **the same wear pattern on every map**. The terrain that shows through is speckled. Some maps, such as `1797529022.png` (snow, a few grey mountains), contain very little.
- **Scale:** 1.75× the reference map (42px per tile). The in-game view around the parchment is larger, about 56px per tile. See [`tiles.md`](tiles.md).

Without known locations, these are the ways to check results:

1. **Confidence margin:** how far the best candidate scores above the second best.
2. **Self-check:** cut synthetic "treasure maps" out of the reference map, add parchment-style noise, and confirm the matcher finds where they came from. This gives unlimited test cases with known answers.
3. **In-game check:** dig at the predicted spot. Record each confirmed result next to its screenshot, for example in `test-maps/answers.json`, to build a real labeled set over time. Hold a few back for the final evaluation.

## Reference assets

- `assets/Elin_Global_Map.png`: the downloaded world map. Not in git; `npm run assets` fetches it.
- `public/world.webp`, `public/mask.png`, `public/terrain.json`: generated by `npm run assets` and committed, because the site needs them.

## Status (2026-12-17): web app built

The web app is built: a static TypeScript site with no runtime dependencies. See [`../README.md`](../README.md) for how to run it, and [`webapp.md`](webapp.md) for how it's built.

- **Matching:** coarse-to-fine per-channel color correlation (16 → 8 → 2 px cells) against the reference map, using the fixed wear mask minus a 30 px edge band. About **95 ms per map** in Node, and it runs in a Web Worker in the browser.
- **The treasure is always at the parchment's center**, and the red circle finder confirms this on all 12 maps. Earlier tile numbers were slightly off: they used a circle position polluted by red flowers.
- **Real screenshots:** 11 of 12 match with **high confidence**, and all 11 were checked visually with side-by-side overlays (`npm run viz`). The five snow maps are fixed now, after excluding the parchment's dark edge band. `1797529047` (snow, only three tiny features) stays **low** confidence, and the UI shows its five candidates so you can pick one.
- **Synthetic test** (`npm run eval:synthetic`, 300 random locations): **95.3% exact tile, 100% within 1 tile, 100% in the top 3**. None of the 236 "high confidence" results was wrong.
- **Pathfinding:** per-tile terrain is classified from the map's pixel colors (`out/terrain-overlay.png` shows the result). Travel costs are editable in the app. Dijkstra from each point, then Held–Karp (exact) for up to 12 stops, with nearest-neighbor plus 2-opt above that.

| Screenshot | Tile (col,row) | Confidence | Verified |
|---|---|---|---|
| 1797529022 | (118,50) | high | visual |
| 1797529047 | (116,47)? | **low** | no: too few features |
| 1797529056 | (117,51) | high | visual |
| 1797529065 | (80,47) | high | visual |
| 1797529073 | (102,40) | high | visual |
| 1797529080 | (98,34) | high | visual |
| 1797529087 | (29,81) | high | visual |
| 1797529094 | (95,77) | high | visual |
| 1797529100 | (68,24) | high | visual |
| 1797529107 | (101,85) | high | visual |
| 1797529117 | (94,88) | high | visual |
| 1797529123 | (101,86) | high | visual |

Tile coordinates count from the top-left of the ylvapedia image. **None has been confirmed in-game yet.**

## Next steps

1. **Confirm locations in-game** and set `"status": "ingame"` in `test-maps/answers.json`.
2. **Measure real travel costs.** Is diagonal movement allowed? Are roads faster? Are gray mountains impassable? The current costs are guesses.
3. **Detect the start position automatically** from the in-game view around the parchment (about 56 px per tile).
4. **Other resolutions.** A parchment at a different size is resized to 567 × 377 before matching. This is untested, since all screenshots so far share one resolution.
5. **Precise sub-tile position.** The final pass is at 2 px. A 1 px pass would turn the ±1 tile errors (about 5% in synthetic tests) into exact tiles.

## Tools

The Node scripts use ImageMagick (`magick`, or IM6 `convert`) for PNG input and output. Run them from the project root.

| Command | Purpose |
|---|---|
| `npm run assets` | Rebuild `public/` (world.webp, mask.png, terrain.json) and `out/terrain-overlay.png` |
| `npm run eval` | Run the pipeline on `test-maps/` and compare with `answers.json` |
| `npm run eval:synthetic [n] [seed]` | Accuracy on synthetic treasure maps |
| `npm run viz [files]` | Side-by-side overlay: parchment against the matched area, in `out/match-*.png` |
| `npm run e2e` | Headless-Chromium smoke test of the production build |
| `node scripts/screenshots.ts out/` | Phone-sized, dark-mode screenshots |
| `tools/*.js` | The original research scripts (grid, tile dictionary, scale, mask). Kept for reference |

## Meta: why this project exists

The author has no computer-vision background. This is an experiment in getting an elegant result by directing an AI coding agent in an unfamiliar field. Why the problem suits that:

- **Clear spec:** screenshot in, coordinates out.
- **Objectively checkable:** the answer can be verified in-game.
- **Bounded:** a finite map and predictable rendering.
- **Cheap to experiment:** algorithms can be compared locally.
- **No infrastructure:** everything runs client-side.

The open question is whether general engineering judgment carries over well enough to supervise AI in a field you don't know. The most valuable thing a person can contribute is a labeled test set.

## Source

Planned in a ChatGPT conversation, "Building Treasure Map Finder":
https://chatgpt.com/share/6b241bf8-28a4-83ea-abd9-0f99c2b1355a
