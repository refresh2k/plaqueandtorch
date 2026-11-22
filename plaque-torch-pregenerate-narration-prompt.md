# Plaque & Torch — Pre-generate ALL marker narration audio (Nov 22, 2026)

## Goal
Generate the Gemini TTS narration audio for every one of the 450 markers in the national set, ONCE, as files the game ships and plays directly — no per-play generation ever again. Rate-limited, resumable batch. This run produces the audio assets + a manifest and commits them; a follow-up run wires playback. Do NOT deploy in this run.

## Context (James, Nov 22, 09:45 CT)
- James, verbatim: "what I was thinking is we could probably just generate all of them and you know just rate limit it and then just feed them directly and we don't have to generate every single time."
- Why now: per-play cloud TTS would depend on the Sprint 2 quota project (`fbailogic26vrt-3073`), which Google DELETES when the window closes Mon Nov 23 midnight PT. Files are forever; the dependency dies with the batch. The narration scripts come from the story store built by the story-rewrite run (which lands BEFORE this run): original spoken stories James asked for on Nov 22, replacing the old `condenseLocally` plaque condensations. Any marker missing a stored story falls back to `condenseLocally` in `src/story.ts`, and the manifest's script hash covers whichever script was actually voiced.
- The storyteller voice already proven on the sample marker (la-05) is the voice to use for all 450: same model + voice as the existing Gemini TTS path in `src/narrator.ts`.

## Steps
1. Safety snapshot first: commit the current tree before changing anything. (A narration-voice run may have landed commits after 6a39d1c — whatever HEAD is when you start is the baseline; do not revert any of it.)
2. Build a batch script (put it under `scripts/` in the repo) that:
   - Enumerates the game's actual marker set (the one national set of 450 — read it from the same data source the game uses, not a copy).
   - For each marker, resolve the narration script the way the game now does: the stored story from the story-rewrite run's story store first, `condenseLocally` (import the real function — do not reimplement it; run the TS via the repo's existing tooling) only for markers with no stored story.
   - Calls the Gemini TTS model/voice from the existing storyteller path, using the quota project config at `/home/refresh/plaque-torch/quota-firebase-config.json` (read values from the file; NEVER print key values into the log or the report).
   - Is RATE LIMITED, CONSERVATIVELY — this account must not get flagged or banned (James, Nov 22: "They're going to blow up and ban that account if we try to do 450 at once"). Hard rules: minimum 4 seconds between calls plus 0-2s random jitter (no bursts, ever — 450 calls at that pace is ~35-40 minutes, which is fine); honor any Retry-After header; on a 429 or 5xx, back off exponentially starting at 30 seconds and doubling; after 3 CONSECUTIVE 429s, STOP calling entirely for a 15-minute cooldown before resuming — never retry-storm. Skip any marker whose output file already exists and passes the sanity check in step 3. The run must be safely re-runnable until the set is complete, so a cooldown stop costs nothing.
   - Encodes the returned PCM audio to compact MP3 (mono, low bitrate is fine for speech — target roughly 100-200 KB per file) and writes `public/narration/<markerId>.mp3`. Verify your encoder exists on the box before the batch starts; if MP3 encoding is unavailable, use OGG/Opus and say so in the report.
3. Sanity-check every file: nonzero size, decodable audio, duration roughly 10-60 seconds (the scripts run ~35s). A file that fails is deleted and retried once; persistent failures are listed, not silently dropped.
4. Write `public/narration/manifest.json`: for each marker — file name, duration in seconds, byte size, and a hash of the script text (so a future script change can find stale audio). Commit the audio, the manifest, and the batch script.
5. Do NOT touch: `src/narrator.ts` playback behavior, gameplay, the marker data, or the story scripts. Do NOT deploy.
6. Report: markers generated / skipped-as-existing / failed (with ids), total audio size in MB, average file size, the encoder + format used, the wall-clock time the batch took, the rate limiting actually applied, and any 429s hit. List deferred items explicitly.

## Baseline
Whatever HEAD the plaque-torch repo is at when this run starts (the narration-voice run lands first). Standalone run in the plaque-torch repo.
