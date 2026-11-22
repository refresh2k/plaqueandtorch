# Plaque & Torch — Run is timed to the narration, pass means 85% of the stars (Nov 21, 2026)

## Goal
The run lasts as long as the story being told, and reaching the quiz means collecting at least 85% of the run's stars — no more dead air after the voice stops, no more surviving on time alone. Deploy when done.

## Context (James, Nov 21, phone playtest)
- He just played a run: the TTS narration ran out about halfway through collecting 75 stars, so the second half of the run played in silence. The game should be timed to the TTS, and the pass bar should be collecting ~85% of the stars.

## Code facts (verified Nov 21)
- Engine (`src/engine.ts`): the run ends at a fixed `RUN_DURATION_S = 35` (`state.status = "survived"`), crash on obstacle hit restarts the whole run. Stars spawn 3 per obstacle (jump arc) + 3 per wide gap (low trail); `starsCollected` / `starsTotal` are tracked and shown in the HUD (`★ collected/total`) but no threshold gates anything — surviving the clock is the only pass condition.
- Game view (`src/views/game-view.ts`): the narration starts with the run (`narrate(run.story.text, ...)`), but the run end does not wait for it — on survive the code does `narration?.then(...)` then advances "after a short beat regardless" with the comment "Don't gate on narration tail". The header copy says "survive 35s while the story plays". The story is 75–100 words (`STORY_WORDS_MIN/MAX` in `src/game-config.ts`).
- Narration (`src/narrator.ts`): `narrate` returns a promise that resolves when the speech ends (Web Speech `utter.onend`, storyteller audio `onended`, with caps for suspended contexts) — the end-of-story signal already exists and the run can end on it.
- Fail rule (standing): fail the run or miss a quiz question → replay the WHOLE run.

## Steps
1. Safety snapshot first: commit the current tree before changing anything.
2. End the run on the narration: the run's finish line is the narration promise resolving. `RUN_DURATION_S` becomes a cap, not the target — a run never exceeds it, but a short story ends the run short. The track and star layout must be sized to the narration: estimate the narration length up front (word count + narrator rate; measured audio duration where the storyteller path has it) and generate obstacles/stars for that span, so the stars are actually collectable inside the story. Builder chooses the estimation method; the acceptance below is the behavior that matters.
3. Pass threshold: collecting at least 85% of the run's stars when the narration ends reaches the quiz. Below 85% at story end is a fail — same "Run it back" path as a crash, whole run replays with a fresh seed. Crashing still fails the same way.
4. HUD and copy: show the threshold in the run HUD (stars collected/total plus the 85% bar) and replace the "survive 35s while the story plays" copy with the new rule (collect 85% of the stars before the story ends). The run clock, if shown, tracks the story, not a fixed 35 s countdown.
5. Keep the casual-player bot passing: retune the bot tests to the new rule — the bot must collect at least 85% across the seed sweep, not just survive. If the threshold makes the existing tuning unfair (too many stars, too tight a layout), retune star placement/spacing so a decent run clears 85% — report the retune.
6. Do NOT touch: fog.ts rules, camera/clusters/drawer, map focus fix (separate run), plaque screen/text fit (separate run), quiz logic, story text, cloud quest linking, marker data, Remote Config, the game's own App Check, marker sets, the era motif/music, fullscreen behavior.
7. Tests: keep the baseline green; add tests — run ends when the narration promise resolves (mocked narration); 85% exactly passes, below fails; crash still fails; bot clears ≥85% across the seed sweep; HUD shows the threshold. `tsc` clean, `npm run build` passes.
8. Headless verification (system Chrome) at 390px, 320px, desktop: drive a run with a short narration and confirm the run ends within ~1 s of the narration ending (no silent tail); confirm a sub-85% finish shows Run it back and a ≥85% finish reaches the quiz; confirm the HUD shows collected/total against the 85% bar. Zero console errors, zero overflow. Screenshots: `/tmp/plaque-run-timing-390.png`, `/tmp/plaque-run-timing-320.png`, `/tmp/plaque-run-timing-desktop.png` (visually inspect them).
9. Deploy hosting to `plaque-and-torch.web.app` when done.
10. Report: what changed (files), test count, headless results, deploy URL + live bundle hash, and deferred items listed explicitly.

## Baseline
159/159 tests green at commit `e909d84` (quota proofs run, Nov 21, 2026). This run starts AFTER the narration-stop run finishes (a stale narration resolving late must never end a new run — the stop run's generation token is what makes this safe) — same repo, sequential. It runs in parallel with the Booth interview queue (different repo).
