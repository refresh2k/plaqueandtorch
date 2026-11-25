import { describe, expect, it } from "vitest";
import {
  engageFallback,
  enterRunFocus,
  releaseRunFocusThenScroll,
  RUN_FOCUS_LOCK_CLASS,
} from "./run-focus.js";

/**
 * The repo suite runs in Node with no DOM library, so these tests drive
 * the module through minimal fakes cast to the DOM types. The module only
 * touches the faked surface, which mirrors the real Fullscreen/scroll/focus
 * APIs it uses in the browser.
 */

type Listener = () => void;

interface FakeBox {
  calls: string[];
  requestFullscreen?: () => Promise<void> | void;
  scrollIntoView: (options?: { block?: string; behavior?: string }) => void;
  focus: (options?: { preventScroll?: boolean }) => void;
  blur: () => void;
  setAttribute: (name: string, value: string) => void;
}

interface FakeDoc {
  calls: string[];
  fullscreenEnabled: boolean;
  fullscreenElement: unknown;
  activeElement: unknown;
  classes: Set<string>;
  listeners: Map<string, Set<Listener>>;
  viewListeners: Map<string, Set<Listener>>;
  exitFullscreen: () => Promise<void>;
  documentElement: {
    classList: {
      add: (c: string) => void;
      remove: (c: string) => void;
      contains: (c: string) => boolean;
    };
  };
  defaultView: {
    addEventListener: (type: string, fn: Listener) => void;
    removeEventListener: (type: string, fn: Listener) => void;
  } | null;
  addEventListener: (type: string, fn: Listener) => void;
  removeEventListener: (type: string, fn: Listener) => void;
  fire: (type: string) => void;
  fireView: (type: string) => void;
}

function fakeBox(mode: "grant" | "deny" | "missing" | "throw" | "void" = "grant"): FakeBox {
  const calls: string[] = [];
  const box: FakeBox = {
    calls,
    scrollIntoView: (options) => {
      calls.push(`scrollIntoView:${options?.block ?? ""},${options?.behavior ?? ""}`);
    },
    focus: (options) => {
      calls.push(`focus:${options?.preventScroll ?? "plain"}`);
    },
    blur: () => {
      calls.push("blur");
    },
    setAttribute: (name, value) => {
      calls.push(`setAttribute:${name}=${value}`);
    },
  };
  if (mode === "grant") {
    box.requestFullscreen = () => {
      calls.push("requestFullscreen");
      return Promise.resolve();
    };
  } else if (mode === "deny") {
    box.requestFullscreen = () => {
      calls.push("requestFullscreen");
      return Promise.reject(new Error("denied by test"));
    };
  } else if (mode === "throw") {
    box.requestFullscreen = () => {
      calls.push("requestFullscreen");
      throw new Error("sync throw");
    };
  } else if (mode === "void") {
    box.requestFullscreen = () => {
      calls.push("requestFullscreen");
    };
  }
  return box;
}

function fakeDoc(fullscreenEnabled = true): FakeDoc {
  const calls: string[] = [];
  const classes = new Set<string>();
  const listeners = new Map<string, Set<Listener>>();
  const viewListeners = new Map<string, Set<Listener>>();
  const doc: FakeDoc = {
    calls,
    fullscreenEnabled,
    fullscreenElement: null,
    activeElement: null,
    classes,
    listeners,
    viewListeners,
    exitFullscreen: () => {
      calls.push("exitFullscreen");
      doc.fullscreenElement = null;
      return Promise.resolve();
    },
    documentElement: {
      classList: {
        add: (c) => {
          classes.add(c);
        },
        remove: (c) => {
          classes.delete(c);
        },
        contains: (c) => classes.has(c),
      },
    },
    defaultView: {
      addEventListener: (type, fn) => {
        let set = viewListeners.get(type);
        if (!set) {
          set = new Set();
          viewListeners.set(type, set);
        }
        set.add(fn);
      },
      removeEventListener: (type, fn) => {
        viewListeners.get(type)?.delete(fn);
      },
    },
    addEventListener: (type, fn) => {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener: (type, fn) => {
      listeners.get(type)?.delete(fn);
    },
    fire: (type) => {
      for (const fn of [...(listeners.get(type) ?? [])]) fn();
    },
    fireView: (type) => {
      for (const fn of [...(viewListeners.get(type) ?? [])]) fn();
    },
  };
  return doc;
}

const asBox = (b: FakeBox): HTMLElement => b as unknown as HTMLElement;
const asDoc = (d: FakeDoc): Document => d as unknown as Document;

function fallbackHeld(box: FakeBox, doc: FakeDoc): void {
  expect(box.calls).toContain("setAttribute:tabindex=-1");
  expect(box.calls).toContain("scrollIntoView:center,auto");
  expect(box.calls).toContain("focus:true");
  expect(doc.classes.has(RUN_FOCUS_LOCK_CLASS)).toBe(true);
  expect(doc.viewListeners.get("resize")?.size).toBe(1);
  expect(doc.viewListeners.get("orientationchange")?.size).toBe(1);
}

function fallbackReleased(box: FakeBox, doc: FakeDoc): void {
  expect(doc.classes.has(RUN_FOCUS_LOCK_CLASS)).toBe(false);
  expect(doc.viewListeners.get("resize")?.size ?? 0).toBe(0);
  expect(doc.viewListeners.get("orientationchange")?.size ?? 0).toBe(0);
  void box;
}

describe("enterRunFocus", () => {
  it("goes fullscreen when the browser grants it, exits on release", async () => {
    const box = fakeBox("grant");
    const doc = fakeDoc();
    const focus = await enterRunFocus(asBox(box), asDoc(doc));
    expect(focus.mode).toBe("fullscreen");
    expect(box.calls).toContain("requestFullscreen");
    expect(doc.classes.has(RUN_FOCUS_LOCK_CLASS)).toBe(false);

    doc.fullscreenElement = asBox(box);
    focus.release();
    expect(focus.done).toBe(true);
    expect(doc.calls).toContain("exitFullscreen");
    expect(doc.listeners.get("fullscreenchange")?.size ?? 0).toBe(0);
  });

  it("skips fullscreen for fallback when the option disallows it", async () => {
    const box = fakeBox("grant");
    const doc = fakeDoc();
    const focus = await enterRunFocus(asBox(box), asDoc(doc), {
      allowFullscreen: false,
    });
    expect(focus.mode).toBe("fallback");
    expect(box.calls).not.toContain("requestFullscreen");
    fallbackHeld(box, doc);
    focus.release();
    fallbackReleased(box, doc);
  });

  it("falls back to scroll-and-focus when fullscreen is denied", async () => {
    const box = fakeBox("deny");
    const doc = fakeDoc();
    const focus = await enterRunFocus(asBox(box), asDoc(doc));
    expect(focus.mode).toBe("fallback");
    fallbackHeld(box, doc);
    focus.release();
    fallbackReleased(box, doc);
  });

  it("falls back when the Fullscreen API is missing (iPhone Safari)", async () => {
    const box = fakeBox("missing");
    const doc = fakeDoc();
    const focus = await enterRunFocus(asBox(box), asDoc(doc));
    expect(focus.mode).toBe("fallback");
    fallbackHeld(box, doc);
    focus.release();
    fallbackReleased(box, doc);
  });

  it("falls back without asking when fullscreen is disabled", async () => {
    const box = fakeBox("grant");
    const doc = fakeDoc(false);
    const focus = await enterRunFocus(asBox(box), asDoc(doc));
    expect(focus.mode).toBe("fallback");
    expect(box.calls).not.toContain("requestFullscreen");
    fallbackHeld(box, doc);
    focus.release();
  });

  it("falls back when requestFullscreen throws synchronously", async () => {
    const box = fakeBox("throw");
    const doc = fakeDoc();
    const focus = await enterRunFocus(asBox(box), asDoc(doc));
    expect(focus.mode).toBe("fallback");
    fallbackHeld(box, doc);
    focus.release();
  });

  it("drops to fallback when fullscreen is lost mid-run (Esc)", async () => {
    const box = fakeBox("grant");
    const doc = fakeDoc();
    const focus = await enterRunFocus(asBox(box), asDoc(doc));
    expect(focus.mode).toBe("fullscreen");

    // Browser exits fullscreen out from under the run; the change event
    // reports no fullscreen element.
    doc.fullscreenElement = null;
    doc.fire("fullscreenchange");
    expect(focus.mode).toBe("fallback");
    fallbackHeld(box, doc);

    // Staying on the fullscreen element is not a loss.
    const box2 = fakeBox("grant");
    const doc2 = fakeDoc();
    const focus2 = await enterRunFocus(asBox(box2), asDoc(doc2));
    doc2.fullscreenElement = asBox(box2);
    doc2.fire("fullscreenchange");
    expect(focus2.mode).toBe("fullscreen");
    expect(doc2.classes.has(RUN_FOCUS_LOCK_CLASS)).toBe(false);

    focus.release();
    focus2.release();
    fallbackReleased(box, doc);
    expect(doc2.calls).toContain("exitFullscreen");
  });

  it("release is idempotent and recenter stops after release", async () => {
    const box = fakeBox("missing");
    const doc = fakeDoc();
    const focus = await enterRunFocus(asBox(box), asDoc(doc));
    const scrollsBefore = box.calls.filter((c) => c.startsWith("scrollIntoView")).length;
    focus.recenter();
    expect(box.calls.filter((c) => c.startsWith("scrollIntoView")).length).toBe(
      scrollsBefore + 1,
    );
    focus.release();
    focus.release();
    focus.recenter();
    doc.fireView("resize");
    expect(box.calls.filter((c) => c.startsWith("scrollIntoView")).length).toBe(
      scrollsBefore + 1,
    );
    fallbackReleased(box, doc);
  });

  it("recenters the box on viewport resize while the fallback holds", async () => {
    const box = fakeBox("missing");
    const doc = fakeDoc();
    const focus = await enterRunFocus(asBox(box), asDoc(doc));
    const scrollsBefore = box.calls.filter((c) => c.startsWith("scrollIntoView")).length;
    doc.fireView("resize");
    doc.fireView("orientationchange");
    expect(box.calls.filter((c) => c.startsWith("scrollIntoView")).length).toBe(
      scrollsBefore + 2,
    );
    focus.release();
  });

  it("returns focus to the page on release when the box held it", async () => {
    const box = fakeBox("missing");
    const doc = fakeDoc();
    const focus = await enterRunFocus(asBox(box), asDoc(doc));
    doc.activeElement = asBox(box);
    focus.release();
    expect(box.calls).toContain("blur");
  });
});

describe("engageFallback", () => {
  it("centers, focuses, and locks without touching fullscreen", () => {
    const box = fakeBox("missing");
    const doc = fakeDoc();
    const focus = engageFallback(asBox(box), asDoc(doc));
    expect(focus.mode).toBe("fallback");
    expect(focus.done).toBe(false);
    fallbackHeld(box, doc);
    expect(doc.calls).not.toContain("exitFullscreen");
    focus.release();
    expect(focus.done).toBe(true);
    fallbackReleased(box, doc);
  });
});

interface FakeRetry {
  calls: string[];
  isConnected: boolean;
  scrollIntoView: (options?: { block?: string }) => void;
}

function fakeRetry(): FakeRetry {
  const calls: string[] = [];
  return {
    calls,
    isConnected: true,
    scrollIntoView: (options) => {
      calls.push(`scrollIntoView:${options?.block ?? ""}`);
    },
  };
}

const asEl = (r: FakeRetry): HTMLElement => r as unknown as HTMLElement;

/** A fullscreen exit that stays unsettled until the test settles it. */
function deferExit(doc: FakeDoc): void {
  doc.exitFullscreen = () => {
    doc.calls.push("exitFullscreen");
    return new Promise<void>(() => {});
  };
}

function flush(frames: Array<() => void>): void {
  while (frames.length) frames.shift()?.();
}

describe("releaseRunFocusThenScroll", () => {
  it("fullscreen: releases first, scrolls the retry button with block end only after the exit settles", async () => {
    const box = fakeBox("grant");
    const doc = fakeDoc();
    deferExit(doc);
    const focus = await enterRunFocus(asBox(box), asDoc(doc));
    doc.fullscreenElement = asBox(box);
    const retry = fakeRetry();
    const frames: Array<() => void> = [];
    releaseRunFocusThenScroll(focus, asDoc(doc), asEl(retry), {
      nextFrame: (cb) => {
        frames.push(cb);
      },
    });
    // Release ran first and synchronously...
    expect(focus.done).toBe(true);
    expect(doc.calls).toContain("exitFullscreen");
    // ...but nothing scrolls against the unsettled fullscreen layout.
    expect(frames.length).toBe(0);
    expect(retry.calls).toEqual([]);
    // A change event while still fullscreen is not a settle.
    doc.fire("fullscreenchange");
    flush(frames);
    expect(retry.calls).toEqual([]);
    // Exit completes: one frame later the retry button scrolls in.
    doc.fullscreenElement = null;
    doc.fire("fullscreenchange");
    expect(frames.length).toBe(1);
    flush(frames);
    expect(retry.calls).toEqual(["scrollIntoView:end"]);
    // Exactly once: a later event scrolls nothing more.
    doc.fire("fullscreenchange");
    flush(frames);
    expect(retry.calls).toEqual(["scrollIntoView:end"]);
  });

  it("fallback: scrolls after the lock drops and a frame passes", async () => {
    const box = fakeBox("missing");
    const doc = fakeDoc();
    const focus = await enterRunFocus(asBox(box), asDoc(doc));
    expect(focus.mode).toBe("fallback");
    const retry = fakeRetry();
    const frames: Array<() => void> = [];
    releaseRunFocusThenScroll(focus, asDoc(doc), asEl(retry), {
      nextFrame: (cb) => {
        frames.push(cb);
      },
    });
    // Lock dropped synchronously with the release...
    expect(doc.classes.has(RUN_FOCUS_LOCK_CLASS)).toBe(false);
    expect(retry.calls).toEqual([]);
    // ...scroll lands after the frame.
    expect(frames.length).toBe(1);
    flush(frames);
    expect(retry.calls).toEqual(["scrollIntoView:end"]);
  });

  it("no scroll when the view is cleaned up before the exit settles", async () => {
    const box = fakeBox("grant");
    const doc = fakeDoc();
    deferExit(doc);
    const focus = await enterRunFocus(asBox(box), asDoc(doc));
    doc.fullscreenElement = asBox(box);
    const retry = fakeRetry();
    const frames: Array<() => void> = [];
    let cleaned = false;
    releaseRunFocusThenScroll(focus, asDoc(doc), asEl(retry), {
      nextFrame: (cb) => {
        frames.push(cb);
      },
      isCancelled: () => cleaned,
    });
    cleaned = true;
    doc.fullscreenElement = null;
    doc.fire("fullscreenchange");
    flush(frames);
    expect(retry.calls).toEqual([]);
  });

  it("no scroll when the retry button left the document", async () => {
    const box = fakeBox("missing");
    const doc = fakeDoc();
    const focus = await enterRunFocus(asBox(box), asDoc(doc));
    const retry = fakeRetry();
    retry.isConnected = false;
    const frames: Array<() => void> = [];
    releaseRunFocusThenScroll(focus, asDoc(doc), asEl(retry), {
      nextFrame: (cb) => {
        frames.push(cb);
      },
    });
    flush(frames);
    expect(retry.calls).toEqual([]);
  });

  it("bounded timeout reveals the retry row when the exit never settles", async () => {
    const box = fakeBox("grant");
    const doc = fakeDoc();
    deferExit(doc);
    const focus = await enterRunFocus(asBox(box), asDoc(doc));
    doc.fullscreenElement = asBox(box);
    const retry = fakeRetry();
    releaseRunFocusThenScroll(focus, asDoc(doc), asEl(retry), { timeoutMs: 5 });
    expect(retry.calls).toEqual([]);
    await new Promise((r) => setTimeout(r, 30));
    expect(retry.calls).toEqual(["scrollIntoView:end"]);
    // A late settle scrolls nothing more.
    doc.fullscreenElement = null;
    doc.fire("fullscreenchange");
    await new Promise((r) => setTimeout(r, 10));
    expect(retry.calls).toEqual(["scrollIntoView:end"]);
  });

  it("no focus held: reveals after a frame via requestAnimationFrame", () => {
    const doc = fakeDoc();
    const rafQueue: Array<() => void> = [];
    (doc.defaultView as unknown as Record<string, unknown>).requestAnimationFrame =
      (cb: () => void): number => {
        rafQueue.push(cb);
        return rafQueue.length;
      };
    const retry = fakeRetry();
    releaseRunFocusThenScroll(null, asDoc(doc), asEl(retry));
    expect(retry.calls).toEqual([]);
    expect(rafQueue.length).toBe(1);
    flush(rafQueue);
    expect(retry.calls).toEqual(["scrollIntoView:end"]);
  });
});
