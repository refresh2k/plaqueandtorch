# Plaque & Torch — real US map geometry (builder run)

## Goal
Replace the hand-drawn US outline with real boundary data so the map
actually looks like the United States. James's words: the one the
builder drew "is not very representative of the United States." All in
one run. Verify + deploy (deploy is the normal flow).

## Safety — do this first
Commit the current tree first if dirty (message e.g. "Pre-map-geometry
snapshot (Nov 20, 2026)"). Do not touch fog.ts reveal rules, the
camera, clustering, the drawer, the runner engine, quiz, story/TTS,
quests, or the marker data.

## Item — build it

### Real US boundary data, bundled locally (James)
- Replace the hand-drawn US outline (and the coarse state lines drawn
  with it) with REAL boundary data, bundled in the app so it stays
  fully offline: simplified US states geometry from the US Census
  Bureau cartographic boundary files or Natural Earth (both public
  domain). Use a simplified resolution (e.g. Census 1:20m or Natural
  Earth 50m) to keep the bundle size reasonable.
- The map must be recognizably the United States at a glance: correct
  overall shape, recognizable state borders, Great Lakes, and coastline.
- Keep the existing map behavior working through the new geometry: the
  fog rendering and warm torchlight falloff, the faint rivers/highways
  detail inside lit zones, the camera (Local Torch default zoom),
  clustering, and the bottom-sheet drawer.
- Keep the gold-on-obsidian torchlight palette.

## Verify, then deploy (deploy is the normal flow)
1. `npm run build` must pass; `npm run test` must stay green (91-test
   baseline + new tests for the new geometry); tsc clean.
2. Headless check at 390px and 320px (real fonts loaded) + desktop:
   the map is recognizably the US at national zoom, state borders read
   correctly, Local Torch default zoom still lands on the hometown,
   clusters and drawer still work, no horizontal overflow, no console
   errors. Save screenshots to /tmp/plaque-map-geo-390.png,
   /tmp/plaque-map-geo-320.png, and /tmp/plaque-map-geo-desktop.png.
3. `npm run deploy` to plaque-and-torch.web.app (firebase CLI is NOT on
   the box PATH — use
   /home/refresh/horoscope/node_modules/.bin/firebase deploy --only
   hosting from /home/refresh/plaque-torch).
4. Commit the work locally (message e.g. "Real US map geometry (Nov 20, 2026)").

## Report back
What changed (including the data source and resolution used), build/test
results, deploy URL, screenshot paths, and anything deferred.
