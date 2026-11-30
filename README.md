# Plaque & Torch

A fog-of-war exploration game built around America's roadside
historical markers, built for the **#BuildHybridAI 2026** hackathon.
Type your hometown, read real marker inscriptions, play a themed
mini-game run while the story is narrated, answer the quiz, and light
up the United States one marker at a time.

- **Live demo:** https://plaque-and-torch.web.app
- **Demo video:** https://youtu.be/YnOlcb3KIPQ
- **License:** Apache-2.0 (see [LICENSE](LICENSE))

Privacy: no GPS, no location permission, no tracking, no accounts.
The typed hometown, progress, and fog state live on the device and
never leave it.

## How to play

1. Type your hometown — it becomes the one lit spot on a dark map.
   (It is fixed once play begins; changing it means resetting
   progress, because uncovered fog belongs to the home it was
   uncovered from.)
2. Tap a lit marker to read its real inscription on a plaque screen
   styled like the physical marker.
3. Play the endless runner — it lasts exactly as long as the marker's
   story narration, so you hear the history while you play.
4. Answer two quiz questions. Fail the run or miss a question and
   you replay the whole thing.
5. Conquered markers light up their county, then their state.
   Markers link into themed quest chains (Civil War, Black history,
   and more) that unfold in order and open new territory; finishing
   a quest mints a one-of-a-kind reward card generated from the
   exact markers you cleared.

The demo ships **450 markers: nine per state, all fifty states.**

## For judges

No credentials needed — no accounts or sign-in. Open the live demo in
Chrome, type a hometown (for example, Lafayette, LA), and play the
loop above. To see the mid/late game without playing for an hour,
tap the faint dot at the top right of the header: it unlocks a demo
state with 27 markers conquered across Louisiana, Texas, and
Oklahoma, quests completed, and reward cards in the Collection.
Undo it via Collection → Reset all progress.

## Why Hybrid AI?

Plaque & Torch splits its AI three ways, and each tier covers the
others:

- **On-device (Chrome's built-in local model, Prompt API):** quiz
  generation runs locally first. A direct on-device session means no
  network, no quota, and nothing leaves the device, and every call
  is raced against a timer so an unready model can never stall a run.
- **Pre-generated at build time:** all 450 marker stories, their
  narration audio, and the canonical quest card art are generated
  once and shipped as static assets, so the core game plays
  instantly and fully offline.
- **Cloud (Firebase AI Logic, separate quota project):** quest
  linking, on-the-fly card art, and quiz fallback — the work that
  benefits from a frontier model. Cloud features always degrade to
  offline fallbacks (the marker text itself is the final quiz
  fallback) and never block the game.

## Marker data

There is no free national database of marker inscriptions — HMdb
holds 242,312 of them but licenses access — so the 450 demo markers
come from free state sources (Texas publishes a full CSV; North
Carolina publishes a guide). The seed list lives in
[`seed-markers-9-per-state.md`](seed-markers-9-per-state.md);
`npm run parse-seeds` regenerates `src/data/markers.ts` from it.

## Tech stack

- Vite + TypeScript single-page app, hosted on Firebase Hosting
- Firebase AI Logic for cloud calls; Chrome Prompt API on-device
- Progress, fog, and collections stored locally (IndexedDB)
- Vitest: **469 tests passing** (`npm test`)

## Prerequisites

- Node.js 20+ and npm (verified here with Node v20.20.1, npm 11).
- Firebase CLI (`npm i -g firebase-tools`) only if you plan to
  deploy hosting or Remote Config. It is not in `devDependencies`
  and is not needed to run the app locally.

## Install

```sh
npm install   # or: npm ci
```

## Environment and config

The app reads its config from Vite env vars (see
[`.env.example`](.env.example)). Copy it to `.env` (gitignored):

```sh
cp .env.example .env
```

| Variable | Purpose |
|---|---|
| `VITE_FIREBASE_API_KEY` | Live project web config (`plaque-and-torch`: hosting + Remote Config identity). Fetch with `firebase apps:sdkconfig`. |
| `VITE_FIREBASE_AUTH_DOMAIN` | Same project web config. |
| `VITE_FIREBASE_PROJECT_ID` | Same project web config. |
| `VITE_FIREBASE_APP_ID` | Same project web config. |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Same project web config. |
| `VITE_FIREBASE_MEASUREMENT_ID` | Same project web config. |
| `VITE_QUOTA_APPCHECK_SITE_KEY` | reCAPTCHA Enterprise site key for App Check on the quota project used by cloud calls (card art, quest linking, quiz fallback). |
| `VITE_APPCHECK_DEBUG_TOKEN` | Optional App Check debug token for local dev; when unset, dev uses a debug token automatically. |

Cloud AI calls target a separate quota project, configured by
`quota-firebase-config.json` at the repo root (gitignored).
`src/quota-app.ts` imports it at build time, so the file must exist
to build. Keys: `apiKey`, `appId`, `authDomain`,
`messagingSenderId`, `projectId`, `storageBucket`.

Without real `VITE_FIREBASE_*` values the app runs fully offline:
Remote Config is skipped and the bundled national marker set is
used. (See `src/firebase.ts`, `src/quota-app.ts`,
`src/remote-config.ts`.)

## Run it locally

```sh
npm run dev      # Vite dev server → http://localhost:5174/ (see vite.config.ts)
npm run test     # vitest suite (vitest run)
npm run preview  # serve the production build from dist/ for a smoke check
```

Other scripts (see [`package.json`](package.json) and `scripts/`):

| Script | What it does |
|---|---|
| `npm run build` | `tsc` typecheck + production bundle into `dist/`. |
| `npm run parse-seeds` | Regenerate `src/data/markers.ts` from `seed-markers-9-per-state.md` (committed; re-run only when seeds change). |
| `npm run stories` | Batch-generate spoken stories into `src/data/stories.json` (needs live Firebase config outside the repo; see script header). |
| `npm run pregen-narration` | Pre-generate TTS narration files into `public/narration/` (same live-config requirement). |
| `npm run pregen-card-art` | Pre-generate canonical quest card art into `public/card-art/`. |

## Build and deploy

```sh
npm run build    # typechecks and emits dist/
```

Hosting serves `dist/` as a single-page app (see
[`firebase.json`](firebase.json): SPA rewrite to `/index.html`,
no-cache on HTML, immutable caching on `/fonts/**`). The default
Firebase project is `plaque-and-torch` (see
[`.firebaserc`](.firebaserc)).

```sh
firebase deploy --only hosting       # deploy the web app
firebase deploy --only remoteconfig  # deploy the Remote Config template (rarely needed; the parameter is inert)
```

- Live URL: https://plaque-and-torch.web.app (mirror: https://plaque-and-torch.firebaseapp.com)

## License

Apache License 2.0 — see [LICENSE](LICENSE).
