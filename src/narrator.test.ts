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

// Three ~100-char sentences: no two fit a single 180-char chunk, so a
// correct splitter speaks exactly these three, in order.
const CHUNK_S1 =
  "Fort Concho stood guard over the west Texas frontier from high ground above the Concho River valley.";
const CHUNK_S2 =
  "Buffalo soldiers of the Tenth Cavalry drilled on the parade ground there each morning before patrol.";
const CHUNK_S3 =
  "The army abandoned the lonely frontier post in eighteen eighty-nine after twenty-two years of service.";
const CHUNK_TRIO = [CHUNK_S1, CHUNK_S2, CHUNK_S3].join(" ");

describe("speech chunk splitter", () => {
  it("packs sentences into chunks of at most the cap", async () => {
    const { chunkSpeechScript, SPEECH_CHUNK_MAX } =
      await import("./narrator.js");
    expect(SPEECH_CHUNK_MAX).toBe(180);
    const chunks = chunkSpeechScript(CHUNK_TRIO);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(SPEECH_CHUNK_MAX);
    }
  });

  it("keeps sentence boundaries and preserves order", async () => {
    const { chunkSpeechScript } = await import("./narrator.js");
    const chunks = chunkSpeechScript(CHUNK_TRIO);
    // No sentence is ever broken across chunks.
    for (const s of [CHUNK_S1, CHUNK_S2, CHUNK_S3]) {
      expect(chunks.filter((c) => c.includes(s))).toHaveLength(1);
    }
    expect(chunks.join(" ")).toBe(CHUNK_TRIO);
    // Short sentences ride together, in order, in a single chunk.
    const tiny = "The fort stood tall. The river ran near.";
    expect(chunkSpeechScript(tiny)).toEqual([tiny]);
  });

  it("splits an over-long sentence at a word boundary", async () => {
    const { chunkSpeechScript, SPEECH_CHUNK_MAX } =
      await import("./narrator.js");
    const long =
      Array.from({ length: 40 }, (_, i) => `word${i}`).join(" ") + ".";
    expect(long.length).toBeGreaterThan(SPEECH_CHUNK_MAX);
    const chunks = chunkSpeechScript(long);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(SPEECH_CHUNK_MAX);
    }
    // Split only at spaces: the word list survives verbatim, in order.
    expect(chunks.join(" ")).toBe(long);
    expect(chunks.flatMap((c) => c.split(" "))).toEqual(long.split(" "));
  });

  it("chunks Fort Concho (tx-08) into more than one chunk", async () => {
    const { getMarker } = await import("./markers.js");
    const { condenseLocally } = await import("./story.js");
    const { chunkSpeechScript, SPEECH_CHUNK_MAX } =
      await import("./narrator.js");
    const marker = getMarker("tx-08");
    expect(marker).toBeDefined();
    if (!marker) throw new Error("tx-08 fixture marker missing");
    const script = condenseLocally(marker);
    const chunks = chunkSpeechScript(script);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(SPEECH_CHUNK_MAX);
    }
    expect(chunks.join(" ")).toBe(script);
  });

  it("produces no chunks for an empty script", async () => {
    const { chunkSpeechScript } = await import("./narrator.js");
    expect(chunkSpeechScript("")).toEqual([]);
    expect(chunkSpeechScript("   ")).toEqual([]);
  });
});

describe("chunked web-speech narration", () => {
  interface ChunkUtterance {
    text: string;
    onend: (() => void) | null;
    onerror: (() => void) | null;
    rate: number;
  }

  /** Stub speech engine where the test completes each chunk by hand. */
  function stubChunkedSpeech(spy: {
    utterances: ChunkUtterance[];
    cancelled: number;
  }): void {
    vi.stubGlobal("speechSynthesis", {
      cancel: vi.fn(() => {
        spy.cancelled++;
      }),
      speak: vi.fn((u: ChunkUtterance) => spy.utterances.push(u)),
    });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        text: string;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        rate = 0;
        constructor(text: string) {
          this.text = text;
        }
      },
    );
  }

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

  it("speaks every chunk in order and resolves only after the last", async () => {
    // Self-check the fixture: each sentence stands alone under the cap.
    for (const s of [CHUNK_S1, CHUNK_S2, CHUNK_S3]) {
      expect(s.length).toBeLessThanOrEqual(180);
    }
    expect(CHUNK_S1.length + 1 + CHUNK_S2.length).toBeGreaterThan(180);
    expect(CHUNK_S2.length + 1 + CHUNK_S3.length).toBeGreaterThan(180);

    const web = { utterances: [] as ChunkUtterance[], cancelled: 0 };
    stubChunkedSpeech(web);
    const { narrate } = await import("./narrator.js");

    let resolved = false;
    const p = narrate(CHUNK_TRIO, "tx-08").then((kind) => {
      resolved = true;
      return kind;
    });
    await waitFor(() => web.utterances.length === 1, "first chunk");
    expect(web.utterances[0].text).toBe(CHUNK_S1);
    web.utterances[0].onend?.();
    await waitFor(() => web.utterances.length === 2, "second chunk");
    expect(resolved).toBe(false);
    expect(web.utterances[1].text).toBe(CHUNK_S2);
    web.utterances[1].onend?.();
    await waitFor(() => web.utterances.length === 3, "third chunk");
    expect(resolved).toBe(false);
    expect(web.utterances[2].text).toBe(CHUNK_S3);
    // Delivery tuning: every chunk shares the relaxed rate.
    const { NARRATION_RATE } = await import("./narrator.js");
    expect(NARRATION_RATE).toBe(0.95);
    expect(web.utterances.map((u) => u.rate)).toEqual([0.95, 0.95, 0.95]);
    web.utterances[2].onend?.();
    await expectPrompt(p, "chunked narrate");
    expect(resolved).toBe(true);
    expect(web.utterances.map((u) => u.text).join(" ")).toBe(CHUNK_TRIO);
  });

  it("a mid-queue stop resolves promptly and speaks no further chunks", async () => {
    const web = { utterances: [] as ChunkUtterance[], cancelled: 0 };
    stubChunkedSpeech(web);
    const { narrate, stopNarration } = await import("./narrator.js");

    const p = narrate(CHUNK_TRIO, "tx-08");
    await waitFor(() => web.utterances.length === 1, "first chunk");
    web.utterances[0].onend?.();
    await waitFor(() => web.utterances.length === 2, "second chunk");
    stopNarration();
    await expectPrompt(p, "stopped mid-queue narrate");
    // A late engine event racing the stop must not speak chunk three.
    web.utterances[1].onend?.();
    await new Promise((r) => setTimeout(r, 20));
    expect(web.utterances.length).toBe(2);
    expect(web.cancelled).toBeGreaterThanOrEqual(1);
  });

  it("a chunk error advances the queue instead of hanging", async () => {
    const web = { utterances: [] as ChunkUtterance[], cancelled: 0 };
    stubChunkedSpeech(web);
    const { narrate } = await import("./narrator.js");

    const p = narrate(CHUNK_TRIO, "tx-08");
    await waitFor(() => web.utterances.length === 1, "first chunk");
    web.utterances[0].onerror?.();
    await waitFor(
      () => web.utterances.length === 2,
      "second chunk after error",
    );
    web.utterances[1].onerror?.();
    await waitFor(
      () => web.utterances.length === 3,
      "third chunk after error",
    );
    web.utterances[2].onerror?.();
    await expectPrompt(p, "erroring narrate");
  });

  it("an empty script resolves without speaking", async () => {
    const web = { utterances: [] as ChunkUtterance[], cancelled: 0 };
    stubChunkedSpeech(web);
    const { narrate } = await import("./narrator.js");

    await expectPrompt(narrate("", "tx-08"), "empty narrate");
    expect(web.utterances).toHaveLength(0);
  });
});

describe("narration voice preference order", () => {
  function voice(
    name: string,
    lang: string,
    opts: { localService?: boolean; def?: boolean } = {},
  ): SpeechSynthesisVoice {
    return {
      name,
      lang,
      localService: opts.localService ?? true,
      default: opts.def ?? false,
      voiceURI: `${lang}/${name}`,
    } as unknown as SpeechSynthesisVoice;
  }

  // The robotic Samsung default James hears today: first in the engine
  // list and flagged default, so a naive pick would keep choosing it.
  const samsung = () => voice("Samsung English (US)", "en-US", { def: true });
  const googleUs = () => voice("Google US English", "en_US");
  const googleUk = () => voice("Google UK English Female", "en-GB");
  const usNetwork = () =>
    voice("Microsoft Aria Online (Natural)", "en-US", { localService: false });
  const usLocal = () => voice("English (US)", "en-US");
  const german = () => voice("Deutsch", "de-DE", { def: true });

  it("picks Google US English over the engine default", async () => {
    const { pickNarrationVoice } = await import("./narrator.js");
    const list = [samsung(), googleUs(), usLocal()];
    expect(pickNarrationVoice(list)).toBe(list[1]);
  });

  it("falls back to any Google English voice without a Google US one", async () => {
    const { pickNarrationVoice } = await import("./narrator.js");
    const list = [samsung(), usLocal(), googleUk()];
    expect(pickNarrationVoice(list)).toBe(list[2]);
  });

  it("prefers an en-US network voice over an en-US local voice", async () => {
    const { pickNarrationVoice } = await import("./narrator.js");
    const list = [samsung(), usLocal(), usNetwork()];
    expect(pickNarrationVoice(list)).toBe(list[2]);
  });

  it("falls back to any en-US voice", async () => {
    const { pickNarrationVoice } = await import("./narrator.js");
    const list = [samsung(), usLocal()];
    // Samsung's own voice is en-US too — but listed first it still wins
    // only as an en-US fallback, never ahead of a Google voice.
    expect(pickNarrationVoice(list)).toBe(list[0]);
    const mixed = [german(), usLocal()];
    expect(pickNarrationVoice(mixed)).toBe(mixed[1]);
  });

  it("falls back to the default voice with no en-US voice at all", async () => {
    const { pickNarrationVoice } = await import("./narrator.js");
    const list = [voice("Deutsch", "de-DE"), german()];
    expect(pickNarrationVoice(list)).toBe(list[1]);
  });

  it("returns null when no voices are available at all", async () => {
    const { pickNarrationVoice } = await import("./narrator.js");
    expect(pickNarrationVoice([])).toBeNull();
  });

  it("resolves the cached session voice without re-reading the list", async () => {
    const google = googleUs();
    const getVoices = vi.fn(() => [samsung(), google]);
    vi.stubGlobal("speechSynthesis", {
      cancel: vi.fn(),
      speak: vi.fn(),
      getVoices,
      addEventListener: vi.fn(),
    });
    const { resolveNarrationVoice } = await import("./narrator.js");
    await expect(resolveNarrationVoice()).resolves.toBe(google);
    await expect(resolveNarrationVoice()).resolves.toBe(google);
    expect(getVoices).toHaveBeenCalledTimes(1);
  });

  it("waits for voiceschanged when the list starts empty (first narration)", async () => {
    const google = googleUs();
    let list: SpeechSynthesisVoice[] = [];
    const handlers: Array<() => void> = [];
    vi.stubGlobal("speechSynthesis", {
      cancel: vi.fn(),
      speak: vi.fn(),
      getVoices: () => list,
      addEventListener: vi.fn((_t: string, h: () => void) => {
        handlers.push(h);
      }),
    });
    const { resolveNarrationVoice } = await import("./narrator.js");
    const p = resolveNarrationVoice();
    // Voices arrive a tick later, as on Android.
    list = [samsung(), google];
    for (const h of handlers.splice(0)) h();
    await expect(p).resolves.toBe(google);
  });

  it("times out to the default voice when voices never arrive", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal("speechSynthesis", {
        cancel: vi.fn(),
        speak: vi.fn(),
        getVoices: () => [],
        addEventListener: vi.fn(),
      });
      const { resolveNarrationVoice } = await import("./narrator.js");
      const p = resolveNarrationVoice();
      await vi.advanceTimersByTimeAsync(2000);
      await expect(p).resolves.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("applies the chosen voice, rate, and pitch to every chunk", async () => {
    const google = googleUs();
    const utterances: Array<{
      text: string;
      voice: unknown;
      rate: number;
      pitch: number;
      onend: (() => void) | null;
      onerror: (() => void) | null;
    }> = [];
    vi.stubGlobal("speechSynthesis", {
      cancel: vi.fn(),
      speak: vi.fn((u) => utterances.push(u)),
      getVoices: () => [samsung(), google],
      addEventListener: vi.fn(),
    });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        text: string;
        voice: unknown = undefined;
        rate = 0;
        pitch = 0;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(text: string) {
          this.text = text;
        }
      },
    );
    const { narrate } = await import("./narrator.js");
    const p = narrate(CHUNK_TRIO, "tx-08");
    const start = Date.now();
    let fired = 0;
    while (utterances.length < 3 || fired < 3) {
      if (Date.now() - start > 2000) throw new Error("chunks never spoke");
      await new Promise((r) => setTimeout(r, 5));
      while (fired < utterances.length) {
        utterances[fired]?.onend?.();
        fired++;
      }
    }
    await p;
    expect(utterances.map((u) => u.voice)).toEqual([google, google, google]);
    expect(utterances.map((u) => u.rate)).toEqual([0.95, 0.95, 0.95]);
    expect(utterances.map((u) => u.pitch)).toEqual([1, 1, 1]);
    expect(utterances.map((u) => u.text).join(" ")).toBe(CHUNK_TRIO);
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
