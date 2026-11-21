# Plaque & Torch — Narration stops when you die, and never doubles on restart (Nov 21, 2026)

## Goal
Crashing kills the voice immediately — no narration playing on after the run is over — and restarting a run produces exactly one voice, never two overlapping. Deploy when done.

## Context (James, Nov 21, phone playtest)
- The TTS keeps playing well after you die. Restart the run and it replays double sound — two narrations on top of each other.

## Code facts (verified Nov 21)
- The stop call sites already exist: `src/views/game-view.ts` calls `stopNarration()` on crash (frame `else` branch), on retry click, and at the top of `startRun`. The intent is right; the implementation cannot reach the voice that is actually playing.
- `src/narrator.ts` `stopNarration()` cancels Web Speech (`speechSynthesis.cancel()`) and closes the module-level `activeCtx`. But the Gemini TTS path (`narrate` → `synthesizeNarrationInCloud` → `playBuffer`) is async: the cloud synthesis is still in flight when the player dies, so no AudioContext exists yet for `stopNarration` to close. When that first synthesis resolves after the restart, `playBuffer` creates a fresh context and starts playing the dead run's narration — and the restart's own synthesis resolves shortly after and plays a second one. Two voices, and the first one is a ghost from the run that already ended.
- The Web Speech path is also suspect on phones: `speakWeb` cancels before speaking, but `speechSynthesis.cancel()` is unreliable on some Android Chrome builds, so the stop must be verified for both paths, not assumed.
- The Gemini storyteller only voices ONE seeded marker (la-05, First Rock Salt Mine) — every other marker is Web Speech. The fix must cover both paths.

## Steps
1. Safety snapshot first: commit the current tree before changing anything.
2. Give every narration a generation token: `narrate` captures the current generation; `stopNarration` bumps it. `playBuffer` must check the token after synthesis resolves AND after `decodeAudioData`, before starting playback — a stale narration never plays, even if its synthesis finished after the stop. The in-flight synthesis itself should be aborted where the call supports it (AbortController on the fetch); where it cannot be aborted, the token check at play time is the guarantee.
3. Make `stopNarration` actually silence the active voice on both paths: cancel Web Speech AND close/stop the active audio context AND drop any pending `playBuffer` promise so its `narrate` promise resolves (never hangs to its 120 s cap) without playing. A second `narrate` after a stop must produce exactly one active voice.
4. Keep the call sites as they are (crash, retry, startRun) — the fix lives in `narrator.ts`, not in new call sites. Also make sure quitting the game screen (`onQuit`/cleanup) stops the narration too, so leaving mid-run never leaves a voice behind.
5. This fix is a prerequisite for the run-tts-timing run (the run ends when the narration promise resolves): a stale narration resolving late must never end a new run. The token from step 2 is what makes that safe — say so in the code comment.
6. Do NOT touch: fog.ts rules, camera/clusters/drawer, map focus fix (separate run), plaque screen/text fit (separate run), the run-timing rule itself (separate run — this one only makes stop work), quiz logic, story text, cloud quest linking, marker data, Remote Config, the game's own App Check, marker sets, card art, the era motif/music (music already stops on crash — leave it).
7. Tests: keep the baseline green; add tests — a narration whose synthesis resolves after a stop never plays; stop during an active playback silences it; two sequential narrations produce exactly one active voice; quitting mid-run stops the voice; a stale `narrate` promise resolves without playing. `tsc` clean, `npm run build` passes.
8. Headless verification (system Chrome) at 390px, 320px, desktop: start a run on the storyteller sample marker, crash mid-synthesis, confirm no audio starts after the crash; restart and confirm exactly one voice is active; repeat on a Web Speech marker and confirm the speech is cancelled on crash; quit mid-run and confirm silence. Zero console errors, zero overflow. Screenshots: `/tmp/plaque-narration-stop-390.png`, `/tmp/plaque-narration-stop-320.png`, `/tmp/plaque-narration-stop-desktop.png` (visually inspect them). Note honestly in the report that headless cannot fully prove Android `speechSynthesis.cancel()` behavior — the Web Speech stop is verified as far as headless can, and James's phone is the final proof for that path.
9. Deploy hosting to `plaque-and-torch.web.app` when done.
10. Report: what changed (files), test count, headless results, deploy URL + live bundle hash, and deferred items listed explicitly.

## Baseline
159/159 tests green at commit `e909d84` (quota proofs run, Nov 21, 2026). This run starts AFTER the plaque-text-fit run finishes and BEFORE the run-tts-timing run — same repo, sequential. It runs in parallel with the Booth interview queue (different repo).
