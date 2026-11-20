# Plaque & Torch — Overnight Builder Prompt (Nov 18, 2026)

## Goal

Build Plaque & Torch into a working, playable web game tonight: everything that can be built without the Google quota accounts. The quota accounts (Sprint 2) arrive by email tomorrow, Thu Nov 19, and last ~4 days. Tomorrow they unlock Gemini TTS, reward-card image gen, cloud quest linking, and the Firebase project connection. Tonight you build the game itself so that tomorrow is a wiring job, not a build job.

Finished artifact at the end of this run: the app builds clean, tests pass, and a real player can type a hometown, read a plaque, play a themed run, answer the quiz, conquer the marker, and watch territory light up — with Web Speech narration and on-device quiz generation standing in for the cloud pieces that land tomorrow.

## Source of truth

Read these files in the workspace first. They are the spec; this prompt is the tonight-scope on top of them.

- `build-brief.md` — full design brief (game loop, fog-of-war rules, conquer mechanic, quest chains, reward cards, routing table, marker data, screens, tech stack, build order, open decisions, risks, drop-dead Nov 23).
- `seed-markers-9-per-state.md` — the seeded marker library: 50 states x 9 markers = 450, each with inscription text (359 full text, 91 marked SUMMARY), coordinates (358 have them), and a source link. Use only markers that have coordinates for map placement.
- `plaque-templates/` — 4 blank historical-marker templates for the plaque screen.

Reference implementation for proven patterns (read, do not copy blindly): `/home/refresh/horoscope` (The Brass Booth) — Vite + TypeScript + Firebase, App Check pattern, test setup, badge system.

## Setup first

1. Install the Firebase agent tools first: `npx skills add firebase/agent-skills`. Use them for ALL Firebase connection work (AI Logic, Firestore, App Check, rules). No hand-rolled Firebase wiring.
2. Scaffold Vite + TypeScript, same stack shape as the Booth. Init a local git repo and commit progress as you go. No remote, no push.
3. Firebase project connection is tomorrow's step, when the quota account lands. Tonight, scaffold with `.env` placeholder config and the agent tools installed, so tomorrow is a config swap.

## Build tonight (numbered, in order)

1. **App shell + hometown entry + fog-of-war US map + progress store.** Player types a hometown (no GPS, no location permission). Map opens with the home region lit, everything else dark. Progress and fog state live in IndexedDB only, never leave the device. Starting lit radius and per-marker reveal radius are open decisions: pick sensible defaults that show ~5-10 playable markers at start, expose them as named constants at the top of the game config so they are tunable during playtesting.
2. **Seeded marker data.** Parse `seed-markers-9-per-state.md` into a typed data module. Keep the full-text vs SUMMARY-only flag on each marker. Demo scope is the Louisiana/Gulf Coast slice first (25-30 markers), with the full 450-marker set loadable behind it.
3. **Plaque screen (step 0 of every run).** A screen styled like the physical marker shows the inscription as real DOM text overlaid on one of the 4 blank templates, picked at random per marker. Each template gets its own text-area mapping (different orientations and frames). Dark plaques get light gold/cream text to mimic raised lettering. The plaque screen IS the generation window: story and narration prep happen in the background while the player reads. No loading spinner.
4. **Mini-game engine: one parameterized Flappy core.** Canvas, one engine, reskinned per marker by era — palette, obstacle skins, and a music motif picked from the marker's era. Three era themes for the demo: Civil War/Antebellum, Bayou/Maritime, Modern/Highway. Runs are 30-40 seconds. Fail states are full restarts, both of them: don't survive to the end of the story, start over; get a quiz question wrong, replay the WHOLE run. That is the design intent.
5. **Quiz: 2 questions per marker, generated on-device.** Gemini Nano via the Chrome Prompt API, single-turn, short output. Graceful fallback to cloud Flash on the free tier when Nano is unavailable. Both questions correct to conquer; one wrong means replaying the whole run.
6. **Conquer / reveal / progress / collection.** Conquering a marker lights territory around it and reveals the next-nearest markers. County rule: conquer 3-5 markers in a county (or a percentage of lit area) to light the county — never 100% of real-world markers. Collection screen shows markers conquered, states/counties lit, streaks, and the reward-card shelf.
7. **Quest chains: data model + local grouping tonight, cloud linking tomorrow.** Implement the quest data model, the visible-markers-only generation trigger (quests generate only from markers currently lit, never from the dark), and IndexedDB caching. Tonight, grouping is local: cluster visible markers by era/theme from their seeded data, ordered chronologically or narratively. The cloud linking call site (Flash + Search/URL grounding) gets wired and ready for tomorrow. Completing a quest opens up more map.
8. **TTS: Web Speech narration working tonight, Gemini TTS ready for tomorrow.** Narration uses `window.speechSynthesis` tonight (zero quota, sounds worse, costs nothing). The Gemini TTS call site is wired alongside it, switched on tomorrow when the quota account lands. Story scripts are ~75-100 words, written on-device by Nano from the inscription first, cloud Flash fallback.
9. **Reward cards: rendering + shelf tonight, image gen tomorrow.** The Collection shelf renders a card per finished quest, built procedurally from the specific markers that player cleared (names, era, theme, story beats). The Gemini image-gen call site is wired and ready; tomorrow it replaces the procedural card with a generated one. Cards are unique per player run.
10. **18+ gate, same as the Booth.** James's standing filter is kids off-limits as users. Gate at entry, under-18 exits the same way the Booth does.
11. **Badges on every AI answer, honestly.** ON_DEVICE = gold outline pill, IN_CLOUD = solid gold pill with dark text, same as the Booth.
12. **Tests.** Vitest suite covering the game logic: conquer rules, quiz pass/fail, fog reveal, seed-data parsing, quest grouping. `tsc` clean, `npm run build` passes, `npm run test` green.

## What waits for tomorrow (do not build tonight, wire the call sites only)

- Gemini TTS voice (narrator = storyteller voice, distinct from the Booth's Brassmaster).
- Reward-card image generation.
- Cloud quest linking (Flash + Search/URL grounding).
- Maps grounding test on Gemini 3 (one reference notes it may not work on the Flash 3 cloud path — test before building on it). Fallback is Search grounding + seeded data.
- Firebase project creation, App Check enforcement, and deploy. No project exists for this app yet.

## Boundaries (standing rules)

- Marker data tonight comes only from the seeded file. No scraping HMdb, no bulk HMdb access, no hotlinking HMdb photos. Link out to source pages for photos.
- No model call ever gates gameplay. The game, the map, the fog of war, and progress all work with zero network.
- Birth data is not part of this app. Nothing personal leaves the device: typed hometown, progress, and diary-equivalent state stay in IndexedDB.
- The demo must not fake its hard parts. Marker lookup, quiz generation, and the mini-game really work.

## Check back

When the run ends, report: what works and how to run it (dev server command + port), test counts (`npm run test` result), what is stubbed for tomorrow's quota accounts, and every default you chose for the open decisions (radii, county count) with the constant name and file where it lives.
