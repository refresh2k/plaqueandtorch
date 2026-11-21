# Plaque & Torch — Map is the focus, and the waypoint drawer scrolls into view (Nov 21, 2026)

## Goal
On the map screen the map is the main focus when you arrive, and when you tap a waypoint its details are on screen without scrolling down by hand. Deploy when done.

## Context (James, Nov 21, phone test)
- Opening the map screen focuses on the text above the map instead of the map itself. Tapping a waypoint opens its drawer, but he has to scroll down to see the waypoint text for what he just selected.

## Code facts (verified Nov 21)
- Layout (`src/views/map-view.ts`, ~lines 133-175): `.map-screen` renders `.map-head` first — h2 "The dark, receding" + topnav + set-line + progress-line + the sets-note paragraph — then `.map-bleed` > `.map-stage` (canvas, height `clamp(380px, 62vh, 640px)`) with the drawer inside it. On a phone the head text + masthead push the stage down, so the map is not the first thing in view.
- Drawer (`src/views/map-view.ts` `openDrawer`, ~lines 505-542; CSS `.drawer` `position: absolute; left: 0; right: 0; bottom: 0` inside `.map-stage`): the drawer card sits at the bottom of the stage. With the head text above, the stage bottom — and the drawer with it — lands below the fold on mobile, so the title, details, and Light Torch button need a manual scroll to reach.
- `openDrawer` already calls `ensureVisible(m)` (pans the camera so the marker stays on screen) and `draw()` — but nothing scrolls the PAGE to the drawer.

## Steps
1. Safety snapshot first: commit the current tree before changing anything.
2. On map mount, make the map the focus: scroll the map stage into view so the map fills the screen on arrival (the head text scrolls above/out of the way). Do not delete the head copy — the set line, progress line, and sets note stay in the page, reachable by scrolling up. If the head needs to be more compact on mobile for the map to own the screen, compact its spacing, not its content.
3. On drawer open, scroll the page so the whole drawer card is visible — title, details, and the Light Torch button — without any manual scrolling. The drawer stays anchored to the bottom of the stage; the page scroll is what moves. When the drawer closes, leave the scroll where it is (do not yank the view back to the top).
4. The fix must hold at mobile widths first (390px, 320px) and not regress desktop: on desktop the map + drawer must still read correctly with no jumpy scrolling on mount or on every tap.
5. Do NOT touch: fog.ts rules, camera behavior (pan/zoom/clustering), drawer content, quest chains, marker data, map geometry, Remote Config set switching, the runner engine/tuning, quiz logic, story text/TTS, cloud quest linking, the game's own project App Check, marker sets. Do not change the drawer design or the head copy.
6. Tests: keep the baseline green; add tests — mount scrolls the stage into view; opening the drawer scrolls the drawer card fully into the viewport (bounding-rect assertions against a stubbed viewport); closing the drawer does not reset the scroll. `tsc` clean, `npm run build` passes.
7. Headless verification (system Chrome) at 390px, 320px, desktop: load the map screen and confirm the stage occupies the viewport on arrival (head text above the fold line, not the focus); tap a marker and confirm the full drawer card is inside the viewport with no manual scroll; tap Next/Previous and confirm the drawer stays in view; close the drawer and confirm the map is still the focus. Zero console errors, zero overflow. Screenshots: `/tmp/plaque-map-focus-390.png`, `/tmp/plaque-map-focus-320.png`, `/tmp/plaque-map-focus-desktop.png` (visually inspect them).
8. Deploy hosting to `plaque-and-torch.web.app` when done.
9. Report: what changed (files), test count, headless results, deploy URL + live bundle hash, and deferred items listed explicitly.

## Baseline
159/159 tests green at commit `e909d84` (quota proofs run, Nov 21, 2026). This run is in the plaque-torch repo — it runs in parallel with the Booth interview queue, no shared files.
