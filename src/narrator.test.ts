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
});

describe("narration stop (generation token)", () => {
  async function expectPrompt<T>(p: Promise<T>, what: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        p,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`${what} hung`)), 2000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function waitFor(cond: () => boolean, what: string): Promise<void> {
    const start = Date.now();
    while (!cond()) {
      if (Date.now() - start > 2000) {
        throw new Error(`timed out waiting for ${what}`);
      }
      await new Promise((r) => setTimeout(r, 5));
    }
  }

  function deferred<T>(): {
    promise: Promise<T>;
    resolve: (v: T) => void;
    reject: (e: unknown) => void;
  } {
    let resolve!: (v: T) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  interface AudioSpy {
    events: string[];
    decodes: number[];
    endPlayback: () => void;
  }

  /** Fake AudioContext: playback runs until `endPlayback` (or stop). */
  function stubGeminiAudio(spy: AudioSpy, decodeGate?: Promise<unknown>): void {
    const enders: Array<() => void> = [];
    spy.endPlayback = () => {
      for (const end of enders.splice(0)) end();
    };
    vi.stubGlobal("window", {
      AudioContext: class {
        decodeAudioData = async (buf: ArrayBuffer) => {
          spy.events.push("decode");
          spy.decodes.push(buf.byteLength);
          if (decodeGate) await decodeGate;
          return { duration: 30 };
        };
        createBufferSource = () => {
          const src = {
            buffer: null,
            onended: null as (() => void) | null,
            connect: vi.fn(),
            start: vi.fn(() => {
              spy.events.push("start");
              enders.push(() => src.onended?.());
            }),
            stop: vi.fn(() => {
              spy.events.push("stop");
            }),
          };
          return src;
        };
        resume = async () => undefined;
        close = vi.fn(async () => {
          spy.events.push("close");
        });
      },
      setTimeout: () => 0,
    });
  }

  function stubWebSpeech(spy: { spoken: string[]; cancelled: number }): void {
    vi.stubGlobal("speechSynthesis", {
      cancel: vi.fn(() => {
        spy.cancelled++;
      }),
      speak: vi.fn((u: { text: string }) => spy.spoken.push(u.text)),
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
        }
      },
    );
  }

  it("never plays a synthesis that resolves after a stop", async () => {
    const audio: AudioSpy = { events: [], decodes: [], endPlayback: () => {} };
    stubGeminiAudio(audio);
    const synth = deferred<ArrayBuffer>();
    synthesizeNarrationInCloud.mockReturnValueOnce(synth.promise);
    const { narrate, preferGeminiTts, stopNarration } =
      await import("./narrator.js");
    preferGeminiTts(true);

    const p = narrate("dead run script", SAMPLE);
    stopNarration();
    synth.resolve(new ArrayBuffer(8));
    await expectPrompt(p, "stale narrate");
    expect(audio.events).not.toContain("start");
    expect(audio.events).not.toContain("decode");
  });

  it("never starts playback when the stop lands during decode", async () => {
    const audio: AudioSpy = { events: [], decodes: [], endPlayback: () => {} };
    const decodeGate = deferred<unknown>();
    stubGeminiAudio(audio, decodeGate.promise);
    const synth = deferred<ArrayBuffer>();
    synthesizeNarrationInCloud.mockReturnValueOnce(synth.promise);
    const { narrate, preferGeminiTts, stopNarration } =
      await import("./narrator.js");
    preferGeminiTts(true);

    const p = narrate("the script", SAMPLE);
    synth.resolve(new ArrayBuffer(8));
    await waitFor(() => audio.events.includes("decode"), "decode to start");
    stopNarration();
    decodeGate.resolve(undefined);
    await expectPrompt(p, "decode-stale narrate");
    expect(audio.events).not.toContain("start");
  });

  it("silences an active playback on stop and resolves promptly", async () => {
    const audio: AudioSpy = { events: [], decodes: [], endPlayback: () => {} };
    stubGeminiAudio(audio);
    synthesizeNarrationInCloud.mockResolvedValueOnce(new ArrayBuffer(8));
    const { narrate, preferGeminiTts, stopNarration } =
      await import("./narrator.js");
    preferGeminiTts(true);

    const p = narrate("the script", SAMPLE);
    await waitFor(() => audio.events.includes("start"), "playback to start");
    stopNarration();
    await expectPrompt(p, "stopped narrate");
    expect(audio.events).toContain("stop");
    expect(audio.events).toContain("close");
  });

  it("two sequential narrations produce exactly one active voice", async () => {
    const audio: AudioSpy = { events: [], decodes: [], endPlayback: () => {} };
    stubGeminiAudio(audio);
    const first = deferred<ArrayBuffer>();
    const second = deferred<ArrayBuffer>();
    synthesizeNarrationInCloud
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { narrate, preferGeminiTts, stopNarration } =
      await import("./narrator.js");
    preferGeminiTts(true);

    const p1 = narrate("dead run script", SAMPLE);
    stopNarration();
    const p2 = narrate("new run script", SAMPLE);
    // Crash timing: the dead run's synthesis resolves AFTER the restart.
    first.resolve(new ArrayBuffer(8));
    second.resolve(new ArrayBuffer(16));
    await waitFor(() => audio.events.includes("start"), "restart voice");
    audio.endPlayback();
    await expectPrompt(p1, "stale narrate");
    await expectPrompt(p2, "restart narrate");
    expect(audio.events.filter((e) => e === "start")).toHaveLength(1);
    expect(audio.decodes).toEqual([16]);
  });

  it("stays silent when a stale synthesis rejects (no fallback speech)", async () => {
    const web = { spoken: [] as string[], cancelled: 0 };
    stubWebSpeech(web);
    const audio: AudioSpy = { events: [], decodes: [], endPlayback: () => {} };
    stubGeminiAudio(audio);
    const synth = deferred<ArrayBuffer>();
    synthesizeNarrationInCloud.mockReturnValueOnce(synth.promise);
    const { narrate, preferGeminiTts, stopNarration } =
      await import("./narrator.js");
    preferGeminiTts(true);

    const p = narrate("dead run script", SAMPLE);
    stopNarration();
    synth.reject(new Error("403"));
    await expectPrompt(p, "stale rejected narrate");
    expect(web.spoken).toEqual([]);
    expect(audio.events).not.toContain("start");
  });

  it("quitting mid-run stops a Web Speech voice and resolves it", async () => {
    const web = { spoken: [] as string[], cancelled: 0 };
    stubWebSpeech(web);
    const { narrate, stopNarration } = await import("./narrator.js");

    // Non-sample marker: Web Speech path, utterance never ends on its
    // own (worst case: an Android build where cancel fires no event).
    const p = narrate("the script", "la-01");
    await waitFor(() => web.spoken.length === 1, "speech to start");
    stopNarration();
    await expectPrompt(p, "stopped web narrate");
    expect(web.cancelled).toBeGreaterThanOrEqual(1);
  });
});

describe("narration length estimate (run sizing)", () => {
  it("sizes the track from the word count, clamped to the playable span", async () => {
    const { estimateNarrationS } = await import("./narrator.js");
    const words = (n: number): string =>
      Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
    // 75–100-word stories fill most of the cap, never exceed it.
    expect(estimateNarrationS(words(75))).toBeCloseTo(75 / 2.75, 9);
    expect(estimateNarrationS(words(100))).toBe(35);
    expect(estimateNarrationS(words(200))).toBe(35);
    // Short stories end the run short — with a playable minimum.
    expect(estimateNarrationS(words(40))).toBeCloseTo(40 / 2.75, 9);
    expect(estimateNarrationS(words(15))).toBe(8);
    expect(estimateNarrationS("")).toBe(8);
    expect(estimateNarrationS("   ")).toBe(8);
  });
});

describe("narrator selection + TTS fallback (playback)", () => {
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
