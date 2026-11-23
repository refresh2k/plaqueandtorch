#!/usr/bin/env node
/**
 * Pre-generate Gemini TTS narration audio for every marker in the national
 * set, ONCE, as files the game ships and plays directly.
 *
 * For each marker the narration script resolves the way the game does: the
 * stored story from src/data/stories.json first, `condenseLocally` (the REAL
 * function, compiled from src/story.ts with the repo's own tsc — never a
 * reimplementation) only for markers with no stored story.
 *
 * Voice: the storyteller voice proven on the la-05 sample — same model +
 * voice as the game path in src/storyteller.ts. The script asserts at
 * startup that the pinned values still match that file's source.
 *
 * Synthesis runs through the Firebase AI Logic gateway on the Sprint 2
 * quota project, exactly like the game SDK call (GoogleAIBackend model
 * path, verbatim generationConfig) and the story batch's proven App Check
 * minting (headless Chrome + reCAPTCHA Enterprise on the live origin).
 *
 * Account protection (James: never 450 at once):
 * - minimum 4 s between call STARTS plus 0-2 s random jitter, no bursts
 * - Retry-After honored on 429/5xx; exponential backoff from 30 s
 * - after 3 CONSECUTIVE 429s: 15-minute cooldown with zero calls, then
 *   resume (max 3 cooldowns per run, then stop — re-runnable, costs nil)
 * - no secret is ever printed: only key lengths, HTTP statuses, counts
 *
 * Encoding (Run U): 24 kHz mono PCM from TTS -> MP3 (mono, 32 kbps) via
 * `scripts/encode-narration.py` (real libmp3lame through pip `lameenc`).
 * Run G's pure-JS `@breezystack/lamejs` encoder emits valid MP3 frames of
 * DIGITAL SILENCE at 24000 Hz input — that is what shipped 450 silent
 * files. It is no longer used. Sanity gate per file: nonzero, valid MP3
 * frame walk, duration 10-60 s, AND decode-back RMS above LOUD_MIN_RMS
 * (pip `miniaudio`). The startup encoder check encodes a LOUD probe and
 * requires a loud decode-back. Failures are deleted and retried once;
 * persistent failures are listed, never dropped.
 *
 * Re-runnable: markers whose output file already exists and passes the
 * sanity gate are skipped, so re-running finishes an interrupted set. Files
 * whose script hash no longer matches the current script are REPORTED as
 * stale (not silently kept, not auto-regenerated — use --force-ids).
 *
 * Mint-profile seeding (one-time, before the first run): reCAPTCHA scores
 * a fresh headless profile near zero and the exchange 403s. Seed first:
 *   rm -rf /tmp/plaque-narration-profile && mkdir -p /tmp/plaque-narration-profile/Default
 *   cp ~/.config/google-chrome/"Local State" /tmp/plaque-narration-profile/
 *   cp ~/.config/google-chrome/Default/{Cookies,Preferences,History} /tmp/plaque-narration-profile/Default/
 * Never commit a profile dir — it carries browsing cookies.
 *
 * Usage:
 *   node scripts/pregenerate-narration.mjs [--limit N] [--ids al-01,ak-02]
 *     [--force-ids xx-01] [--profile DIR] [--dry-run]
 */
import {
  createRequire,
} from "node:module";
import {
  execFileSync,
  execSync,
} from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const MARKERS_TS = join(root, "src", "data", "markers.ts");
const STORE_PATH = join(root, "src", "data", "stories.json");
const STORYTELLER_TS = join(root, "src", "storyteller.ts");
const STORY_TS = join(root, "src", "story.ts");
const QUOTA_CONFIG = join(root, "quota-firebase-config.json");
const ENV_PATH = join(root, ".env");
const OUT_DIR = join(root, "public", "narration");
const MANIFEST_PATH = join(OUT_DIR, "manifest.json");
const LIVE_ORIGIN = "https://plaque-and-torch.web.app";

// Pinned to src/storyteller.ts — asserted at startup, never drifted.
const TTS_MODEL = "gemini-3.8-flash-tts";
const TTS_VOICE = "Charon";
const TTS_LANGUAGE = "en-US";

// Pacing / retry policy (see header).
const CALL_GAP_MS = 4000;
const CALL_JITTER_MS = 2000;
const BACKOFF_BASE_S = 30;
const CALL_ATTEMPTS = 3;
const COOLDOWN_AFTER_CONSECUTIVE_429 = 3;
const COOLDOWN_MS = 15 * 60 * 1000;
const MAX_COOLDOWNS = 3;
const TOKEN_REFRESH_AGE_MS = 50 * 60 * 1000;

// Audio gates.
const MP3_BITRATE_KBPS = 32;
const DUR_MIN_S = 10;
const DUR_MAX_S = 60;
// Loudness gate (Run U): decoded-MP3 RMS as a fraction of full scale.
// Run G shipped valid-frame digital silence (~1e-6 RMS); real speech is
// ~0.05-0.2. 0.02 (-34 dB) is far below speech, far above silence.
const LOUD_MIN_RMS = 0.02;
const ENC_SIDECAR = join(root, "scripts", "encode-narration.py");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nowIso = () => new Date().toISOString();

/** Startup guard: the pinned model/voice must match the game path. */
function assertStorytellerPin() {
  const src = readFileSync(STORYTELLER_TS, "utf8");
  for (const [name, value] of [["model", TTS_MODEL], ["voice", TTS_VOICE], ["language", TTS_LANGUAGE]]) {
    if (!src.includes(value)) {
      throw new Error(
        `src/storyteller.ts no longer mentions ${name} "${value}"; ` +
        `confirm the storyteller voice before batching.`,
      );
    }
  }
}

/**
 * The REAL story functions, compiled from src/story.ts with the repo's own
 * TypeScript — the same getStoredStory/condenseLocally the game calls.
 * Compiled once per run into a temp dir (CommonJS, so the JSON store
 * import becomes a plain require).
 */
function loadStoryFns() {
  const outDir = join(
    tmpdir(),
    `narr-story-${createHash("sha1").update(String(Date.now())).digest("hex").slice(0, 8)}`,
  );
  execSync(
    `npx tsc "${STORY_TS}" --outDir "${outDir}" --rootDir "${join(root, "src")}" ` +
    `--module commonjs --target es2023 --moduleResolution node ` +
    `--resolveJsonModule --skipLibCheck --esModuleInterop`,
    { cwd: root, stdio: "pipe" },
  );
  const story = createRequire(import.meta.url)(join(outDir, "story.js"));
  if (typeof story.getStoredStory !== "function" || typeof story.condenseLocally !== "function") {
    throw new Error("compiled story.js lacks getStoredStory/condenseLocally.");
  }
  return story;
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

function loadManifest() {
  if (!existsSync(MANIFEST_PATH)) return null;
  try {
    const m = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
    if (m && typeof m === "object" && m.entries && typeof m.entries === "object") return m;
  } catch { /* corrupt — rebuilt below */ }
  return null;
}

/** Atomic manifest write: temp file + rename, after every stored file. */
function saveManifest(manifest) {
  const tmp = `${MANIFEST_PATH}.tmp`;
  writeFileSync(tmp, JSON.stringify(manifest, null, 1) + "\n");
  renameSync(tmp, MANIFEST_PATH);
}

function scriptHash(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

// ---- Audio: WAV parse, MP3 encode, MP3 frame-walk validation ----

/**
 * Parse a WAV buffer's chunks. Returns 16-bit mono PCM plus the sample
 * rate and duration. Throws on any non-PCM or malformed shape — a TTS
 * response that is not decodable audio must fail loudly, not ship.
 */
function parseWav(buf) {
  const b = Buffer.from(buf);
  if (b.length < 44 || b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 12) !== "WAVE") {
    throw new Error("not a RIFF/WAVE buffer");
  }
  let fmt = null;
  let dataOff = -1;
  let dataLen = 0;
  let off = 12;
  while (off + 8 <= b.length) {
    const id = b.toString("latin1", off, off + 4);
    const size = b.readUInt32LE(off + 4);
    if (id === "fmt ") {
      const audioFormat = b.readUInt16LE(off + 8);
      const channels = b.readUInt16LE(off + 10);
      const sampleRate = b.readUInt32LE(off + 12);
      const byteRate = b.readUInt32LE(off + 16);
      const bits = b.readUInt16LE(off + 22);
      fmt = { audioFormat, channels, sampleRate, byteRate, bits };
    } else if (id === "data") {
      dataOff = off + 8;
      dataLen = Math.min(size, b.length - dataOff);
    }
    off += 8 + size + (size % 2);
  }
  if (!fmt || dataOff < 0) throw new Error("WAV lacks fmt/data chunks");
  if (fmt.audioFormat !== 1 || fmt.bits !== 16 || fmt.channels !== 1) {
    throw new Error(`unexpected WAV shape pcm=${fmt.audioFormat} ch=${fmt.channels} bits=${fmt.bits}`);
  }
  const pcm = new Int16Array(b.buffer, b.byteOffset + dataOff, Math.floor(dataLen / 2));
  return {
    pcm: Int16Array.from(pcm),
    sampleRate: fmt.sampleRate,
    durationS: dataLen / fmt.byteRate,
  };
}

const MP3_BITRATES = {
  // version 3 = MPEG-1, 2/0 = MPEG-2/2.5 — Layer III columns.
  3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0],
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0],
  0: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0],
};
const MP3_RATES = {
  3: [44100, 48000, 32000, 0],
  2: [22050, 24000, 16000, 0],
  0: [11025, 12000, 8000, 0],
};

/**
 * Walk every MP3 frame: sync, valid MPEG version / Layer III / bitrate /
 * sample rate at each step. Returns frame count, sample rate, duration.
 * A file that is not decodable frame-by-frame audio fails — size alone
 * never passes.
 */
function inspectMp3(buf) {
  const b = Buffer.from(buf);
  let off = 0;
  if (b.length > 10 && b.toString("latin1", 0, 3) === "ID3") {
    off = 10 + ((b[6] & 0x7f) << 21) + ((b[7] & 0x7f) << 14) + ((b[8] & 0x7f) << 7) + (b[9] & 0x7f);
  }
  let frames = 0;
  let sampleRate = 0;
  let samplesPerFrame = 0;
  while (off + 4 <= b.length) {
    const h0 = b[off];
    const h1 = b[off + 1];
    const h2 = b[off + 2];
    if (h0 !== 0xff || (h1 & 0xe0) !== 0xe0) {
      throw new Error(`mp3 sync lost at byte ${off} (frame ${frames})`);
    }
    const version = (h1 >> 3) & 0x03;
    const layer = (h1 >> 1) & 0x03;
    const brIdx = (h2 >> 4) & 0x0f;
    const srIdx = (h2 >> 2) & 0x03;
    const padding = (h2 >> 1) & 0x01;
    if (version === 1 || layer !== 1) throw new Error(`mp3 bad version/layer at frame ${frames}`);
    const bitrate = (MP3_BITRATES[version] ?? [])[brIdx] ?? 0;
    const rate = (MP3_RATES[version] ?? [])[srIdx] ?? 0;
    if (!bitrate || !rate) throw new Error(`mp3 bad bitrate/rate at frame ${frames}`);
    if (frames === 0) {
      sampleRate = rate;
      samplesPerFrame = version === 3 ? 1152 : 576;
    }
    const frameLen = version === 3
      ? Math.floor((144 * bitrate * 1000) / rate) + padding
      : Math.floor((72 * bitrate * 1000) / rate) + padding;
    if (frameLen < 4) throw new Error(`mp3 degenerate frame ${frames}`);
    off += frameLen;
    frames++;
  }
  const trailing = b.length - off;
  if (trailing !== 0) throw new Error(`mp3 has ${trailing} trailing bytes after ${frames} frames`);
  if (frames === 0) throw new Error("mp3 holds no frames");
  return { frames, sampleRate, durationS: (frames * samplesPerFrame) / sampleRate };
}

/**
 * Encode 16-bit mono PCM to MP3 bytes at the batch bitrate, via the
 * lameenc sidecar (real libmp3lame). The sidecar decodes the MP3 back and
 * enforces the loudness gate itself: it exits nonzero on silence, so a
 * silent encode throws here instead of shipping. Returns { mp3, loud }
 * where loud is the decode-back report { rms, rms_db, ... }.
 */
async function encodeMp3(pcm, sampleRate) {
  const tag = `.enc-${process.pid}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const tmpPcm = join(OUT_DIR, `${tag}.pcm`);
  const tmpMp3 = join(OUT_DIR, `${tag}.mp3`);
  try {
    writeFileSync(tmpPcm, Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength));
    let out;
    try {
      out = execFileSync("python3", [
        ENC_SIDECAR, "encode",
        "--pcm", tmpPcm, "--rate", String(sampleRate),
        "--mp3", tmpMp3, "--bitrate", String(MP3_BITRATE_KBPS),
        "--min-rms", String(LOUD_MIN_RMS),
      ], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      throw new Error(`mp3 encode/gate failed: ${(e.stderr || e.message || "").toString().trim().slice(0, 200)}`);
    }
    return { mp3: readFileSync(tmpMp3), loud: JSON.parse(out) };
  } finally {
    for (const f of [tmpPcm, tmpMp3]) {
      try { unlinkSync(f); } catch { /* best effort */ }
    }
  }
}

/**
 * Sanity gate for a shipped file: nonzero, valid MP3 frames, duration in
 * bounds, AND audible (decode-back RMS above LOUD_MIN_RMS). Returns the
 * inspection on pass; throws with the reason on fail.
 */
function gateAudioFile(path) {
  const buf = readFileSync(path);
  if (buf.length === 0) throw new Error("zero-byte file");
  const info = inspectMp3(buf);
  if (info.durationS < DUR_MIN_S || info.durationS > DUR_MAX_S) {
    throw new Error(`duration ${info.durationS.toFixed(1)}s outside ${DUR_MIN_S}-${DUR_MAX_S}s`);
  }
  // Loudness: Run G's files pass every check above and are silent.
  // A kept file must prove it is audible.
  let rep;
  try {
    const out = execFileSync("python3", [
      ENC_SIDECAR, "verify", path, "--min-rms", String(LOUD_MIN_RMS),
    ], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    rep = JSON.parse(out);
  } catch (e) {
    let detail = (e.stderr || e.message || "").toString().trim().slice(0, 160);
    try {
      const r = JSON.parse((e.stdout || "").toString());
      detail = `rms ${r.rms} (${r.rms_db} dB) < ${LOUD_MIN_RMS}`;
    } catch { /* keep detail */ }
    throw new Error(`loudness gate failed: ${detail}`);
  }
  info.rms = rep.rms;
  info.rmsDb = rep.rms_db;
  return info;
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

// ---- TTS calls with account protection ----

function retryAfterMs(res) {
  const v = res.headers.get("retry-after");
  if (!v) return null;
  const secs = Number.parseInt(v, 10);
  if (Number.isFinite(secs)) return Math.min(Math.max(secs, 1), 900) * 1000;
  const when = Date.parse(v);
  if (Number.isFinite(when)) return Math.min(Math.max(when - Date.now(), 1000), 900000);
  return null;
}

function extractAudioPart(data) {
  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  return parts.find((p) => p.inlineData?.data)?.inlineData ?? null;
}

async function main() {
  const args = process.argv.slice(2);
  const valOf = (name) => {
    const eq = args.find((a) => a.startsWith(`${name}=`));
    if (eq) return eq.split("=").slice(1).join("=");
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : null;
  };
  const limitArg = valOf("--limit");
  const limit = limitArg ? Number.parseInt(limitArg, 10) : Infinity;
  const idsArg = valOf("--ids");
  const onlyIds = idsArg ? new Set(idsArg.split(",").map((s) => s.trim())) : null;
  const forceArg = valOf("--force-ids");
  const forceIds = new Set(forceArg ? forceArg.split(",").map((s) => s.trim()) : []);
  const dryRun = args.includes("--dry-run");
  const profileDir = valOf("--profile")
    || process.env.NARRATION_CHROME_PROFILE
    || join(tmpdir(), "plaque-narration-profile");

  assertStorytellerPin();
  console.log(`[${nowIso()}] storyteller pin ok: ${TTS_MODEL} / ${TTS_VOICE} / ${TTS_LANGUAGE}`);

  const startedAt = Date.now();
  const markers = await loadMarkers();
  console.log(`[${nowIso()}] markers in national set: ${markers.length}`);
  if (markers.length !== 450) {
    console.log(`[${nowIso()}] WARNING: expected 450 markers, found ${markers.length}`);
  }
  const story = loadStoryFns();
  console.log(`[${nowIso()}] story fns loaded from src/story.ts (real getStoredStory/condenseLocally)`);
  const { cfg, siteKey } = loadSecrets();
  console.log(`[${nowIso()}] quota project: ${cfg.projectId} (key len ${cfg.apiKey.length}, site key len ${siteKey.length})`);
  const gatewayUrl =
    `https://firebasevertexai.googleapis.com/v1beta/projects/${cfg.projectId}` +
    `/models/${TTS_MODEL}:generateContent`;

  // Encoder check BEFORE any model call: encode a LOUD probe and require
  // the decode-back to be loud. (Run G checked a silent probe for frame
  // validity only — the exact hole that shipped 450 silent files.)
  mkdirSync(OUT_DIR, { recursive: true });
  const probe = new Int16Array(48000);
  for (let i = 0; i < probe.length; i++) {
    probe[i] = Math.round(20000 * Math.sin((2 * Math.PI * 440 * i) / 24000));
  }
  const encCheck = await encodeMp3(probe, 24000);
  inspectMp3(encCheck.mp3);
  console.log(`[${nowIso()}] encoder ok: lameenc MP3 mono ${MP3_BITRATE_KBPS}kbps (probe rms ${encCheck.loud.rms}, ${encCheck.loud.rms_db} dB)`);

  const manifest = loadManifest() ?? {
    generatedAt: nowIso(),
    model: TTS_MODEL,
    voice: TTS_VOICE,
    language: TTS_LANGUAGE,
    encoder: `lameenc MP3 mono ${MP3_BITRATE_KBPS}kbps (scripts/encode-narration.py)`,
    format: "mp3",
    entries: {},
  };
  // Run U re-encodes every file: the manifest must name the real encoder.
  manifest.encoder = `lameenc MP3 mono ${MP3_BITRATE_KBPS}kbps (scripts/encode-narration.py)`;

  // Resolve every script up front (no model calls): dry-run prints the
  // plan, and the full run fails fast on a resolution bug.
  const plan = markers.map((marker, index) => {
    if (onlyIds && !onlyIds.has(marker.id)) return null;
    const stored = story.getStoredStory(marker.id);
    const script = stored ? stored.text : story.condenseLocally(marker);
    if (!script || !script.trim()) throw new Error(`${marker.id}: empty resolved script`);
    return {
      marker,
      index,
      script,
      hash: scriptHash(script),
      basis: stored ? `stored:${stored.basis}` : "condenseLocally",
      words: story.wordCount(script),
    };
  }).filter(Boolean);
  const fallbackCount = plan.filter((p) => p.basis === "condenseLocally").length;
  console.log(`[${nowIso()}] scripts resolved: ${plan.length} (stored ${plan.length - fallbackCount}, condenseLocally ${fallbackCount})`);
  if (fallbackCount > 0) {
    console.log(`[${nowIso()}] condenseLocally ids: ${plan.filter((p) => p.basis === "condenseLocally").map((p) => p.marker.id).join(",")}`);
  }
  if (dryRun) {
    for (const p of plan.slice(0, 20)) {
      console.log(`--- ${p.marker.id} [${p.basis}] ${p.words}w sha:${p.hash.slice(0, 12)}`);
      console.log(`    ${p.script.slice(0, 160)}...`);
    }
    if (plan.length > 20) console.log(`... and ${plan.length - 20} more`);
    return;
  }

  const stats = {
    generated: 0,
    skipped: 0,
    stale: [],
    failed: [],
    calls429: 0,
    calls5xx: 0,
    cooldowns: 0,
    mints: 0,
    minGapMs: null,
    maxGapMs: null,
  };

  let ctx = null;
  let page = null;
  let appCheck = null;
  let lastCallAt = 0;
  let consecutive429 = 0;

  async function ensureToken() {
    if (appCheck && Date.now() - appCheck.at < TOKEN_REFRESH_AGE_MS) return;
    if (!ctx) {
      const { chromium } = await import("playwright-core");
      // Launch is flaky against a reused profile (a lingering shutdown
      // from the previous run can block a fresh launch) — retry
      // patiently, clearing locks and stray holders each time. Retries
      // here cost no quota: no model call has happened yet. viewport:null
      // (system Chrome rejects the metrics override otherwise).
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
            viewport: null,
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

  async function callTts(script) {
    await ensureToken();
    let lastErr = "unknown";
    for (let attempt = 1; attempt <= CALL_ATTEMPTS; attempt++) {
      // Pacing: minimum gap plus jitter before EVERY attempt start.
      const wait = CALL_GAP_MS + Math.random() * CALL_JITTER_MS - (Date.now() - lastCallAt);
      if (wait > 0) await sleep(wait);
      if (lastCallAt > 0) {
        const gap = Date.now() - lastCallAt;
        stats.minGapMs = stats.minGapMs === null ? gap : Math.min(stats.minGapMs, gap);
        stats.maxGapMs = stats.maxGapMs === null ? gap : Math.max(stats.maxGapMs, gap);
      }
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
            contents: [{ role: "user", parts: [{ text: script }] }],
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICE } },
                languageCode: TTS_LANGUAGE,
              },
            },
          }),
        });
      } catch (e) {
        lastErr = `fetch: ${e.message}`.slice(0, 120);
        await sleep(BACKOFF_BASE_S * 1000 * 2 ** (attempt - 1));
        continue;
      }
      if (res.ok) {
        consecutive429 = 0;
        const audio = extractAudioPart(await res.json());
        if (!audio) {
          lastErr = "empty audio candidates";
          continue;
        }
        return audio;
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
          stats.calls429++;
          consecutive429++;
          if (consecutive429 >= COOLDOWN_AFTER_CONSECUTIVE_429) {
            stats.cooldowns++;
            if (stats.cooldowns > MAX_COOLDOWNS) {
              throw new Error("too many 429 cooldowns; stopping (re-run to resume).");
            }
            console.log(`[${nowIso()}] 3 consecutive 429s: 15-minute cooldown (no calls)`);
            await sleep(COOLDOWN_MS);
            consecutive429 = 0;
            return callTts(script);
          }
        } else {
          stats.calls5xx++;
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
    throw new Error(`tts call failed: ${lastErr}`);
  }

  /** Synthesize + encode + gate one marker. Throws with the reason. */
  async function voiceMarker(p) {
    const outPath = join(OUT_DIR, `${p.marker.id}.mp3`);
    const audio = await callTts(p.script);
    const raw = Buffer.from(audio.data, "base64");
    // Unary responses arrive as complete WAV (proven on la-05); raw PCM
    // (streaming shape) gets the storyteller's 24 kHz mono 16-bit read.
    const { pcm, sampleRate, durationS: wavS } = /wav/i.test(audio.mimeType ?? "")
      ? parseWav(raw)
      : { pcm: new Int16Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 2)), sampleRate: 24000, durationS: raw.length / 48000 };
    if (wavS < DUR_MIN_S || wavS > DUR_MAX_S) {
      throw new Error(`tts audio ${wavS.toFixed(1)}s outside ${DUR_MIN_S}-${DUR_MAX_S}s (${audio.mimeType})`);
    }
    console.log(`  tts ${audio.mimeType} sr=${sampleRate} wav=${wavS.toFixed(1)}s`);
    const { mp3, loud } = await encodeMp3(Int16Array.from(pcm), sampleRate);
    const tmp = `${outPath}.tmp`;
    writeFileSync(tmp, mp3);
    renameSync(tmp, outPath);
    const info = gateAudioFile(outPath);
    info.rmsDb = loud.rms_db;
    manifest.entries[p.marker.id] = {
      file: `${p.marker.id}.mp3`,
      durationS: Math.round(info.durationS * 100) / 100,
      bytes: mp3.length,
      scriptSha256: p.hash,
      scriptWords: p.words,
      basis: p.basis,
    };
    manifest.generatedAt = nowIso();
    saveManifest(manifest);
    return info;
  }

  let processed = 0;
  try {
    for (const p of plan) {
      const outPath = join(OUT_DIR, `${p.marker.id}.mp3`);
      const existing = existsSync(outPath);
      if (existing && !forceIds.has(p.marker.id)) {
        try {
          gateAudioFile(outPath);
          stats.skipped++;
          const entry = manifest.entries[p.marker.id];
          if (!entry) {
            const info = inspectMp3(readFileSync(outPath));
            manifest.entries[p.marker.id] = {
              file: `${p.marker.id}.mp3`,
              durationS: Math.round(info.durationS * 100) / 100,
              bytes: readFileSync(outPath).length,
              scriptSha256: p.hash,
              scriptWords: p.words,
              basis: p.basis,
            };
            saveManifest(manifest);
          } else if (entry.scriptSha256 !== p.hash) {
            stats.stale.push(p.marker.id);
            console.log(`[${nowIso()}] ${p.marker.id}: kept existing file, but script changed (stale audio)`);
          }
          continue;
        } catch (e) {
          console.log(`[${nowIso()}] ${p.marker.id}: existing file fails gate (${e.message}); regenerating`);
          try { unlinkSync(outPath); } catch { /* best effort */ }
        }
      } else if (existing && forceIds.has(p.marker.id)) {
        try { unlinkSync(outPath); } catch { /* best effort */ }
      }
      if (processed >= limit) break;
      processed++;

      console.log(`[${nowIso()}] ${p.marker.id} [${p.basis}] ${p.words}w (${p.index + 1}/${markers.length})`);
      for (let pass = 1; pass <= 2; pass++) {
        try {
          const info = await voiceMarker(p);
          stats.generated++;
          console.log(`  ok ${info.durationS.toFixed(1)}s ${manifest.entries[p.marker.id].bytes}B rms ${info.rmsDb} dB`);
          break;
        } catch (e) {
          if (/stopping \(re-run to resume\)/.test(e.message)) throw e;
          try { unlinkSync(outPath); } catch { /* already gone */ }
          if (pass === 2) {
            stats.failed.push({ id: p.marker.id, reason: String(e.message).slice(0, 160) });
            console.log(`  FAILED (after 1 retry): ${e.message}`);
          } else {
            console.log(`  pass 1 failed (${e.message}); retrying once`);
          }
        }
      }
    }
  } finally {
    if (ctx) await ctx.close().catch(() => {});
  }

  const wallS = Math.round((Date.now() - startedAt) / 1000);
  const sizes = Object.values(manifest.entries).map((e) => e.bytes);
  const totalMB = sizes.reduce((a, b) => a + b, 0) / 1048576;
  const summary = {
    ...stats,
    failedIds: stats.failed.map((f) => f.id),
    manifestEntries: Object.keys(manifest.entries).length,
    totalMB: Math.round(totalMB * 100) / 100,
    avgKB: sizes.length ? Math.round((sizes.reduce((a, b) => a + b, 0) / sizes.length / 1024) * 10) / 10 : 0,
    wallClockS: wallS,
  };
  console.log(`[${nowIso()}] SUMMARY ${JSON.stringify(summary)}`);
}

main().catch((e) => {
  console.error(`[${nowIso()}] FATAL: ${e.message}`);
  process.exit(1);
});

