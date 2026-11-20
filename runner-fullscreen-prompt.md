# Plaque & Torch — runner full-screen (builder run)

## Goal
The runner mini-game should open full screen when it can, and be the
only thing in focus. If full screen is not possible, it should at least
scroll down and keep focus on the game box while playing. All in one
run. Verify + deploy (deploy is the normal flow).

## Safety — do this first
Commit the current tree first if dirty (message e.g. "Pre-runner-fullscreen
snapshot (Nov 19, 2026)"). Do not touch the map (just shipped, commit
f3f9272), fog.ts, the runner engine tuning (jump/gravity/speed constants),
quiz, story/TTS, quests, or the marker data.

## Item — build it

### Full-screen runner (James)
- When the run starts, open the game full screen if the browser allows
  it (Fullscreen API on the game container — starting the run is a user
  gesture, so the request should succeed). The game is the only thing in
  focus while playing.
- Exit full screen when the run ends or the player quits.
- Fallback: if full screen is unavailable or denied, scroll the game box
  into view and keep focus on it while playing (keep the box centered,
  do not let the page scroll away from it mid-run).
- Tap-to-jump, the HUD (stars, timer), and the run flow must keep
  working in both modes. Portrait phone is the primary case.

## Verify, then deploy (deploy is the normal flow)
1. `npm run build` must pass; `npm run test` must stay green (91-test
   baseline + new tests for the full-screen/fallback behavior); tsc
   clean.
2. Headless check at 390px and 320px (real fonts loaded) + desktop:
   run starts with the game in focus (full screen where the headless
   browser allows it, fallback scroll-and-focus where it does not),
   tap-to-jump works, HUD visible, run ends cleanly and focus returns,
   no horizontal overflow, no console errors. Save screenshots to
   /tmp/plaque-runner-fs-390.png and /tmp/plaque-runner-fs-1280.png.
   (Note: headless Chrome may not grant full screen — the fallback
   path must be verified as working either way.)
3. `npm run deploy` to plaque-and-torch.web.app (firebase CLI is NOT on
   the box PATH — use
   /home/refresh/horoscope/node_modules/.bin/firebase deploy --only
   hosting from /home/refresh/plaque-torch).
4. Commit the work locally (message e.g. "Runner full-screen (Nov 19, 2026)").

## Report back
What changed, build/test results, deploy URL, screenshot paths, and
anything deferred.
