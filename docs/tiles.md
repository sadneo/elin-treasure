# Tiles and matching features

Looking at the [full-resolution world map](https://ylvapedia.wiki/images/f/fb/Elin_Global_Map.png), there's considerably more information available than I initially thought. Even individual forest densities and mountain sizes are distinguishable.

Here's what I'd give your other AI.

## 1. Terrain classification

| Category | Visually distinguishable variants |
|---|---|
| Plains | Empty grassland, scattered grass tufts, dense grass tufts |
| Forest | Single conifer, sparse conifers, dense conifers |
| Deciduous forest | Single tree, sparse trees, dense trees |
| Cherry blossoms | Single pink tree, small cluster, large cluster |
| Willows | Single light-green tree, clusters |
| Flowers | White/pink flowers, orange/red flowers, mixed flower patches |
| Traversable mountains | Small, medium and large brown/orange mountains |
| Impassable mountains | Small, medium and large gray mountains |
| Snow | Empty snowfield, scattered snowy vegetation |
| Snow forest | Snow-covered conifers, snow-covered deciduous trees |
| Snow mountains | Snow-covered mountain variants |
| Water | Open water, protruding brown rocks, clusters of small dark rocks, icebergs |
| Beach | Sand, sand with palm trees |
| Coastline | Rocky cliffs, sandy shoreline, snowy shoreline |
| Roads | Horizontal, vertical, corners, intersections, endpoints |
| Bridges | Horizontal and vertical crossings where present |
| Elevation | Pale cliff faces, dark cliff edges, enclosed elevated terrain |

These are visual classifications for image matching. Some correspond to the same underlying gameplay biome. Ylvapedia confirms the distinctions between plains, forests, cherry/willow forests, mountains, beaches, bridges, sea and undersea tiles. [ylvapedia.wiki](https://ylvapedia.wiki/wiki/Elin:World_Map)

I couldn't confidently identify separate fire sprites, so I'd leave those unclassified for now.

## 2. World objects

| Category | Examples | Matching treatment |
|---|---|---|
| Permanent settlements | Palmia, Vernis, Yowyn, Derphy | Strong anchor |
| Permanent landmarks | Arena, Embassy, guilds, forts | Strong anchor |
| Permanent dungeons | Puppy Cave, Lesimas, Dragon Nest | Strong anchor when identified |
| Random Nefias | Procedurally appearing dungeon entrances | Ignore |
| Player settlements | Additional claimed territories | Ignore |
| Temporary objects | Player markers, transient icons | Ignore |
| Unidentified structures | Ambiguous dungeon or building sprites | Low weight |

For distinguishing permanent Nefias from temporary ones, I'd maintain a whitelist of known permanent coordinates on the reference map. A dungeon sprite alone may be insufficient to establish permanence.

## 3. Treasure map artifacts

These need their own classification because they're effectively missing information.

- Parchment background
- Parchment erosion and holes
- Red treasure circle
- Decorative borders
- Close button
- External game UI
- Color tint
- Scaling and interpolation artifacts

**An obscured tile should contribute neither a positive nor a negative match.**

## 4. Matching priority

| Priority | Features |
|---|---|
| Very high | Coastline geometry, road intersections, bridges, cliff geometry |
| High | Mountain formations, forest arrangements, permanent landmarks |
| Medium | Individual tree variants, flowers, offshore rocks |
| Low | Empty grassland, empty snow, uninterrupted water |
| Ignored | Dynamic objects, parchment, UI |

These are suggested initial weights, subject to testing.

## 5. Important architectural observation

The reference map appears to have a regular **24 × 24 pixel grid**, with some sprites visually offset. Its dimensions of 3072 × 2688 are exactly divisible into **128 × 112 cells** at that resolution. I'd have the agent verify the grid and any staggering before committing to it.

That would mean potentially searching just **14,336 candidate cells**.

I'd also encourage the agent to investigate automatically extracting a sprite dictionary from the reference image. There are clearly repeated pixel-art assets throughout the map. It may be possible to discover the visual categories automatically through clustering without manually defining every tree and flower variant.

The actual semantic meaning of each sprite is largely irrelevant. If the algorithm can consistently distinguish `forest_variant_3` from `forest_variant_4`, that's already useful information.

---

## Verification notes (Claude, 2026-12-17)

- **Map size confirmed:** the downloaded `assets/Elin_Global_Map.png` is 3072 × 2688, so 24px cells give 128 × 112 = 14,336 tiles.
- **Grid:** a visual spot check near (1200,1300) looked right, and a check over the whole map has since confirmed it (see "Grid verification" below).
- **Treasure maps carry much less information than the reference map.** In the 12 test screenshots, about 55% of the parchment is hidden by a fixed wear pattern, and what terrain shows through is broken into speckles. The coarse classes (water, grass, snow, mountain, cliff, road, conifer or cherry clusters) look reliably readable. Fine variants such as grass-tuft density or individual flowers probably aren't. The matcher should depend on coarse classes and treat fine variants as a bonus.
- **Some maps are almost blank.** For example, `1797529022.png` shows only snow, two or three grey mountains and some rocks. One best guess won't do for maps like this. The tool needs to return a ranked list of candidates with confidence scores.

## Grid verification (step 1 done, 2026-12-17)

`tools/grid-scan.js` tries every offset of a T-px grid and counts the distinct tiles. The correct grid lines up with the repeated pixel art, so it gives the fewest distinct tiles.

| Grid | Best offset | Distinct / total tiles |
|---|---|---|
| 24px | **(0,0)** | **2417 / 14336 = 0.169** (next best offset 0.185; half-tile offset (12,12) ≈ 0.27, near the worst) |
| 12px | (0,0) | 0.071 (12 divides 24, so this doesn't contradict it) |
| 16px / 32px | no clear offset | about 0.20 / 0.44, flat across offsets, so these sizes don't fit |

**Confirmed: 24px tiles aligned at (0,0), giving 128 × 112 cells, with no staggering.**

The ylvapedia image also has margins outside the playable map: a teal strip on the left and bottom and a light-grey frame. These are visible in `out/classmap.png`.

## Tile dictionary (step 2, first pass)

`tools/tile-dict.js [thresh]` reduces each tile to a 6×6 grid of average colors and groups similar tiles automatically. Outputs:
- `out/tiles.json`: the 128 × 112 grid of class IDs, plus each class's average color
- `out/contact.png`: one sample tile per class, largest classes first
- `out/classmap.png`: the world map redrawn with each class's color, as a sanity check

At thresh=8 there are 117 classes. The top 10 cover 86.5% of tiles and the top 50 cover 98%. The classes match what you'd expect: water, grass, snow, conifers, mountains (brown and grey), cherry trees, cliffs in each direction, roads, sand and coastline, bridges, and towns. This is good enough for now. For treasure-map matching, color correlation already works (see `project.md`), so the classes are mainly for pathfinding costs and for snow maps.

## Treasure map rendering (step 3 done)

- **Scale: 1 reference px = 1.75 screenshot px, so one tile is 42 px.** Autocorrelation found a 42px period in every grass map, matching the reference's 24px. A test match peaks at exactly 1.75 (scores: 1.65 → 0.836, 1.70 → 0.885, **1.75 → 0.915**, 1.80 → 0.878).
- The parchment is **exactly 567 × 377 px** in all 12 screenshots, so the zoom is fixed. It shows about 13.5 × 9 tiles.
- **The wear pattern is fixed, not random.** The parchment mask agrees to within 96–100% across all 12 maps, so one consensus mask (`out/parchment-mask.png`, from `tools/build-mask.js`) marks the terrain pixels. 45% of the rectangle shows terrain. The close button (✕) at the top right has to be excluded separately.
- **Tint:** the parchment adds sepia. Grass is about (98,114,30) against (80,119,39) in the reference, and snow is warmer. Normalized cross-correlation per color channel cancels this.
- **The red circle is always at the center** of the parchment, at about (286.5, 181) in parchment pixels, on all 12 maps. *Correction:* an earlier note said it wasn't. That came from averaging every red pixel on the map, including red and orange flowers. The finder now uses the densest 48×40 window of red pixels instead.
- **The parchment's outer 30 px is never terrain.** Its dark border shading passes the "not tan" test, and on near-blank snow maps the matcher used to pair it with cliff coastlines. Excluding that band fixed the snow maps and raised every score.
- The treasure map uses the same sprites as the ylvapedia map, just larger. The differences are tint, wear, and small tree and tuft sprites that don't line up exactly.
