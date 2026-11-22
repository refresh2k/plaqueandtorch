# Plaque & Torch — Remove the 18+ age gate entirely (Nov 21, 2026)

## Goal
Plaque & Torch opens straight into the game — no birthdate, no 18+ gate, no redirect. The game is kid-safe: no chatbot, no accounts, no user-generated content, just historical markers. Deploy when done.

## Context (James, Nov 21)
- The game should not be 18+ only. Scratch the whole birthdate thing altogether. It is not necessarily targeting kids, but it should be kid-safe — it is not a chatbot or anything.

## Code facts (verified Nov 21)
- `src/views/gate-view.ts`: the whole gate — `mountGate` (birthdate input, "Plaque & Torch is 18+", under-18 exits to disney.com), `hasGatePass` (localStorage `plaque-torch-adult` = "1"), `calcAgeYears`.
- `src/main.ts`: imports the gate, has a `{ name: "gate" }` screen route, and boots with `if (!hasGatePass()) show({ name: "gate" })`. Flow comment: "gate → hometown → map ⇄ collection, map → plaque → game → quiz → conquered."
- `src/game-config.ts`: `MINOR_REDIRECT = "https://www.disney.com/"` and `ADULT_FLAG_KEY = "plaque-torch-adult"`.
- The Booth's age gate is a separate app in a separate repo — it is NOT touched by this run.

## Steps
1. Safety snapshot first: commit the current tree before changing anything.
2. Delete `src/views/gate-view.ts` entirely. Remove the gate import, the "gate" screen route, and the boot gate check from `src/main.ts` — boot goes straight to the hometown screen (or the map when a hometown is already saved). Update the flow comment to drop the gate step.
3. Remove `MINOR_REDIRECT` and `ADULT_FLAG_KEY` from `src/game-config.ts` and any tests that reference them. The stale `plaque-torch-adult` key left in existing players' localStorage is inert (nothing reads it after this change) — leave it, do not write it anywhere new.
4. Update the build brief's gate note to record the removal and the reason (kid-safe by design: no chatbot, no accounts, no user-generated content, historical marker content only).
5. Do NOT touch: the hometown flow, map, fog.ts rules, camera/clusters/drawer, runner engine/tuning, quiz logic, story text/TTS, cloud quest linking, marker data, Remote Config, the game's own App Check, marker sets, card art, or the Booth's age gate (separate app).
6. Tests: keep the baseline green; remove the gate tests, add a test that boot with a fresh profile (no stored flag) lands on the hometown screen with no birthdate prompt and no redirect path. `tsc` clean, `npm run build` passes.
7. Headless verification (system Chrome) at 390px, 320px, desktop: fresh profile loads straight to the hometown screen — no birthdate input anywhere, no disney.com redirect reachable; an existing profile with saved progress (hometown + conquered markers) still loads into the map normally. Zero console errors, zero overflow. Screenshots: `/tmp/plaque-no-gate-390.png`, `/tmp/plaque-no-gate-320.png`, `/tmp/plaque-no-gate-desktop.png` (visually inspect them).
8. Deploy hosting to `plaque-and-torch.web.app` when done.
9. Report: what changed (files), test count, headless results, deploy URL + live bundle hash, and deferred items listed explicitly.

## Baseline
159/159 tests green at commit `e909d84` (quota proofs run, Nov 21, 2026). This run starts AFTER the run-tts-timing run finishes — same repo, sequential. It runs in parallel with the Booth interview queue (different repo).
