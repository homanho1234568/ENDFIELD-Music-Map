# Atlos Music Map - corresponding source

This package is the corresponding source for the full-map
surface served at https://efmp3.homanho.top/atlos/ as part of
the Endfield Music Map (a non-commercial fan project).

## What is Atlos, what is new

The map engine is [Terra-Online/Atlos](https://github.com/Terra-Online/Atlos)
at commit `9bc4d4b33707ccda303d8b648a1ae111e08b9fb2`, licensed under the GNU Affero General
Public License v3.0 only (see `LICENSE`).

Used **unmodified** from Atlos (paths under `talos/src/`):
`SmoothTileLayer`, `SmoothWheelZoom`, `continuousView`,
`CoverageBounds`, `coverageGeometry`, `mapOverdrag`, tile
coverage helpers and data, `REGION_DICT` region configuration,
`TILE_SIZE`, asset resource helpers and the i18n language
helper.

**Adapted** from Atlos: `apps/music-map/src/mapCore.ts` derives
from `talos/src/services/map/core/map.ts` (MapCore). The marker
layer, floor/layer switching, satellite source, zustand stores
and subregion boundary manager were removed; the Leaflet
CRS.Simple camera model, continuous zoom, coverage-constrained
smooth wheel zoom and coverage-admitted tile layer are upstream.

**New** for the music map: `apps/music-map/src/main.ts` (zone
polygons, invisible region focus targets, postMessage bridge;
no full-map text labels or jump buttons), `styles.css`, `index.html`, `vite.config.ts`,
`scripts/make_tiles.py` (local tile pyramid generation) and
`parent-bridge/atlos-bridge.js` (the parent page side of the
bridge; the parent page itself is a separate work that only
communicates with this surface through postMessage).

## Assets

No Atlos private assets are used or included. Map tiles are
generated locally by `scripts/make_tiles.py` from the music
map's own AKEData map images. Game imagery, music and other
game assets are not covered by the AGPL licence of this code
and are not included in this package.

## Build

```sh
cd apps/music-map
npm install
npm run build   # outputs dist/, served as /atlos/ on the site
```

The app imports the unmodified Atlos modules from
`../../src` relative to `apps/music-map`, i.e. the `talos/src`
tree in this package, so keep the directory layout as-is.
Tile images under `apps/music-map/public/clips/` are generated
by `scripts/make_tiles.py` from local map images and are not
part of this source package.
