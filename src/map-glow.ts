/**
 * Unified torchlight glow for the fog-of-war map.
 *
 * The lit circles merge into ONE silhouette, and only its outer edge
 * glows: overlapping spots blend with no interior rings. The rim is the
 * blurred silhouette with the silhouette itself cut back out, so it hugs
 * the union boundary. The fog hole is punched with that same union path,
 * so the fog edge and the rim coincide — one outline, never a doubled
 * ring or stray interior arcs. Shadow-based (no ctx.filter), so it works
 * anywhere canvas shadows do.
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
 * Fog-hole edge feather: the union punch erases crisply inside the union
 * and fades over this band outside it — the same band the rim glows over,
 * so fog edge and rim read as one outline. Shadow-based like the rim.
 */
export const FOG_EDGE_FEATHER = 24;

/** Opaque punch paint — only the alpha matters for destination-out. */
export const FOG_PUNCH_FILL = "rgba(0, 0, 0, 1)";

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
 * Punch the fog hole for the union: one destination-out fill of the same
 * union path the rim hugs, feathered outward by a blurred shadow of the
 * fill. Overlapping spots merge — no per-circle gradient edges, so no
 * interior arcs and no second outline offset from the rim. The caller
 * sets the transform and paints the fog fill first; state is restored.
 */
export function punchFogWithUnion(
  ctx: CanvasRenderingContext2D,
  circles: LitCircle[],
): void {
  ctx.globalCompositeOperation = "destination-out";
  ctx.shadowColor = FOG_PUNCH_FILL;
  ctx.shadowBlur = FOG_EDGE_FEATHER;
  ctx.fillStyle = FOG_PUNCH_FILL;
  traceLitUnion(ctx, circles);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.globalCompositeOperation = "source-over";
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
