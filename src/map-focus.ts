/**
 * Map-screen page scroll: the map owns the viewport on arrival, and opening
 * a waypoint drawer reveals the whole card (title, details, Light Torch
 * button) with no manual scrolling. The drawer stays anchored to the stage
 * bottom — only the PAGE moves, and only by the minimum delta. A target
 * already fully on screen means zero page movement, so desktop never jumps.
 * Closing the drawer never touches the scroll position.
 */

/** Breathing room left past the card edge when a reveal scroll runs. */
export const MAP_FOCUS_MARGIN_PX = 8;

/** Viewport-relative vertical span (from getBoundingClientRect). */
export interface ViewSpan {
  top: number;
  bottom: number;
}

/** The window surface the scroll helpers need (mocked in tests). */
export type FocusViewport = Pick<Window, "innerHeight" | "scrollBy">;

/**
 * Page delta (+down/−up) that puts the stage top at the viewport top so the
 * map fills the screen on arrival. Zero when the whole stage already fits —
 * mount never yanks a correctly-framed desktop view.
 */
export function stageMountDelta(stage: ViewSpan, viewportH: number): number {
  if (stage.top >= 0 && stage.bottom <= viewportH) return 0;
  return stage.top;
}

/**
 * Page delta that brings the whole drawer card into the viewport. Zero when
 * the card already fits — tapping Next/Previous on desktop stays put. A
 * card taller than the viewport aligns its top (best possible framing).
 */
export function drawerRevealDelta(card: ViewSpan, viewportH: number): number {
  if (card.top >= 0 && card.bottom <= viewportH) return 0;
  if (card.bottom - card.top >= viewportH) return card.top;
  if (card.bottom > viewportH) {
    return card.bottom - viewportH + MAP_FOCUS_MARGIN_PX;
  }
  return card.top - MAP_FOCUS_MARGIN_PX;
}

/** Scroll the page so the map stage owns the viewport (mount only). */
export function scrollStageIntoView(
  stage: HTMLElement,
  win: FocusViewport = window,
): void {
  const r = stage.getBoundingClientRect();
  const dy = stageMountDelta({ top: r.top, bottom: r.bottom }, win.innerHeight);
  if (dy !== 0) win.scrollBy({ top: dy, behavior: "auto" });
}

/**
 * Finish a mount scroll after late layout shifts (font-driven line wraps
 * above the stage can nudge it down a few dozen px after mount). Only ever
 * completes a mount scroll that already ran: skipped on desktop (no mount
 * scroll), after any user scroll (lockedY mismatch), or once the stage
 * unmounts. Never scrolls up — a stage at or above the viewport top already
 * owns the screen. Safe to call from rAF / document.fonts.ready.
 */
export function reassertStageFocus(
  stage: HTMLElement,
  lockedY: number,
  mountScrolled: boolean,
  win: FocusViewport & { readonly scrollY: number } = window,
): void {
  if (!mountScrolled || win.scrollY !== lockedY) return;
  if (!stage.isConnected) return;
  const top = stage.getBoundingClientRect().top;
  if (top > 0) win.scrollBy({ top, behavior: "auto" });
}

/**
 * Scroll the page just enough to reveal the whole drawer card. Call after
 * the card is laid out (it reads the live bounding rect).
 */
export function scrollDrawerIntoView(
  card: HTMLElement,
  win: FocusViewport = window,
): void {
  const r = card.getBoundingClientRect();
  const dy = drawerRevealDelta(
    { top: r.top, bottom: r.bottom },
    win.innerHeight,
  );
  if (dy !== 0) win.scrollBy({ top: dy, behavior: "auto" });
}
