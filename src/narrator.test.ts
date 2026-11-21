import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./quota-app.js", () => ({
  getQuotaAI: vi.fn(),
  isQuotaConfigured: vi.fn(() => true),
}));

const synthesizeNarrationInCloud = vi.fn();
vi.mock("./cloud.js", () => ({
  get synthesizeNarrationInCloud() {
    return synthesizeNarrationInCloud;
  },
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.clearAllMocks();
});

beforeEach(async () => {
  const quota = await import("./quota-app.js");
  vi.mocked(quota.isQuotaConfigured).mockReturnValue(true);
});

const SAMPLE = "la-05";

describe("narrator selection + TTS fallback", () => {
  it("stays silent with no engines at all", async () => {
    const { narrate, narratorKind } = await import("./narrator.js");
    expect(narratorKind(SAMPLE)).toBe("silent");
    await expect(narrate("script", SAMPLE)).resolves.toBe("silent");
    expect(synthesizeNarrationInCloud).not.toHaveBeenCalled();
  });

  it("uses Web Speech for non-sample markers even with quota", async () => {
    vi.stubGlobal("speechSynthesis", { cancel: vi.fn(), speak: vi.fn() });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        text: string;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        rate = 1;
        constructor(text: string) {
          this.text = text;
          queueMicrotask(() => this.onend?.());
        }
      },
    );
    const { narrate, narratorKind, preferGeminiTts } =
      await import("./narrator.js");
    preferGeminiTts(true);
    expect(narratorKind("la-01")).toBe("web-speech");
    expect(narratorKind(undefined)).toBe("web-speech");
    await expect(narrate("script", "la-01")).resolves.toBe("web-speech");
    expect(synthesizeNarrationInCloud).not.toHaveBeenCalled();
  });

  it("uses Gemini TTS only for the quota sample marker", async () => {
    vi.stubGlobal("speechSynthesis", { cancel: vi.fn(), speak: vi.fn() });
    const { narratorKind, preferGeminiTts } = await import("./narrator.js");
    // Flag off: quota alone never voices.
    expect(narratorKind(SAMPLE)).toBe("web-speech");
    preferGeminiTts(true);
    expect(narratorKind(SAMPLE)).toBe("gemini-tts");
  });

  it("needs quota config for Gemini TTS, not just the flag", async () => {
    vi.stubGlobal("speechSynthesis", { cancel: vi.fn(), speak: vi.fn() });
    const quota = await import("./quota-app.js");
    vi.mocked(quota.isQuotaConfigured).mockReturnValue(false);
    const { narratorKind, preferGeminiTts } = await import("./narrator.js");
    preferGeminiTts(true);
    expect(narratorKind(SAMPLE)).toBe("web-speech");
  });

  it("falls back to Web Speech when TTS synthesis fails", async () => {
    const spoken: string[] = [];
    vi.stubGlobal("speechSynthesis", {
      cancel: vi.fn(),
      speak: vi.fn((u: { text: string }) => spoken.push(u.text)),
    });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        text: string;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        rate = 1;
        constructor(text: string) {
          this.text = text;
          queueMicrotask(() => this.onend?.());
        }
      },
    );
    synthesizeNarrationInCloud.mockRejectedValueOnce(new Error("401"));
    const { narrate, preferGeminiTts } = await import("./narrator.js");
    preferGeminiTts(true);
    // No AudioContext in Node: playBuffer path is skipped only when
    // synthesis throws first — here it does, so Web Speech covers.
    await expect(narrate("the script", SAMPLE)).resolves.toBe("web-speech");
    expect(spoken).toEqual(["the script"]);
  });

  it("plays synthesized audio through AudioContext when TTS succeeds", async () => {
    synthesizeNarrationInCloud.mockResolvedValueOnce(new ArrayBuffer(8));
    const started: string[] = [];
    vi.stubGlobal(
      "window",
      {
        AudioContext: class {
          decodeAudioData = async () => ({ duration: 1 });
          createBufferSource = () => ({
            buffer: null,
            onended: null as (() => void) | null,
            connect: vi.fn(),
            start: vi.fn(function (this: { onended: (() => void) | null }) {
              started.push("audio");
              queueMicrotask(() => this.onended?.());
            }),
          });
          resume = async () => undefined;
          close = async () => undefined;
        },
        setTimeout: () => 0,
      },
    );
    const { narrate, preferGeminiTts } = await import("./narrator.js");
    preferGeminiTts(true);
    await expect(narrate("the script", SAMPLE)).resolves.toBe("gemini-tts");
    expect(started).toEqual(["audio"]);
  });
});
