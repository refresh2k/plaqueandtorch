import { describe, expect, it } from "vitest";
import {
  createRun,
  flap,
  GAP_H,
  OBSTACLE_W,
  PLAYER_R,
  PLAYER_X,
  runProgress,
  stepRun,
  WORLD_H,
  WORLD_W,
  GROUND_H,
} from "./engine.js";
import { RUN_DURATION_S } from "./game-config.js";

describe("flappy core", () => {
  it("runs 30–40s per the brief", () => {
    expect(RUN_DURATION_S).toBeGreaterThanOrEqual(30);
    expect(RUN_DURATION_S).toBeLessThanOrEqual(40);
  });

  it("spawns enough obstacles to cover the run", () => {
    const s = createRun(1);
    expect(s.obstacles.length).toBeGreaterThan(10);
    expect(s.status).toBe("flying");
  });

  it("falls without input and crashes on the floor", () => {
    const s = createRun(7);
    const y0 = s.playerY;
    stepRun(s, 0.1);
    expect(s.playerY).toBeGreaterThan(y0);
    for (let i = 0; i < 200 && s.status === "flying"; i++) stepRun(s, 1 / 60);
    expect(s.status).toBe("crashed");
  });

  it("flap moves the player up", () => {
    const s = createRun(7);
    stepRun(s, 0.2);
    const falling = s.playerY;
    flap(s);
    stepRun(s, 0.05);
    expect(s.playerY).toBeLessThan(falling);
  });

  it("crashes into an obstacle column outside the gap", () => {
    const s = createRun(7);
    const ob = s.obstacles[0]!;
    ob.x = PLAYER_X;
    ob.gapY = WORLD_H / 2;
    s.playerY = 40; // top wall zone
    s.playerVY = 0;
    stepRun(s, 1 / 60);
    expect(s.status).toBe("crashed");
  });

  it("passes cleanly through a gap", () => {
    const s = createRun(7);
    const ob = s.obstacles[0]!;
    ob.x = PLAYER_X;
    ob.gapY = WORLD_H / 2;
    s.playerY = WORLD_H / 2;
    s.playerVY = 0;
    stepRun(s, 1 / 60);
    expect(s.status).toBe("flying");
    expect(runProgress(s)).toBeGreaterThan(0);
  });

  it("world geometry is sane", () => {
    expect(WORLD_W).toBe(480);
    expect(WORLD_H).toBe(640);
    expect(GAP_H).toBeGreaterThan(PLAYER_R * 4);
    expect(OBSTACLE_W).toBeGreaterThan(PLAYER_R * 2);
    expect(GROUND_H).toBeGreaterThan(0);
  });

  it("a simple autopilot can survive full runs — the game is beatable", () => {
    let survivals = 0;
    for (let seed = 0; seed < 6; seed++) {
      const s = createRun(seed * 101 + 3);
      const dt = 1 / 60;
      for (let i = 0; i < RUN_DURATION_S * 60 + 60 && s.status === "flying"; i++) {
        const next = s.obstacles.find((o) => o.x + OBSTACLE_W > PLAYER_X - PLAYER_R);
        const target = next ? next.gapY : WORLD_H / 2;
        if (s.playerY > target + 6 && s.playerVY > -120) flap(s);
        stepRun(s, dt);
      }
      if (s.status === "survived") survivals++;
    }
    expect(survivals).toBeGreaterThanOrEqual(5);
  });
});
