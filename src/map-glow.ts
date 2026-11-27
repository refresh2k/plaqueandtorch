/**
 * Unified torchlight glow for the fog-of-war map.
 *
 * The lit circles merge into ONE silhouette, and only its outer edge
 * glows: overlapping spots blend with no interior rings. The rim is the
 * blurred silhouette with the silhouette itself cut back out, so it hugs
 * the union boundary. Shadow-based (no ctx.filter), so it works anywhere
 * canvas shadows do.
 */

export interface LitCircle {
  /** Screen-space center. */
  x: number;
  y: number;
  /** Screen-space radius. */
  r: number;
}

/** Solid silhouette paint — the alpha source for the blur and cut-out. */
export const LIT_SILHOUETTE_FILL = "rgba(255, 170, 80, 1)";

/** Outer-rim glow color and blur radius (user-space px at draw scale). */
export const LIT_GLOW_COLOR = "rgba(255, 150, 50, 0.85)";
export const LIT_GLOW_BLUR = 24;

/**
 * Trace every lit circle into a single path so one fill paints the union
 * with no per-circle seams. Same moveTo+arc idiom as the clipped terrain.
 */
export function traceLitUnion(
  ctx: Pick<CanvasRenderingContext2D, "beginPath" | "moveTo" | "arc">,
  circles: LitCircle[],
): void {
  ctx.beginPath();
  for (const c of circles) {
    ctx.moveTo(c.x + c.r, c.y);
    ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
  }
}

/**
 * Paint the union silhouette onto a scratch context: one clear, one fill,
 * no gradients — overlapping spots merge into a single shape.
 */
export function paintLitSilhouette(
  ctx: CanvasRenderingContext2D,
  circles: LitCircle[],
  w: number,
  h: number,
  dpr: number,
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.globalCompositeOperation = "source-over";
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.fillStyle = LIT_SILHOUETTE_FILL;
  traceLitUnion(ctx, circles);
  ctx.fill();
}

/**
 * Outer glow rim of the union: the blurred silhouette minus the
 * silhouette itself, so only the outline glows. Reads shapeCanvas (as
 * painted by paintLitSilhouette) and paints the rim onto ctx; the caller
 * draws ctx's canvas over the map.
 */
export function paintLitGlowRim(
  ctx: CanvasRenderingContext2D,
  shapeCanvas: HTMLCanvasElement,
  w: number,
  h: number,
  dpr: number,
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, w, h);
  ctx.shadowColor = LIT_GLOW_COLOR;
  ctx.shadowBlur = LIT_GLOW_BLUR;
  ctx.drawImage(shapeCanvas, 0, 0, w, h);
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.globalCompositeOperation = "destination-out";
  ctx.drawImage(shapeCanvas, 0, 0, w, h);
  ctx.globalCompositeOperation = "source-over";
}
