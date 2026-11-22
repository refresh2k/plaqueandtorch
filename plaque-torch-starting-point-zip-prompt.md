# Plaque & Torch — Hometown becomes "starting point" and accepts ZIP codes (Nov 21, 2026)

## Goal
The place picker says "starting point" instead of "hometown" everywhere the player sees it, and it works like the horoscope's birth-place step: type a name or ZIP and pick from suggested places (chips), with an exact ZIP auto-confirming. Deploy when done.

## Context (James, Nov 21)
- The hometown selector should not say "hometown" — it should say "starting point". It should also accept ZIP codes just like the horoscope one.
- Follow-up (James, Nov 21, 21:36 CT): the location picker should work just like the location picker in the Brass Booth — "if you type in a name then it suggests names". So: type-ahead suggestions the player picks from, not just a submit-and-hope lookup. Mirror the Booth's place step behavior (below), chips and all.

## Code facts (verified Nov 21)
- P&T selector (`src/views/home-view.ts`): heading "Where is home?", copy "Type your hometown. The map lights up around it — no GPS, no location permission, nothing leaves this device. A city, a town, or a whole state all work.", label "Hometown", placeholder "e.g. Lafayette, LA", error "No match in the offline gazetteer. Try “City, ST” (e.g. Natchez, MS) or a state name." Lookup is the offline gazetteer (`src/data/gazetteer.ts`, `lookupHometown`) — city/state names only, no ZIP support anywhere in the file.
- Map chrome also says hometown: `src/views/map-view.ts` progress line "Home: {label}" and the "Move hometown" button. The internal field is `progress.hometown` (lat/lng/label) and the fog lit-circle reason is "home".
- Booth's place step (`/home/refresh/horoscope/src/interview-view.ts`, `findPlace` line 816): input placeholder "City or US ZIP…", offline geo index (`src/geo.ts`: `loadGeo` + `searchGeo(index, query, 3)`, data in `src/geo-data/us-cities.json` + `us-zips.json`; hits carry kind "zip"/"city", name, sub, lat/lng, tz). Behavior: query needs at least 2 characters; search returns up to 3 hits rendered as tappable suggestion chips under the input — a ZIP hit shows "70507 · Lafayette, LA", a city hit shows "Lafayette, LA"; tapping a chip confirms that place. An exact 5-digit ZIP is unambiguous — it auto-confirms and moves on instead of making the user pick from chips. No hits shows an error line.

## Steps
1. Safety snapshot first: commit the current tree before changing anything.
2. Relabel the selector: heading, copy, label, placeholder, and error text all say "starting point" instead of "hometown" — e.g. heading "Pick your starting point", copy "Type your starting point. The map lights up around it — no GPS, no location permission, nothing leaves this device.", label "Starting point", placeholder "e.g. 70507 or Lafayette, LA". Carry the rename through the map chrome too: "Move hometown" → "Move starting point", progress line "Home: {label}" → "Starting point: {label}". The fog behavior is unchanged — the map still lights up around the picked point.
3. Make the picker work like the Booth's place step — suggestions, not submit-and-hope:
   - As the player types (at least 2 characters) or submits, search the offline data and show up to 3 suggestion chips under the input, Booth-style: a city hit shows "Lafayette, LA", a ZIP hit shows "70507 · Lafayette, LA". Tapping a chip sets that place as the starting point and lights the map around it.
   - An exact 5-digit ZIP auto-confirms and moves on with no chips, just like the Booth.
   - Partial names must suggest: typing "Lafa" offers Lafayette; typing a partial ZIP offers matching ZIP chips.
   - Keep the existing gazetteer wins: typing a whole state name still works (a state can be a starting point) — include the state as a suggestion chip rather than dropping that behavior.
   - Data: mirror the Booth's offline pattern (bundled data, no network, no GPS, the game stays fully offline). Reuse the Booth's geo data (`us-cities.json` + `us-zips.json` from `/home/refresh/horoscope/src/geo-data/`, with its attribution) if it can be shared cleanly, merged with P&T's existing gazetteer for state entries; otherwise build the equivalent tables. Report which. A ZIP or name not in the data falls back to the no-match error, updated to mention names and ZIPs.
4. Keep the internal `progress.hometown` field name and the fog lit-circle logic untouched — no data migration, saved progress keeps working. Only the player-facing words and the lookup change.
5. Do NOT touch: fog.ts rules, camera/clusters/drawer, runner engine/tuning, quiz logic, story text/TTS, cloud quest linking, marker data, Remote Config, the game's own App Check, marker sets, card art, the age-gate removal (separate run), or the Booth's place step (reference only).
6. Tests: keep the baseline green; add tests — ZIP 70507 resolves to Lafayette, LA; an exact 5-digit ZIP auto-confirms; an unknown ZIP shows the updated error; city/state lookup still works; a partial name ("Lafa") returns a Lafayette suggestion; a partial ZIP returns ZIP suggestions in the "70507 · Lafayette, LA" chip format; selecting a suggestion sets the starting point; the selector and map chrome carry no "hometown"/"home" wording. `tsc` clean, `npm run build` passes.
7. Headless verification (system Chrome) at 390px, 320px, desktop: type 70507 and confirm the map lights up around Lafayette with no chip-picking step; type "Lafa" and confirm a "Lafayette, LA" suggestion chip appears, then select it and confirm the map lights up around Lafayette; type "Lafayette, LA" and confirm it still works; type an unknown ZIP and confirm the error mentions ZIPs; confirm no "hometown" text anywhere on the selector or map screens; confirm a saved profile with an existing hometown still loads into the map normally. Zero console errors, zero overflow. Screenshots: `/tmp/plaque-starting-point-390.png`, `/tmp/plaque-starting-point-320.png`, `/tmp/plaque-starting-point-desktop.png` (visually inspect them).
8. Deploy hosting to `plaque-and-torch.web.app` when done.
9. Report: what changed (files), test count, headless results, deploy URL + live bundle hash, and deferred items listed explicitly.

## Baseline
159/159 tests green at commit `e909d84` (quota proofs run, Nov 21, 2026). This run starts AFTER the remove-age-gate run finishes — same repo, sequential. It runs in parallel with the Booth interview queue (different repo).
