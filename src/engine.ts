/**
 * One parameterized Flappy core. Pure step function (testable) + a canvas
 * renderer driven by the game view. Survive RUN_DURATION_S to reach the
 * quiz; any hit restarts the whole run. Obstacle gaps are seeded per
 * (marker, attempt) so retries feel fair, not random-punishing.
 */
import { RUN_DURATION_S } from "./game-config.js";
import { mulberry32 } from "./geo.js";
import { ERA_SKINS } from "./themes.js";
import type { EraTheme } from "./types.js";

export const WORLD_W = 480;
export const WORLD_H = 640;
export const GROUND_H = 72;
export const PLAYER_X = 120;
export const PLAYER_R = 14;
export const GRAVITY = 1500;
export const FLAP_VY = -430;
export const SCROLL_PX_S = 165;
export const OBSTACLE_W = 64;
export const GAP_H = 168;
export const OBSTACLE_SPACING = 235;

export interface Obstacle {
  x: number;
  gapY: number;
  passed: boolean;
}

export interface RunState {
  t: number;
  playerY: number;
  playerVY: number;
  obstacles: Obstacle[];
  status: "flying" | "crashed" | "survived";
  distance: number;
}

export function createRun(seed: number): RunState {
  const rng = mulberry32(seed);
  const obstacles: Obstacle[] = [];
  const count = Math.ceil((RUN_DURATION_S * SCROLL_PX_S + WORLD_W) / OBSTACLE_SPACING) + 1;
  for (let i = 0; i < count; i++) {
    const margin = 90;
    const gapY =
      margin + rng() * (WORLD_H - GROUND_H - GAP_H - margin * 2) + GAP_H / 2;
    obstacles.push({ x: WORLD_W + 40 + i * OBSTACLE_SPACING, gapY, passed: false });
  }
  return {
    t: 0,
    playerY: WORLD_H / 2,
    playerVY: 0,
    obstacles,
    status: "flying",
    distance: 0,
  };
}

export function flap(state: RunState): void {
  if (state.status !== "flying") return;
  state.playerVY = FLAP_VY;
}

function hitsObstacle(state: RunState, ob: Obstacle): boolean {
  const left = PLAYER_X - PLAYER_R;
  const right = PLAYER_X + PLAYER_R;
  if (right < ob.x || left > ob.x + OBSTACLE_W) return false;
  const gapTop = ob.gapY - GAP_H / 2;
  const gapBot = ob.gapY + GAP_H / 2;
  return state.playerY - PLAYER_R < gapTop || state.playerY + PLAYER_R > gapBot;
}

/** Advance the run by dt seconds. Mutates state. */
export function stepRun(state: RunState, dt: number): void {
  if (state.status !== "flying") return;
  const dtc = Math.min(dt, 1 / 20);
  state.t += dtc;
  state.playerVY += GRAVITY * dtc;
  state.playerY += state.playerVY * dtc;
  state.distance += SCROLL_PX_S * dtc;
  for (const ob of state.obstacles) {
    ob.x -= SCROLL_PX_S * dtc;
    if (!ob.passed && ob.x + OBSTACLE_W < PLAYER_X) ob.passed = true;
  }
  const floorY = WORLD_H - GROUND_H - PLAYER_R;
  if (state.playerY >= floorY || state.playerY <= PLAYER_R) {
    state.status = "crashed";
    return;
  }
  for (const ob of state.obstacles) {
    if (hitsObstacle(state, ob)) {
      state.status = "crashed";
      return;
    }
  }
  if (state.t >= RUN_DURATION_S) {
    state.status = "survived";
  }
}

export function runProgress(state: RunState): number {
  return Math.min(1, state.t / RUN_DURATION_S);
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

  // Obstacles: paired columns with a stenciled era mark.
  for (const ob of state.obstacles) {
    if (ob.x + OBSTACLE_W < 0 || ob.x > WORLD_W) continue;
    const gapTop = ob.gapY - GAP_H / 2;
    const gapBot = ob.gapY + GAP_H / 2;
    ctx.fillStyle = skin.obstacle;
    ctx.fillRect(ob.x, 0, OBSTACLE_W, gapTop);
    ctx.fillRect(ob.x, gapBot, OBSTACLE_W, WORLD_H - GROUND_H - gapBot);
    // Riveted banding so columns read as built structures, not flat bars.
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    for (let by = 24; by < gapTop - 30; by += 56) {
      ctx.fillRect(ob.x, by, OBSTACLE_W, 7);
    }
    for (let by = gapBot + 24; by < WORLD_H - GROUND_H - 30; by += 56) {
      ctx.fillRect(ob.x, by, OBSTACLE_W, 7);
    }
    ctx.fillStyle = skin.obstacleEdge;
    ctx.fillRect(ob.x, gapTop - 8, OBSTACLE_W, 8);
    ctx.fillRect(ob.x, gapBot, OBSTACLE_W, 8);
    ctx.fillStyle = skin.obstacleEdge;
    ctx.font = "28px Georgia, serif";
    ctx.textAlign = "center";
    if (gapTop > 60) ctx.fillText(skin.obstacleLabel, ob.x + OBSTACLE_W / 2, 44);
    ctx.fillText(skin.obstacleLabel, ob.x + OBSTACLE_W / 2, gapBot + 44);
  }

  // Ground.
  ctx.fillStyle = skin.ground;
  ctx.fillRect(0, WORLD_H - GROUND_H, WORLD_W, GROUND_H);
  ctx.fillStyle = skin.groundStripe;
  const stripeOff = state.distance % 48;
  for (let x = -stripeOff; x < WORLD_W; x += 48) {
    ctx.fillRect(x, WORLD_H - GROUND_H, 24, 6);
  }

  // Player: torch flame with glow.
  const py = state.playerY;
  const flicker = 1 + Math.sin(state.t * 18) * 0.08;
  const grad = ctx.createRadialGradient(PLAYER_X, py, 2, PLAYER_X, py, PLAYER_R * 2.4 * flicker);
  grad.addColorStop(0, skin.playerGlow);
  grad.addColorStop(0.45, skin.player);
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(PLAYER_X, py, PLAYER_R * 2.4 * flicker, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#2a1c08";
  ctx.fillRect(PLAYER_X - 3, py + 4, 6, 18);
  ctx.fillStyle = skin.player;
  ctx.beginPath();
  ctx.moveTo(PLAYER_X, py - PLAYER_R);
  ctx.quadraticCurveTo(PLAYER_X + PLAYER_R, py - 2, PLAYER_X + 4, py + 6);
  ctx.quadraticCurveTo(PLAYER_X, py + 12, PLAYER_X - 4, py + 6);
  ctx.quadraticCurveTo(PLAYER_X - PLAYER_R, py - 2, PLAYER_X, py - PLAYER_R);
  ctx.fill();

  // Progress bar.
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.fillRect(0, 0, WORLD_W, 10);
  ctx.fillStyle = skin.accent;
  ctx.fillRect(0, 0, WORLD_W * runProgress(state), 10);

  if (state.status === "crashed") {
    ctx.fillStyle = "rgba(120,10,10,0.35)";
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
  }
  ctx.restore();
}
