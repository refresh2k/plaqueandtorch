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

export interface EnterRunFocusOptions {
  /**
   * False skips the Fullscreen API and takes the scroll-and-focus path
   * even where fullscreen would grant. The desktop run composition sets
   * this: the runner must stay inside the stage frame at the map's size
   * and position, which fullscreen would leave. Defaults to true.
   */
  allowFullscreen?: boolean;
}

/**
 * Take over the screen for a run attempt. Resolves fullscreen when the
 * browser grants it, fallback otherwise (missing API, disabled, denied,
 * or disallowed by options). Never rejects: a denied request is a normal
 * fallback, not an error.
 */
export async function enterRunFocus(
  box: HTMLElement,
  doc: Document,
  opts: EnterRunFocusOptions = {},
): Promise<RunFocus> {
  const canFullscreen =
    opts.allowFullscreen !== false &&
    doc.fullscreenEnabled !== false &&
    typeof box.requestFullscreen === "function";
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

/** Default bound for the fullscreen-exit wait in releaseRunFocusThenScroll. */
export const FOCUS_RELEASE_SETTLE_MS = 500;

export interface FocusReleaseScrollOptions {
  /** Skip the scroll when true at fire time (cleanup / navigate away). */
  isCancelled?: () => boolean;
  /** Max ms to wait for the fullscreen exit before scrolling anyway. */
  timeoutMs?: number;
  /** Frame scheduler; defaults to requestAnimationFrame. Test seam. */
  nextFrame?: (cb: () => void) => void;
}

function defaultNextFrame(doc: Document): (cb: () => void) => void {
  const raf = doc.defaultView?.requestAnimationFrame?.bind(doc.defaultView);
  if (raf) {
    return (cb: () => void): void => {
      raf(() => cb());
    };
  }
  return (cb: () => void): void => {
    setTimeout(cb, 0);
  };
}

/**
 * End-of-run handoff: release the run focus FIRST, then scroll the
 * given element (the retry button) into view with block "end" once the
 * release has actually settled — after the fullscreen exit completes
 * (fullscreenchange with no element left, bounded by timeoutMs), or,
 * where there is no fullscreen to exit, after the scroll-lock class is
 * dropped and a frame has passed. A synchronous scroll runs against
 * fullscreen layout and the browser then restores the pre-run scroll
 * position over it, landing on the panel top with the button off
 * screen; waiting puts the button row on screen instead. Fires at most
 * once; skipped when cancelled or when the target left the document.
 */
export function releaseRunFocusThenScroll(
  focus: RunFocus | null,
  doc: Document,
  target: HTMLElement,
  opts: FocusReleaseScrollOptions = {},
): void {
  try {
    focus?.release();
  } catch {
    // release() is idempotent and never throws in practice.
  }
  const waitsForExit =
    focus !== null && focus.mode === "fullscreen" && doc.fullscreenElement != null;
  const cancelled = opts.isCancelled ?? (() => false);
  const timeoutMs = opts.timeoutMs ?? FOCUS_RELEASE_SETTLE_MS;
  const nextFrame = opts.nextFrame ?? defaultNextFrame(doc);
  let fired = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const fire = (): void => {
    if (fired) return;
    fired = true;
    if (timer !== null) clearTimeout(timer);
    doc.removeEventListener("fullscreenchange", onChange);
    if (cancelled()) return;
    if (target.isConnected === false) return;
    try {
      target.scrollIntoView({ block: "end" });
    } catch {
      // Very old engines — the button is unhidden regardless.
    }
  };
  const onChange = (): void => {
    if (doc.fullscreenElement != null) return;
    nextFrame(fire);
  };
  if (!waitsForExit) {
    nextFrame(fire);
    return;
  }
  doc.addEventListener("fullscreenchange", onChange);
  timer = setTimeout(fire, timeoutMs);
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
