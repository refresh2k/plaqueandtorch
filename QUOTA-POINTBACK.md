# Quota Point-Back: quota project → `plaque-and-torch`

> CURRENT STATUS: a NEW quota window is active — AI calls run on the
> quota project `fb-ailogic26vrt-3326` (config in
> `quota-firebase-config.json`, App Check via
> `VITE_QUOTA_APPCHECK_SITE_KEY`). The point-back steps below are
> deferred until that project is deleted; then they apply again with
> the new project's files. Hosting stays on `plaque-and-torch`
> throughout.
>
> History: the Sprint 2 quota project **`fbailogic26vrt-3073` was
> DELETED Mon Nov 23, 2026 at midnight PT**, and the game ran on its
> own project (Run Y) until this new quota window opened. After that, Plaque & Torch cloud calls (reward-card
art, cloud quest linking, Maps grounding test, cloud quiz fallback) must
run against the game's own project `plaque-and-torch` (its free-tier
quota) or they degrade to their offline fallbacks. Hosting already stays
on `plaque-and-torch` — only the AI backend moves. (Narration is NOT a
cloud call site anymore: every marker plays its pre-generated file from
`public/narration/` with a Web Speech fallback — the per-play TTS sample
gate was retired Nov 22.)

## What points at the quota project today

- `src/quota-app.ts` — second FirebaseApp (`"quota"`) + AI handle, read
  from `quota-firebase-config.json` (repo root, staged Nov 20), plus
  App Check on the quota app via `VITE_QUOTA_APPCHECK_SITE_KEY`.
- `.env` — `VITE_QUOTA_APPCHECK_SITE_KEY` (quota reCAPTCHA Enterprise
  site key; also documented in `.env.example`).
- `src/storyteller.ts` — voice spec only (retired from play-time use
  Nov 22): the batch script `scripts/pregenerate-narration.mjs` pins its
  model + voice for regenerations. Nothing at play time calls TTS.
- `src/card-art.ts` — reward-card art calls `getQuotaAI()` via
  `generateCardArt`; one-image cap in `firstCardNeedingArt`.
- `src/cloud-quests.ts` — cloud quest linking calls `getQuotaAI()`.
- `src/cloud.ts` — `testMapsGrounding` + `generateQuizInCloud` call
  `getQuotaAI()`. (Quiz fallback is implemented but NOT wired into
  `generateQuiz` — quiz logic was frozen for the quota run.)
- `src/quota-app.test.ts` — asserts the quota project id + App Check
  wiring. `src/storyteller.test.ts`, `src/card-art.test.ts`,
  `src/cloud-quests.test.ts`, `src/cloud.test.ts`, `src/narrator.test.ts`
  mock `./quota-app.js` and never touch the real project.

## Switch-back steps (after the quota project is deleted)

1. Fill the game's own web config into `.env`: `VITE_FIREBASE_API_KEY`,
   `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`
   (`plaque-and-torch`), `VITE_FIREBASE_APP_ID` (Firebase console →
   `plaque-and-torch` → Project settings → Your apps). This also wakes
   up Remote Config (`active_marker_set`) and flips `isFirebaseConfigured()`
   on — both currently rest on placeholders by design.
2. Edit `src/quota-app.ts`:
   - Change the `quotaConfig` import to reuse the live config — the
     smallest correct edit is to delete the JSON import and build the
     options object from the same `VITE_FIREBASE_*` env vars
     `src/firebase.ts` reads, OR simply `import { firebaseConfig } from
     "./firebase"` and initialize the `"quota"` app from it.
   - Update `QUOTA_PROJECT_ID` to `"plaque-and-torch"` (or rename it
     to `AI_PROJECT_ID` — update the test import too).
   - Delete the quota App Check block (the game's own project App
     Check is still out of scope — decide then whether to add one) and
     return `appCheck: null` with `useLimitedUseAppCheckTokens: false`.
   - Update the header comment (quota window is over).
3. Update `src/quota-app.test.ts`: `"fbailogic26vrt-3073"` →
   `"plaque-and-torch"`; repoint the App Check assertions at the new
   behavior (or delete the file if `getQuotaAI()` becomes a plain alias
   of the live config). Delete the quota site-key/api-key
   never-hard-coded assertions that name quota secrets.
4. (Done Nov 22 — retired.) The TTS sample gate in `src/narrator.ts`
   is gone: every marker plays its pre-generated file, no step needed.
5. Decide the one-image cap in `src/card-art.ts` (`firstCardNeedingArt`):
   keep it (one art card per player ever) or relax it to one per card.
6. Optional: wire the cloud quiz fallback — in `src/quiz.ts`
   `generateQuiz`, try `generateQuizInCloud(marker)` between the Nano
   attempt and `buildQuizLocally`, catching all errors. (Deliberately
   deferred: quiz logic was frozen for the quota run.)
7. Delete from `.env`: `VITE_QUOTA_APPCHECK_SITE_KEY` (and its
   `.env.example` block). Delete `quota-firebase-config.json` (dead
   project config).
8. Verify: `npx tsc`, `npx vitest run` (expect 158/158 minus any
   tests removed in step 3), `npm run build`.
9. Headless spot-check (see `plaque-torch-quota-prompt.md` step 9):
   card art appears on the Collection shelf, one cloud-linked chain is
   present, and narration plays its files with zero TTS requests.
10. Deploy: `npm run build && npx firebase deploy --only hosting`
    (project stays `plaque-and-torch`; live URL unchanged:
    https://plaque-and-torch.web.app).

## If you do nothing

Cloud calls fail against the deleted project and every feature shows
its offline face: Web Speech narration, procedural reward cards, local
quest chains. Map, runner, quiz, conquests, and collection keep working —
cloud features never block them.
