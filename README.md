# Elin treasure finder

Paste screenshots of Elin treasure maps. The app finds each map on the world map, then plans the best route through all of them from where you are. It runs entirely in your browser: no uploads, no server and no AI.

## Use

1. Open a treasure map in game and take a screenshot that shows the whole parchment.
2. Paste it into the page (<kbd>Ctrl</kbd>+<kbd>V</kbd>), drop it on the page, or use **Add screenshots**. You can add as many as you like.
3. Click the world map where you are. The route appears, visiting every treasure in the best order.

Each map gets a confidence badge. **High** means the match is unambiguous. **Low** means little distinctive terrain is visible, such as plain snow. The card then lists the top five candidates, and you can switch between them. Travel costs per terrain, diagonal moves and returning to the start are under **Route settings**.

## Develop

Needs Node ≥ 22.18 and ImageMagick for the Node tooling. `nix develop` provides everything.

```sh
npm install
npm run dev            # http://localhost:5173
npm test               # unit + regression tests
npm run build          # → dist/ (static; deploys to GitHub Pages via .github/workflows/pages.yml)
npm run e2e            # headless Chromium smoke test of dist/ (needs chromium)
```

Regenerating the assets in `public/` (only needed after changing the mask or terrain logic):

```sh
npm run assets         # downloads assets/Elin_Global_Map.png if missing
```

Checking accuracy:

```sh
npm run eval           # real screenshots in test-maps/ vs test-maps/answers.json
npm run eval:synthetic # 300 synthetic treasure maps from random locations
npm run viz            # out/match-*.png: parchment against the matched area
```

## How it works

- **Parchment:** found by its tan border and normalized to 567 × 377 px. The wear pattern is the same on every treasure map, so a fixed mask (`public/mask.png`) marks which pixels show terrain. The treasure is always at the center.
- **Matching:** the parchment shows the world at 1.75× the reference map's scale. Per-channel normalized cross-correlation cancels the parchment's sepia tint. The search goes coarse to fine (16 → 8 → 2 px cells) over the whole map, in about 0.1 s.
- **Route:** the reference map is a 24 px tile grid. Each tile is classified into a terrain type with a travel cost. Dijkstra runs from each point, then Held–Karp finds the exact best order for up to 12 stops.

Details: [`docs/project.md`](docs/project.md) (status and findings), [`docs/tiles.md`](docs/tiles.md) (grid, scale, mask), [`docs/webapp.md`](docs/webapp.md) (architecture), [`docs/optimization.md`](docs/optimization.md) (performance).

## Layout

```
src/core/      pure TS shared by browser + Node: image, parchment, match, pipeline, terrain, path
src/worker.ts  decoding, matching and routing off the main thread
src/ui/        map view (canvas pan/zoom), cards, state, styles
public/        world.webp, mask.png, terrain.json (generated), sw.js, favicon
scripts/       asset build, evaluation, visualization, e2e (Node, run as .ts directly)
tests/         Vitest
tools/         original research scripts (grid, tile dictionary, scale, mask)
test-maps/     real screenshots + answers.json
```

World map image from [ylvapedia.wiki](https://ylvapedia.wiki/wiki/Elin:World_Map). This is a fan-made tool, not affiliated with Elin's developers.
