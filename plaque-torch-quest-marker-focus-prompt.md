# Plaque & Torch — Quest list marker tap flies to the wrong marker (Nov 22, 2026)

## Goal
Tapping a marker name in the Quest chains list opens that marker's card AND centers the map on that same marker. Today the card is right and the camera is wrong. Deploy when done.

## Context (James, Nov 22, 00:52 CT, phone screenshot + report)
- James, verbatim: "Whenever I select this Fort Concho from the mission selector list it's actually in Texas and it takes me to some marker in Louisiana. Whenever I click the list thing."
- His screenshot: the drawer card correctly shows Fort Concho (San Angelo, Tom Green County, Texas) while the map sits centered on Louisiana with the selection ring on a Louisiana marker.

## Diagnosis (verified in code Nov 22, `src/views/map-view.ts`)
- The Quest chains list (`renderQuests`) distinguishes two taps: a marker-name tap → `openQuestMarker(questId, markerId)`; a card tap elsewhere → `selectQuest(questId)`.
- `openQuestMarker` calls `openDrawer(markerId)` — correct: the drawer shows the tapped marker, and `openDrawer`'s `ensureVisible` nudges the camera toward it.
- It then ALSO calls `focusQuest(q)`, which unconditionally tweens the camera to the quest's NEXT UNPLAYED marker (`questProgress(q).nextId`, falling back to the quest's first marker) — overriding the drawer focus. Quest chains span states in the national set, so a Texas marker's chain can have its next stop in Louisiana: drawer says Fort Concho (tx-08, San Angelo), camera flies to Louisiana. Exactly the reported bug.
- `selectQuest` → `focusQuest` is correct behavior for a card tap (go to the quest's next stop) and must not change.

## Steps
1. Safety snapshot first: commit the current tree before changing anything.
2. Fix `openQuestMarker`: after opening the drawer for the tapped marker, center the camera on THE TAPPED MARKER (project its lat/lng and tween with the same declustered zoom treatment `focusQuest` uses), not on the quest's next stop. If the tapped marker has no coordinates, leave the camera alone. Keep the quest-selection side effects (selected quest id, list repaint) as they are.
3. Do NOT change: `selectQuest` / `focusQuest` behavior for card taps, `openDrawer` / `ensureVisible`, the drawer prev/next cycling, quest generation, or any other view.
4. Tests: a regression test in the map-focus / quest-select area — with a quest whose next unplayed marker differs from the tapped marker, invoking the marker-tap path leaves the camera target on the TAPPED marker's projected position; the card-tap path still targets the quest's next stop. Keep the whole suite green from the starting HEAD. `tsc` clean, `npm run build` passes.
5. Headless verification (system Chrome) at 390px: seed progress whose quest chain spans two states (e.g. a chain containing Fort Concho, tx-08, with its next stop elsewhere), tap the Fort Concho row in the Quest chains list, and verify BOTH the drawer title (Fort Concho) and the camera center (San Angelo's projected position) — screenshot it. Also tap the quest card body and confirm the camera goes to the quest's next stop as before. Zero console errors.
6. Deploy hosting to `plaque-and-torch.web.app` when done.
7. Report: what changed (files), test count, headless results, deploy URL + live bundle hash, and deferred items listed explicitly.

## Baseline
HEAD at run start (997a6a2, the one-national-set run's log commit). Standalone run in the plaque-torch repo.
