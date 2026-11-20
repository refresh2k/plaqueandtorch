# Plaque & Torch — Swap Flappy for a Runner (Nov 19, 2026)

## Goal

Replace the Flappy run engine with a side-scrolling runner. Same game otherwise — plaque, run, quiz, conquer — with the run now playable by a human thumb on a phone. Finished artifact at the end of this run: the runner live at https://plaque-and-torch.web.app, built, tested, and deployed.

## Why

James playtested the live game on his phone and cannot get past the first marker — the Flappy run is too hard on mobile. The autopilot beatability proof did not translate to phone play. The replacement is tuned for a human thumb, not a perfect bot.

## The runner, numbered

1. **Auto-run in a straight line, side-scrolling.** Tap anywhere (big tap target, whole screen) to jump over obstacles.
2. **Stars along the path to collect.** Star count shown during the run and tracked per run.
3. **Pass = survive to the end of the run** (same 30–40 s duration, same RUN_DURATION_S). Hit an obstacle = fail, replay the whole run — same fail rule as before. Quiz fail also replays the whole run, unchanged.
4. **Era themes reskin the runner** exactly like Flappy was reskinned: Civil War/Antebellum, Bayou/Maritime, Modern/Highway — same 3 themes, same parameterized core, one engine.
5. **Forgiving by design.** Generous jump (coyote time plus generous hitboxes), obstacles visible well ahead, spacing a casual player clears, speed ramps gently. No pixel-perfect timing anywhere. The difficulty test is a human thumb on a phone-sized viewport, not an autopilot.
6. **Web Speech narration and the procedural music motif keep playing during the run**, as before.

## Scope: the run engine only

Replace the Flappy engine and its tests. Everything else stays exactly as it is: plaque screen, quiz, conquer/fog/county/quest rules, reward cards, IndexedDB store, seed data, `src/cloud.ts` stubs, Firebase project and hosting config.

## Verification and deploy

1. Replace the engine tests with runner tests — physics plus a human-feasibility check (a simulated casual player with realistic reaction delay clears the run).
2. `npm run test` all green, `tsc` clean, `npm run build` passes.
3. Verify the full loop end-to-end in headless Chrome at a phone viewport with zero console errors, including both fail paths (obstacle hit → run it back; one wrong answer → replay the whole run).
4. Commit the change locally (local commits only, no remote/push).
5. Deploy to the same Firebase project (`plaque-and-torch`) and verify the live URL returns 200.
6. Check back with: the live URL, what changed, test counts, and the tuning numbers chosen (jump, obstacle spacing, speed) with constant name and file.
