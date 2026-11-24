/**
 * One parameterized runner core. Pure step function (testable) + a canvas
 * renderer driven by the game view. The run lasts as long as the story
 * being told; collecting STAR_PASS_RATE of the run's stars by story end
 * reaches the quiz, and hitting an obstacle restarts the whole run.
 * RUN_BACKSTOP_S is only a backstop against a runaway story. Obstacle and
 * star layouts are seeded per (marker, attempt) so retries feel fair,
 * not random-punishing.
 *
 * Tuned for a human thumb on a phone: a floaty jump, coyote time, jump
 * buffering, generous hitboxes, obstacles visible well ahead, wide
 * spacing, and a gentle speed ramp. No pixel-perfect timing anywhere.
 */
import { RUN_BACKSTOP_S, STAR_PASS_RATE } from "./game-config.js";
import { mulberry32 } from "./geo.js";
import { ERA_SKINS, type EraSkin } from "./themes.js";
import type { EraTheme } from "./types.js";

export const WORLD_W = 480;
export const WORLD_H = 640;
export const GROUND_H = 72;
/** Y of the running surface the player sprints along. */
export const GROUND_Y = WORLD_H - GROUND_H;
export const PLAYER_X = 110;
/** Player hitbox: half-width and height. Smaller than the sprite, by design. */
export const PLAYER_HW = 11;
export const PLAYER_H = 36;
/** Floaty jump: ~226px apex, ~0.95s airborne. */
export const GRAVITY = 2000;
export const JUMP_VY = -950;
/** Grace after leaving the ground edge during which a tap still jumps. */
export const COYOTE_TIME_S = 0.12;
/** A tap this long before landing still fires on touchdown (mash-friendly). */
export const JUMP_BUFFER_S = 0.15;
/** Gentle ramp across the run: casual at the start, brisk at the end. */
export const SPEED_START_PX_S = 180;
export const SPEED_END_PX_S = 260;
/** Edge-to-edge gap between consecutive obstacles (px). */
export const OBSTACLE_MIN_GAP = 300;
export const OBSTACLE_MAX_GAP = 560;
/** First obstacle sits well off-screen: ~3.9s before it reaches the player. */
export const FIRST_OBSTACLE_X = WORLD_W + 320;
/** Obstacle sizes per kind: 0 short, 1 tall, 2 wide. All cleared by one jump. */
export const OBSTACLE_KINDS = [
  { wMin: 30, wMax: 38, hMin: 46, hMax: 56 },
  { wMin: 30, wMax: 38, hMin: 62, hMax: 70 },
  { wMin: 60, wMax: 78, hMin: 46, hMax: 58 },
] as const;
/** Hitbox forgiveness: the drawn obstacle is bigger than its hitbox. */
export const HITBOX_INSET_X = 9;
export const HITBOX_INSET_TOP = 8;
/** Generous pickup radius around the player center. */
export const STAR_COLLECT_R = 40;
/**
 * Jump-arc star heights (px above the running surface): entry/exit where
 * the casual jump line rises and falls, apex where it crests over the
 * barrier. Tuned so the 250ms-reaction bot flies through the arc — the
 * old apex sat below the real flight line and read as a systematic miss.
 */
export const ARC_RISE_H = 185;
export const ARC_APEX_H = 232;
/** Arc stars sit this far ahead of / behind the obstacle body. */
export const ARC_LEAD_X = 40;

export interface Obstacle {
  x: number;
  w: number;
  h: number;
  kind: number;
  passed: boolean;
}

export interface Star {
  x: number;
  y: number;
  taken: boolean;
}

export interface RunState {
  t: number;
  /**
   * Sized story span in seconds: the narration estimate this track was
   * laid for. The speed ramp and progress bar run over it; the run
   * ends on the narration, and only a runaway story ever reaches the
   * RUN_BACKSTOP_S backstop.
   */
  targetS: number;
  /** Player center Y. */
  playerY: number;
  playerVY: number;
  grounded: boolean;
  coyote: number;
  buffer: number;
  obstacles: Obstacle[];
  stars: Star[];
  starsCollected: number;
  status: "running" | "crashed" | "survived" | "failed";
  distance: number;
}

/** Player center Y while sprinting on the ground. */
export function groundRestY(): number {
  return GROUND_Y - PLAYER_H / 2;
}

/** Current scroll speed: linear ramp from START to END over the span. */
export function speedAt(t: number, spanS: number = RUN_BACKSTOP_S): number {
  const k = Math.min(1, Math.max(0, t / spanS));
  return SPEED_START_PX_S + (SPEED_END_PX_S - SPEED_START_PX_S) * k;
}

/** Total distance the world scrolls over a span of `spanS` seconds. */
export function runDistance(spanS: number = RUN_BACKSTOP_S): number {
  return ((SPEED_START_PX_S + SPEED_END_PX_S) / 2) * spanS;
}

/**
 * Lay out a run: obstacles and stars for a `spanS`-second story, seeded.
 * The span sizes the track; the live narration sets the finish line.
 */
export function createRun(seed: number, spanS: number = RUN_BACKSTOP_S): RunState {
  const targetS = Math.min(Math.max(spanS, 1), RUN_BACKSTOP_S);
  const rng = mulberry32(seed);
  const obstacles: Obstacle[] = [];
  const layoutEnd = WORLD_W + runDistance(targetS) + WORLD_W;
  let x = FIRST_OBSTACLE_X;
  while (x < layoutEnd) {
    const kind = Math.floor(rng() * OBSTACLE_KINDS.length);
    const spec = OBSTACLE_KINDS[kind]!;
    const w = spec.wMin + rng() * (spec.wMax - spec.wMin);
    const h = spec.hMin + rng() * (spec.hMax - spec.hMin);
    obstacles.push({ x, w, h, kind, passed: false });
    const gap = OBSTACLE_MIN_GAP + rng() * (OBSTACLE_MAX_GAP - OBSTACLE_MIN_GAP);
    x += w + gap;
  }

  // Stars: an arc over every obstacle (the jump line) plus a low trail
  // across wide gaps so the sprint between jumps pays too. Entry and apex
  // ride the casual jump's rise and crest; the exit star is width-aware —
  // a wide barrier's rear passes late, so its exit sits near the rear top
  // where the descent actually flies, not past the landing point.
  const stars: Star[] = [];
  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i]!;
    const exitLead = Math.min(
      ARC_LEAD_X,
      Math.max(-12, 66 - ob.w),
    );
    stars.push(
      { x: ob.x - ARC_LEAD_X, y: GROUND_Y - ARC_RISE_H, taken: false },
      { x: ob.x + ob.w / 2, y: GROUND_Y - ARC_APEX_H, taken: false },
      { x: ob.x + ob.w + exitLead, y: GROUND_Y - ARC_RISE_H, taken: false },
    );
    const next = obstacles[i + 1];
    if (next) {
      const gap = next.x - (ob.x + ob.w);
      if (gap > 430) {
        const start = ob.x + ob.w;
        for (const f of [0.35, 0.5, 0.65]) {
          stars.push({ x: start + gap * f, y: GROUND_Y - 44, taken: false });
        }
      }
    }
  }

  return {
    t: 0,
    targetS,
    playerY: groundRestY(),
    playerVY: 0,
    grounded: true,
    coyote: COYOTE_TIME_S,
    buffer: 0,
    obstacles,
    stars,
    starsCollected: 0,
    status: "running",
    distance: 0,
  };
}

/** Tap anywhere: jump. Buffered when airborne, coyote-blessed off edges. */
export function jump(state: RunState): void {
  if (state.status !== "running") return;
  if (state.grounded || state.coyote > 0) {
    state.playerVY = JUMP_VY;
    state.grounded = false;
    state.coyote = 0;
    state.buffer = 0;
  } else {
    state.buffer = JUMP_BUFFER_S;
  }
}

function hitsObstacle(state: RunState, ob: Obstacle): boolean {
  const feet = state.playerY + PLAYER_H / 2;
  const left = PLAYER_X - PLAYER_HW;
  const right = PLAYER_X + PLAYER_HW;
  const top = feet - PLAYER_H;
  const obLeft = ob.x + HITBOX_INSET_X;
  const obRight = ob.x + ob.w - HITBOX_INSET_X;
  const obTop = GROUND_Y - ob.h + HITBOX_INSET_TOP;
  if (right <= obLeft || left >= obRight) return false;
  return feet > obTop && top < GROUND_Y;
}

/** Advance the run by dt seconds. Mutates state. */
export function stepRun(state: RunState, dt: number): void {
  if (state.status !== "running") return;
  const dtc = Math.min(dt, 1 / 20);
  state.t += dtc;
  const speed = speedAt(state.t, state.targetS);
  state.distance += speed * dtc;

  // Vertical motion.
  state.playerVY += GRAVITY * dtc;
  state.playerY += state.playerVY * dtc;
  if (state.buffer > 0) state.buffer -= dtc;
  if (state.playerY >= groundRestY()) {
    state.playerY = groundRestY();
    state.playerVY = 0;
    state.grounded = true;
    state.coyote = COYOTE_TIME_S;
    if (state.buffer > 0) jump(state);
  } else if (state.grounded) {
    // Left the ground without jumping (shouldn't happen on flat track,
    // but keep the coyote honest).
    state.grounded = false;
    state.coyote = COYOTE_TIME_S;
  } else if (state.coyote > 0) {
    state.coyote -= dtc;
  }

  // Scroll the world.
  for (const ob of state.obstacles) {
    ob.x -= speed * dtc;
    if (!ob.passed && ob.x + ob.w < PLAYER_X - PLAYER_HW) ob.passed = true;
  }
  for (const star of state.stars) {
    if (star.taken) continue;
    star.x -= speed * dtc;
    const dx = star.x - PLAYER_X;
    const dy = star.y - state.playerY;
    if (dx * dx + dy * dy < STAR_COLLECT_R * STAR_COLLECT_R) {
      star.taken = true;
      state.starsCollected++;
    }
  }

  for (const ob of state.obstacles) {
    if (hitsObstacle(state, ob)) {
      state.status = "crashed";
      return;
    }
  }
  // Backstop only: the live narration normally ends the run first.
  // This is the one place a hard cap may end a run.
  if (state.t >= RUN_BACKSTOP_S) {
    state.status = "survived";
  }
}

export function runProgress(state: RunState): number {
  return Math.min(1, state.t / state.targetS);
}

export function starsTotal(state: RunState): number {
  return state.stars.length;
}

/** True when `collected/total` clears the quiz bar (85% exactly passes). */
export function passesStarThreshold(collected: number, total: number): boolean {
  if (total <= 0) return true;
  return collected / total >= STAR_PASS_RATE;
}

/** True when a star has reached the player: taken, or missed-but-presented. */
function isPresentedStar(s: Star): boolean {
  return s.x - PLAYER_X <= STAR_COLLECT_R;
}

/**
 * Stars presented so far: at or behind the pickup line. Non-mutating —
 * the end-of-narration tail snapshots this the instant the voice stops,
 * so stars that scroll in during the extra second never join the total.
 */
export function countPresentedStars(state: RunState): number {
  return state.stars.filter(isPresentedStar).length;
}

/**
 * Score the run at story end. Stars still ahead of the player never got
 * a chance — the story ended before the track did — so they drop out of
 * the run instead of counting as misses; what reached the player gates
 * the quiz. Mutates the star list, returns true on a pass.
 */
export function evaluateStoryEnd(state: RunState): boolean {
  state.stars = state.stars.filter(isPresentedStar);
  return passesStarThreshold(state.starsCollected, state.stars.length);
}

// ---------------------------------------------------------------------------
// Runner sprite (user-supplied torch character)
// ---------------------------------------------------------------------------

/** Bundled app asset: the game-version torch runner, served from /public. */
export const RUNNER_SPRITE_URL = "/running-torch-game.svg";
/** Sprite frame geometry: square 600 frame, shoes on the y=520 line. */
export const RUNNER_SPRITE_FRAME = 600;
export const RUNNER_SPRITE_FOOT_Y = 520;
/** Draw size in world px: reads against 46–70px obstacles, dwarfs none. */
export const RUNNER_SPRITE_W = 84;
export const RUNNER_SPRITE_H = 84;

let runnerSprite: HTMLImageElement | null = null;

/**
 * Start loading the runner sprite. Called when the game view initializes,
 * well before a run starts; the run never waits on it — renderRun falls
 * back to the primitive figure until the image is ready (or if it fails).
 */
export function preloadRunnerSprite(): HTMLImageElement | null {
  if (typeof Image === "undefined") return null;
  if (!runnerSprite) {
    const img = new Image();
    img.src = RUNNER_SPRITE_URL;
    runnerSprite = img;
  }
  return runnerSprite;
}

/** True once the sprite has decoded pixels to draw (false while loading or on failure). */
export function runnerSpriteReady(
  img: HTMLImageElement | null | undefined,
): img is HTMLImageElement {
  return !!img && img.complete === true && img.naturalWidth > 0;
}

/** Test hook: inject or clear the sprite the renderer draws. */
export function setRunnerSpriteForTest(img: HTMLImageElement | null): void {
  runnerSprite = img;
}

// ---------------------------------------------------------------------------
// Renderer
// ---------------------------------------------------------------------------

export function renderRun(
  ctx: CanvasRenderingContext2D,
  state: RunState,
  era: EraTheme,
  w: number,
  h: number,
  sprite: HTMLImageElement | null = runnerSprite,
): void {
  const skin = ERA_SKINS[era];
  const sx = w / WORLD_W;
  const sy = h / WORLD_H;
  ctx.save();
  ctx.scale(sx, sy);

  const sky = ctx.createLinearGradient(0, 0, 0, WORLD_H);
  sky.addColorStop(0, skin.skyTop);
  sky.addColorStop(1, skin.skyBottom);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);

  // Distant flavor silhouettes per era.
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  if (era === "civil-war") {
    for (let x = 0; x < WORLD_W; x += 90) {
      const off = (state.distance * 0.3 + x) % (WORLD_W + 90);
      ctx.fillRect(WORLD_W - off, WORLD_H - GROUND_H - 120, 54, 120);
      ctx.beginPath();
      ctx.moveTo(WORLD_W - off - 8, WORLD_H - GROUND_H - 120);
      ctx.lineTo(WORLD_W - off + 27, WORLD_H - GROUND_H - 160);
      ctx.lineTo(WORLD_W - off + 62, WORLD_H - GROUND_H - 120);
      ctx.fill();
    }
  } else if (era === "bayou") {
    for (let x = 0; x < WORLD_W; x += 70) {
      const off = (state.distance * 0.3 + x) % (WORLD_W + 70);
      const cx = WORLD_W - off;
      ctx.fillRect(cx - 5, WORLD_H - GROUND_H - 130, 10, 130);
      ctx.beginPath();
      ctx.arc(cx, WORLD_H - GROUND_H - 140, 34, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    for (let x = 0; x < WORLD_W; x += 110) {
      const off = (state.distance * 0.3 + x) % (WORLD_W + 110);
      const bx = WORLD_W - off;
      ctx.fillRect(bx, WORLD_H - GROUND_H - 150, 66, 150);
      ctx.fillStyle = "rgba(255,220,120,0.5)";
      for (let wy = 0; wy < 4; wy++) {
        ctx.fillRect(bx + 8, WORLD_H - GROUND_H - 140 + wy * 34, 18, 12);
        ctx.fillRect(bx + 40, WORLD_H - GROUND_H - 140 + wy * 34, 18, 12);
      }
      ctx.fillStyle = "rgba(0,0,0,0.25)";
    }
  }

  // Stars: gold ★ with a twinkle.
  ctx.textAlign = "center";
  for (const star of state.stars) {
    if (star.taken) continue;
    if (star.x < -20 || star.x > WORLD_W + 20) continue;
    const tw = 0.75 + Math.sin(state.t * 6 + star.x * 0.05) * 0.25;
    ctx.globalAlpha = tw;
    ctx.fillStyle = "#ffd75e";
    ctx.font = "26px Georgia, serif";
    ctx.fillText("★", star.x, star.y);
    ctx.globalAlpha = 1;
  }

  // Obstacles: ground barriers with a stenciled era mark. The drawn body
  // is deliberately bigger than the hitbox (see HITBOX_INSET_*).
  for (const ob of state.obstacles) {
    if (ob.x + ob.w < 0 || ob.x > WORLD_W) continue;
    const top = GROUND_Y - ob.h;
    ctx.fillStyle = skin.obstacle;
    ctx.fillRect(ob.x, top, ob.w, ob.h);
    // Banding so barriers read as built structures, not flat bars.
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    for (let by = top + 14; by < GROUND_Y - 12; by += 26) {
      ctx.fillRect(ob.x, by, ob.w, 5);
    }
    // Hazard cap along the top edge.
    ctx.fillStyle = skin.obstacleEdge;
    ctx.fillRect(ob.x - 2, top - 6, ob.w + 4, 8);
    ctx.font = "22px Georgia, serif";
    ctx.fillText(skin.obstacleLabel, ob.x + ob.w / 2, top + ob.h / 2 + 8);
  }

  // Ground.
  ctx.fillStyle = skin.ground;
  ctx.fillRect(0, GROUND_Y, WORLD_W, GROUND_H);
  ctx.fillStyle = skin.groundStripe;
  const stripeOff = state.distance % 48;
  for (let x = -stripeOff; x < WORLD_W; x += 48) {
    ctx.fillRect(x, GROUND_Y, 24, 6);
  }

  // Landing shadow: grounds the jump arc so a thumb can judge
  // touchdowns. Shrinks and fades with height.
  const feet = state.playerY + PLAYER_H / 2;
  const airH = Math.max(0, GROUND_Y - feet);
  const shScale = Math.max(0.35, 1 - airH / 300);
  ctx.fillStyle = `rgba(0,0,0,${(0.38 * shScale).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(PLAYER_X, GROUND_Y + 12, 17 * shScale + 4, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Player: the torch-character sprite once loaded, else the original
  // primitive torch-bearer as the fallback. The hitbox (PLAYER_HW x
  // PLAYER_H) never changes — only the pixels do.
  if (runnerSpriteReady(sprite)) {
    drawRunnerSprite(ctx, state, sprite);
  } else {
    renderPrimitiveRunner(ctx, state, skin);
  }

  // Progress bar + star tally.
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.fillRect(0, 0, WORLD_W, 10);
  ctx.fillStyle = skin.accent;
  ctx.fillRect(0, 0, WORLD_W * runProgress(state), 10);
  ctx.fillStyle = "#ffd75e";
  ctx.font = "20px Georgia, serif";
  ctx.textAlign = "left";
  ctx.fillText(
    `★ ${state.starsCollected}/${state.stars.length} · ` +
      `${Math.round(STAR_PASS_RATE * 100)}% to pass`,
    10,
    34,
  );

  if (state.status === "crashed") {
    ctx.fillStyle = "rgba(120,10,10,0.35)";
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
  }
  ctx.restore();
}

/**
 * Draw the torch-character sprite: feet on the player's feet line, center
 * on PLAYER_X, flipped to face right toward the incoming obstacles. The
 * pose is static, so motion is procedural from the run state — a bob and
 * slight rock keyed to distance while grounded (same key as the old leg
 * swing), a slight forward tilt and no bob in the air. The sprite stays
 * gold in every era; the landing shadow is drawn by the caller path.
 */
export function drawRunnerSprite(
  ctx: CanvasRenderingContext2D,
  state: RunState,
  sprite: HTMLImageElement,
): void {
  const feet = state.playerY + PLAYER_H / 2;
  const stride = state.distance * 0.09;
  const bobY = state.grounded ? Math.sin(stride * 2) * 2.5 : 0;
  const rock = state.grounded ? Math.sin(stride) * 0.07 : 0.14;
  const footFrac = RUNNER_SPRITE_FOOT_Y / RUNNER_SPRITE_FRAME;
  ctx.save();
  ctx.translate(PLAYER_X, feet + bobY);
  ctx.rotate(rock);
  ctx.scale(-1, 1);
  ctx.drawImage(
    sprite,
    -RUNNER_SPRITE_W / 2,
    -RUNNER_SPRITE_H * footFrac,
    RUNNER_SPRITE_W,
    RUNNER_SPRITE_H,
  );
  ctx.restore();
}

/**
 * The original primitive torch-bearer (glow, rect legs, flame path). Kept
 * intact as the fallback while the sprite loads or when it fails.
 */
export function renderPrimitiveRunner(
  ctx: CanvasRenderingContext2D,
  state: RunState,
  skin: EraSkin,
): void {
  const feet = state.playerY + PLAYER_H / 2;
  const flicker = 1 + Math.sin(state.t * 18) * 0.08;
  const grad = ctx.createRadialGradient(
    PLAYER_X, state.playerY, 2,
    PLAYER_X, state.playerY, 30 * flicker,
  );
  grad.addColorStop(0, skin.playerGlow);
  grad.addColorStop(0.45, skin.player);
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(PLAYER_X, state.playerY, 30 * flicker, 0, Math.PI * 2);
  ctx.fill();
  // Legs.
  ctx.fillStyle = "#2a1c08";
  const swing = state.grounded ? Math.sin(state.distance * 0.09) * 7 : 0;
  const legTop = feet - 13;
  if (state.grounded) {
    ctx.fillRect(PLAYER_X - 8 + swing, legTop, 6, 13);
    ctx.fillRect(PLAYER_X + 2 - swing, legTop, 6, 13);
  } else {
    ctx.fillRect(PLAYER_X - 8, legTop + 4, 6, 9);
    ctx.fillRect(PLAYER_X + 2, legTop + 4, 6, 9);
  }
  // Torch stick + flame head.
  ctx.fillRect(PLAYER_X - 3, state.playerY + 2, 6, 16);
  ctx.fillStyle = skin.player;
  ctx.beginPath();
  ctx.moveTo(PLAYER_X, state.playerY - 18);
  ctx.quadraticCurveTo(PLAYER_X + 13, state.playerY - 6, PLAYER_X + 4, state.playerY + 4);
  ctx.quadraticCurveTo(PLAYER_X, state.playerY + 10, PLAYER_X - 4, state.playerY + 4);
  ctx.quadraticCurveTo(PLAYER_X - 13, state.playerY - 6, PLAYER_X, state.playerY - 18);
  ctx.fill();
}
