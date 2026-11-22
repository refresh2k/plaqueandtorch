# Plaque & Torch — Narration cuts off mid-sentence on long stories: chunk the speech (Nov 22, 2026)

## Goal
Web Speech narration speaks the WHOLE story on Android: the script is fed to the phone's speech engine in sentence-sized chunks queued back to back, instead of one long utterance the engine truncates. The run still ends when the narration finishes. Deploy when done.

## Context (James, Nov 22, 00:56 CT, phone playtest of Fort Concho)
- James, verbatim: "I played that one the Fort Concho one the text was really long on it like it was scrolling on the marker which looked really good the placement was right on and all that but the TTS cut off like mid sentence and it was just weird like I don't know if there's some kind of limit to how long the TTS can be or if only part of it was submitted or what but it just kind of just cut off for mid sentence."
- The plaque text placement and scrolling are GOOD — do not touch them. Only the voice dies.

## Diagnosis (verified in code Nov 22)
- `src/story.ts` `condenseLocally` builds a complete script: whole sentences up to the word budget (~75-100 words). The text submitted for speech is complete — nothing is partially submitted, and no app-side limit truncates it.
- `src/narrator.ts` `speakWeb` hands that entire script to `speechSynthesis` as ONE `SpeechSynthesisUtterance`. Android Chrome's speech engine truncates long single utterances mid-sentence (a well-known platform behavior, typically somewhere in the 15-20 second range) — a ~100-word script at the narrator's pace runs ~35 seconds, deep in the truncation zone. Short markers survive; long ones like Fort Concho (tx-08) get cut.
- The 35s `RUN_DURATION_S` only sizes the run's track layout via `estimateNarrationS` — it does not cut the speech. The run ends when the narration promise resolves, and the engine's early end event resolves it, so the run ended with the voice.

## Steps
1. Safety snapshot first: commit the current tree before changing anything.
2. Chunked web-speech narration in `src/narrator.ts`: split the script into sentence-aligned chunks of at most ~180 characters each (a single sentence longer than the cap is split at a word boundary). Speak the chunks as a queue of utterances at the current rate (1.0); the tracked narration promise resolves only after the LAST chunk's end event. A chunk error advances the queue (or resolves if it was the last) — narration must never hang the run.
3. Preserve the stop protocol exactly: `stopNarration()` / a narration-generation change cancels the queue (no further chunks are spoken) and resolves the pending promise promptly, matching the current stale-generation behavior. The gemini-tts path (decoded buffer playback) is untouched. `estimateNarrationS` is untouched.
4. Do NOT touch: story generation or word budgets, plaque text rendering/scrolling, run timing or star layout, quiz flow, or any other view.
5. Tests: the chunk splitter (sentence boundaries respected, over-long sentence split at a word boundary, no chunk over the cap, chunk order preserved, chunks join back to the original script); tracked narration against a stubbed `speechSynthesis` — multiple utterances are spoken in order, the promise resolves only after the final chunk, a mid-queue stop resolves promptly and speaks no further chunks, a chunk error does not hang. Use Fort Concho's (tx-08) condensed script as a fixture: it must produce more than one chunk. Keep the whole suite green from the starting HEAD. `tsc` clean, `npm run build` passes.
6. Headless verification: desktop headless Chrome cannot prove Android speech behavior — verify through the stubbed-speech harness (the repo's existing narration test rigs) and state that in the report. James's phone is the final acceptance for real audio, as with every narration change.
7. Deploy hosting to `plaque-and-torch.web.app` when done.
8. Report: what changed (files), test count, verification method and its limits, deploy URL + live bundle hash, and deferred items listed explicitly.

## Baseline
HEAD at run start. Standalone run in the plaque-torch repo; independent of the quest-marker-focus fix (different files), but serialize the two runs — never two builders in one repo at once.
