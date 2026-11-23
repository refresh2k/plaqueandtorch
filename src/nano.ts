/**
 * On-device model (Gemini Nano) via the Chrome built-in Prompt API.
 * Direct `LanguageModel` session — no Firebase dependency, so tonight's
 * offline build can use Nano where Chrome ships it. Never throws for
 * missing APIs: absence means cloud/heuristic fallback, never a break.
 */

export type NanoStatus = "checking" | "available" | "downloadable" | "unavailable";

export interface NanoReport {
  status: NanoStatus;
  detail: string;
  api: "language-model" | "window.ai" | "none";
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return (typeof v === "object" && v !== null) || typeof v === "function";
}

async function probeLanguageModel(): Promise<NanoReport | null> {
  const LM = (globalThis as Record<string, unknown>).LanguageModel;
  if (!isRecord(LM) || typeof LM.availability !== "function") return null;
  try {
    const availability = String(
      await (LM.availability as (o?: unknown) => Promise<unknown>).call(LM),
    );
    if (availability === "available") {
      return { status: "available", detail: "LanguageModel.availability() → available", api: "language-model" };
    }
    if (availability === "downloadable" || availability === "downloading") {
      return { status: "downloadable", detail: `LanguageModel.availability() → ${availability}`, api: "language-model" };
    }
    return { status: "unavailable", detail: `LanguageModel.availability() → ${availability}`, api: "language-model" };
  } catch (err) {
    return { status: "unavailable", detail: `LanguageModel.availability() threw: ${String(err)}`, api: "language-model" };
  }
}

async function probeWindowAi(): Promise<NanoReport | null> {
  const wai = (globalThis as Record<string, unknown>).ai;
  if (!isRecord(wai)) return null;
  const lm = wai.languageModel ?? wai.language_model;
  if (!isRecord(lm) || typeof lm.capabilities !== "function") return null;
  try {
    const caps = (await (lm.capabilities as () => Promise<unknown>).call(lm)) as {
      available?: string;
    };
    if (caps.available === "readily") {
      return { status: "available", detail: "window.ai capabilities → readily", api: "window.ai" };
    }
    if (caps.available === "after-download") {
      return { status: "downloadable", detail: "window.ai capabilities → after-download", api: "window.ai" };
    }
    return { status: "unavailable", detail: `window.ai capabilities → ${String(caps.available)}`, api: "window.ai" };
  } catch (err) {
    return { status: "unavailable", detail: `window.ai probe threw: ${String(err)}`, api: "window.ai" };
  }
}

export async function checkNanoAvailability(): Promise<NanoReport> {
  return (
    (await probeLanguageModel()) ??
    (await probeWindowAi()) ?? {
      status: "unavailable",
      detail: "No Prompt API surface on this browser",
      api: "none",
    }
  );
}

export class NanoUnavailableError extends Error {}

/**
 * Race a promise against a timer that rejects. Every Nano wait in prep
 * goes through this, so a present-but-unready on-device model (a
 * create() pended on a download) can never stall a cascade past `ms` —
 * the caller catches and falls through to the next step.
 */
export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms} ms.`));
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    clearTimeout(timer);
  });
}

/**
 * Single-turn on-device prompt. Resolves with trimmed text, or throws
 * NanoUnavailableError when Nano is absent — the caller falls back.
 */
export async function askNano(prompt: string): Promise<string> {
  const LM = (globalThis as Record<string, unknown>).LanguageModel;
  if (isRecord(LM) && typeof LM.create === "function") {
    const session = (await (LM.create as (o?: unknown) => Promise<unknown>).call(LM)) as {
      prompt: (p: string) => Promise<unknown>;
      destroy?: () => void;
    };
    try {
      return String(await session.prompt(prompt)).trim();
    } finally {
      session.destroy?.();
    }
  }
  const wai = (globalThis as Record<string, unknown>).ai;
  const lm = isRecord(wai) ? (wai.languageModel ?? wai.language_model) : null;
  if (isRecord(lm) && typeof lm.create === "function") {
    const session = (await (lm.create as () => Promise<unknown>).call(lm)) as {
      prompt: (p: string) => Promise<unknown>;
      destroy?: () => void;
    };
    try {
      return String(await session.prompt(prompt)).trim();
    } finally {
      session.destroy?.();
    }
  }
  throw new NanoUnavailableError("No on-device Prompt API on this browser");
}
