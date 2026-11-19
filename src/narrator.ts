/**
 * Narration: Web Speech (`speechSynthesis`) tonight — zero quota, costs
 * nothing. The Gemini TTS call site (storyteller voice) sits alongside and
 * switches on with tomorrow's quota account. Never gates gameplay: when no
 * voice exists, narration resolves silently and the run still plays.
 */
import { synthesizeNarrationInCloud } from "./cloud.js";
import { isFirebaseConfigured } from "./firebase.js";

export type NarratorKind = "web-speech" | "gemini-tts" | "silent";

let geminiPreferred = false;

/** Tomorrow: flip on once the quota account + voice are wired. */
export function preferGeminiTts(on: boolean): void {
  geminiPreferred = on;
}

export function narratorKind(): NarratorKind {
  if (geminiPreferred && isFirebaseConfigured()) return "gemini-tts";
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
 * Narrate a story script. Resolves when narration ends (or immediately when
 * silent). The game run does not wait on this promise — it plays alongside.
 */
export async function narrate(text: string): Promise<NarratorKind> {
  const kind = narratorKind();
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

async function playBuffer(buf: ArrayBuffer): Promise<void> {
  const Ctor: typeof AudioContext | undefined =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return;
  const ctx = new Ctor();
  try {
    const data = await ctx.decodeAudioData(buf.slice(0));
    await new Promise<void>((resolve) => {
      const src = ctx.createBufferSource();
      src.buffer = data;
      src.onended = () => resolve();
      src.connect(ctx.destination);
      src.start();
    });
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

export function stopNarration(): void {
  try {
    speechSynthesis?.cancel();
  } catch {
    // No speech engine — nothing to stop.
  }
}
