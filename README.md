# Plaque & Torch

A fog-of-war exploration game built around America's roadside historical
markers. Type your hometown, read real marker inscriptions, play a themed
mini-game run while the story is narrated, answer the quiz, and light up
the United States one marker at a time.

Privacy: no GPS, no location permission, no tracking. The typed hometown,
progress, and fog state live in IndexedDB and never leave the device.

## Why Hybrid AI?

Plaque & Torch splits its AI three ways, and each tier covers the others:

- **On-device (Gemini Nano, Chrome Prompt API):** quiz and story help run
  locally first. A direct `LanguageModel` session means no network, no
  quota, and nothing leaves the device, and every call is raced against a
  timer so an unready model can never stall a run.
- **Pre-generated at build time:** all 450 marker stories, their narration
  audio, and the canonical quest card art are generated once and shipped
  as static assets, so the core game plays instantly and fully offline.
- **Cloud (Firebase AI Logic, separate quota project):** quest linking,
  on-the-fly card art, and quiz fallback, the work that needs a frontier
  model. Cloud features always degrade to offline fallbacks and never
  block the game.

## Prerequisites

- Node.js 20+ and npm (verified here with Node v20.20.1, npm 11).
- Firebase CLI (`npm i -g firebase-tools`) only if you plan to deploy
  hosting or Remote Config. It is not in `devDependencies` and is not
  needed to run the app locally.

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

How it behaves today (see [`src/firebase.ts`](src/firebase.ts),
[`src/quota-app.ts`](src/quota-app.ts), [`src/remote-config.ts`](src/remote-config.ts)):

- Without real `VITE_FIREBASE_*` values the app runs fully offline:
  Remote Config is skipped and the bundled national marker set is used.
- Deployment, Remote Config, and AI quota-project notes live in
  [`DEPLOYMENT.md`](DEPLOYMENT.md).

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
[`firebase.json`](firebase.json): SPA rewrite to `/index.html`, no-cache
on HTML, immutable caching on `/fonts/**`). The default Firebase project
is `plaque-and-torch` (see [`.firebaserc`](.firebaserc)).

```sh
firebase deploy --only hosting       # deploy the web app
firebase deploy --only remoteconfig  # deploy the Remote Config template (rarely needed; the parameter is inert)
```

- Live URL: https://plaque-and-torch.web.app (mirror: https://plaque-and-torch.firebaseapp.com)

## License

Apache License 2.0 — see [LICENSE](LICENSE).
