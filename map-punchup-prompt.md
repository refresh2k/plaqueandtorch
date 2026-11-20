# Plaque & Torch — map UI punch-up (builder run)

## Goal
Punch up the map UI per Gemini's notes (reviewed by Spanky against the
actual code first — the notes hold up, with the canvas adaptations below).
The map on a phone right now is a small static thumbnail with Louisiana
as a tiny untappable cluster. All in one run. Verify + deploy (deploy is
the normal flow).

## Ground truth — read before touching the map
- The map is a CUSTOM CANVAS, fully offline (src/views/map-view.ts, 309
  lines). No mapping library anywhere in the project — deps are firebase
  only. No Leaflet, no Mapbox, no d3. Answer to Gemini's question: custom
  canvas, not a library.
- Fog lives in src/fog.ts (155 lines): lit circles punch holes in a dark
  offscreen fog canvas. The REVEAL RULES in fog.ts (radii in km, county
  and quest bonuses) are game logic — DO NOT change them. Only the
  rendering of the fog changes (item 2).
- The marker set does not change. Tapping already works via hitTest —
  the problem is scale, not the wiring.
- Keep the gold-on-obsidian "torchlight" palette and the flavor heading
  ("The dark, receding") — it can shrink or move as part of item 4, but
  do not drop the theme.

## Safety — do this first
Commit the current tree first if dirty (message e.g. "Pre-map-punch-up
snapshot (Nov 19, 2026)"). Do not touch cloud.ts, the runner engine,
quiz, story/TTS, quests logic, or the marker data.

## Items — build all four (Gemini's sections, adapted to this canvas)

### 1. Full-bleed, zoomable canvas
- Break the map out of the small card: edge-to-edge, full viewport
  width, at least 55–65% of the screen height on mobile.
- Add a camera (center + zoom). Default to a "Local Torch" zoom: when
  the player opens the app, center and zoom into their active region
  (e.g. South Louisiana) instead of showing the whole US.
- Floating "Zoom to US" / "Center on Torch" button in a corner so the
  player can still see national progress.
- Pinch-to-zoom and inertia dragging that feel native on mobile.
  Implementation is the builder's choice: a hand-rolled camera
  transform on the existing canvas, or a tiny library like panzoom —
  whichever keeps the app fully offline and keeps the fog rendering
  working through the camera transform. No Mapbox/Leaflet (needs tiles
  and an account).

### 2. Fog-of-war visuals
- Give the fog texture: render subtle state borders and major
  rivers/coastlines faintly THROUGH the fog (low-opacity slate blue or
  embossed charcoal) so players can orient themselves in unlit
  territory.
- Warm torchlight falloff: replace the hard cutout edges around lit
  zones with a soft radial gradient (warm amber fading into deep
  navy/charcoal) — a literal torch pushing back the dark.
- Subtle terrain inside lit zones: faint highway lines, parish/county
  borders, or contours inside the revealed radius so uncovered land
  feels rewarded.

### 3. Mobile tappability
- Cluster at wide zoom: when zoomed out to state or national level,
  group nearby markers into a single numbered badge (a glowing lantern
  icon with a count) that zooms in when tapped.
- Enforce a 44x44px touch target: even if the visible pin is small,
  every interactive marker gets an invisible 44px hit radius so thumbs
  never miss.
- Bottom-sheet drawer instead of hover tooltips (hover does not exist
  on mobile): tapping a marker slides up a compact bottom card with the
  marker's title, distance, status (Open / Rumored / Conquered), and a
  big "Light Torch / Inspect" action button — plus Next/Previous arrows
  to cycle through nearby markers without tapping tiny pins again.

### 4. Header & legend hierarchy
- Compact the top chrome on mobile: smaller title, Map / Collection
  toggle inline, so the map starts higher up the screen.
- Float the legend (open marker / rumored / conquered / home) inside
  the map as a translucent pill overlay in a corner (or collapsible),
  freeing the vertical space it takes now.

## Verify, then deploy (deploy is the normal flow)
1. `npm run build` must pass; `npm run test` must stay green (58-test
   baseline + new tests for the camera, clustering, hit radius, and
   drawer); tsc clean.
2. Headless check at 390px and 320px (real fonts loaded) + desktop:
   map fills the width, default zoom lands on the active region, zoom
   buttons work, clusters form at wide zoom and zoom in on tap, drawer
   opens with the right details, legend floats, no horizontal overflow,
   no console errors. Save screenshots to /tmp/plaque-map-390.png,
   /tmp/plaque-map-320.png, and /tmp/plaque-map-desktop.png.
3. `npm run deploy` to plaque-and-torch.web.app (firebase CLI is NOT on
   the box PATH — use
   /home/refresh/horoscope/node_modules/.bin/firebase deploy --only
   hosting from /home/refresh/plaque-torch).
4. Commit the work locally (message e.g. "Map UI punch-up (Nov 19, 2026)").

## Report back
Per-item what changed (including whether the camera is hand-rolled or a
library), build/test results, deploy URL, screenshot paths, and anything
deferred.
