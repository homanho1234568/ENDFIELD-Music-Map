# @atlos/music-map

Standalone full-map surface for the Endfield Music Map
(https://efmp3.homanho.top/), served same-origin at `/atlos/`
inside an iframe. The parent page owns playback and talks to
this surface through postMessage (`ef-atlos:*`).

Engine: Terra-Online/Atlos (AGPL-3.0). `src/mapCore.ts` is
adapted from Atlos `MapCore`; `SmoothTileLayer`,
`SmoothWheelZoom`, `CoverageBounds`, coverage helpers,
`REGION_DICT` and `TILE_SIZE` are imported unmodified from
`../../src`. Tiles under `public/clips/` are generated locally
from the music map's own AKEData map images by
`scripts/make_tiles.py`; no Atlos private assets are used.

Corresponding source: https://efmp3.homanho.top/source/ and
https://github.com/homanho1234568/ENDFIELD-Music-Map
(`atlos-music-map/`).

```sh
npm install
npm run build
npm run type-check
```
