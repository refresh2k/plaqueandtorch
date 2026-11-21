/**
 * Shrink-to-fit for plaque inscriptions. The text box sits inside the
 * plaque face; this loop reduces the container font until the content fits
 * the box (or the floor is reached). When the text cannot fit vertically
 * even at the floor, scrolling is inevitable — so the size restores to the
 * largest horizontally-fitting size (usually the base) and the remainder
 * scrolls INSIDE the box via CSS overflow. Either way nothing ever runs
 * past the plaque face: horizontal containment always holds.
 */

/** Smallest container font we will shrink to; body copy is 0.62em of this. */
export const PLAQUE_FIT_MIN_PX = 10;

/** Step size for the shrink loop. */
export const PLAQUE_FIT_STEP_PX = 0.5;

/** Sub-pixel slack so rounding never reports a false overflow. */
const FIT_SLACK_PX = 0.5;

export function plaqueTextFits(el: HTMLElement): boolean {
  return (
    el.scrollWidth <= el.clientWidth + FIT_SLACK_PX &&
    el.scrollHeight <= el.clientHeight + FIT_SLACK_PX
  );
}

export function plaqueTextFitsHorizontally(el: HTMLElement): boolean {
  return el.scrollWidth <= el.clientWidth + FIT_SLACK_PX;
}

function computedFontPx(el: HTMLElement): number {
  const raw = getComputedStyle(el).fontSize;
  const px = Number.parseFloat(raw);
  return Number.isFinite(px) && px > 0 ? px : 16;
}

function applySize(el: HTMLElement, size: number, base: number): void {
  el.style.fontSize = size >= base ? "" : `${size}px`;
}

/**
 * Shrink `el`'s font until its content fits its box, starting from the CSS
 * base size. Returns the final font size in px. No-ops (returning the base
 * size) when the box has no measurable size yet.
 */
export function fitPlaqueText(el: HTMLElement): number {
  el.style.fontSize = "";
  const base = computedFontPx(el);
  if (el.clientWidth <= 0 || el.clientHeight <= 0) return base;
  let size = base;
  let guard = 0;
  while (!plaqueTextFits(el) && size > PLAQUE_FIT_MIN_PX && guard < 200) {
    size = Math.max(PLAQUE_FIT_MIN_PX, size - PLAQUE_FIT_STEP_PX);
    // Round to avoid float dust (10.4999999px) in inline styles.
    size = Math.round(size * 10) / 10;
    applySize(el, size, base);
    guard++;
  }
  if (el.scrollHeight > el.clientHeight + FIT_SLACK_PX) {
    // Vertical fit is impossible: scrolling is inevitable, so restore the
    // largest size that still fits horizontally (usually the base) instead
    // of scrolling at the tiny floor size. Reading beats shrinking.
    size = base;
    applySize(el, size, base);
    guard = 0;
    while (
      !plaqueTextFitsHorizontally(el) &&
      size > PLAQUE_FIT_MIN_PX &&
      guard < 200
    ) {
      size = Math.max(PLAQUE_FIT_MIN_PX, size - PLAQUE_FIT_STEP_PX);
      size = Math.round(size * 10) / 10;
      applySize(el, size, base);
      guard++;
    }
  }
  return size;
}
