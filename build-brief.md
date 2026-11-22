# Historical Marker Game — Build Brief (working title)

**Status:** PARKED until The Brass Booth is completed. Written Nov 15, 2026 from James's design calls — store, do not build yet.
**Hackathon:** #BuildHybridAI 2026 (Firebase Hybrid AI Hackathon, Devpost). Submissions close **Mon Nov 30, 2026, 2:00 PM PT**. Prizes $30,000 total (Grand $10,000; Best Web/Chrome, Best Android, Best iOS $3,000 each; one submission can win Grand + one Best-of).
**Entry:** SECOND Firebase entry. Rules allow more than one project "if each is substantially different" (verified on the Devpost page, Nov 14, 2026). This game is substantially different from The Brass Booth (horoscope app) — different audience, different mechanics, different data.
**Name:** Plaque & Torch (decided Nov 17, 2026).

## Concept

A fog-of-war exploration game built around America's roadside historical markers. The player uncovers the United States one marker at a time — not by traveling, but by playing.

**The hook:** a US map covered in darkness, Warcraft-style. Only the area around the player's hometown is lit at first. Clearing markers pushes the light outward. The goal is to discover / light up the whole United States.

**Privacy (same stance as the Booth):** no GPS, no location permission, no tracking. The player TYPES their hometown. The starting lit area centers on that typed place. Location in this game is a choice the player makes, never surveillance.

## Game loop

1. Player types their hometown → map opens, home region lit, everything else dark.
2. Lit area shows nearby historical markers as stops.
3. Pick a marker → read its inscription → play the mini-game while TTS narrates the marker's story → answer 2 questions at the end.
4. Conquer the marker → territory around it lights up, next markers appear.
5. Clear all markers in an area → the area is uncovered. Repeat outward until the whole US is lit.

## Fog-of-war rules (to pin down before building)

- Starting radius around hometown: TBD (open decision — needs to include a playable handful of markers, ~5–10).
- Conquering a marker reveals a radius around it (TBD) and reveals the next-nearest markers.
- **County/state completion (Gemini review, Nov 15 — adopted): do NOT require clearing 100% of all real-world markers in a county.** With 230,000+ markers nationwide and no bulk dataset, that breaks in marker-dense counties (Virginia, parts of Louisiana) and in sparse counties where lookup misses an obscure plaque. Instead: conquer N markers in a county (3–5 proposed) OR a percentage of lit surface area to light the county. Same logic for states.
- Unexplored territory shows nothing — no marker spoilers in the dark.

## Conquer mechanic (decided Nov 15, 2026)

Per marker, one run looks like this:

0. **Plaque screen (DECIDED, James Nov 17 ~14:15 CT):** before the run, a screen styled like the physical historical marker shows the marker's inscription text for the player to read. This is the generation window in disguise — while the player reads, Flash writes the story and TTS synthesizes the narration in the background, so the audio is ready when the run starts. No loading spinner, no waiting: reading the plaque IS the wait. **Templates (DECIDED, James Nov 17 ~14:27 CT): a few blank-marker templates, alternated — NOT one single template.** Three picked, staged in `files/plaque-templates/`: `plaque-bronze-portrait.png` (bronze, portrait, white bg — the all-rounder, phone-friendly), `plaque-blue-landscape.jpg` (dark blue-gray, landscape, white bg, round crest medallion on top — could hold an era icon), `plaque-brown-landscape.jpg` (same shape as the blue one, dark brown/bronze — added Nov 17; same geometry means it shares the blue one's text-area mapping, a free color variant), `plaque-green-hanging.png` (dark green hanging marker, white bg, "HISTORICAL MARKER" header baked in + 1776 crest — era-locked to Revolutionary, use as the era variant). Alternation scheme DECIDED Nov 17 (James): random per marker. Each template needs its own text-area mapping for the DOM overlay (different orientations/frames). Marker photos: HMdb photos are user-contributed and not free to reuse (do not hotlink — standing rule), so the rendered plaque + inscription text is the visual, not a fetched photo. Inscription text comes from the grounding lookup or the seeded starter set.
1. **Mini-game (the distraction):** a Flappy Bird-style game. You play it through while TTS narrates the marker's story. **TTS confirmed Nov 16 (James): the narration is TTS, not text-on-screen — the loop depends on listening while you play. Gemini TTS preferred (storyteller voice); Web Speech API fallback stands.**
2. **Themed to the marker:** the mini-game's visuals, obstacles, AND tune change to match the marker's story/era (e.g. Civil War marker → cannon smoke + fife-and-drum; Route 66 marker → neon signs + twangy guitar). Built procedurally — palette, obstacle skins, and a music motif picked from the marker's era — NOT hand-built levels per marker.
3. **Quiz:** 2 questions at the end, on the story you just heard.
4. **Fail states (both are full restarts — DECIDED, James Nov 15 ~00:29 CT):** don't survive to the end of the story → start over. Get a question wrong → replay the WHOLE run again, because you have to listen to the story again. That is the point. Gemini's redemption-sprint softening is rejected.
5. **Story/game length pairing (DECIDED, James Nov 15 ~00:29 CT):** tighten the run to **30–40 seconds (~75–100 words of TTS narration)**. (Gemini proposed 35–45 s; James went tighter.) Story written to that length.

The mechanic tests whether you actually listened, not whether you can skim. That is the design intent — do not soften it without James's word.

## Quest chains (decided Nov 16, 2026)

The campaign layer above individual markers. **AI reads the local markers' stories and finds which ones are linked — same event, same people, same era, same theme (Civil War, Black history, etc.) — and groups them into a themed quest chain.** The player doesn't just clear random plaques; they follow a thread through history.

- **Quests are generated from what's visible on the map (decided Nov 16):** the AI linking step only sees markers currently lit on the player's map. No quest content for markers in the dark — no spoilers, no pre-computed global quest list. When new territory lights up, new quests get generated from the newly visible markers. Quests are local and emergent, not handed down from a master list.
- **Completing a quest opens up more map (decided Nov 16):** the quest is the progression engine — finish a chain and new territory lights up, revealing the next set of markers, which generates the next quests. The loop is: visible markers → quest → complete → more map → new markers → new quest.
- **A quest unfolds in order:** the chain runs in chronological or narrative order, so the story builds as you play it — e.g. a Civil War quest that follows the timeline of events across its markers, or a Black history quest that traces a person or movement from marker to marker.
- **Linking is an AI job (cloud, see routing table):** Flash + Search/URL grounding reads each VISIBLE marker's inscription and story, then clusters linked markers into a quest with a name and a theme. Runs when new territory lights up, cached locally — never a live call gating gameplay.
- **The mini-game theme follows the quest:** the per-marker era theming (already decided) now has a shared arc across the chain — same motif family, escalating as the quest progresses.

## Reward cards (decided Nov 16, 2026)

Finishing a quest chain (or clearing an area) earns a **custom-generated collectible card** as a prize — the game's collection hook.

- **Every card is unique to the player's run:** the image prompt is built from the specific markers that player cleared (their names, era, theme, story beats) — e.g. clear three Civil War sites and the card depicts those three sites' story. No two players get the same card, because no two players clear the same markers.
- **Generated once per quest completion (cloud image gen, see routing table), cached locally** in the Collection screen alongside the markers conquered. The card arrives after the territory reveal — generation never gates gameplay.
- **Cards live in the Collection screen** (see Screens) — the player's shelf of finished quests, each one a record of the history they actually played through.

## Fable 5.2 verdict (filed Nov 16, 2026 — original plan kept, James's call)

James shared the Tom's Hardware link on Fable 5.2 (Nov 16): Claude generated **Abyssal Garden** — a swimmable underwater world in a single **97 KB HTML file**, no images, 3D models, sound files, libraries or game engine; all visuals generated procedurally in code on load, in-browser via WebGPU. Playable: https://noniv.github.io/abyssal-garden — source: https://github.com/Noniv/abyssal-garden (MIT). Started from one prompt, later prompts added menu, collision and quality controls. Claude Fable 5.2 (with Mythos 5.2) released Nov 9, 2026.

**What it proves for this game:** the procedural-theming half — one engine + era parameters can reskin a run without hand-building each marker. **What it does NOT prove:** a fresh Fable generation per marker. Abyssal Garden took 3 days total (mostly Pro-plan limits, a few hours actual work); the related Fable shooter Saltline (1.4 MB) took ~8 hours and ~$550 in API fees. **Right shape: one parameterized Flappy core, Fable-style — NOT 25–30 separate generated games.** This matches the brief's already-decided direction (Build order milestone 3).

**Caveats:** 180 FPS at 1440p is developer-reported on an RTX 5070 Ti, not independently verified; the same developer reports ~20 FPS on a Galaxy A16 at Low, and Firefox stutters vs Chrome. Fine for this game — web primary, desktop Chrome test rig, phone secondary — but not a phone-performance claim. WebGPU is best in Chrome/Edge, matching the brief's Chrome-first rig.

**Access (James, Nov 16): he HAS Claude API credit — a bunch, unused, just no current need.** So Fable/Claude access is not a blocker if the mini-game engine ever goes that route.

## Hybrid AI routing (Firebase AI Logic — the judging core)

Every call goes through Firebase AI Logic. On-device first, cloud when it earns it.

| Job | Where | Why |
|---|---|---|
| Quiz questions + answers from the marker inscription | ON-DEVICE (Gemini Nano / Gemma 4, Chrome Prompt API) | Single-turn text, works offline, zero latency, zero quota. The quiz is the core loop — it must never wait on the network. |
| Marker story (condensed narration script from inscription + web findings) | ON-DEVICE first, cloud fallback | Same text job, short output. |
| Quest linking: read VISIBLE markers' stories, cluster linked ones into themed quest chains (same event/people/era/theme), order them narratively | IN_CLOUD (Gemini 3 Flash + **Google Search grounding** + **URL context**) | Needs live web facts + cross-marker reasoning; too heavy for Nano. Runs when new territory lights up (visible markers only — no dark-map spoilers), then cached locally (IndexedDB). The quest chain is data after that — no model call ever gates gameplay. |
| Deep story lookup: the history behind the marker | IN_CLOUD (Gemini 3 Flash + **Google Search grounding**) | Live web facts the model was never trained on. |
| Read the marker's source page | IN_CLOUD (Flash + **URL context**) | Reads HMdb / Wikipedia pages for the marker. |
| Find markers near a chosen place | IN_CLOUD (Flash + **Google Maps grounding**) | Maps data for nearby markers. Coordinates passed are the PLAYER'S CHOSEN place, never GPS. **TEST FIRST — one reference notes Maps grounding is not available with Gemini 3 models; it may not work on the Flash 3 cloud path. Do not build on it until tested.** |
| TTS narration of the story | IN_CLOUD (Gemini TTS) | Needs a Google Account Quota Sprint 2 account — one per entrant, per project, per sprint, so this entry gets its own. Sprint 2 signup deadline **Wed Nov 18, 10 AM PT**. **Fallback (Gemini review, Nov 15 — adopted): browser-native `window.speechSynthesis` (Web Speech API) as a zero-quota backup if Gemini TTS quota gets tight during heavy testing. It sounds worse; it costs nothing.** |
| Reward card image on quest completion | IN_CLOUD (Gemini image generation) | One image per finished quest chain, prompt built from the specific markers cleared — the card is unique to the player's run. Generated once, cached locally. Needs Sprint quota or Blaze (see Quota). |
| Game itself (mini-game, map, fog of war, progress) | LOCAL, no AI | Canvas/JS. No model call should ever gate gameplay. |
| Progress + fog-of-war state | LOCAL ONLY (IndexedDB) | Same as the Booth's diary: never leaves the device. |

**Tools available in Firebase AI Logic (verified Nov 14, 2026 — exactly five):** function calling, Google Search grounding, URL context, Google Maps grounding, code execution (Python, matplotlib only, 30 s max). All cloud-only; Nano gets none of them. NOT available through Firebase AI Logic: image-search grounding, embeddings, fine-tuning, semantic retrieval.

**Badges (same as the Booth):** ON_DEVICE = gold outline pill, IN_CLOUD = solid gold pill with dark text. Every AI answer shows honestly where it ran.

## Marker data — the feasibility picture (checked Nov 15, 2026)

- **HMdb.org (Historical Marker Database):** 242,312 markers in the US as of Nov 17, 2026 (their own count; 250,000th marker submitted Dec 2025), each with photo, full inscription text, coordinates, and nearby-marker lists. **No open API and no bulk download — data is under a signed license; you apply to the publisher for access (their Regions Overlay is licensable as CSV). Apps DO license it (e.g. the "Historical Marker Ahead" GPS app runs on a signed HMdb license). Do NOT plan on bulk HMdb access without a license conversation, and do NOT scrape 240k pages — against their terms and the wrong fight.**
- **Design answer:** the game does not need a bulk dataset. It looks each marker up on demand through the grounding tools (Search + URL context + Maps), and seeds the demo with a hand-picked starter set (e.g. Louisiana markers first). **Concrete fallback pattern (Gemini review, Nov 15 — adopted): Google Search grounding with `site:hmdb.org [City, State]` + URL context to pull real markers dynamically, backed by the seeded local starter pack.** Use this whenever Maps grounding fails or misses obscure plaques.
- **Lanched.ru API (TESTED Nov 17, 2026 — candidate source, not decided):** unofficial Ingress-portal search API (https://lanched.ru/PortalGet/). `getPortals.php` takes a bounding box, returns portals with GUID, name, lat/lng. Test on downtown Lafayette (~4×6 km box) returned 484 portals; 46 matched tight marker keywords (marker/memorial/historic/plaque/monument) with real names + coords. No inscription text in the response (telegram param adds addresses/images, capped at 50) — so it can feed candidate locations to the grounding lookup, not replace it. Caveats: unofficial, single operator, mixed POI types (restaurants, gyms, fountains mixed in — filter needed), operator rules say search, don't bulk-download the DB.
- **State-level open data exists as alternates:** Texas Historical Commission Atlas offers a **free raw-data download (CSV/Excel) of 17,366 markers including inscription text**, updated monthly — the model for what to look for per state. North Carolina publishes a full guide (1,600+ markers, ncmarkers.com); some counties publish spreadsheets with full text (e.g. Dallas County). Patchwork, state by state — no national equivalent. Louisiana's program is worth one check for a free list when seeding the demo.
- **Photos:** HMdb photos are user-contributed; licensing is unclear. Do not hotlink or bundle HMdb photos without checking. Plan: text-first presentation, generated/placeholder imagery, link out to the source page for photos.
- **Scale note:** 242,312 historical markers in the US (HMdb's own count, Nov 17, 2026). The game can never ship them all — the fog-of-war design handles that honestly: only lit territory has markers loaded.

## Screens

1. **Hometown entry** — type your hometown, no GPS. (First-run only; stored locally.)
2. **Map** — fog-of-war US map, lit home region, marker stops, progress (% uncovered, states/counties lit).
3. **Marker stop** — inscription text, source link, "Play" button.
4. **Mini-game** — Flappy-style run, themed visuals/obstacles/tune, TTS narrating the story.
5. **Quiz** — 2 questions at the end of the run.
6. **Conquered** — territory reveal animation, progress update.
7. **Collection** — markers conquered, states/counties lit, streaks, and the shelf of unique reward cards earned from finished quests.

## Tech stack (same as the Booth unless noted)

- Web primary (same Firebase project pattern; separate Firebase project/hosting from the Booth — it is a separate submission). Desktop Chrome on-device test rig; Android test on Sara's S25 only if time allows (deferred, as with the Booth).
- **Hosting (James, Nov 15 ~00:43 CT): may host on redwhiteblue.net too — fits the American-heritage brand, same pattern as the Space Apps app at redwhiteblue.net/nasa/. TBD whether IONOS deploy (like /nasa/) or a Firebase custom domain.**
- Firebase AI Logic for all model calls; App Check required; public repo with an open-source license (Apache preferred); demo video ≤ 3 min; SEO'd README/description for the judges (same lesson as the Booth).
- **Builder setup (James, Nov 18): prompt the agent to install the Firebase agent tools first (`npx skills add firebase/agent-skills`) and use them for ALL Firebase connection work (AI Logic, Firestore, App Check, rules). Same as the Booth build Nov 16, where the skills pass drove the App Check token wiring, the model migration, and the rules hardening — do not let the builder hand-roll Firebase wiring.**
- 18+ gate: REMOVED Nov 21, 2026 (James's call) — the game opens straight into play, no birthdate, no redirect. Kid-safe by design: no chatbot, no accounts, no user-generated content, historical marker content only. The Booth keeps its own separate 18+ gate (separate app, untouched).
- No-mock rule (James's): the demo must not fake its hard parts. Marker lookup, quiz generation, and the mini-game must really work in the demo video.

## Quota

- Spark free tier: 20 Flash calls/day. The Booth already rations this; this entry gets its own project/quota.
- Blaze flip (James leaning yes, off the work laptop) raises the cap for both entries. TTS + image gen need Sprint 2 (deadline Nov 18, 10 AM PT) or Blaze. The game needs both now: TTS for the story narration (confirmed Nov 16) and image gen for the reward cards (decided Nov 16).
- On-device quiz/story work costs zero quota — that is the point of the routing table.

## Demo video plan (≤ 3 min, draft)

1. Type hometown → map lights up around it (0:00–0:20).
2. Pick a marker, read the inscription (0:20–0:40).
3. Play the themed mini-game with TTS narration (0:40–1:40).
4. Answer the 2 questions, conquer, territory reveals (1:40–2:20).
5. Zoom out: fog receding, progress %, "the whole US is the goal" (2:20–2:50).

## Build order (draft milestones, to refine when un-parked)

1. Map + fog of war + hometown entry + local progress store.
2. Marker lookup: seeded starter set first, then Maps grounding (after the Gemini 3 test) + Search/URL context enrichment.
3. Mini-game engine (one Flappy-style core) + procedural theming (palette/skins/motif by era).
4. TTS narration wired to story length + quiz generation on-device.
5. Conquer/reveal/progress + collection screens.
6. Polish, demo video, submission packaging (repo + license + README + description).

## Open decisions (do not build past these without James)

- Name. **Decided Nov 17, 2026: Plaque & Torch.** (Gemini's Nov 15 review set: Plaque & Torch strongest, then Waymark / Roadside Torch / Terra Incognita. Collision-checked Nov 17: no game or product using the name; "History's Mysteries" rejected — History Channel series; "Marker Mayhem" rejected — existing 2009 Flash game.)
- Quest reveal scope: completing a quest opens more map areas (DECIDED Nov 16) — exact reveal size (radius around the quest's markers vs the next ring of markers) to be decided BY FEEL during playtesting once the game is playable (James, Nov 16), not on paper now. Same for how quest reveals interact with the per-marker reveal and the 3–5 markers county rule.
- Starting lit radius + reveal radius per conquered marker.
- Story/run length target (**30–40 s / ~75–100 words, DECIDED by James Nov 15 ~00:29 CT** — tighter than Gemini's 35–45 s proposal).
- Quiz pass rule: both questions correct to conquer; get one wrong → replay the WHOLE run (DECIDED by James Nov 15 ~00:29 CT: you have to listen to the story again). Gemini's redemption-sprint softening rejected.
- 18+ gate: same as the Booth or not. **Gemini's review (Nov 15) argues DROP it:** an educational history game has no reason for an 18+ gate, and with typed-hometown + IndexedDB the app collects literally nothing, so COPPA/data-privacy headaches don't arise naturally. **ADOPTED Nov 21, 2026 — James's call, gate removed entirely:** the game is kid-safe by design (no chatbot, no accounts, no user-generated content, historical marker content only), so it opens straight into play with no birthdate check and no redirect. The stale `plaque-torch-adult` key in existing players' localStorage is inert (nothing reads it) and left alone.
- Real visits: in-game exploration only (decided in conversation — "not actually go there but in the game"). Real-visit check-ins are NOT in scope unless James reopens them.
- Maps grounding on Gemini 3: TEST FIRST (see routing table).
- TTS voice for the narrator (distinct from Brassmaster's roast voice — the narrator should sound like a storyteller, not a fortune teller).

## Risks

- **Schedule:** Booth finishes first; this entry's real build window is whatever is left before Nov 30, 2 PM PT. **Drop-dead line (Gemini review, Nov 15 — adopted): Nov 23.** If the Booth isn't locked and recorded by Nov 23, aggressively scope-cut this one: ship a rock-solid **Louisiana/Gulf Coast demo with 25–30 pre-seeded markers**, on-demand Search/URL lookup for typed towns, **3 era themes (Civil War/Antebellum, Bayou/Maritime, Modern/Highway)**, and a tight 2-minute demo video. A polished, working regional slice beats an unfinished national map every time. If the Booth slips past ~Nov 23, this entry needs a hard scope cut (seeded markers only, one themed skin set, TTS optional).
- **Maps grounding on Gemini 3:** may not work at all — test before designing around it. Fallback is Search grounding + seeded data.
- **HMdb licensing:** no bulk data without a license. On-demand lookup is the plan; do not scrape HMdb.
- **TTS quota:** Sprint 2 account per project; miss the Nov 18 deadline and TTS waits for Sprint 3 (Nov 25) or Blaze.
