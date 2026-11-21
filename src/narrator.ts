/**
 * Narration: Gemini TTS storyteller voice on the quota sample marker,
 * Web Speech (`speechSynthesis`) everywhere else — zero quota, costs
 * nothing. Never gates gameplay: when no voice exists, narration
 * resolves silently and the run still plays; when TTS fails, Web
 * Speech covers the run instead of failing it.
 */
import { synthesizeNarrationInCloud } from "./cloud.js";
import { isQuotaConfigured } from "./quota-app.js";

export type NarratorKind = "web-speech" | "gemini-tts" | "silent";

/**
 * Quota-window sample gate: Gemini TTS narrates ONE seeded marker run
 * (First Rock Salt Mine, Avery Island — first stop of the Baton Rouge
 * quest chain), keeping Sprint 2 quota to a single sample voice. Every
 * other marker stays on Web Speech. After the Nov 23 point-back, make
 * `isStorytellerSample` return true to voice every run from the game's
 * own project (see QUOTA-POINTBACK.md).
 */
export const STORYTELLER_SAMPLE_MARKER_ID = "la-05";

export function isStorytellerSample(markerId: string | undefined): boolean {
  return markerId === STORYTELLER_SAMPLE_MARKER_ID;
}

let geminiPreferred = false;

/** Flip on once the quota account + voice are wired (main.ts boot). */
export function preferGeminiTts(on: boolean): void {
  geminiPreferred = on;
}

export function narratorKind(markerId?: string): NarratorKind {
  if (geminiPreferred && isQuotaConfigured() && isStorytellerSample(markerId)) {
    return "gemini-tts";
  }
  if (typeof speechSynthesis !== "undefined") return "web-speech";
  return "silent";
}

function speakWeb(text: string, onend: () => void): void {
  try {
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.0;
    utter.onend = onend;
    utter.onerror = onend;
    speechSynthesis.cancel();
    speechSynthesis.speak(utter);
  } catch {
    onend();
  }
}

/**
 * Narrate a story script for `markerId`. Resolves when narration ends
 * (or immediately when silent). The game run does not wait on this
 * promise — it plays alongside.
 */
export async function narrate(
  text: string,
  markerId?: string,
): Promise<NarratorKind> {
  const kind = narratorKind(markerId);
  if (kind === "web-speech") {
    await new Promise<void>((resolve) => speakWeb(text, () => resolve()));
    return kind;
  }
  if (kind === "gemini-tts") {
    try {
      const audio = await synthesizeNarrationInCloud(text);
      await playBuffer(audio);
      return kind;
    } catch {
      // Quota or wiring issue: fall back to Web Speech, never fail the run.
      await new Promise<void>((resolve) => speakWeb(text, () => resolve()));
      return "web-speech";
    }
  }
  return kind;
}

let activeCtx: AudioContext | null = null;

async function playBuffer(buf: ArrayBuffer): Promise<void> {
  const Ctor: typeof AudioContext | undefined =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return;
  const ctx = new Ctor();
  activeCtx = ctx;
  try {
    await ctx.resume().catch(() => undefined);
    const data = await ctx.decodeAudioData(buf.slice(0));
    await new Promise<void>((resolve) => {
      const src = ctx.createBufferSource();
      src.buffer = data;
      src.onended = () => resolve();
      src.connect(ctx.destination);
      try {
        src.start();
      } catch {
        resolve();
        return;
      }
      // A suspended context (no gesture yet) never fires onended: cap
      // the wait at the clip length plus a tail so we never hang.
      const capMs = Math.min(120000, data.duration * 1000 + 4000);
      window.setTimeout(resolve, capMs);
    });
  } finally {
    if (activeCtx === ctx) activeCtx = null;
    await ctx.close().catch(() => undefined);
  }
}

export function stopNarration(): void {
  try {
    speechSynthesis?.cancel();
  } catch {
    // No speech engine — nothing to stop.
  }
  if (activeCtx) {
    const ctx = activeCtx;
    activeCtx = null;
    void ctx.close().catch(() => undefined);
  }
}
