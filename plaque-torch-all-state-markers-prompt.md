# Plaque & Torch — Wire in all 50 states, 9 markers each (Nov 21, 2026)

## Goal
Every state's 9 markers are playable, not just the 3 states in the Gulf South Sampler. The seed library already has them: `seed-markers-9-per-state.md` in the repo root holds 50 state lists × 9 markers = 450 markers, each with location, coordinates, inscription, and source. Wire all of them in. Deploy when done.

## Code facts (verified Nov 21)
- `src/marker-sets.ts`: exactly ONE bundled set — `gulf-south-demo` / "Gulf South Sampler", topic "Louisiana · Mississippi · Alabama", markers `DEMO_MARKERS` from `src/markers.ts`. `bundledMarkerSetIds()` says "exactly one until set two ships." `activeMarkers()` is THE loading path every view reads.
- Remote Config parameter `active_marker_set` (`src/remote-config.ts`) selects the active set; offline it falls back to the in-app default and the bundled set; the game stays fully playable offline.
- `src/data/markers.ts` holds `SEED_MARKERS`; `src/markers.ts` enriches them into `ALL_MARKERS` / `PLACED_MARKERS` / `DEMO_MARKERS` (the Sampler is a filter of the placed markers).
- The seed markdown counts verified: 50 `## ` state headings, 450 `### ` marker headings.

## Changes
1. Convert the seed markdown into structured marker data (builder's choice of file layout, e.g. `src/data/state-markers.ts` or per-state files). Every marker keeps its state, name, location, coordinates, inscription, and source from the seed file. Do not invent markers, coordinates, or inscriptions; convert only what the seed file has.
2. Register one bundled set per state: 50 sets × 9 markers, set id `state-<postal-lowercase>` (e.g. `state-mo`), name the state name, topic the state name. The Gulf South Sampler (`gulf-south-demo`) stays a bundled set and stays the default active set (`DEFAULT_MARKER_SET_ID` unchanged).
3. Add a state picker in the UI (map header or a select on the map/home view, builder's choice of placement) listing all 50 states plus the Gulf South Sampler, showing the active set's name. Picking a state switches the active set through the existing `setActiveMarkerSetId` path so every view reloads that state's 9 markers. Remote Config can still name any set id, including any `state-<xx>` id.
4. All existing game mechanics work per set with no changes to their rules: fog-of-war map, quests, runner, quiz, TTS narration, star pass threshold, county lighting. The game stays fully playable offline with the bundled sets.
5. Keep the teacher-framing copy about curated sets; extend it by one line noting each state has its own 9-marker set.

## Tests (new or updated, all green)
1. All 50 state sets are registered, each with exactly 9 markers; total 450 markers across state sets plus the Sampler.
2. Every marker has an id, name, state, coordinates (valid latitude/longitude inside its state), a non-empty inscription, and a source URL.
3. No marker id is duplicated across sets; no seed marker is dropped and none is invented (count the seed file's 450 against the registered total).
4. The default active set is still `gulf-south-demo`; switching to a state set loads exactly that state's 9 markers through `activeMarkers()`.
5. Switching sets mid-session reloads the map, quest list, and plaque views for the new set.
6. Full suite green, `tsc` clean, `npm run build` passes.

## Do not touch
- The Gulf South Sampler's markers, id, name, or default status.
- Fog rules, camera, clustering, drawer, runner engine, quiz logic, story text, TTS/narration, cloud quest linking, map geometry, the Remote Config parameter name, App Check, marker sets' test fixtures.
- The run-timing rule, the age gate, or the hometown/starting-point wording (separate queued items).

## Verify and report
1. Run the full test suite and `tsc`; report the counts.
2. Build and deploy to https://plaque-and-torch.web.app; report the live bundle hash.
3. Headless check at 390px, 320px, and desktop: open the map, switch to a non-default state (e.g. Missouri), confirm the map shows that state's 9 markers, play one marker through plaque → run → quiz, zero console errors, zero overflow. Screenshots to /tmp, paths in the report.
4. Report the per-state count check (50 × 9) and what the state picker shows.
