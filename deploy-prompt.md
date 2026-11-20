# Plaque & Torch — Deploy the Local Build Tonight (Nov 18, 2026)

## Goal

Deploy the already-built Plaque & Torch game to Firebase Hosting tonight so James can play it on his phone. Finished artifact at the end of this run: a public URL serving the existing build, verified live.

## What is already done

The game is built and tested in `/home/refresh/plaque-torch`: full loop playable (gate → hometown → fog map → plaque → 35 s era-skinned Flappy run with Web Speech narration → 2-question quiz → conquer → territory/quests/reward cards), IndexedDB persistence, `npm run test` 11 files / 58 tests all green, `npm run build` passes, `dist/` exists. Do not change game logic, art, or content.

## The deploy, numbered

1. Create a NEW Firebase project for Plaque & Torch, separate from `local-sky-horoscope` (the Brass Booth). Pick a clear project id and record it in the workspace README.
2. Wire Firebase Hosting to serve the existing `dist/` (firebase.json + .firebaserc as needed). A fresh `npm run build` as part of deploy is fine; `npm run test` must stay green.
3. Deploy hosting only. No Firestore, no App Check enforcement, no AI Logic wiring tonight — the game runs on IndexedDB only, and the cloud pieces (Gemini TTS, reward-card image gen, cloud quest linking, Maps grounding test) wait for tomorrow's quota accounts. Leave `src/cloud.ts` stubs exactly as they are.
4. Use the Firebase agent skills already installed in this workspace for all Firebase work.
5. Verify the live URL returns 200 and the app loads, then report it.

## Boundaries

- Do not touch `/home/refresh/horoscope` — a Booth redesign builder is running there concurrently.
- Do not touch game logic, seed data, or the cloud stubs.

## Check back with

The live URL, the Firebase project id, what was deployed, the test count, and anything that still waits for tomorrow's quota accounts.
