# Plaque & Torch — Narration voice: pick a real voice, not the device default (Nov 22, 2026)

## Goal
The marker narration sounds robotic because it uses whatever voice the phone defaults to. Make `speakWeb` deliberately choose the best available English voice on the device and tune the delivery, so narration sounds noticeably more natural — while the game stays fully offline. Deploy when done.

## Context (James, Nov 22, 09:41 CT)
- James, verbatim: "The plaque and torch changes look good and for the for the voice on that one it sounds kind of robotic is see if we can switch it up to something a little better"
- The P&T changes from this morning (one national set, quest marker focus, chunked narration, fail-scroll) are phone-approved. This run changes ONLY the voice quality of the web-speech narration path.

## Code facts (verified Nov 22)
- `src/narrator.ts`, `speakWeb` (~line 185): each chunk becomes a `SpeechSynthesisUtterance` with only `utter.rate = 1.0` set — no `voice`, no `pitch`. The phone therefore uses its default engine voice (on Samsung phones, the flat Samsung TTS voice — the robotic sound James hears).
- The chunking from this morning's run (sentence-aligned chunks, sequential queue, stop/generation protocol) stays exactly as it is. The Gemini TTS storyteller path (quota sample marker only) is untouched.

## Steps
1. Safety snapshot first: commit the current tree before changing anything. Baseline HEAD is 6a39d1c.
2. Voice selection in the web-speech path: before speaking, resolve the best available voice from `speechSynthesis.getVoices()` with a clear preference order — a Google US English voice first (e.g. "Google US English"), then any Google English voice, then any en-US voice flagged as a network/natural voice, then any en-US voice, then the default. Voice lists load asynchronously on Android: if the list is empty at first ask, wait for the `voiceschanged` event (with a short timeout fallback) so the FIRST narration of a session also gets the chosen voice, not the default.
3. Delivery tuning: keep the chosen voice across all chunks of a narration; set a slightly relaxed rate (0.95) and a natural pitch (1.0) on every chunk. Cache the resolved voice for the session; re-resolve if the voice list changes.
4. Do NOT touch: chunk boundaries or text, the stop/generation protocol, narration timing (the run still ends when narration ends), the Gemini storyteller sample path, or any gameplay. If no voices are available at all, behavior is exactly today's (default voice).
5. Tests: keep the whole suite green from 6a39d1c (281+ tests; the narration tests from this morning pin chunk behavior — voice selection must slot in without breaking them; add coverage for the preference order with a stubbed voice list). `tsc` clean, `npm run build` passes.
6. Headless verification (system Chrome) at phone size: with a stubbed voice list, show the preference order picks the Google voice over the default; run a marker narration end-to-end with zero console errors and the chunk queue intact. Real voice quality can only be judged on James's phone — say so in the report; do not claim the headless run proves it sounds better.
7. Deploy hosting to `plaque-and-torch.web.app` when done.
8. Report: what changed (files), the preference order implemented, test count, headless results, deploy URL + live bundle hash, and deferred items listed explicitly.

## Baseline
HEAD 6a39d1c. Standalone run in the plaque-torch repo (independent of today's Brass Booth chain).
