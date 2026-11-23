import { afterEach, describe, expect, it, vi } from "vitest";

// The narrator imports no cloud or quota modules anymore: file playback
// plus the Web Speech fallback, so these tests mock nothing at all.

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.clearAllMocks();
});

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

interface FakeAudio {
  src: string;
  events: string[];
  paused: boolean;
  currentTime: number;
  ended: boolean;
  onended: (() => void) | null;
  onerror: (() => void) | null;
  end: () => void;
  fail: () => void;
  /** Fire `playing`, as a genuinely starting element does. */
  firePlaying: () => void;
  /** Advance the clock by `dt` seconds, firing `timeupdate`. */
  advance: (dt: number) => void;
}

interface FileAudioSpy {
  elements: FakeAudio[];
  /** Per-element `play()` behavior, in creation order (default: granted). */
  plays: Array<() => Promise<void>>;
}

/** Stub `Audio`: the test ends, fails, or starts each clip by hand. */
function stubFileAudio(spy: FileAudioSpy): void {
  vi.stubGlobal(
    "Audio",
    class {
      src: string;
      events: string[] = [];
      paused = true;
      currentTime = 0;
      ended = false;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      private listeners = new Map<string, Set<() => void>>();
      private behavior: () => Promise<void>;
      constructor(src?: string) {
        this.src = src ?? "";
        this.behavior =
          spy.plays[spy.elements.length] ?? (() => Promise.resolve());
        spy.elements.push(this as unknown as FakeAudio);
      }
      addEventListener(type: string, fn: () => void): void {
        const set = this.listeners.get(type) ?? new Set<() => void>();
        set.add(fn);
        this.listeners.set(type, set);
      }
      removeEventListener(type: string, fn: () => void): void {
        this.listeners.get(type)?.delete(fn);
      }
      play(): Promise<void> {
        this.events.push("play");
        this.paused = false;
        return this.behavior();
      }
      pause(): void {
        this.events.push("pause");
        this.paused = true;
      }
      end(): void {
        this.ended = true;
        this.onended?.();
      }
      fail(): void {
        this.onerror?.();
      }
      firePlaying(): void {
        this.paused = false;
        for (const fn of [...(this.listeners.get("playing") ?? [])]) fn();
      }
      advance(dt: number): void {
        this.currentTime += dt;
        for (const fn of [...(this.listeners.get("timeupdate") ?? [])]) fn();
      }
    },
  );
}

function newFileSpy(): FileAudioSpy {
  return { elements: [], plays: [] };
}

interface WebSpeechSpy {
  spoken: string[];
  cancelled: number;
}

/** Stub speech engine whose utterances the test completes by hand. */
function stubManualSpeech(spy: WebSpeechSpy): {
  utterances: Array<{ onend: (() => void) | null; onerror: (() => void) | null }>;
} {
  const utterances: Array<{
    onend: (() => void) | null;
    onerror: (() => void) | null;
  }> = [];
  vi.stubGlobal("speechSynthesis", {
    cancel: vi.fn(() => {
      spy.cancelled++;
    }),
    speak: vi.fn((u: { text: string }) => {
      spy.spoken.push(u.text);
      utterances.push(u as unknown as (typeof utterances)[number]);
    }),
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
  return { utterances };
}

/** Stub speech engine whose utterances end on their own at once. */
function stubAutoSpeech(spy: WebSpeechSpy): void {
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
        queueMicrotask(() => this.onend?.());
      }
    },
  );
}

function newWebSpy(): WebSpeechSpy {
  return { spoken: [], cancelled: 0 };
}

interface StatefulSpeechSpy {
  utterances: Array<{
    text: string;
    onstart: (() => void) | null;
    onend: (() => void) | null;
    onerror: (() => void) | null;
  }>;
  cancelled: number;
}

/** Stub speech engine with readable busy state (speaking/pending/paused). */
function stubStatefulSpeech(
  spy: StatefulSpeechSpy,
  state: { speaking: boolean; pending: boolean; paused: boolean },
): void {
  vi.stubGlobal("speechSynthesis", {
    speaking: state.speaking,
    pending: state.pending,
    paused: state.paused,
    cancel: vi.fn(() => {
      spy.cancelled++;
    }),
    speak: vi.fn((u: StatefulSpeechSpy["utterances"][number]) => {
      spy.utterances.push(u);
    }),
  });
  vi.stubGlobal(
    "SpeechSynthesisUtterance",
    class {
      text: string;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      rate = 1;
      pitch = 1;
      constructor(text: string) {
        this.text = text;
      }
    },
  );
}

function newStatefulSpy(): StatefulSpeechSpy {
  return { utterances: [], cancelled: 0 };
}

const IDLE_ENGINE = { speaking: false, pending: false, paused: false };

describe("narrator selection (file first)", () => {
  it("stays silent with no engines at all", async () => {
    const { narrate, narratorKind } = await import("./narrator.js");
    expect(narratorKind("la-01")).toBe("silent");
    await expect(narrate("script", "la-01")).resolves.toBe("silent");
  });

  it("plays the file for every manifest marker — no flag, no quota", async () => {
    stubFileAudio(newFileSpy());
    const { narratorKind } = await import("./narrator.js");
    // The retired sample marker and an ordinary marker alike: files.
    expect(narratorKind("la-05")).toBe("narration-file");
    expect(narratorKind("la-01")).toBe("narration-file");
    expect(narratorKind("tx-08")).toBe("narration-file");
  });

  it("ships a narration file for every marker in the national set", async () => {
    const { ALL_MARKERS } = await import("./markers.js");
    const { hasNarrationFile } = await import("./narrator.js");
    expect(ALL_MARKERS.length).toBe(450);
    const missing = ALL_MARKERS.map((m) => m.id).filter(
      (id) => !hasNarrationFile(id),
    );
    expect(missing).toEqual([]);
  });

  it("resolves file URLs from the manifest entry", async () => {
    const { hasNarrationFile, narrationFileUrl } =
      await import("./narrator.js");
    expect(hasNarrationFile("la-01")).toBe(true);
    expect(narrationFileUrl("la-01")?.endsWith("/narration/la-01.mp3")).toBe(
      true,
    );
    expect(hasNarrationFile("xx-99")).toBe(false);
    expect(hasNarrationFile(undefined)).toBe(false);
    expect(narrationFileUrl("xx-99")).toBeNull();
    expect(narrationFileUrl(undefined)).toBeNull();
  });

  it("uses Web Speech for markers without a manifest entry", async () => {
    const files = newFileSpy();
    stubFileAudio(files);
    const web = newWebSpy();
    stubAutoSpeech(web);
    const { narrate, narratorKind } = await import("./narrator.js");
    expect(narratorKind("xx-99")).toBe("web-speech");
    expect(narratorKind(undefined)).toBe("web-speech");
    await expect(narrate("the script", "xx-99")).resolves.toBe("web-speech");
    // No audio element for a marker with no file — speech only.
    expect(files.elements).toHaveLength(0);
    expect(web.spoken).toEqual(["the script"]);
  });

  it("uses Web Speech for file markers when audio elements are missing", async () => {
    const web = newWebSpy();
    stubAutoSpeech(web);
    const { narrate, narratorKind } = await import("./narrator.js");
    expect(narratorKind("la-01")).toBe("web-speech");
    await expect(narrate("the script", "la-01")).resolves.toBe("web-speech");
    expect(web.spoken).toEqual(["the script"]);
  });
});

describe("narration file playback", () => {
  it("loads the marker's file and ends the run when it ends", async () => {
    const files = newFileSpy();
    stubFileAudio(files);
    const { narrate } = await import("./narrator.js");

    let resolved = false;
    const p = narrate("the script", "la-01").then((kind) => {
      resolved = true;
      return kind;
    });
    await waitFor(() => files.elements.length === 1, "audio to load");
    expect(files.elements[0]?.src.endsWith("/narration/la-01.mp3")).toBe(true);
    expect(files.elements[0]?.events).toEqual(["play"]);
    // The run's finish line is the `ended` event: still pending now.
    await new Promise((r) => setTimeout(r, 20));
    expect(resolved).toBe(false);
    files.elements[0]?.end();
    await expect(expectPrompt(p, "file narrate")).resolves.toBe(
      "narration-file",
    );
    expect(resolved).toBe(true);
  });

  it("falls back to Web Speech when the file errors on load", async () => {
    const files = newFileSpy();
    stubFileAudio(files);
    const web = newWebSpy();
    stubAutoSpeech(web);
    const { narrate } = await import("./narrator.js");

    const p = narrate("the script", "la-01");
    await waitFor(() => files.elements.length === 1, "audio to load");
    files.elements[0]?.fail();
    await expect(expectPrompt(p, "fallback narrate")).resolves.toBe(
      "web-speech",
    );
    expect(web.spoken).toEqual(["the script"]);
  });

  it("falls back to Web Speech when play() rejects (no gesture)", async () => {
    const files = newFileSpy();
    files.plays.push(() => Promise.reject(new Error("NotAllowedError")));
    stubFileAudio(files);
    const web = newWebSpy();
    stubAutoSpeech(web);
    const { narrate } = await import("./narrator.js");

    await expect(
      expectPrompt(narrate("the script", "la-01"), "rejected-play narrate"),
    ).resolves.toBe("web-speech");
    expect(files.elements).toHaveLength(1);
    expect(web.spoken).toEqual(["the script"]);
  });

  it("falls back to Web Speech on a mid-play error", async () => {
    const files = newFileSpy();
    stubFileAudio(files);
    const web = newWebSpy();
    stubAutoSpeech(web);
    const { narrate } = await import("./narrator.js");

    const p = narrate("the script", "la-01");
    await waitFor(() => files.elements.length === 1, "audio to load");
    // Playback started fine, then the network dropped mid-clip.
    await new Promise((r) => setTimeout(r, 10));
    files.elements[0]?.fail();
    await expect(expectPrompt(p, "mid-play fallback")).resolves.toBe(
      "web-speech",
    );
    expect(web.spoken).toEqual(["the script"]);
  });

  it("a failed file with no speech engine resolves instead of hanging", async () => {
    const files = newFileSpy();
    stubFileAudio(files);
    const { narrate } = await import("./narrator.js");

    const p = narrate("the script", "la-01");
    await waitFor(() => files.elements.length === 1, "audio to load");
    files.elements[0]?.fail();
    // The fallback speaks nothing (no engine) but still settles the run.
    await expect(expectPrompt(p, "engineless fallback")).resolves.toBe(
      "web-speech",
    );
  });

  it("a failed file with an empty script resolves without speaking", async () => {
    const files = newFileSpy();
    stubFileAudio(files);
    const web = newWebSpy();
    const { utterances } = stubManualSpeech(web);
    const { narrate } = await import("./narrator.js");

    const p = narrate("", "la-01");
    await waitFor(() => files.elements.length === 1, "audio to load");
    files.elements[0]?.fail();
    await expect(expectPrompt(p, "empty fallback")).resolves.toBe(
      "web-speech",
    );
    expect(utterances).toHaveLength(0);
    expect(web.spoken).toEqual([]);
  });

  it("a started clip that never ends still ends the run at the duration cap, without fallback", async () => {
    vi.useFakeTimers();
    try {
      const files = newFileSpy();
      stubFileAudio(files);
      const web = newWebSpy();
      stubManualSpeech(web);
      const { narrate } = await import("./narrator.js");

      const p = narrate("the script", "la-01");
      await vi.advanceTimersByTimeAsync(0);
      expect(files.elements).toHaveLength(1);
      // The clip genuinely starts: `playing` fires and the clock runs.
      files.elements[0]?.firePlaying();
      // A healthy-but-endless clip keeps the clock advancing, so only
      // the duration cap ends the wait — no watchdog, no stall trip —
      // and the cap never doubles the file with a fallback voice.
      for (let t = 0; t < 125000; t += 1000) {
        files.elements[0]?.advance(1);
        await vi.advanceTimersByTimeAsync(1000);
      }
      await expect(p).resolves.toBe("narration-file");
      expect(web.spoken).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a never-starting element fails fast into Web Speech (stall watchdog)", async () => {
    vi.useFakeTimers();
    try {
      const files = newFileSpy();
      stubFileAudio(files);
      const web = newWebSpy();
      stubAutoSpeech(web);
      const { narrate } = await import("./narrator.js");

      const p = narrate("the script", "la-01");
      await vi.advanceTimersByTimeAsync(0);
      expect(files.elements).toHaveLength(1);
      // Granted play(), but the suspended phone element never starts:
      // no `playing`, clock stuck at 0, still paused.
      const el = files.elements[0];
      if (!el) throw new Error("audio never loaded");
      el.paused = true;
      // The watchdog fails the file ~2 s in — long before the ~43 s
      // duration cap — and the Web Speech fallback covers the run.
      await vi.advanceTimersByTimeAsync(2100);
      await expect(p).resolves.toBe("web-speech");
      expect(web.spoken).toEqual(["the script"]);
      expect(el.events).toEqual(["play", "pause"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a started-then-frozen clip ends the run instead of holding it silent", async () => {
    vi.useFakeTimers();
    try {
      const files = newFileSpy();
      stubFileAudio(files);
      const web = newWebSpy();
      stubManualSpeech(web);
      const { narrate } = await import("./narrator.js");

      const p = narrate("the script", "la-01");
      await vi.advanceTimersByTimeAsync(0);
      files.elements[0]?.firePlaying();
      files.elements[0]?.advance(2);
      // Freeze: no further clock progress. ~4 s later the stall monitor
      // ends the wait as ended — the file already sounded, so no
      // fallback voice doubles it, and the run never rides to the cap.
      await vi.advanceTimersByTimeAsync(5000);
      await expect(p).resolves.toBe("narration-file");
      expect(web.spoken).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a genuinely playing file never trips the watchdog", async () => {
    vi.useFakeTimers();
    try {
      const files = newFileSpy();
      stubFileAudio(files);
      const web = newWebSpy();
      stubManualSpeech(web);
      const { narrate } = await import("./narrator.js");

      const p = narrate("the script", "la-01");
      await vi.advanceTimersByTimeAsync(0);
      // Real playback state without the event: clock running, unpaused.
      const el = files.elements[0];
      if (!el) throw new Error("audio never loaded");
      el.currentTime = 1.5;
      await vi.advanceTimersByTimeAsync(10000);
      // Still the file's run: no fallback, no resolve — then `ended`.
      expect(web.spoken).toEqual([]);
      el.end();
      await expect(p).resolves.toBe("narration-file");
      expect(web.spoken).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("narration stop (generation token)", () => {
  it("stops a file run mid-play: audio pauses, no fallback, prompt resolve", async () => {
    const files = newFileSpy();
    stubFileAudio(files);
    const web = newWebSpy();
    stubManualSpeech(web);
    const { narrate, stopNarration } = await import("./narrator.js");

    const p = narrate("the script", "la-01");
    await waitFor(() => files.elements.length === 1, "audio to load");
    stopNarration();
    await expect(expectPrompt(p, "stopped file narrate")).resolves.toBe(
      "narration-file",
    );
    expect(files.elements[0]?.events).toEqual(["play", "pause"]);
    // The dead run falls back to nothing over the next run's voice.
    expect(web.spoken).toEqual([]);
    // A late `ended` racing the stop is already settled: still silent.
    files.elements[0]?.end();
    await new Promise((r) => setTimeout(r, 20));
    expect(web.spoken).toEqual([]);
  });

  it("two sequential narrations produce exactly one active voice", async () => {
    const files = newFileSpy();
    stubFileAudio(files);
    const { narrate, stopNarration } = await import("./narrator.js");

    const p1 = narrate("dead run script", "la-01");
    await waitFor(() => files.elements.length === 1, "first audio");
    stopNarration();
    await expectPrompt(p1, "stale narrate");
    // One shared element across runs: the restart replays it instead of
    // building a second element.
    const p2 = narrate("new run script", "la-01");
    const plays = (): number =>
      files.elements[0]?.events.filter((e) => e === "play").length ?? 0;
    await waitFor(() => plays() === 2, "restart play");
    expect(files.elements).toHaveLength(1);
    files.elements[0]?.end();
    await expect(expectPrompt(p2, "restart narrate")).resolves.toBe(
      "narration-file",
    );
    expect(files.elements[0]?.events).toEqual(["play", "pause", "play"]);
  });

  it("stays silent when a stopped file errors (no fallback speech)", async () => {
    const files = newFileSpy();
    stubFileAudio(files);
    const web = newWebSpy();
    stubManualSpeech(web);
    const { narrate, stopNarration } = await import("./narrator.js");

    const p = narrate("dead run script", "la-01");
    await waitFor(() => files.elements.length === 1, "audio to load");
    stopNarration();
    files.elements[0]?.fail();
    await expect(expectPrompt(p, "stale failed narrate")).resolves.toBe(
      "narration-file",
    );
    expect(web.spoken).toEqual([]);
  });

  it("a play() grant racing a stop re-pauses the stale starter", async () => {
    const grant = deferred<void>();
    const files = newFileSpy();
    files.plays.push(() => grant.promise);
    stubFileAudio(files);
    const web = newWebSpy();
    stubManualSpeech(web);
    const { narrate, stopNarration } = await import("./narrator.js");

    const p = narrate("the script", "la-01");
    await waitFor(() => files.elements.length === 1, "audio to load");
    stopNarration();
    // The grant lands after the stop: the stale element never sounds.
    grant.resolve();
    await expect(expectPrompt(p, "grant-race narrate")).resolves.toBe(
      "narration-file",
    );
    await waitFor(
      () => (files.elements[0]?.events.length ?? 0) >= 3,
      "stale re-pause",
    );
    expect(files.elements[0]?.events).toEqual(["play", "pause", "pause"]);
    expect(web.spoken).toEqual([]);
  });

  it("a second file run without a stop silences the first, no fallback", async () => {
    const files = newFileSpy();
    stubFileAudio(files);
    const web = newWebSpy();
    stubManualSpeech(web);
    const { narrate } = await import("./narrator.js");

    // Contract-violating overlap (callers stop first): the orphan must
    // still never play over the newer run, nor fall back to speech.
    const p1 = narrate("orphaned script", "la-01");
    await waitFor(() => files.elements.length === 1, "first audio");
    const p2 = narrate("new run script", "la-01");
    const plays = (): number =>
      files.elements[0]?.events.filter((e) => e === "play").length ?? 0;
    await waitFor(() => plays() === 2, "second play");
    // One shared element: the orphan is paused, then the newer run
    // replays the same element from the clip's head.
    expect(files.elements).toHaveLength(1);
    expect(files.elements[0]?.events).toEqual(["play", "pause", "play"]);
    await expectPrompt(p1, "orphaned narrate");
    files.elements[0]?.end();
    await expect(expectPrompt(p2, "superseding narrate")).resolves.toBe(
      "narration-file",
    );
    expect(web.spoken).toEqual([]);
  });

  it("quitting mid-run stops a Web Speech voice and resolves it", async () => {
    const web = newWebSpy();
    stubManualSpeech(web);
    const { narrate, stopNarration } = await import("./narrator.js");

    // Marker with no file: Web Speech path, utterance never ends on its
    // own (worst case: an Android build where cancel fires no event).
    const p = narrate("the script", "xx-99");
    await waitFor(() => web.spoken.length === 1, "speech to start");
    stopNarration();
    await expectPrompt(p, "stopped web narrate");
    expect(web.cancelled).toBeGreaterThanOrEqual(1);
  });
});

describe("narration gesture priming (shared element)", () => {
  it("primes the marker's file in the tap: one play, paused back at 0", async () => {
    const files = newFileSpy();
    stubFileAudio(files);
    const { primeNarration } = await import("./narrator.js");

    primeNarration("la-01");
    expect(files.elements).toHaveLength(1);
    const el = files.elements[0];
    if (!el) throw new Error("prime created no element");
    expect(el.src.endsWith("/narration/la-01.mp3")).toBe(true);
    expect(el.events).toEqual(["play", "pause"]);
    expect(el.paused).toBe(true);
    expect(el.currentTime).toBe(0);
  });

  it("reuses the one shared element across priming and runs", async () => {
    const files = newFileSpy();
    stubFileAudio(files);
    const { narrate, primeNarration, stopNarration } =
      await import("./narrator.js");
    const plays = (): number =>
      files.elements[0]?.events.filter((e) => e === "play").length ?? 0;

    primeNarration("la-01");
    const p1 = narrate("first run script", "la-01");
    await waitFor(() => plays() === 2, "first run play");
    files.elements[0]?.end();
    await expect(expectPrompt(p1, "first primed narrate")).resolves.toBe(
      "narration-file",
    );
    stopNarration();
    primeNarration("la-01");
    const p2 = narrate("second run script", "la-01");
    await waitFor(() => plays() === 4, "second run play");
    files.elements[0]?.end();
    await expect(expectPrompt(p2, "second primed narrate")).resolves.toBe(
      "narration-file",
    );
    // Prime, run, prime, run — still a single audio element.
    expect(files.elements).toHaveLength(1);
    expect(files.elements[0]?.events).toEqual([
      "play",
      "pause",
      "play",
      "pause",
      "play",
      "pause",
      "play",
    ]);
  });

  it("priming a file marker also unlocks the speech fallback in the tap", async () => {
    const files = newFileSpy();
    stubFileAudio(files);
    const web = newWebSpy();
    stubAutoSpeech(web);
    const { primeNarration } = await import("./narrator.js");

    primeNarration("la-01");
    expect(files.elements).toHaveLength(1);
    // One silent empty utterance per tap: engine activity that unlocks
    // the fallback on Samsung builds, nothing audible.
    expect(web.spoken).toEqual([""]);
  });

  it("priming without a file unlocks speech but builds no element", async () => {
    const files = newFileSpy();
    stubFileAudio(files);
    const web = newWebSpy();
    stubAutoSpeech(web);
    const { narrate, primeNarration } = await import("./narrator.js");

    primeNarration("xx-99");
    primeNarration(undefined);
    expect(files.elements).toHaveLength(0);
    // No file to bless — but the fallback unlock still runs, since a
    // file-less run IS the fallback.
    expect(web.spoken).toEqual(["", ""]);
    await expect(narrate("the script", "xx-99")).resolves.toBe("web-speech");
    expect(files.elements).toHaveLength(0);
    expect(web.spoken).toEqual(["", "", "the script"]);
  });

  it("a primed run never re-sets src; a new marker re-points it once", async () => {
    const files = newFileSpy();
    stubFileAudio(files);
    const { narrate, primeNarration, stopNarration } =
      await import("./narrator.js");

    primeNarration("la-01");
    const el = files.elements[0];
    if (!el) throw new Error("prime created no element");
    let srcSets = 0;
    let current = el.src;
    Object.defineProperty(el, "src", {
      configurable: true,
      get: () => current,
      set: (v: string) => {
        srcSets++;
        current = v;
      },
    });
    const plays = (): number =>
      el.events.filter((e) => e === "play").length;
    const p1 = narrate("first run script", "la-01");
    await waitFor(() => plays() === 2, "run play");
    // The tap already pointed the element at this clip: the run's start
    // touches nothing, keeping the primed state strict Chrome needs.
    expect(srcSets).toBe(0);
    expect(current.endsWith("/narration/la-01.mp3")).toBe(true);
    el.end();
    await expect(expectPrompt(p1, "primed narrate")).resolves.toBe(
      "narration-file",
    );
    // A different marker's clip re-points the shared element exactly once.
    stopNarration();
    const p2 = narrate("other marker script", "tx-08");
    await waitFor(() => plays() === 3, "second play");
    expect(srcSets).toBe(1);
    expect(current.endsWith("/narration/tx-08.mp3")).toBe(true);
    el.end();
    await expect(expectPrompt(p2, "repointed narrate")).resolves.toBe(
      "narration-file",
    );
  });

  it("stopNarration pauses and resets the primed element", async () => {
    const files = newFileSpy();
    stubFileAudio(files);
    const { primeNarration, stopNarration } = await import("./narrator.js");

    primeNarration("la-01");
    const el = files.elements[0];
    if (!el) throw new Error("prime created no element");
    // Simulate a prime whose play actually sounded a moment.
    el.currentTime = 3;
    el.paused = false;
    stopNarration();
    expect(el.paused).toBe(true);
    expect(el.currentTime).toBe(0);
    expect(el.events).toEqual(["play", "pause", "pause"]);
  });
});

describe("narration length estimate (run sizing)", () => {
  it("sizes file-less runs from the word count, clamped only by the backstop", async () => {
    const { estimateNarrationS } = await import("./narrator.js");
    const words = (n: number): string =>
      Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
    // No 35 s clamp: long stories size past it, up to the 75 s backstop.
    expect(estimateNarrationS(words(75))).toBeCloseTo(75 / 2.75, 9);
    expect(estimateNarrationS(words(100))).toBeCloseTo(100 / 2.75, 9);
    expect(estimateNarrationS(words(200))).toBeCloseTo(200 / 2.75, 9);
    expect(estimateNarrationS(words(300))).toBe(75);
    // Short stories end the run short — with a playable minimum.
    expect(estimateNarrationS(words(40))).toBeCloseTo(40 / 2.75, 9);
    expect(estimateNarrationS(words(15))).toBe(8);
    expect(estimateNarrationS("")).toBe(8);
    expect(estimateNarrationS("   ")).toBe(8);
    // Unknown markers and missing ids have no file: word-based too.
    expect(estimateNarrationS(words(100), "xx-99")).toBeCloseTo(100 / 2.75, 9);
    expect(estimateNarrationS(words(100), undefined)).toBeCloseTo(100 / 2.75, 9);
  });

  it("sizes file runs from the manifest duration plus a short tail", async () => {
    const { estimateNarrationS, narrationDurationS } =
      await import("./narrator.js");
    // ms-09 (Bluff Park, Natchez): the 43.01 s file that used to cut off.
    expect(narrationDurationS("ms-09")).toBe(43.01);
    expect(narrationDurationS("xx-99")).toBeNull();
    expect(narrationDurationS(undefined)).toBeNull();
    const words = (n: number): string =>
      Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
    // The file's real length wins over the word count, whatever it says.
    expect(estimateNarrationS(words(10), "ms-09")).toBe(45.01);
    expect(estimateNarrationS(words(114), "ms-09")).toBe(45.01);
    expect(estimateNarrationS(words(200), "ms-09")).toBe(45.01);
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

describe("web-speech cancel separation (Android swallow)", () => {
  it("an idle engine is never cancelled and chunk 1 speaks at once", async () => {
    const web = newStatefulSpy();
    stubStatefulSpeech(web, IDLE_ENGINE);
    const { narrate } = await import("./narrator.js");

    const p = narrate("the script", "xx-99");
    // No cancel, no gap: chunk 1 speaks on the narrate stack itself.
    expect(web.cancelled).toBe(0);
    expect(web.utterances).toHaveLength(1);
    expect(web.utterances[0]?.text).toBe("the script");
    web.utterances[0]?.onend?.();
    await expect(expectPrompt(p, "idle narrate")).resolves.toBe("web-speech");
  });

  it("a busy engine is cancelled first and chunk 1 waits out the gap", async () => {
    vi.useFakeTimers();
    try {
      const web = newStatefulSpy();
      stubStatefulSpeech(web, {
        speaking: true,
        pending: false,
        paused: false,
      });
      const { narrate, SPEECH_CANCEL_GAP_MS } = await import("./narrator.js");
      expect(SPEECH_CANCEL_GAP_MS).toBe(100);

      const p = narrate("the script", "xx-99");
      await vi.advanceTimersByTimeAsync(0);
      expect(web.cancelled).toBe(1);
      // Still inside the swallow window: nothing spoken yet.
      expect(web.utterances).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(SPEECH_CANCEL_GAP_MS);
      expect(web.utterances).toHaveLength(1);
      expect(web.utterances[0]?.text).toBe("the script");
      web.utterances[0]?.onend?.();
      await expect(p).resolves.toBe("web-speech");
    } finally {
      vi.useRealTimers();
    }
  });

  it("an engine without readable state keeps the historical cancel", async () => {
    // Today's stub shape (no speaking/pending/paused): cancel as before,
    // with chunk 1 deferred past the swallow window.
    const web = newWebSpy();
    stubAutoSpeech(web);
    const { narrate } = await import("./narrator.js");

    const p = narrate("the script", "xx-99");
    await waitFor(() => web.spoken.length === 1, "deferred first chunk");
    expect(web.cancelled).toBe(1);
    await expect(expectPrompt(p, "legacy narrate")).resolves.toBe(
      "web-speech",
    );
  });
});

describe("web-speech start watchdog", () => {
  it("retries an eventless chunk 1 once, then ends the run anyway", async () => {
    vi.useFakeTimers();
    try {
      const web = newStatefulSpy();
      stubStatefulSpeech(web, IDLE_ENGINE);
      const { narrate, SPEECH_START_WATCHDOG_MS } =
        await import("./narrator.js");
      expect(SPEECH_START_WATCHDOG_MS).toBe(1500);

      const p = narrate("the script", "xx-99");
      await vi.advanceTimersByTimeAsync(0);
      expect(web.utterances).toHaveLength(1);
      // Chunk 1 swallowed — no event within the watchdog: one retry.
      await vi.advanceTimersByTimeAsync(SPEECH_START_WATCHDOG_MS);
      expect(web.utterances).toHaveLength(2);
      expect(web.utterances[1]?.text).toBe("the script");
      // The retry swallowed too: the queue advances instead of hanging.
      await vi.advanceTimersByTimeAsync(SPEECH_START_WATCHDOG_MS);
      await expect(p).resolves.toBe("web-speech");
      expect(web.utterances).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("an onstart disarms the watchdog for a long chunk", async () => {
    vi.useFakeTimers();
    try {
      const web = newStatefulSpy();
      stubStatefulSpeech(web, IDLE_ENGINE);
      const { narrate, SPEECH_START_WATCHDOG_MS } =
        await import("./narrator.js");

      const p = narrate("the script", "xx-99");
      await vi.advanceTimersByTimeAsync(0);
      // Audibly started: no retry no matter how long the chunk runs.
      web.utterances[0]?.onstart?.();
      await vi.advanceTimersByTimeAsync(SPEECH_START_WATCHDOG_MS * 3);
      expect(web.utterances).toHaveLength(1);
      web.utterances[0]?.onend?.();
      await expect(p).resolves.toBe("web-speech");
      expect(web.utterances).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a late event from a dead attempt never double-advances", async () => {
    vi.useFakeTimers();
    try {
      const web = newStatefulSpy();
      stubStatefulSpeech(web, IDLE_ENGINE);
      const { narrate, SPEECH_START_WATCHDOG_MS } =
        await import("./narrator.js");
      // Two chunks that never pack together (101 + 1 + 101 > 180).
      const s1 = `${"W".repeat(100)}.`;
      const s2 = `${"V".repeat(100)}.`;

      const p = narrate(`${s1} ${s2}`, "xx-99");
      await vi.advanceTimersByTimeAsync(0);
      expect(web.utterances).toHaveLength(1);
      // Chunk 1 swallowed: the watchdog retries it.
      await vi.advanceTimersByTimeAsync(SPEECH_START_WATCHDOG_MS);
      expect(web.utterances).toHaveLength(2);
      // The swallowed attempt's engine event arrives late: ignored — the
      // queue must not skip ahead to chunk 2 on it.
      web.utterances[0]?.onend?.();
      await vi.advanceTimersByTimeAsync(0);
      expect(web.utterances).toHaveLength(2);
      // The live retry ends normally: chunk 2 speaks next, unskipped.
      web.utterances[1]?.onend?.();
      await vi.advanceTimersByTimeAsync(0);
      expect(web.utterances).toHaveLength(3);
      expect(web.utterances[2]?.text).toBe(s2);
      // Chunk 2 swallowed twice: retried once, then the run still ends.
      await vi.advanceTimersByTimeAsync(SPEECH_START_WATCHDOG_MS);
      expect(web.utterances).toHaveLength(4);
      expect(web.utterances[3]?.text).toBe(s2);
      await vi.advanceTimersByTimeAsync(SPEECH_START_WATCHDOG_MS);
      await expect(p).resolves.toBe("web-speech");
    } finally {
      vi.useRealTimers();
    }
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

  it("speaks chunk 1 at once on the default voice when voices resolve late", async () => {
    const google = googleUs();
    let list: SpeechSynthesisVoice[] = [];
    const handlers: Array<() => void> = [];
    const utterances: Array<{
      text: string;
      voice: unknown;
      onend: (() => void) | null;
      onerror: (() => void) | null;
    }> = [];
    vi.stubGlobal("speechSynthesis", {
      cancel: vi.fn(),
      speak: vi.fn((u) => utterances.push(u)),
      getVoices: () => list,
      addEventListener: vi.fn((_t: string, h: () => void) => {
        handlers.push(h);
      }),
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
    const p = narrate(CHUNK_TRIO, "xx-99");
    // Chunk 1 speaks immediately — before any voiceschanged — on the
    // engine default voice.
    await waitFor(() => utterances.length === 1, "first chunk");
    expect(utterances[0]?.voice).toBeUndefined();
    // Voices land while chunk 1 speaks; chunks 2+ use the resolved one.
    list = [samsung(), google];
    for (const h of handlers.splice(0)) h();
    await new Promise((r) => setTimeout(r, 0));
    utterances[0]?.onend?.();
    await waitFor(() => utterances.length === 2, "second chunk");
    expect(utterances[1]?.voice).toBe(google);
    utterances[1]?.onend?.();
    await waitFor(() => utterances.length === 3, "third chunk");
    expect(utterances[2]?.voice).toBe(google);
    utterances[2]?.onend?.();
    await expectPrompt(p, "late-voice narrate");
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

describe("narration network silence", () => {
  it("file playback makes zero fetch calls (no per-play cloud)", async () => {
    const files = newFileSpy();
    stubFileAudio(files);
    const fetches: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        fetches.push(String(url));
        throw new Error("narration must not fetch");
      }),
    );
    const { narrate } = await import("./narrator.js");

    const p = narrate("the script", "la-01");
    await waitFor(() => files.elements.length === 1, "audio to load");
    files.elements[0]?.end();
    await expectPrompt(p, "silent file narrate");
    // The clip loads through the media element, never through code —
    // no per-play synthesis, no quota call, no fetch at all.
    expect(fetches).toEqual([]);
  });
});
