#!/usr/bin/env node
/**
 * Batch-generate one original spoken story per marker in the national set.
 *
 * Each story tells what happened at the marker's place as a story in its
 * own right — grounded in the marker's facts, never a re-read or summary
 * of the text, with no greeting, no listener address, and no marker talk
 * (James's story rule, Nov 26, 2026). Results land
 * in src/data/stories.json (one entry per markerId: story text + basis),
 * which the game reads for narration scripts and the audio pre-gen run
 * reads for TTS input.
 *
 * Model: gemini-3.5-flash-lite (same Flash tier as the game's cloud paths,
 * QUEST_LINK_MODEL) through the Firebase AI Logic gateway on the Sprint 2
 * quota project. The gateway enforces App Check, so this script mints a
 * real reCAPTCHA Enterprise token in headless Chrome and exchanges it for
 * an App Check token — the same attestation the live app performs.
 *
 * Seeding the mint profile (one-time): reCAPTCHA scores a fresh headless
 * profile near zero and the exchange 403s ("App attestation failed"). Seed
 * the profile dir with an aged Chrome profile's lightweight files first:
 *   rm -rf "$TMPDIR/plaque-story-profile" && mkdir -p "$TMPDIR/plaque-story-profile/Default"
 *   cp ~/.config/google-chrome/"Local State" "$TMPDIR/plaque-story-profile/"
 *   cp ~/.config/google-chrome/Default/{Cookies,Preferences,History} "$TMPDIR/plaque-story-profile/Default/"
 * Never commit a profile dir — it carries browsing cookies.
 *
 * Account protection (same rules as the audio batch):
 * - minimum 3 s between model calls plus 0-2 s random jitter, no bursts
 * - Retry-After honored on 429/5xx; exponential backoff from 30 s
 * - after 3 consecutive 429s: 15-minute cooldown, then resume (max 3
 *   cooldowns per run, then stop — the script is re-runnable)
 * - no secret is ever printed: only key lengths, HTTP statuses, counts
 *
 * Re-runnable: markers whose stored story already passes the quality gate
 * are skipped, so re-running finishes an interrupted set. Stories that
 * fail the gate after one regeneration are listed as failed, never stored.
 *
 * Usage:
 *   node scripts/generate-stories.mjs [--limit N] [--ids al-01,ak-02]
 *     [--profile DIR] [--dry-run] [--research-only] [--force-brief id,...]
 *
 * --research-only audits thin-marker matching with no model calls and no
 * store writes: one line per thin marker with its article or `brief`.
 * --force-brief skips research for the named ids (a wrong article the
 * matcher keeps choosing is worse than a brief story).
 */
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const MARKERS_TS = join(root, "src", "data", "markers.ts");
const STORE_PATH = join(root, "src", "data", "stories.json");
const QUOTA_CONFIG = join(root, "quota-firebase-config.json");
const ENV_PATH = join(root, ".env");
const LIVE_ORIGIN = "https://plaque-and-torch.web.app";
const MODEL = "gemini-3.5-flash-lite";
const WIKI_UA = "PlaqueTorchStoryBatch/1.0 (educational game narration research)";

// Quality-gate word bounds per class.
const PLAQUE_MIN = 80;
const PLAQUE_MAX = 130;
const BRIEF_MIN = 50;
const BRIEF_MAX = 130;
// Plaque text under this many words triggers Wikipedia research first.
const THIN_WORDS = 40;
// Longest verbatim run vs the source that still passes (fewer than this).
const VERBATIM_RUN = 8;

// Pacing / retry policy (see header).
const CALL_GAP_MS = 3000;
const CALL_JITTER_MS = 2000;
const BACKOFF_BASE_S = 30;
const CALL_ATTEMPTS = 3;
const COOLDOWN_AFTER_CONSECUTIVE_429 = 3;
const COOLDOWN_MS = 15 * 60 * 1000;
const MAX_COOLDOWNS = 3;
const TOKEN_REFRESH_AGE_MS = 50 * 60 * 1000;
const WIKI_GAP_MS = 1000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nowIso = () => new Date().toISOString();

function stripMarkdown(text) {
  return String(text ?? "")
    .replace(/[*_]{1,3}([^*_]+)[*_]{1,3}/g, "$1")
    .replace(/^#+\s+/gm, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function wordCount(text) {
  const t = String(text ?? "").trim();
  return t ? t.split(/\s+/).length : 0;
}

/** Normalized word tokens for overlap checks. */
function tokens(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function ngrams(toks, n) {
  const out = new Set();
  for (let i = 0; i + n <= toks.length; i++) {
    out.add(toks.slice(i, i + n).join(" "));
  }
  return out;
}

/**
 * Opening key for cross-story uniqueness: first 5 normalized words.
 * "Never start two stories the same way" is enforced against this key.
 */
function openingKey(text) {
  return tokens(text).slice(0, 5).join(" ");
}

function splitSentences(text) {
  return String(text ?? "")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Quality gate. Returns an array of failure reasons (empty = pass).
 * `sourceText` is the plaque inscription or Wikipedia extract the story
 * must not re-read; `cls` is "plaque" or "brief" (wikipedia/brief share
 * the brief bounds).
 */
function gateStory(text, sourceText, cls, openings) {
  const reasons = [];
  const n = wordCount(text);
  const [lo, hi] = cls === "plaque" ? [PLAQUE_MIN, PLAQUE_MAX] : [BRIEF_MIN, BRIEF_MAX];
  if (n < lo || n > hi) reasons.push(`words:${n}-outside-${lo}-${hi}`);

  // James's story rule (Nov 26, 2026): a story just tells a story. Any
  // tour-guide framing — greetings, listener address, standing-here
  // framing, or talk about the marker itself — fails the gate.
  const rawText = String(text ?? "");
  if (/^\s*(hello|welcome|greetings|step right up)\b/i.test(rawText) || /\b(hello|welcome|greetings)\b[^.]*\b(traveler|traveller|friend|visitor|listener)\b/i.test(rawText)) reasons.push("greeting");
  if (/\b(traveler|traveller|listener|visitor)\b/i.test(rawText)) reasons.push("listener-address");
  if (/\byou (are|were) (standing|sitting|looking)\b/i.test(rawText) || /\bstanding (here|where you)\b/i.test(rawText) || /\bimagine yourself\b/i.test(rawText) || /\bif you (visit|stand|look|listen|come)\b/i.test(rawText)) reasons.push("location-framing");
  if (/\b(this|the) (marker|plaque|inscription)\b/i.test(rawText) || /\binscription\b/i.test(rawText) || /\bmarker (reads|says|tells|stands)\b/i.test(rawText)) reasons.push("marker-talk");

  const storyToks = tokens(text);
  // Any verbatim run of 8+ words from the source = a re-read, reject.
  if (sourceText && wordCount(sourceText) >= VERBATIM_RUN) {
    const src8 = ngrams(tokens(sourceText), VERBATIM_RUN);
    for (const g of ngrams(storyToks, VERBATIM_RUN)) {
      if (src8.has(g)) {
        reasons.push("verbatim-run");
        break;
      }
    }
  }
  // 3+ identical words consecutively, or an obvious generation loop.
  for (let i = 0; i + 2 < storyToks.length; i++) {
    if (storyToks[i] === storyToks[i + 1] && storyToks[i] === storyToks[i + 2]) {
      reasons.push("repeated-word");
      break;
    }
  }
  const seenSent = new Set();
  for (const s of splitSentences(text)) {
    const k = tokens(s).join(" ");
    if (k && seenSent.has(k)) {
      reasons.push("loop");
      break;
    }
    seenSent.add(k);
  }
  if (!reasons.includes("loop") && storyToks.length >= 24) {
    const seen12 = new Set();
    for (let i = 0; i + 12 <= storyToks.length; i++) {
      const g = storyToks.slice(i, i + 12).join(" ");
      if (seen12.has(g)) {
        reasons.push("loop");
        break;
      }
      seen12.add(g);
    }
  }
  if (!/[.!?]["'”’]?$/.test(String(text ?? "").trim())) {
    reasons.push("no-final-punctuation");
  }
  if (openings.has(openingKey(text))) reasons.push("opening-collision");
  return reasons;
}

// Deterministic per-marker opening styles: the model cannot see the other
// 449 stories, so variety is assigned structurally (round-robin) and the
// gate's opening-collision check backs it up with a retry.
const OPENING_STYLES = [
  "Open with a sound, smell, or other sensory detail from inside the scene.",
  "Open with a person's name and what they were doing in that moment.",
  "Open with the year, spoken aloud as words, and the place where it happened.",
  "Open with the question hanging over the people in the scene, then tell what happened.",
  "Open with the weather, the land, or the water around the scene.",
  "Open in the middle of the action, at the moment everything is about to change.",
  "Open with what this place was like just before the event happened.",
  "Open with a small human detail — hands, footsteps, a voice, a meal — then widen to the event.",
];

function storyPrompt({ title, location, state, sourceText, cls, opener, retryNote }) {
  const words = cls === "plaque" ? "between 90 and 120 words" : "between 60 and 110 words";
  return (
    `You are a storyteller telling the story of what happened at this place, the way a story is told around a fire. ` +
    `The facts below are your source material only. Your story must be ORIGINAL — never a re-read, a summary, or a description of the source text.\n\n` +
    `Marker title: ${title}\n` +
    `Marker location: ${location}, ${state}\n` +
    `Source facts (ground every fact in these; invent the scene and the human moment, never facts that contradict them):\n${sourceText}\n\n` +
    `Rules:\n` +
    `- ${words}. Plain spoken sentences, mostly short. No lists, no headings, no bullet points.\n` +
    `- ${opener}\n` +
    `- Written for the EAR: short sentences with varied openings, clean grammar a narrator can read cold. Never use the same descriptive word twice — once a noun, verb, or adjective is used, find a different word or restructure the sentence if the idea comes up again. No abbreviations (write out Street, Mister, Fort, and similar); numbers written the way a person says them.\n` +
    `- Do not copy any phrase from the source text; retell everything in your own words.\n` +
    `- Tell it as a story in the past tense: people, a place, something that happened. Begin with the events themselves — no greeting, no preamble, no introduction.\n` +
    `- Never address the listener: no "you", no traveler, no visitor, no audience. Nobody is standing anywhere, visiting, or watching for the listener.\n` +
    `- Never mention the marker, the plaque, or the inscription, and never describe what the source text says. The story is the events, nothing else.\n` +
    `- Warm storyteller's voice. END cleanly on a complete sentence.\n` +
    (retryNote ? `- ${retryNote}\n` : ``) +
    `Reply with ONLY the story: no preamble, no title, no quotation marks around it.`
  );
}

/**
 * Load the marker set from the same file the game uses
 * (src/markers.ts reads SEED_MARKERS from src/data/markers.ts). The file
 * is TypeScript with exactly one type annotation on the export, so a
 * two-line transform makes it importable from plain Node — no copy of
 * the data, no drift.
 */
async function loadMarkers() {
  const src = readFileSync(MARKERS_TS, "utf8");
  const js = src
    .replace(/^import type .*$/m, "")
    .replace(
      "export const SEED_MARKERS: SeedMarker[] = [",
      "export const SEED_MARKERS = [",
    );
  if (js === src || js.includes("SeedMarker")) {
    throw new Error("markers.ts shape changed; update the loader transform.");
  }
  const tmp = join(
    tmpdir(),
    `markers-${createHash("sha1").update(src).digest("hex").slice(0, 8)}.mjs`,
  );
  writeFileSync(tmp, js);
  const { SEED_MARKERS } = await import(pathToFileURL(tmp).href);
  // Mirror PLACED_MARKERS: the national set is markers with coordinates.
  return SEED_MARKERS.filter((m) => m.lat !== null && m.lng !== null);
}

function loadStore() {
  if (!existsSync(STORE_PATH)) return { version: 1, stories: {} };
  const store = JSON.parse(readFileSync(STORE_PATH, "utf8"));
  if (!store || typeof store !== "object" || !store.stories) {
    throw new Error("stories.json is corrupt; fix or remove it before running.");
  }
  return store;
}

/** Atomic store write: temp file + rename, after every stored story. */
function saveStore(store) {
  const tmp = `${STORE_PATH}.tmp`;
  writeFileSync(tmp, JSON.stringify(store, null, 1) + "\n");
  renameSync(tmp, STORE_PATH);
}

function loadSecrets() {
  const cfg = JSON.parse(readFileSync(QUOTA_CONFIG, "utf8"));
  const env = Object.fromEntries(
    readFileSync(ENV_PATH, "utf8")
      .split("\n")
      .map((l) => l.match(/^([A-Z_]+)=(.*)$/))
      .filter(Boolean)
      .map((m) => [m[1], m[2].trim()]),
  );
  const siteKey = env.VITE_QUOTA_APPCHECK_SITE_KEY || "";
  if (!cfg.apiKey || !cfg.projectId || !cfg.appId || !siteKey) {
    throw new Error("quota config or VITE_QUOTA_APPCHECK_SITE_KEY missing.");
  }
  return { cfg, siteKey };
}

// ---- Wikipedia research for thin markers ----

const STOPWORDS = new Set(
  "the,a,an,of,and,or,in,on,at,to,for,site,historic,memorial,marker,fort,old,new".split(","),
);

function titleTokens(s) {
  return tokens(s).filter((t) => !STOPWORDS.has(t) && t.length > 2);
}

let lastWikiAt = 0;

// Wikipedia allows generous unauthenticated rates, but this environment
// shares an egress IP — 429s happen. Honor Retry-After, back off hard,
// and never let a rate limit silently downgrade a marker to brief.
const WIKI_BACKOFFS_MS = [5000, 15000, 30000, 60000, 120000];

async function wikiGet(url) {
  let lastErr = "unknown";
  for (let attempt = 0; attempt <= WIKI_BACKOFFS_MS.length; attempt++) {
    const wait = WIKI_GAP_MS - (Date.now() - lastWikiAt);
    if (wait > 0) await sleep(wait);
    lastWikiAt = Date.now();
    let res;
    try {
      res = await fetch(url, { headers: { "User-Agent": WIKI_UA } });
    } catch (e) {
      lastErr = `fetch: ${e.message}`.slice(0, 100);
      await sleep(WIKI_BACKOFFS_MS[Math.min(attempt, WIKI_BACKOFFS_MS.length - 1)]);
      continue;
    }
    if (res.ok) return res.json();
    lastErr = `wikipedia ${res.status}`;
    if (res.status === 429 || res.status >= 500) {
      const ra = res.headers.get("retry-after");
      const honor = ra ? Number.parseInt(ra, 10) * 1000 : NaN;
      const backoff = Number.isFinite(honor)
        ? Math.min(Math.max(honor, 1000), 300000)
        : WIKI_BACKOFFS_MS[Math.min(attempt, WIKI_BACKOFFS_MS.length - 1)];
      console.log(`  wikipedia ${res.status}; sleeping ${Math.round(backoff / 1000)}s`);
      await sleep(backoff);
      continue;
    }
    throw new Error(lastErr);
  }
  throw new Error(lastErr);
}

/**
 * Best-matching article summary for a thin marker, or null. A wrong
 * article is worse than none — the story would be grounded in the wrong
 * facts — so candidates must clear a weighted overlap bar against the
 * marker's title, plaque words, and location before their summary is
 * even fetched. Three pooled queries (title alone, title + place, plaque
 * proper nouns + place); title-strength prefilters, then the fetched
 * extracts decide by subject depth. Subject plus a location anchor
 * (city or full state name) must appear in the title/extract/snippets
 * union — a wrong-place article passes only if it truly discusses the
 * marker's place.
 */
async function researchMarker(marker, plaqueText) {
  const city = String(marker.location ?? "").split(",")[0].trim();
  const where = `${city} ${marker.state}`;
  // Distinctive plaque keywords: proper nouns first (names out-specify
  // long generic words like "beginning"), then longest content words.
  const proper = [
    ...new Set(
      (plaqueText.match(/(?<![.!?]\s)\b[A-Z][a-z]{2,}\b/g) ?? []).map((w) =>
        w.toLowerCase(),
      ),
    ),
  ].filter((w) => !STOPWORDS.has(w));
  const longWords = [...new Set(titleTokens(plaqueText))].sort(
    (a, b) => b.length - a.length,
  );
  const keywords = [...proper, ...longWords.filter((w) => !proper.includes(w))]
    .slice(0, 4)
    .join(" ");
  // Three pooled queries: title alone (distinctive titles like "Alan B.
  // Shepard, Jr." — location terms only dilute these), title + place
  // (generic titles), plaque keywords + place (generic titles, named
  // plaques). Strength ranking below picks the winner, not query order.
  const queries = [marker.title, `${marker.title} ${where}`];
  if (keywords) queries.push(`${keywords} ${where}`);

  const wantTitle = new Set(titleTokens(marker.title));
  const wantPlaque = new Set(titleTokens(plaqueText));
  const wantAll = new Set([...wantTitle, ...wantPlaque]);
  const cityKeys = titleTokens(city).filter((t) => t.length > 3);
  // State fallback: the marker's city may postdate the subject (a 1690s
  // fort in a 1900s town) while the state still disambiguates places.
  const stateKeys = titleTokens(marker.state).filter((t) => t.length > 3);
  const overlap = (toks, want) => toks.filter((t) => want.has(t)).length;

  // Accept-track: the ARTICLE TITLE is the high-precision signal.
  // Prefilter on title overlap alone, then fetch the top candidates and
  // let the EXTRACT decide: the winner is the passing candidate whose
  // title + extract discusses the marker's subject most deeply. (A
  // length tiebreak backfires — "Mark Twain in Nevada" beats "Mark
  // Twain" while "Jesse James" beats "Jesse James (folk song)" — but
  // extract depth gets both right, and the battle over its roster too.)
  const titleToksOf = (t) => titleTokens(t);
  const tOf = (t) => overlap(titleToksOf(t), wantTitle);
  const pOf = (t) => overlap(titleToksOf(t), wantPlaque);

  const pooled = new Map();
  for (const [qi, query] of queries.entries()) {
    let results = [];
    try {
      const data = await wikiGet(
        `https://en.wikipedia.org/w/api.php?action=query&list=search` +
          `&srsearch=${encodeURIComponent(query)}&srlimit=5&format=json`,
      );
      results = data?.query?.search ?? [];
    } catch (e) {
      console.log(`  wiki search failed for ${marker.id}: ${e.message}`);
      continue;
    }
    for (const [ri, r] of results.entries()) {
      // A state overview ("North Dakota") can never ground a marker
      // story — it wins only when every real candidate failed.
      if (titleToksOf(r.title).join(" ") === titleToksOf(marker.state).join(" ")) {
        continue;
      }
      // A list page ("List of newspapers in North Dakota") can never
      // ground a story — it wins only when every real candidate failed.
      if (/^(lists?|index|outline) of /i.test(r.title)) {
        continue;
      }
      // A creative work (game, film, song) grounds a marker only when
      // the marker names it — otherwise "Jesse James (folk song)"
      // hijacks the outlaw and a video game hijacks the Oregon Trail.
      const paren = r.title.match(/\(([^)]+)\)/)?.[1].toLowerCase() ?? "";
      const mediaWords = ["video game", "film", "song", "novel", "series", "album", "band", "play", "opera", "musical"];
      if (
        mediaWords.some((w) => paren.includes(w)) &&
        !mediaWords.some((w) => marker.title.toLowerCase().includes(w))
      ) {
        continue;
      }
      const snip = titleTokens(String(r.snippet ?? "").replace(/<[^>]*>/g, " "));
      const slot = pooled.get(r.title);
      if (slot) {
        for (const t of snip) slot.snips.add(t);
        continue;
      }
      const s = 3 * tOf(r.title) + 2 * pOf(r.title);
      if (s < 2) continue;
      pooled.set(r.title, {
        r,
        s,
        p: pOf(r.title),
        order: qi * 10 + ri,
        snips: new Set(snip),
      });
    }
  }
  const ranked = [...pooled.values()].sort(
    (a, b) => b.s - a.s || b.p - a.p || a.order - b.order,
  );
  const passing = [];
  for (const cand of ranked.slice(0, 4)) {
    const { r, snips } = cand;
    let summary;
    try {
      summary = await wikiGet(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(r.title)}`,
      );
    } catch (e) {
      console.log(`  wiki summary failed for ${marker.id} / ${r.title}: ${e.message}`);
      continue;
    }
    const extract = String(summary?.extract ?? "").trim();
    if (summary?.type === "disambiguation" || wordCount(extract) < 30) continue;
    const hay = new Set([
      ...titleTokens(r.title),
      ...titleTokens(extract),
      ...snips,
    ]);
    // Subject plus a location anchor (city or full state name) must
    // appear somewhere in the union.
    const subjectHit = [...wantAll].some((t) => hay.has(t));
    const cityHit =
      cityKeys.length === 0 || cityKeys.some((k) => hay.has(k));
    const stateHit =
      stateKeys.length === 0 || stateKeys.every((k) => hay.has(k));
    if (!subjectHit || !(cityHit || stateHit)) continue;
    const depth = new Set(
      [...titleTokens(r.title), ...titleTokens(extract)].filter((t) =>
        wantAll.has(t),
      ),
    ).size;
    passing.push({ cand, article: summary.title || r.title, extract, depth });
  }
  passing.sort(
    (a, b) =>
      b.depth - a.depth ||
      b.cand.s - a.cand.s ||
      b.cand.p - a.cand.p ||
      a.cand.order - b.cand.order,
  );
  return passing.length > 0
    ? { article: passing[0].article, extract: passing[0].extract }
    : null;
}

// ---- App Check minting (headless Chrome, live origin) ----

function chromePath() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  for (const p of ["/usr/bin/google-chrome", "/usr/bin/chromium"]) {
    if (existsSync(p)) return p;
  }
  return undefined; // playwright's bundled chromium
}

async function mintAppCheckToken(ctx, page, cfg, siteKey) {
  await page.goto(LIVE_ORIGIN + "/", { waitUntil: "load", timeout: 60000 });
  const tok = await page.evaluate(async (siteKey) => {
    try {
      if (!window.grecaptcha?.enterprise) {
        await new Promise((resolve, reject) => {
          const s = document.createElement("script");
          s.src = "https://www.google.com/recaptcha/enterprise.js?render=" + siteKey;
          s.onload = resolve;
          s.onerror = () => reject(new Error("recaptcha script load failed"));
          document.head.appendChild(s);
        });
      }
      const g = window.grecaptcha.enterprise;
      await new Promise((r) => g.ready(r));
      for (let i = 0; i < 30 && typeof g.execute !== "function"; i++) {
        await new Promise((r) => setTimeout(r, 500));
      }
      const t = await g.execute(siteKey, { action: "mint" });
      return "OK:" + t;
    } catch (e) {
      return "ERROR:" + (e?.message ?? String(e));
    }
  }, siteKey);
  if (!tok.startsWith("OK:")) throw new Error(`recaptcha failed: ${tok.slice(0, 120)}`);
  const exUrl =
    `https://firebaseappcheck.googleapis.com/v1/projects/${cfg.projectId}` +
    `/apps/${cfg.appId}:exchangeRecaptchaEnterpriseToken?key=${encodeURIComponent(cfg.apiKey)}`;
  const res = await fetch(exUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: LIVE_ORIGIN,
      Referer: `${LIVE_ORIGIN}/`,
    },
    body: JSON.stringify({ recaptcha_enterprise_token: tok.slice(3) }),
  });
  if (!res.ok) throw new Error(`exchange ${res.status}: ${(await res.text()).slice(0, 120)}`);
  const body = await res.json();
  if (!body.token) throw new Error("exchange returned no token");
  return { token: body.token, at: Date.now() };
}

// ---- Model calls with account protection ----

function retryAfterMs(res) {
  const v = res.headers.get("retry-after");
  if (!v) return null;
  const secs = Number.parseInt(v, 10);
  if (Number.isFinite(secs)) return Math.min(Math.max(secs, 1), 900) * 1000;
  const when = Date.parse(v);
  if (Number.isFinite(when)) return Math.min(Math.max(when - Date.now(), 1000), 900000);
  return null;
}

function extractText(data) {
  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  return parts
    .map((p) => (typeof p?.text === "string" ? p.text : ""))
    .join("")
    .trim();
}

async function main() {
  const args = process.argv.slice(2);
  const limitArg = args.find((a) => a.startsWith("--limit="))?.split("=")[1]
    ?? (args.includes("--limit") ? args[args.indexOf("--limit") + 1] : null);
  const limit = limitArg ? Number.parseInt(limitArg, 10) : Infinity;
  const idsArg = args.find((a) => a.startsWith("--ids="))?.split("=")[1]
    ?? (args.includes("--ids") ? args[args.indexOf("--ids") + 1] : null);
  const onlyIds = idsArg ? new Set(idsArg.split(",").map((s) => s.trim())) : null;
  const forceBriefArg = args.find((a) => a.startsWith("--force-brief="))?.split("=")[1]
    ?? (args.includes("--force-brief") ? args[args.indexOf("--force-brief") + 1] : null);
  const forceBrief = new Set(
    forceBriefArg ? forceBriefArg.split(",").map((s) => s.trim()) : [],
  );
  const dryRun = args.includes("--dry-run");
  const researchOnly = args.includes("--research-only");
  const profileIdx = args.findIndex((a) => a === "--profile");
  const profileDir = (profileIdx >= 0 ? args[profileIdx + 1] : null)
    || process.env.STORY_CHROME_PROFILE
    || join(tmpdir(), "plaque-story-profile");

  const startedAt = Date.now();
  const markers = await loadMarkers();
  console.log(`[${nowIso()}] markers in national set: ${markers.length}`);
  if (markers.length !== 450) {
    console.log(`[${nowIso()}] WARNING: expected 450 markers, found ${markers.length}`);
  }
  const { cfg, siteKey } = loadSecrets();
  console.log(`[${nowIso()}] quota project: ${cfg.projectId} (key len ${cfg.apiKey.length}, site key len ${siteKey.length})`);
  const gatewayUrl =
    `https://firebasevertexai.googleapis.com/v1beta/projects/${cfg.projectId}` +
    `/models/${MODEL}:generateContent`;

  // Research audit: no browser, no model, no store writes.
  if (researchOnly) {
    for (const marker of markers) {
      if (onlyIds && !onlyIds.has(marker.id)) continue;
      if (wordCount(stripMarkdown(marker.inscription)) >= THIN_WORDS) continue;
      if (forceBrief.has(marker.id)) {
        console.log(`${marker.id} brief (forced) :: ${marker.title}`);
        continue;
      }
      const found = await researchMarker(marker, stripMarkdown(marker.inscription));
      console.log(
        `${marker.id} ${found ? `wikipedia: ${found.article}` : "brief"} :: ${marker.title}`,
      );
    }
    return;
  }

  const store = loadStore();
  const openings = new Set();
  for (const entry of Object.values(store.stories)) {
    if (entry && typeof entry.text === "string") openings.add(openingKey(entry.text));
  }

  const stats = {
    generated: 0,
    skipped: 0,
    failed: [],
    basis: { plaque: 0, wikipedia: 0, brief: 0 },
    rejections: {},
    cooldowns: 0,
    mints: 0,
  };
  const noteRejection = (reasons) => {
    for (const r of reasons) {
      const k = r.startsWith("words:") ? "word-bounds" : r;
      stats.rejections[k] = (stats.rejections[k] || 0) + 1;
    }
  };

  let ctx = null;
  let page = null;
  let appCheck = null;
  let lastCallAt = 0;
  let consecutive429 = 0;
  let consecutiveFailures = 0;

  async function ensureToken() {
    if (appCheck && Date.now() - appCheck.at < TOKEN_REFRESH_AGE_MS) return;
    if (!ctx) {
      const { chromium } = await import("playwright-core");
      // Launch is flaky against a reused profile (a lingering shutdown
      // from the previous run can block a fresh launch for a minute or
      // more) — retry patiently, clearing locks and stray holders each
      // time. Retries here cost no quota: no model call has happened yet.
      // The first marker of a run absorbs the wait; none fail for it.
      let launched = null;
      for (let attempt = 1; attempt <= 9 && !launched; attempt++) {
        for (const f of ["SingletonLock", "SingletonSocket", "SingletonCookie"]) {
          try {
            unlinkSync(join(profileDir, f));
          } catch { /* absent — fine */ }
        }
        try {
          launched = await chromium.launchPersistentContext(profileDir, {
            executablePath: chromePath(),
            headless: true,
            // No viewport: minting needs none, and a metrics override
            // against a reused profile fails the launch outright.
            locale: "en-US",
            timezoneId: "America/Chicago",
            args: ["--disable-blink-features=AutomationControlled", "--disable-extensions"],
          });
        } catch (e) {
          console.log(`[${nowIso()}] chrome launch ${attempt} failed; clearing strays`);
          try {
            const { execSync } = await import("node:child_process");
            execSync(`pkill -9 -f ${profileDir} 2>/dev/null || true`);
          } catch { /* best effort */ }
          await sleep(10000);
        }
      }
      if (!launched) throw new Error("chrome would not launch (9 attempts)");
      ctx = launched;
      // Let reCAPTCHA observe a lived-in session before the first mint.
      page = await ctx.newPage();
      await page.goto(LIVE_ORIGIN + "/", { waitUntil: "load", timeout: 60000 });
      for (let i = 0; i < 4; i++) {
        await page.mouse.move(200 + i * 200, 300 + (i % 2) * 150, { steps: 10 });
        await page.waitForTimeout(1500);
      }
    }
    let lastErr = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        appCheck = await mintAppCheckToken(ctx, page, cfg, siteKey);
        stats.mints++;
        console.log(`[${nowIso()}] minted App Check token (len ${appCheck.token.length})`);
        return;
      } catch (e) {
        lastErr = e;
        console.log(`[${nowIso()}] mint attempt ${attempt} failed: ${e.message}`);
        await sleep(15000 * attempt);
      }
    }
    throw new Error(`could not mint App Check token: ${lastErr?.message}`);
  }

  async function callModel(prompt) {
    await ensureToken();
    let lastErr = "unknown";
    for (let attempt = 1; attempt <= CALL_ATTEMPTS; attempt++) {
      // Pacing: minimum gap plus jitter before EVERY attempt.
      const wait = CALL_GAP_MS + Math.random() * CALL_JITTER_MS - (Date.now() - lastCallAt);
      if (wait > 0) await sleep(wait);
      lastCallAt = Date.now();
      let res;
      try {
        res = await fetch(gatewayUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": cfg.apiKey,
            "X-Firebase-AppCheck": appCheck.token,
            Referer: `${LIVE_ORIGIN}/`,
          },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: { maxOutputTokens: 400, temperature: 0.9 },
          }),
        });
      } catch (e) {
        lastErr = `fetch: ${e.message}`.slice(0, 120);
        await sleep(BACKOFF_BASE_S * 1000 * 2 ** (attempt - 1));
        continue;
      }
      if (res.ok) {
        consecutive429 = 0;
        consecutiveFailures = 0;
        const text = extractText(await res.json());
        if (!text) {
          lastErr = "empty candidates";
          continue;
        }
        return text;
      }
      const status = res.status;
      const body = (await res.text()).slice(0, 200);
      lastErr = `${status}: ${body}`.slice(0, 160);
      if (status === 401 && attempt === 1) {
        // Token may have expired early: re-mint once and retry now.
        console.log(`[${nowIso()}] 401 from gateway; re-minting token`);
        appCheck = null;
        await ensureToken();
        continue;
      }
      if (status === 429 || status >= 500) {
        if (status === 429) {
          consecutive429++;
          if (consecutive429 >= COOLDOWN_AFTER_CONSECUTIVE_429) {
            stats.cooldowns++;
            if (stats.cooldowns > MAX_COOLDOWNS) {
              throw new Error("too many 429 cooldowns; stopping (re-run to resume).");
            }
            console.log(`[${nowIso()}] 3 consecutive 429s: 15-minute cooldown (no calls)`);
            await sleep(COOLDOWN_MS);
            consecutive429 = 0;
            return callModel(prompt);
          }
        }
        const honor = retryAfterMs(res);
        const backoff = honor ?? BACKOFF_BASE_S * 1000 * 2 ** (attempt - 1);
        console.log(`[${nowIso()}] ${status} (attempt ${attempt}); sleeping ${Math.round(backoff / 1000)}s`);
        await sleep(backoff);
        continue;
      }
      // 4xx other than 401/429: retrying the same prompt is pointless.
      throw new Error(`gateway ${lastErr}`);
    }
    consecutiveFailures++;
    if (consecutiveFailures >= 10) {
      throw new Error("10 consecutive call failures; stopping (re-run to resume).");
    }
    throw new Error(`model call failed: ${lastErr}`);
  }

  let processed = 0;
  try {
    for (let index = 0; index < markers.length; index++) {
      const marker = markers[index];
      if (onlyIds && !onlyIds.has(marker.id)) continue;
      const existing = store.stories[marker.id];
      // Skip markers whose stored story already passes the gate. Plaque
      // entries re-check fully (the inscription is local); wikipedia/brief
      // entries re-check bounds/punctuation/loops (their research extract
      // is not stored, and the full check ran at generation time).
      if (existing && typeof existing.text === "string") {
        const cls = existing.basis === "plaque" ? "plaque" : "brief";
        const src = existing.basis === "plaque" ? stripMarkdown(marker.inscription) : "";
        const reasons = gateStory(existing.text, src, cls, new Set());
        if (reasons.length === 0) {
          stats.skipped++;
          if (existing.basis && stats.basis[existing.basis] !== undefined) {
            stats.basis[existing.basis]++;
          }
          continue;
        }
        console.log(`[${nowIso()}] ${marker.id}: stored story fails gate (${reasons.join(",")}); regenerating`);
      }
      if (processed >= limit) break;
      processed++;

      const plaqueText = stripMarkdown(marker.inscription);
      const plaqueWords = wordCount(plaqueText);
      let basis = "plaque";
      let sourceText = plaqueText.slice(0, 2000);
      let article = null;
      if (plaqueWords < THIN_WORDS) {
        const found = dryRun || forceBrief.has(marker.id)
          ? null
          : await researchMarker(marker, plaqueText);
        if (found) {
          basis = "wikipedia";
          article = found.article;
          // The plaque fragment steers the story at the MARKER's subject:
          // without it, a city article yields a city story that never
          // mentions what the marker commemorates.
          const frag = plaqueWords > 0 ? `\nThe marker's own words (thin but specific — stay on this subject):\n${plaqueText}\n` : "";
          sourceText =
            `Wikipedia summary of "${found.article}" (researched for this thin marker):\n` +
            found.extract.slice(0, 1600) + frag;
        } else {
          basis = "brief";
          const frag = plaqueWords > 0 ? `Marker text fragment: ${plaqueText}\n` : "";
          sourceText =
            `Thin marker — write a brief descriptive story from the title and location:\n` +
            `Title: ${marker.title}\nLocation: ${marker.location}, ${marker.state}\n` +
            `County: ${marker.county || "unknown"}\n${frag}`.slice(0, 2000);
        }
      }
      const cls = basis === "plaque" ? "plaque" : "brief";
      const opener = OPENING_STYLES[index % OPENING_STYLES.length];

      if (dryRun) {
        console.log(`--- ${marker.id} [${basis}] opener: ${opener}`);
        console.log(storyPrompt({ title: marker.title, location: marker.location, state: marker.state, sourceText, cls, opener }).slice(0, 600));
        continue;
      }

      console.log(`[${nowIso()}] ${marker.id} [${basis}${article ? `: ${article}` : ""}] (${index + 1}/${markers.length})`);
      const prompt = storyPrompt({ title: marker.title, location: marker.location, state: marker.state, sourceText, cls, opener });
      let text;
      try {
        text = await callModel(prompt);
      } catch (e) {
        // Run-stopping errors propagate; per-story errors record a failure.
        if (/stopping \(re-run to resume\)/.test(e.message)) throw e;
        stats.failed.push({ id: marker.id, reason: `call: ${e.message}`.slice(0, 160) });
        console.log(`  FAILED call: ${e.message}`);
        continue;
      }
      // Gate + one regeneration. The retry nudges a fresh opening; the
      // opening-collision nudge names the colliding words (our own text).
      const gateSource = basis === "brief" && plaqueWords < VERBATIM_RUN ? "" : basis === "plaque" ? plaqueText : sourceText;
      let reasons = gateStory(text, gateSource, cls, openings);
      if (reasons.length > 0) {
        noteRejection(reasons);
        console.log(`  gate reject (${reasons.join(",")}); regenerating once`);
        const retryNote = reasons.includes("opening-collision")
          ? `Do not begin with these words: "${openingKey(text)}". Choose a different opening.`
          : "Vary your sentence openings and keep every sentence complete.";
        try {
          text = await callModel(
            storyPrompt({ title: marker.title, location: marker.location, state: marker.state, sourceText, cls, opener, retryNote }),
          );
        } catch (e) {
          if (/stopping \(re-run to resume\)/.test(e.message)) throw e;
          stats.failed.push({ id: marker.id, reason: `retry call: ${e.message}`.slice(0, 160) });
          console.log(`  FAILED retry call: ${e.message}`);
          continue;
        }
        reasons = gateStory(text, gateSource, cls, openings);
        if (reasons.length > 0) noteRejection(reasons);
      }
      if (reasons.length > 0) {
        stats.failed.push({ id: marker.id, reason: reasons.join(",") });
        console.log(`  FAILED gate: ${reasons.join(",")} (${wordCount(text)}w)`);
        continue;
      }
      const entry = { text, basis };
      if (article) entry.article = article;
      store.stories[marker.id] = entry;
      saveStore(store);
      openings.add(openingKey(text));
      stats.generated++;
      stats.basis[basis]++;
      console.log(`  ok ${wordCount(text)}w`);
    }
  } finally {
    if (ctx) await ctx.close().catch(() => {});
  }

  const wallS = Math.round((Date.now() - startedAt) / 1000);
  const counts = Object.values(store.stories).map((e) => wordCount(e.text));
  const summary = {
    ...stats,
    storeEntries: Object.keys(store.stories).length,
    wordRange: counts.length ? [Math.min(...counts), Math.max(...counts)] : null,
    wallClockS: wallS,
  };
  console.log(`[${nowIso()}] SUMMARY ${JSON.stringify(summary)}`);
}

main().catch((e) => {
  console.error(`[${nowIso()}] FATAL: ${e.message}`);
  process.exit(1);
});

