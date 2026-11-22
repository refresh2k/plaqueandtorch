# Plaque & Torch — Play the pre-generated narration files (Nov 22, 2026)

## Goal
Marker narration plays the pre-generated audio files (previous run: `public/narration/<markerId>.mp3` + `manifest.json`) instead of generating speech at play time. The improved on-device voice remains as the fallback. The per-play cloud dependency and the one-marker storyteller special case go away. Deploy when done.

## Context
- James's decision (Nov 22, 09:45 CT): generate all 450 markers' narration once and feed the files directly — no generating every single time.
- The pre-generation run committed the audio + manifest and verified each file (decodable, sane duration, script hash recorded). This run is playback only.

## Steps
1. Safety snapshot first: commit the current tree before changing anything. Whatever HEAD is when you start is the baseline; do not revert any of it.
2. In `src/narrator.ts`: when a run starts for a marker that has a manifest entry, play its file with an audio element. The run's finish line stays keyed to narration ending — now the audio element's `ended` event (with the existing 35s cap behavior preserved if it applies). The stop/generation protocol carries over: stopping or superseding a run stops the audio and a stale run's audio never plays over a newer run.
3. Fallback: if the file is missing, fails to load, or errors mid-play, fall back to the current `speakWeb` chunked path (with the voice-selection upgrade) for that run — gameplay never gates on audio.
4. Retire the quota storyteller special case (`isStorytellerSample` and its wiring): every marker now uses its file, so the sample gate has no purpose. Remove it cleanly, including any boot wiring that existed only for it. The game must make ZERO narration-related network calls to the quota project at play time after this run.
5. Caching: narration files must NOT enter the PWA precache (the set is tens of MB). If the service worker supports runtime caching, narration URLs are cache-first at runtime so a played marker replays offline; if the SW setup makes that risky, ship without runtime caching and say so in the report — do not break the existing SW.
6. Tests: keep the whole suite green from the starting HEAD (narration tests will need rework where they pinned the sample gate or per-play generation — update them to the file-first behavior, including the fallback and the stale-run guarantees). `tsc` clean, `npm run build` passes.
7. Headless verification (system Chrome) at phone size: play a marker with a file — audio element loads the right file and the run ends when it ends; play one with the file blocked — the web-speech fallback carries it; stop mid-narration — audio stops and nothing stale plays. Zero console errors. Real audio quality stays James's phone verdict.
8. Deploy hosting to `plaque-and-torch.web.app` when done. (The deploy now carries the narration audio — confirm the deployed size and that a live narration file URL returns 200.)
9. Report: what changed (files), what was removed, test count, headless results, deploy URL + live bundle hash, one live narration file URL verified, and deferred items listed explicitly.

## Baseline
Whatever HEAD the plaque-torch repo is at when this run starts (narration-voice and pre-generation runs land first). Standalone run in the plaque-torch repo.
