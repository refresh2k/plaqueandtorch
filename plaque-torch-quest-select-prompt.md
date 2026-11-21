# Plaque & Torch — Select a quest from the list; its markers become tappable (Nov 21, 2026)

## Goal
The Quest chains list is not decoration: tap a quest to select it, then play its markers from the list. Deploy when done.

## Context (James, Nov 21, phone test)
- The page shows all the quests, but the markers for the quests aren't clickable — the list is read-only and he can't pick one to play.

## Code facts (verified Nov 21)
- `renderQuests` (`src/views/map-view.ts`, ~line 833) renders each quest as a static `<div class="quest">` with an `<ol>` of plain-text `<li>` marker names — no buttons, no click handlers anywhere in the list. That is the gap James hit.
- Map pins ARE tappable on the canvas: tap → `handleTap` → `hitTestScreen` → `openDrawer` (8px / 400ms tap threshold, clusters zoom instead of opening). The list is the broken path, not the canvas — but the builder must still verify pin taps headlessly at mobile widths, and fix the hit radius only if that check actually fails.
- Quest shape (`src/types.ts`, ~line 62): `Quest` has `name`, `theme`, `summary`, `markerIds: string[]`, `origin: "local" | "cloud"`. `questProgress(q, conquered)` already gives `done/total/nextId/complete`.

## Steps
1. Safety snapshot first: commit the current tree before changing anything.
2. Make each quest in the list selectable: the whole quest card is a button (keyboard-focusable, proper button semantics, not a div with a click handler). Tapping it selects that quest — one selected at a time, visibly marked (selected state in the card + a "Selected" label), and the selection survives remounts of the map view for the session (persist in progress or in the view's own state — report which).
3. Selecting a quest does something on the map: pan/zoom the map to the quest's next marker (`questProgress.nextId`) and make the quest's markers visually distinct on the canvas (highlight ring / brighter pin) while the rest stay as they are. Report the exact highlight used.
4. The marker names inside the selected quest's list are tappable: tapping one opens that marker's drawer (the same drawer a canvas pin tap opens, with Play available). Tapping a marker in an unselected quest selects that quest first, then opens the marker. Conquered markers in the list stay tappable (view the drawer) — they just can't be replayed.

## Also in this run: no more background music in the game (James, Nov 21)
5. The game view plays procedural era music (`MotifPlayer` from `src/music.ts`, started in `src/views/game-view.ts` ~line 147) under the storyteller TTS narration, and the two on top of each other make the narration hard to hear. Remove the music from the game entirely: no motif starts when a run begins, nothing keeps playing through the run, and the run ends silent except the narration. Remove the `MotifPlayer` usage from game-view; delete `src/music.ts` and its tests only if nothing else imports them (report whether they were deleted or left). The narration, quiz, and run timing are untouched — this is music removal only.
6. Tests for the music removal: the game mounts and runs with no audio context / oscillator created for music (assert no `MotifPlayer` start, or that the module is gone); narration still plays. Headless: drive a run and confirm the only audio is the narration (no music nodes sounding).
5. Do NOT touch: fog rules, camera/pan/zoom, drawer content, quests generation/grouping, markers/geometry, Remote Config, runner (except the music removal above — the run itself, its timing, and the quiz are untouched), quiz, story/TTS, cloud linking, App Check, marker sets, the plaque-text-fit run (separate — this run starts from ITS head), the narration-stop and run-TTS runs (separate queue items).
6. Tests: keep the baseline green; add tests — quest card renders as a button; tapping selects it (one at a time, selected state set); selecting pans to the next marker; marker list items open the right drawer; conquered marker opens read-only. `tsc` clean, `npm run build` passes.
7. Headless verification (system Chrome) at 390px, 320px, desktop: tap a quest in the list → it selects, the map moves to its next marker, its pins highlight; tap a marker name in the list → the drawer opens with Play; tap a second quest → selection moves. Zero console errors, zero overflow. Screenshots: `/tmp/plaque-quest-select-390.png`, `/tmp/plaque-quest-select-320.png`, `/tmp/plaque-quest-select-desktop.png` (visually inspect them).
8. Deploy hosting to `plaque-and-torch.web.app` when done.
9. Report: what changed (files), test count, headless results, deploy URL + live bundle hash, and deferred items listed explicitly.

## Baseline
184/184 tests green at commit `bbfcb03` (map-focus run, Nov 21, 2026). This run starts AFTER the plaque-text-fit run finishes — read the actual HEAD and test count at start.
