#!/usr/bin/env node
/**
 * Run X6: generate ONE generic historical-marker placeholder image through
 * the Booth quota SDK path (same bare firebase/ai transport as Run X4's
 * scripts/pregenerate-card-art-booth.mjs: getAI + getGenerativeModel,
 * GoogleAIBackend, IMAGE response modality, no App Check).
 *
 * Config from $BOOTH_QUOTA_CONFIG (defaulting to the Booth repo's
 * quota-firebase-config.json; OUTSIDE this repo, never committed). Stop
 * rule as in Run X4: an App Check refusal aborts immediately, no
 * retries, no fallback to any other project.
 *
 * Output: public/card-art/placeholder.jpg, normalized exactly like the
 * canonical images (RGB JPEG, max 1024 px side, quality 82, via
 * scripts/process-card-art.py). NOT added to manifest.json — it is not
 * a quest painting.
 *
 * Usage:
 *   BOOTH_QUOTA_CONFIG=/home/refresh/horoscope/quota-firebase-config.json \
 *     node scripts/generate-placeholder-art.mjs
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { initializeApp } from "firebase/app";
import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  ResponseModality,
} from "firebase/ai";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const CARD_ART_TS = join(root, "src", "card-art.ts");
const BOOTH_CONFIG_PATH =
  process.env.BOOTH_QUOTA_CONFIG || "/home/refresh/horoscope/quota-firebase-config.json";
const EXPECTED_PROJECT_ID = "fbailogic26vrt-3063";
const OUT_PATH = join(root, "public", "card-art", "placeholder.jpg");
const SIDECAR = join(root, "scripts", "process-card-art.py");

const PLACEHOLDER_PROMPT =
  "Painterly storybook illustration: a bronze roadside historical-marker " +
  "plaque on a post beside an American highway at golden hour, rolling " +
  "hills and open landscape behind it. The plaque face carries only " +
  "abstract engraved lines, no readable words. Torch-lit, warm golds " +
  "and deep blues, no words, no letters, no watermark.";

const nowIso = () => new Date().toISOString();

function cardImageModel() {
  const src = readFileSync(CARD_ART_TS, "utf8");
  const model = src.match(/CARD_IMAGE_MODEL = "([^"]+)"/)?.[1];
  if (!model) throw new Error("src/card-art.ts no longer defines CARD_IMAGE_MODEL.");
  return model;
}

function loadBoothConfig() {
  if (!existsSync(BOOTH_CONFIG_PATH)) {
    throw new Error(`Booth quota config not found at ${BOOTH_CONFIG_PATH} (set BOOTH_QUOTA_CONFIG).`);
  }
  const cfg = JSON.parse(readFileSync(BOOTH_CONFIG_PATH, "utf8"));
  if (!cfg.apiKey || !cfg.projectId || !cfg.appId) {
    throw new Error("Booth quota config lacks apiKey/projectId/appId.");
  }
  if (cfg.projectId !== EXPECTED_PROJECT_ID) {
    throw new Error(
      `Booth quota config points at ${cfg.projectId}, expected ${EXPECTED_PROJECT_ID}; refusing.`,
    );
  }
  return cfg;
}

function main() {
  const imageModel = cardImageModel();
  const cfg = loadBoothConfig();
  console.log(
    `[${nowIso()}] model ${imageModel}; Booth quota project ${cfg.projectId} ` +
      `(key len ${cfg.apiKey.length}, bare SDK, no App Check)`,
  );
  const app = initializeApp(cfg, "placeholder-booth");
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const model = getGenerativeModel(ai, {
    model: imageModel,
    generationConfig: { responseModalities: [ResponseModality.IMAGE] },
  });
  const rawPath = join(root, "public", "card-art", `.raw-placeholder-${process.pid}.bin`);
  return model
    .generateContent(PLACEHOLDER_PROMPT)
    .then((result) => {
      const parts = result.response.inlineDataParts() ?? [];
      const image = parts.find((p) => p.inlineData?.mimeType?.startsWith("image/"));
      if (!image?.inlineData) {
        const block =
          result.response.promptFeedback?.blockReason ??
          result.response.candidates?.[0]?.finishReason ??
          "empty image candidates";
        throw new Error(`no image: ${block}`);
      }
      const data = Buffer.from(image.inlineData.data, "base64");
      console.log(`[${nowIso()}] model ${image.inlineData.mimeType} ${data.length}B`);
      writeFileSync(rawPath, data);
      const out = execFileSync("python3", [SIDECAR, "ingest", "--raw", rawPath, "--out", OUT_PATH], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      console.log(`[${nowIso()}] stored ${OUT_PATH}: ${out.trim()}`);
    })
    .finally(() => {
      try {
        unlinkSync(rawPath);
      } catch {
        /* best effort */
      }
    });
}

main().catch((e) => {
  console.error(`[${nowIso()}] FAILED: ${String(e?.message ?? e).slice(0, 400)}`);
  process.exit(1);
});
