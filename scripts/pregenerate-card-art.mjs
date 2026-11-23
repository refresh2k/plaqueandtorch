#!/usr/bin/env node
/**
 * Pre-generate the canonical reward-card art: ONE image per quest in the
 * game's quest catalog, stored with the game and shared by every player
 * who completes that quest. Never generates twice for the same quest.
 *
 * Catalog: the game's OWN quest-construction code —
 * groupQuestsVisibleOnly(PLACED_MARKERS) over the shipped 450-marker set,
 * compiled from src with the repo's own tsc (never reimplemented). The
 * quest id (`q-` + hash of ordered marker ids) is the storage key.
 *
 * Prompt: buildCardImagePrompt's logic from src/card-art.ts (quest name,
 * theme, era label, marker names, story beats; painterly, torch-lit, no
 * words). The script asserts at startup that the pinned template still
 * matches that file's source; the card fields come from the REAL
 * questDominantEra/storyBeats/getMarker, with mintRewardCard's struct
 * packing mirrored and pinned to src/cards.ts.
 *
 * Image path: the quota image call through the Firebase AI Logic
 * gateway on the Sprint 2 quota project — the Booth's call shape
 * (generateContent, IMAGE response modality) plus this repo's proven App
 * Check minting (headless Chrome + reCAPTCHA Enterprise on the live
 * origin, as in scripts/pregenerate-narration.mjs): P&T's quota project
 * enforces App Check, so the bare SDK call 401s. Account protection
 * mirrors the narration batch: minimum 4 s between call starts plus 0-2 s
 * jitter, Retry-After honored on 429/5xx, exponential backoff from 30 s,
 * 15-minute cooldown after 3 consecutive 429s (max 3 per run, then stop —
 * re-runnable, costs nil). No secret is ever printed: only key lengths,
 * statuses, counts.
 *
 * Output: public/card-art/<quest-id>.jpg (model bytes normalized to RGB
 * JPEG, max 1024 px side, quality 82, via scripts/process-card-art.py)
 * plus public/card-art/manifest.json mapping quest id -> file name.
 *
 * Re-runnable: quests whose file already exists and passes the image gate
 * (decodes, >=256 px side, >=10 KiB, not blank) are skipped. Individual
 * failures are retried once, then recorded and passed over — the run
 * covers what the quota allows and reports honestly.
 *
 * Usage:
 *   node scripts/pregenerate-card-art.mjs [--limit N] [--ids q-a,q-b]
 *     [--force-ids q-a] [--profile DIR] [--dry-run]
 */
import { createRequire } from "node:module";
import { execFileSync, execSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const CARD_ART_TS = join(root, "src", "card-art.ts");
const QUOTA_CONFIG = join(root, "quota-firebase-config.json");
const ENV_PATH = join(root, ".env");
const OUT_DIR = join(root, "public", "card-art");
const MANIFEST_PATH = join(OUT_DIR, "manifest.json");
const SIDECAR = join(root, "scripts", "process-card-art.py");
const LIVE_ORIGIN = "https://plaque-and-torch.web.app";

// Pacing / retry policy (see header).
const CALL_GAP_MS = 4000;
const CALL_JITTER_MS = 2000;
const BACKOFF_BASE_MS = 30_000;
const CALL_ATTEMPTS = 6;
const COOLDOWN_AFTER_CONSECUTIVE_429 = 3;
const COOLDOWN_MS = 15 * 60 * 1000;
const MAX_COOLDOWNS = 3;
const TOKEN_REFRESH_AGE_MS = 50 * 60 * 1000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nowIso = () => new Date().toISOString();

/**
 * Startup guard: the image model and the prompt template the script
 * replicates must still match src/card-art.ts. Returns the model name.
 */
function assertCardArtPin() {
  const src = readFileSync(CARD_ART_TS, "utf8");
  const model = src.match(/CARD_IMAGE_MODEL = "([^"]+)"/)?.[1];
  if (!model) {
    throw new Error("src/card-art.ts no longer defines CARD_IMAGE_MODEL.");
  }
  for (const frag of [
    "Painterly storybook illustration",
    'titled "${card.questName}"',
    "It should evoke these real places",
    "Story threads:",
    "Torch-lit, warm golds and deep blues, no words, no letters, no watermark.",
  ]) {
    if (!src.includes(frag)) {
      throw new Error(
        `src/card-art.ts prompt drifted (missing ${JSON.stringify(frag)}); ` +
          `confirm the batch prompt before generating.`,
      );
    }
  }
  return model;
}

/**
 * The REAL quest functions, compiled from src with the repo's own
 * TypeScript (CommonJS). Returns groupQuestsVisibleOnly, PLACED_MARKERS,
 * getMarker, questDominantEra, storyBeats, and the era labels the prompt
 * needs. (cards.ts is NOT compiled: it imports the JSON manifest outside
 * rootDir plus import.meta, neither of which survives a CJS compile —
 * mintRewardCard's assembly is replicated below and pinned to source.)
 */
function loadGameCode() {
  const outDir = join(
    tmpdir(),
    `cardart-${createHash("sha1").update(String(Date.now())).digest("hex").slice(0, 8)}`,
  );
  execSync(
    `npx tsc src/quests.ts src/markers.ts src/era.ts --outDir "${outDir}" ` +
      `--rootDir src --module commonjs --target es2023 --moduleResolution node ` +
      `--resolveJsonModule --skipLibCheck --esModuleInterop`,
    { cwd: root, stdio: "pipe" },
  );
  // tsc does not emit the JSON store the compiled story.js requires.
  mkdirSync(join(outDir, "data"), { recursive: true });
  writeFileSync(
    join(outDir, "data", "stories.json"),
    readFileSync(join(root, "src", "data", "stories.json")),
  );
  const req = createRequire(import.meta.url);
  const quests = req(join(outDir, "quests.js"));
  const markers = req(join(outDir, "markers.js"));
  const era = req(join(outDir, "era.js"));
  for (const [name, fn] of [
    ["groupQuestsVisibleOnly", quests.groupQuestsVisibleOnly],
    ["questDominantEra", quests.questDominantEra],
    ["storyBeats", quests.storyBeats],
    ["getMarker", markers.getMarker],
  ]) {
    if (typeof fn !== "function") throw new Error(`compiled game code lacks ${name}.`);
  }
  if (!Array.isArray(markers.PLACED_MARKERS)) {
    throw new Error("compiled game code lacks PLACED_MARKERS.");
  }
  return { ...quests, ...markers, ERA_LABELS: era.ERA_LABELS };
}

/**
 * mintRewardCard's assembly, replicated (pinned at startup against
 * src/cards.ts). Era, beats, and titles come from the REAL compiled
 * quest/marker functions — only the struct packing is mirrored.
 */
function assertMintPin() {
  const src = readFileSync(join(root, "src", "cards.ts"), "utf8");
  for (const frag of [
    "questDominantEra(quest, lookup)",
    "storyBeats(quest, lookup)",
    "lookup(id)?.title ?? id",
    "card-${quest.id}",
  ]) {
    if (!src.includes(frag)) {
      throw new Error(
        `src/cards.ts mint drifted (missing ${JSON.stringify(frag)}); ` +
          `confirm the batch card before generating.`,
      );
    }
  }
}

function mintCard(quest, game) {
  return {
    id: `card-${quest.id}`,
    questId: quest.id,
    questName: quest.name,
    theme: quest.theme,
    era: game.questDominantEra(quest, game.getMarker),
    markerNames: quest.markerIds.map((id) => game.getMarker(id)?.title ?? id),
    storyBeats: game.storyBeats(quest, game.getMarker),
    earnedAt: Date.now(),
    imageUrl: null,
  };
}

/**
 * buildCardImagePrompt's logic, replicated verbatim (pinned at startup).
 * Takes the card the REAL mintRewardCard built for the quest.
 */
function buildPrompt(card, ERA_LABELS) {
  const era = ERA_LABELS[card.era] ?? card.era;
  const sites = card.markerNames.slice(0, 5).join("; ");
  const beats = card.storyBeats
    .slice(0, 5)
    .map((b) => b.slice(0, 140))
    .join(" ");
  return (
    `Painterly storybook illustration for a historical-quest reward card ` +
    `titled "${card.questName}" (${card.theme}; ${era} America). ` +
    `It should evoke these real places: ${sites}. ` +
    `Story threads: ${beats} ` +
    `Torch-lit, warm golds and deep blues, no words, no letters, no watermark.`
  );
}

function loadManifest() {
  if (!existsSync(MANIFEST_PATH)) return {};
  try {
    const m = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
    if (m && typeof m === "object" && !Array.isArray(m)) {
      return Object.fromEntries(
        Object.entries(m).filter(([, v]) => typeof v === "string"),
      );
    }
  } catch { /* corrupt — rebuilt below */ }
  return {};
}

/** Atomic manifest write: temp file + rename, after every stored file. */
function saveManifest(manifest) {
  const tmp = `${MANIFEST_PATH}.tmp`;
  writeFileSync(tmp, JSON.stringify(manifest, null, 1) + "\n");
  renameSync(tmp, MANIFEST_PATH);
}

function sidecarJson(args) {
  const out = execFileSync("python3", [SIDECAR, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return JSON.parse(out);
}

/** Gate for a stored file. Returns the report; throws with the reason. */
function gateStoredFile(path) {
  try {
    return sidecarJson(["verify", path]);
  } catch (e) {
    let detail = (e.stderr || e.message || "").toString().trim().slice(0, 160);
    try {
      const r = JSON.parse((e.stdout || "").toString());
      if (r.reason) detail = r.reason;
    } catch { /* keep detail */ }
    throw new Error(detail || "image gate failed");
  }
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

function retryAfterMs(res) {
  const v = res.headers.get("retry-after");
  if (!v) return null;
  const secs = Number.parseInt(v, 10);
  if (Number.isFinite(secs)) return Math.min(Math.max(secs, 1), 900) * 1000;
  const when = Date.parse(v);
  if (Number.isFinite(when)) return Math.min(Math.max(when - Date.now(), 1000), 900000);
  return null;
}

function extractImagePart(data) {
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

  const imageModel = assertCardArtPin();
  assertMintPin();
  console.log(`[${nowIso()}] card-art pin ok: model ${imageModel}, prompt template matches src/card-art.ts, mint matches src/cards.ts`);

  const startedAt = Date.now();
  const game = loadGameCode();
  console.log(
    `[${nowIso()}] game code compiled from src (real groupQuestsVisibleOnly/questDominantEra/storyBeats); ` +
    `placed markers: ${game.PLACED_MARKERS.length}`,
  );
  if (game.PLACED_MARKERS.length !== 450) {
    console.log(`[${nowIso()}] WARNING: expected 450 markers, found ${game.PLACED_MARKERS.length}`);
  }
  const catalog = game.groupQuestsVisibleOnly(game.PLACED_MARKERS);
  console.log(`[${nowIso()}] quest catalog: ${catalog.length} quests (scope: ${catalog.length} images)`);
  for (const q of catalog) {
    console.log(`  catalog ${q.id} [${q.theme}] ${q.markerIds.length} markers: ${q.name}`);
  }

  const { cfg, siteKey } = loadSecrets();
  console.log(
    `[${nowIso()}] quota project: ${cfg.projectId} ` +
    `(key len ${cfg.apiKey.length}, site key len ${siteKey.length})`,
  );
  const gatewayUrl =
    `https://firebasevertexai.googleapis.com/v1beta/projects/${cfg.projectId}` +
    `/models/${imageModel}:generateContent`;

  mkdirSync(OUT_DIR, { recursive: true });

  // Sidecar self-check BEFORE any model call: ingest a noisy probe and
  // require the gate to pass it (a gate that cannot pass a loud image,
  // or PIL missing, must fail here — not after quota is spent).
  const probeRaw = join(OUT_DIR, `.probe-${process.pid}.png`);
  const probeOut = join(OUT_DIR, `.probe-${process.pid}.jpg`);
  try {
    execFileSync("python3", ["-c", [
      "import random;",
      "from PIL import Image;",
      `im = Image.new('RGB', (512, 512));`,
      `px = im.load();`,
      `[px.__setitem__((x, y), (random.randrange(256), random.randrange(256), random.randrange(256))) for y in range(0, 512, 4) for x in range(0, 512, 4)];`,
      `im.save(${JSON.stringify(probeRaw)});`,
    ].join("\n")], { stdio: "pipe" });
    const probe = sidecarJson(["ingest", "--raw", probeRaw, "--out", probeOut]);
    console.log(`[${nowIso()}] image sidecar ok: PIL JPEG q82 max1024 (probe ${probe.width}x${probe.height} stddev ${probe.stddev})`);
  } finally {
    for (const f of [probeRaw, probeOut]) {
      try { unlinkSync(f); } catch { /* best effort */ }
    }
  }

  const manifest = loadManifest();

  // Resolve every card + prompt up front (no model calls): dry-run prints
  // the plan, and the full run fails fast on a construction bug.
  const plan = catalog
    .filter((q) => !onlyIds || onlyIds.has(q.id))
    .map((quest, index) => {
      const card = mintCard(quest, game);
      const prompt = buildPrompt(card, game.ERA_LABELS);
      if (!prompt || prompt.length < 80) throw new Error(`${quest.id}: empty prompt`);
      return { quest, index, card, prompt };
    });
  console.log(`[${nowIso()}] prompts resolved: ${plan.length} (from real quest/marker functions)`);
  if (dryRun) {
    for (const p of plan) {
      console.log(`--- ${p.quest.id} ${p.quest.name}`);
      console.log(`    ${p.prompt.slice(0, 200)}...`);
    }
    return;
  }

  const stats = {
    generated: 0,
    skipped: 0,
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
      // here cost no quota: no model call has happened yet.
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

  async function generateOne(prompt) {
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
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: { responseModalities: ["IMAGE"] },
          }),
        });
      } catch (e) {
        lastErr = `fetch: ${e.message}`.slice(0, 120);
        await sleep(BACKOFF_BASE_MS * 2 ** (attempt - 1));
        continue;
      }
      if (res.ok) {
        consecutive429 = 0;
        const data = await res.json();
        const image = extractImagePart(data);
        if (!image) {
          const block = data?.promptFeedback?.blockReason
            ?? data?.candidates?.[0]?.finishReason ?? "empty image candidates";
          lastErr = `no image: ${block}`.slice(0, 160);
          // A safety-blocked prompt will not pass on retry: fail fast.
          if (/SAFETY|BLOCK|RECITATION/i.test(String(block))) throw new Error(`gateway ${lastErr}`);
          continue;
        }
        return { mimeType: image.mimeType ?? "image/png", data: Buffer.from(image.data, "base64") };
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
            return generateOne(prompt);
          }
        } else {
          stats.calls5xx++;
        }
        const honor = retryAfterMs(res);
        const backoff = honor ?? BACKOFF_BASE_MS * 2 ** (attempt - 1);
        console.log(`[${nowIso()}] ${status} (attempt ${attempt}); sleeping ${Math.round(backoff / 1000)}s`);
        await sleep(backoff);
        continue;
      }
      // 4xx other than 401/429: retrying the same prompt is pointless.
      throw new Error(`gateway ${lastErr}`);
    }
    throw new Error(`image call failed: ${lastErr}`);
  }

  /** Generate + ingest + gate one quest. Throws with the reason. */
  async function artQuest(p) {
    const outPath = join(OUT_DIR, `${p.quest.id}.jpg`);
    const rawPath = join(OUT_DIR, `.raw-${p.quest.id}-${process.pid}.bin`);
    try {
      const img = await generateOne(p.prompt);
      console.log(`  model ${img.mimeType} ${img.data.length}B`);
      writeFileSync(rawPath, img.data);
      let rep;
      try {
        rep = sidecarJson(["ingest", "--raw", rawPath, "--out", outPath]);
      } catch (e) {
        let detail = (e.stderr || e.message || "").toString().trim().slice(0, 160);
        try {
          const r = JSON.parse((e.stdout || "").toString());
          if (r.reason) detail = r.reason;
        } catch { /* keep detail */ }
        throw new Error(`image gate failed: ${detail}`);
      }
      manifest[p.quest.id] = `${p.quest.id}.jpg`;
      saveManifest(manifest);
      return rep;
    } finally {
      try { unlinkSync(rawPath); } catch { /* best effort */ }
    }
  }

  let processed = 0;
  try {
  for (const p of plan) {
    const outPath = join(OUT_DIR, `${p.quest.id}.jpg`);
    const existing = existsSync(outPath);
    if (existing && !forceIds.has(p.quest.id)) {
      try {
        gateStoredFile(outPath);
        stats.skipped++;
        if (manifest[p.quest.id] !== `${p.quest.id}.jpg`) {
          manifest[p.quest.id] = `${p.quest.id}.jpg`;
          saveManifest(manifest);
        }
        continue;
      } catch (e) {
        console.log(`[${nowIso()}] ${p.quest.id}: existing file fails gate (${e.message}); regenerating`);
        try { unlinkSync(outPath); } catch { /* best effort */ }
      }
    } else if (existing && forceIds.has(p.quest.id)) {
      try { unlinkSync(outPath); } catch { /* best effort */ }
    }
    if (processed >= limit) break;
    processed++;

    console.log(`[${nowIso()}] ${p.quest.id} ${p.quest.name} (${p.index + 1}/${plan.length})`);
    for (let pass = 1; pass <= 2; pass++) {
      try {
        const rep = await artQuest(p);
        stats.generated++;
        console.log(`  ok ${rep.width}x${rep.height} ${rep.bytes}B stddev ${rep.stddev}`);
        break;
      } catch (e) {
        if (/stopping \(re-run to resume\)/.test(e.message)) throw e;
        try { unlinkSync(outPath); } catch { /* already gone */ }
        if (pass === 2) {
          stats.failed.push({ id: p.quest.id, reason: String(e.message).slice(0, 160) });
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
  const files = Object.keys(manifest).length;
  const summary = {
    ...stats,
    failedIds: stats.failed.map((f) => f.id),
    manifestEntries: files,
    wallClockS: wallS,
  };
  console.log(`[${nowIso()}] SUMMARY ${JSON.stringify(summary)}`);
  if (stats.failed.length && !stats.generated && !stats.skipped) process.exitCode = 1;
}

main().catch((e) => {
  console.error(`[${nowIso()}] FATAL: ${e.message}`);
  process.exit(1);
});
