# Saved base map files

The browser tests load the map hundreds of times. They use these copies instead of the free map
server (tiles.openfreemap.org), which blocks a machine that asks too often. `mockBasemap` in
`e2e/mocks.ts` serves them; tiles are answered empty, so the land is plain.

| File | What it is | On the server |
|---|---|---|
| `positron.json` | map style | `/styles/positron` |
| `ofm.json`, `ofm.png` | map icons (1x sprite) | `/sprites/ofm_f384/ofm.*` |
| `Regular-0-255.pbf`, `Bold-0-255.pbf` | Noto Sans letters 0-255 | `/fonts/Noto Sans …/0-255.pbf` |

Only `screenshots.spec.ts` and `e2e/tools/probe.mjs` show the real map.

## Credits

- OpenFreeMap styles (MIT)
- Positron GL Style / OpenMapTiles (code BSD 3-Clause, design CC BY 4.0), derived from CartoDB Basemaps
- Noto Sans (SIL Open Font License 1.1)
- Maki icons (CC0)
- Map data © OpenStreetMap contributors

Licence texts and copyright lines: [LICENSES.md](LICENSES.md).
