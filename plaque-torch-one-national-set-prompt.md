# Plaque & Torch — One national marker set, no set dropdown (Nov 21, 2026)

## Goal
Every marker in the game is a single set for the whole country. There is no marker-set dropdown and no set switching anywhere: pick a starting point anywhere in the US and you are playing the full national set. Deploy when done.

## Context (James, Nov 21, 23:47-23:50 CT)
- Playtest: James started in Texas and saw no waypoints at all. Diagnosis (verified in code): the active set stayed the Gulf South Sampler (zero Texas markers) because picking a starting point never changed the set, and even on the Texas set every Texas marker sits in South Texas (nearest to Fort Worth 326 km) while the starting lit circle is 170 km.
- James's call: "get rid of that marker set drop down and make them all one set of markers for the whole country."

## Code facts (verified Nov 21)
- `src/marker-sets.ts`: registry resolving ONE active set via Remote Config `active_marker_set` + in-app picker; default `gulf-south-demo` (the 25-marker Gulf South Sampler); state sets built from `ALL_MARKERS` (450 markers, all placed, 92 at town-level coords flagged `approxCoords`). `activeMarkers()` / `activeMarkerSet()` are the loading path used by map, collection, and conquered views.
- `src/views/map-view.ts`: header carries the set line (`#active-set`) and a `<select id="set-picker">` wired to `setActiveMarkerSetId`.
- `src/game-config.ts`: `STARTING_LIT_RADIUS_KM = 170`, `MARKER_REVEAL_RADIUS_KM = 150`. `src/fog.ts`: the home lit circle uses `STARTING_LIT_RADIUS_KM` with reason "home".
- Texas seed markers (tx-01..tx-09) are all in South Texas: San Antonio, Houston ship channel, Victoria, Lockhart, Beaumont, Brownsville x2, San Angelo, Galveston. Nearest-marker distances: Fort Worth 326 km, Dallas 372 km, Waco 232 km, Austin 92 km, Houston 27 km.

## Steps
1. Safety snapshot first: commit the current tree before changing anything.
2. Collapse the registry to ONE set: a single national set containing every placed marker (all of `ALL_MARKERS` with coordinates). `activeMarkers()` and `activeMarkerSet()` return that set unconditionally — a stored set preference and the Remote Config `active_marker_set` value become inert (never crash, never narrow the set). Name the set "United States". Keep the exported function signatures so the views keep working.
3. Remove the set dropdown and the set line from the map header. The progress line shows conquered count against the national total. Collection and conquered views keep working off `activeMarkers()` with no set language anywhere.
4. Guarantee a playable spawn anywhere: the home lit circle radius becomes max(`STARTING_LIT_RADIUS_KM`, distance from the starting point to the nearest marker + 25 km), computed when the starting point is set. At least one waypoint is always lit at spawn, in any state. All other fog rules (marker reveal, county bonus, quest bonus) are unchanged.
5. Saved progress carries over untouched: conquered marker IDs, the starting point, and county/quest state all persist. Any stored active-set preference is simply ignored — no reset, no migration prompt.
6. Do NOT touch: marker data, coordinates, or inscriptions; the runner engine or timing; quiz logic; story text or TTS; the narration-stop behavior; the starting-point picker (suggestion chips, ZIP auto-confirm); cloud quest linking; the game's App Check; card art. There is no age gate anymore (removed in an earlier run) — do not reintroduce one.
7. Tests: rework the marker-set tests to the one-set model — exactly one set exists with all 450 placed markers; `activeMarkers()` ignores stored preferences and Remote Config values; no set-picker element renders; a Fort Worth spawn lights at least one marker; a Lafayette spawn still lights its nearby markers; progress totals read against 450. Keep every other test green. `tsc` clean, `npm run build` passes.
8. Headless verification (system Chrome) at 390px, 320px, desktop: fresh profile, set the starting point to Fort Worth, TX and confirm at least one waypoint is visible inside the lit circle and the quest drawer lists chains; set Lafayette, LA and confirm the nearby markers show as before; confirm no set dropdown or set wording anywhere; confirm an existing saved profile (Sampler-era progress) loads with its conquered markers intact. Zero console errors, zero overflow. Screenshots: `/tmp/plaque-one-set-390.png`, `/tmp/plaque-one-set-320.png`, `/tmp/plaque-one-set-desktop.png` (visually inspect them).
9. Deploy hosting to `plaque-and-torch.web.app` when done.
10. Report: what changed (files), test count, headless results, deploy URL + live bundle hash, and deferred items listed explicitly.

## Baseline
267/267 tests green at commit `f4e3a28` (all-state-markers run, Nov 21, 2026). Standalone run, not part of the earlier queue.
