# Plaque & Torch — Remote Config marker sets (concept build)

## Goal
Build the CONCEPT of config-driven marker sets: the app can load
different waypoint sets at different times via Firebase Remote Config.
Build the mechanism only — do NOT build a second marker set, do NOT
add more waypoints, do NOT build a rotation schedule. All in one run.
Verify + deploy (deploy is the normal flow).

## The idea (James)
Marker sets are topic-focused for history teachers, not exhaustive:
a teacher picks the set that matches what the class is studying (e.g.
Civil War), not every marker in the country. That is the reason the
app does not ship all historical markers. The set mechanism is the
feature; the second set comes later.

## Safety — do this first
Commit the current tree first if dirty (message e.g. "Pre-marker-sets
snapshot (Nov 20, 2026)"). Do not touch fog.ts, the camera,
clustering, the drawer, the runner engine, quiz, story/TTS, quests,
the marker data, or the map geometry.

## Items — build the concept only

### 1. Remote Config wired in (Firebase, web SDK)
- Wire Firebase Remote Config into the app (firebase/remote-config).
- One config parameter: `active_marker_set` (string). Its in-app
  default is the current set's ID (whatever the current demo set is
  called).
- The app fetches the config on start and caches it. Offline, it falls
  back to the in-app default and the bundled set — the game stays fully
  playable offline.
- Publish the parameter with the Firebase CLI remoteconfig template
  file (`remoteconfig.template.json` + `firebase deploy --only
  remoteconfig`) if the CLI supports it. If it does not, create the
  template file and document the exact console steps to publish it,
  and make sure the app works from its in-app defaults without a
  published template.

### 2. Set resolution + loading path (real, not a mock)
- The app resolves the set ID from Remote Config and loads that set's
  markers through ONE real code path (a store keyed by set ID — a
  Firestore collection or a bundled set file, builder's choice).
- The current set stays the default and the ONLY real set. No second
  set of real markers, no new waypoint data.

### 3. Active-set display
- Show the active set's name/topic in the UI (e.g. on the map header
  or an About line) so it is visible which set is loaded.

### 4. Teacher framing copy
- One or two lines in the app explaining the sets idea: sets are
  curated by topic for classroom use — a teacher picks the set that
  matches the topic (e.g. Civil War), not every marker in the country.
  Keep it to the copy, no new page.

### 5. Prove the mechanism without a second set
- A test that flips the set ID (fixture set, tests only, NOT shipped
  as real markers) and proves the app loads the set the config names.
- Headless check: the default set loads offline, and the active-set
  name updates when the config value changes.

## Do NOT build
- A second set of real markers or any new waypoint data.
- A rotation schedule or time-based set switching.
- A migration of all markers to Firestore.

## Verify, then deploy (deploy is the normal flow)
1. `npm run build` must pass; `npm run test` must stay green (91-test
   baseline + new tests for the set mechanism); tsc clean.
2. Headless check at 390px and 320px (real fonts loaded) + desktop:
   default set loads offline, active-set name shows, set switching
   works in tests, no horizontal overflow, no console errors. Save
   screenshots to /tmp/plaque-sets-390.png, /tmp/plaque-sets-320.png,
   and /tmp/plaque-sets-desktop.png.
3. Deploy to plaque-and-torch.web.app (firebase CLI is NOT on the box
   PATH — use /home/refresh/horoscope/node_modules/.bin/firebase
   deploy --only hosting from /home/refresh/plaque-torch).
4. Commit the work locally (message e.g. "Remote Config marker sets
   concept (Nov 20, 2026)").

## Report back
What changed, how to change the active set (console steps or CLI
template), build/test results, deploy URL, screenshot paths, and
anything deferred.
