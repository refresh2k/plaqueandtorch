/**
 * Storyteller voice: Gemini TTS via Firebase AI Logic on the quota app.
 *
 * Per-play synthesis is RETIRED: the game ships pre-generated narration
 * files (`public/narration/`, one per marker) and plays them directly —
 * the narrator makes zero TTS calls. This module stays as the voice
 * spec: `scripts/pregenerate-narration.mjs` asserts its pinned model +
 * voice before batching, so a future regeneration uses the same voice.
 *
 * One characterful storyteller voice, no picker: the narrator sounds
 * like a storyteller, not the Booth's Brassmaster.
 */

import {
  getGenerativeModel,
  ResponseModality,
  type TextPart,
} from "firebase/ai";
import { getQuotaAI } from "./quota-app.js";

/**
 * Stable TTS model (live AI Logic model docs, Nov 20 2026; also the
 * Booth's proven model). Do NOT use `gemini-3.1-flash-tts-preview` —
 * shut down Nov 17.
 */
export const STORYTELLER_TTS_MODEL = "gemini-3.8-flash-tts";
/** Deep storyteller voice. No picker UI. */
export const STORYTELLER_VOICE = "Charon";
export const STORYTELLER_LANGUAGE = "en-US";
/**
 * Delivery direction for the storyteller read. Informational only: this
 * repo pins @firebase/ai 2.16.0, whose TextPart carries no speechMetadata
 * (the Booth's 3.1.0 has it), so the voice's natural read carries the
 * character. Revisit on SDK upgrade.
 */
export const STORYTELLER_STYLE =
  "a warm campfire storyteller, measured and vivid, savoring names and dates";

/** Verbatim script part for synthesis. Pure. */
export function buildStorytellerPart(text: string): TextPart {
  return { text };
}

/** Base64 audio bytes from an inline-data part. Pure. */
export function base64ToBytes(base64: string): Uint8Array {
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/**
 * Prepend a standard 44-byte RIFF header to headerless 24 kHz mono
 * 16-bit PCM (the streaming chunk format), making it playable as
 * WAV. Unary responses already arrive as WAV and skip this. Pure.
 */
export function pcmToWavBytes(
  pcm: Uint8Array,
  sampleRate = 24000,
): Uint8Array {
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const channels = 1;
  const bitsPerSample = 16;
  const writeString = (offset: number, s: string): void => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };
  writeString(0, "RIFF");
  view.setUint32(4, 36 + pcm.byteLength, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, (sampleRate * channels * bitsPerSample) / 8, true);
  view.setUint16(32, (channels * bitsPerSample) / 8, true);
  view.setUint16(34, bitsPerSample, true);
  writeString(36, "data");
  view.setUint32(40, pcm.byteLength, true);
  const out = new Uint8Array(44 + pcm.byteLength);
  out.set(new Uint8Array(header), 0);
  out.set(pcm, 44);
  return out;
}

/**
 * Synthesize `text` to WAV bytes. Throws on any failure (unconfigured
 * quota app, quota errors, empty audio) — the narrator catches and
 * falls back to Web Speech, so the run always plays.
 */
export async function synthesizeStoryAudio(text: string): Promise<Uint8Array> {
  const { ai } = getQuotaAI();
  const model = getGenerativeModel(ai, {
    model: STORYTELLER_TTS_MODEL,
    generationConfig: {
      responseModalities: [ResponseModality.AUDIO],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: STORYTELLER_VOICE },
        },
        languageCode: STORYTELLER_LANGUAGE,
      },
    },
  });
  const result = await model.generateContent([buildStorytellerPart(text)]);
  const parts = result.response.inlineDataParts() ?? [];
  const audio = parts.find((p) => p.inlineData?.data);
  if (!audio?.inlineData) {
    throw new Error("TTS response carried no audio.");
  }
  const raw = base64ToBytes(audio.inlineData.data);
  // Unary responses arrive as complete WAV; PCM (streaming shape)
  // gets a RIFF header so plain playback works either way.
  return /wav/i.test(audio.inlineData.mimeType)
    ? raw
    : pcmToWavBytes(raw);
}
