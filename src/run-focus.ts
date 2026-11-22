/**
 * Run focus: while a runner attempt is playing, the game is the only thing
 * in focus. Fullscreen API on the game panel when the browser grants it
 * (run start is a user gesture, so it usually succeeds); otherwise a
 * scroll-and-focus fallback — center the box, hold it there across
 * resizes, lock page scroll — which also covers iPhone Safari, where
 * element fullscreen does not exist.
 *
 * Released when the attempt ends (crash, pass, or fail) or the player quits;
 * the retry button re-engages it as a fresh user gesture.
 */

export type RunFocusMode = "fullscreen" | "fallback";

/** Class held on <html> while the fallback keeps the run box centered. */
export const RUN_FOCUS_LOCK_CLASS = "run-focus-lock";

export interface RunFocus {
  /** Current mode. Flips to "fallback" if fullscreen is lost mid-run (Esc). */
  mode: RunFocusMode;
  /** True once release() has run. */
  readonly done: boolean;
  /** Re-center the box (fallback only — a no-op in fullscreen). */
  recenter(): void;
  /** Exit fullscreen / drop the scroll lock, remove listeners. Idempotent. */
  release(): void;
}

/**
 * Take over the screen for a run attempt. Resolves fullscreen when the
 * browser grants it, fallback otherwise (missing API, disabled, denied).
 * Never rejects: a denied request is a normal fallback, not an error.
 */
export async function enterRunFocus(box: HTMLElement, doc: Document): Promise<RunFocus> {
  const canFullscreen =
    doc.fullscreenEnabled !== false && typeof box.requestFullscreen === "function";
  if (canFullscreen) {
    try {
      await box.requestFullscreen();
      return trackFullscreen(box, doc);
    } catch {
      // Denied or unavailable — fall through to the scroll-and-focus path.
    }
  }
  return engageFallback(box, doc);
}

function trackFullscreen(box: HTMLElement, doc: Document): RunFocus {
  let done = false;
  let fallback: RunFocus | null = null;
  const onChange = (): void => {
    if (done) return;
    if (doc.fullscreenElement === box) return;
    // Lost fullscreen mid-run (Esc, OS gesture): hold the run with fallback.
    if (!fallback) fallback = engageFallback(box, doc);
    focus.mode = "fallback";
  };
  const focus: RunFocus = {
    mode: "fullscreen",
    get done(): boolean {
      return done;
    },
    recenter: (): void => {
      fallback?.recenter();
    },
    release: (): void => {
      if (done) return;
      done = true;
      doc.removeEventListener("fullscreenchange", onChange);
      fallback?.release();
      fallback = null;
      if (doc.fullscreenElement) {
        try {
          const out = doc.exitFullscreen() as unknown;
          if (out && typeof (out as Promise<void>).catch === "function") {
            (out as Promise<void>).catch(() => {});
          }
        } catch {
          // Already out — nothing to do.
        }
      }
    },
  };
  doc.addEventListener("fullscreenchange", onChange);
  return focus;
}

/**
 * Fallback: scroll the box to the center of the viewport, move keyboard
 * focus onto it, and lock user page scroll until release() so the page
 * cannot drift away mid-run. Exported for tests and the Esc-drop path.
 */
export function engageFallback(box: HTMLElement, doc: Document): RunFocus {
  let done = false;
  const el = doc.documentElement;
  const view = doc.defaultView;
  box.setAttribute("tabindex", "-1");
  const recenter = (): void => {
    if (done) return;
    try {
      box.scrollIntoView({ block: "center", behavior: "auto" });
    } catch {
      // Very old engines — the lock still holds whatever is on screen.
    }
  };
  const onResize = (): void => {
    recenter();
  };
  // Scroll first, then lock: the lock stops user scrolling, not the
  // programmatic centering above, but this order reads correctly anyway.
  recenter();
  try {
    box.focus({ preventScroll: true });
  } catch {
    try {
      box.focus();
    } catch {
      // Focus is best-effort; scroll + lock already hold the run.
    }
  }
  el?.classList.add(RUN_FOCUS_LOCK_CLASS);
  view?.addEventListener("resize", onResize);
  view?.addEventListener("orientationchange", onResize);
  return {
    mode: "fallback",
    get done(): boolean {
      return done;
    },
    recenter,
    release: (): void => {
      if (done) return;
      done = true;
      view?.removeEventListener("resize", onResize);
      view?.removeEventListener("orientationchange", onResize);
      el?.classList.remove(RUN_FOCUS_LOCK_CLASS);
      if (doc.activeElement === box) {
        try {
          box.blur();
        } catch {
          // Element may already be detached — focus drops to body anyway.
        }
      }
    },
  };
}
