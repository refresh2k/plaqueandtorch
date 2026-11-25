/**
 * Desktop (>=1024px) presentation helpers: viewport detection and the shared
 * two-zone shell (stage + rail) that every game-loop screen renders into on
 * wide viewports. Mobile markup and all game logic are untouched — these
 * helpers only shape the desktop composition.
 */

/** Wide-viewport breakpoint, matching the CSS `@media (min-width: 1024px)`. */
export const DESKTOP_MIN_WIDTH = 1024;

/**
 * True on wide viewports only. Prefers matchMedia (the same query CSS
 * uses); falls back to innerWidth when matchMedia is absent. False with no
 * window at all, so server-side and stub-window test renders stay mobile.
 */
export function isDesktopViewport(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function") {
    return window.matchMedia(`(min-width: ${DESKTOP_MIN_WIDTH}px)`).matches;
  }
  return (window.innerWidth ?? 0) >= DESKTOP_MIN_WIDTH;
}

/**
 * The fixed two-zone composition: stage (left, ~60-65% of the content
 * width) plus rail (right, full content height). Every game-loop phase on
 * desktop renders this same shell so the stage keeps one consistent frame
 * while content swaps inside the zones.
 */
export function desktopShellHtml(
  stage: string,
  rail: string,
  extraClass = "",
): string {
  return `<div class="dt-shell${extraClass ? ` ${extraClass}` : ""}">
    <div class="dt-stage">${stage}</div>
    <aside class="dt-rail">${rail}</aside>
  </div>`;
}
