# Plaque & Torch

A fog-of-war exploration game built around America's roadside historical
markers. Type your hometown, read real marker inscriptions, play a themed
mini-game run while the story is narrated, answer the quiz, and light up
the United States one marker at a time.

Privacy: no GPS, no location permission, no tracking. The typed hometown,
progress, and fog state live in IndexedDB and never leave the device.

## Run it

```sh
npm install
npm run dev      # → http://127.0.0.1:5174/
npm run test     # vitest suite
npm run build    # tsc + production bundle
```

`npm run parse-seeds` regenerates `src/data/markers.ts` from
`seed-markers-9-per-state.md` (committed; re-run only when seeds change).

## Deploy (live Nov 18)

- Firebase project: `plaque-and-torch` (separate from `local-sky-horoscope`)
- Live URL: https://plaque-and-torch.web.app (mirror: https://plaque-and-torch.firebaseapp.com)
- Hosting only, serves `dist/` (see `firebase.json` + `.firebaserc`); no Firestore, no App Check, no AI Logic yet

## Tonight's build (Nov 18 — no quota accounts)

- 18+ gate, hometown entry with an offline gazetteer, fog-of-war US map
- 450 seeded markers (359 full-text); 25-marker Louisiana/Gulf Coast demo slice
- Plaque screen over 4 blank-marker templates (per-template text mapping)
- One parameterized Flappy core, 3 era skins, procedural Web Audio motifs
- Quiz (2/marker) + story scripts via Nano, deterministic local fallbacks
- Conquer / reveal / county lighting / quests / procedural reward cards
- Web Speech narration; IndexedDB progress; ON_DEVICE / IN_CLOUD badges

## Tomorrow (Sprint 2 quota account, Thu Nov 19)

Call sites are wired and waiting in `src/cloud.ts`; fill `.env` (see
`.env.example`) and implement them through the installed Firebase agent
skills — no hand-rolled Firebase wiring:

- `synthesizeNarrationInCloud` — Gemini TTS storyteller voice
- `generateCardImageInCloud` — reward-card art (replaces procedural cards)
- `linkQuestsInCloud` — Flash + Search/URL grounding quest linking
- `testMapsGrounding` — verify Maps grounding on Gemini 3 before using it
- `generateQuizInCloud` — cloud Flash quiz/story fallback
- Firebase project creation, App Check enforcement, deploy

## Open decisions (all in `src/game-config.ts`)

| Constant | Value | Note |
|---|---|---|
| `STARTING_LIT_RADIUS_KM` | 170 | ~10 markers from Lafayette, ~6 from New Orleans |
| `MARKER_REVEAL_RADIUS_KM` | 150 | per-conquer reveal |
| `RUMORED_NEXT_COUNT` | 2 | next-nearest dark markers stay playable; the chain never breaks |
| `COUNTY_CONQUER_COUNT` | 3 | or all seeded markers in small counties — never 100% of real-world markers |
| `COUNTY_BONUS_REVEAL_KM` | 80 | county-light bonus |
| `QUEST_REVEAL_BONUS_KM` | 100 | quest-completion bonus |
| `RUN_DURATION_S` | 35 | 30–40 s per the brief |
| `STORY_WORDS_MIN/MAX` | 75/100 | narration script bounds |
