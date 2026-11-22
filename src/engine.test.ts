import { describe, expect, it } from "vitest";
import {
  COYOTE_TIME_S,
  createRun,
  evaluateStoryEnd,
  FIRST_OBSTACLE_X,
  GRAVITY,
  GROUND_H,
  GROUND_Y,
  groundRestY,
  HITBOX_INSET_TOP,
  HITBOX_INSET_X,
  JUMP_BUFFER_S,
  jump,
  JUMP_VY,
  OBSTACLE_KINDS,
  OBSTACLE_MAX_GAP,
  OBSTACLE_MIN_GAP,
  passesStarThreshold,
  PLAYER_H,
  PLAYER_HW,
  PLAYER_X,
  runDistance,
  runProgress,
  SPEED_END_PX_S,
  SPEED_START_PX_S,
  speedAt,
  STAR_COLLECT_R,
  stepRun,
  WORLD_H,
  WORLD_W,
  type RunState,
} from "./engine.js";
import { RUN_DURATION_S, STAR_PASS_RATE } from "./game-config.js";

describe("runner core", () => {
  it("runs 30–40s per the brief", () => {
    expect(RUN_DURATION_S).toBeGreaterThanOrEqual(30);
    expect(RUN_DURATION_S).toBeLessThanOrEqual(40);
  });

  it("spawns enough obstacles to cover the run, first one well ahead", () => {
    const s = createRun(1);
    expect(s.obstacles.length).toBeGreaterThan(10);
    expect(s.status).toBe("running");
    expect(s.obstacles[0]!.x).toBe(FIRST_OBSTACLE_X);
    expect(FIRST_OBSTACLE_X).toBeGreaterThan(WORLD_W + 300);
  });

  it("spaces obstacles so a casual player clears them one at a time", () => {
    for (let seed = 0; seed < 8; seed++) {
      const s = createRun(seed * 101 + 3);
      for (let i = 1; i < s.obstacles.length; i++) {
        const prev = s.obstacles[i - 1]!;
        const gap = s.obstacles[i]!.x - (prev.x + prev.w);
        expect(gap).toBeGreaterThanOrEqual(OBSTACLE_MIN_GAP - 1e-9);
        expect(gap).toBeLessThanOrEqual(OBSTACLE_MAX_GAP + 1e-9);
      }
    }
    // At top speed the minimum gap still leaves >1s between barriers.
    expect(OBSTACLE_MIN_GAP / SPEED_END_PX_S).toBeGreaterThan(1);
  });

  it("sprinting without jumping eventually hits a barrier", () => {
    const s = createRun(7);
    for (let i = 0; i < 600 && s.status === "running"; i++) stepRun(s, 1 / 60);
    expect(s.status).toBe("crashed");
  });

  it("jump leaves the ground and lands back sprinting", () => {
    const s = createRun(7);
    expect(s.grounded).toBe(true);
    jump(s);
    expect(s.grounded).toBe(false);
    stepRun(s, 1 / 60);
    expect(s.playerY).toBeLessThan(groundRestY());
    for (let i = 0; i < 120 && !s.grounded; i++) stepRun(s, 1 / 60);
    expect(s.grounded).toBe(true);
    expect(s.playerY).toBe(groundRestY());
    expect(s.status).toBe("running");
  });

  it("coyote time lets a just-off-the-ground tap jump", () => {
    const s = createRun(7);
    s.grounded = false;
    s.coyote = COYOTE_TIME_S;
    jump(s);
    expect(s.playerVY).toBe(JUMP_VY);
    expect(COYOTE_TIME_S).toBeGreaterThan(0);
  });

  it("a tap just before landing buffers into an instant re-jump", () => {
    const s = createRun(7);
    // Clear the track so the double jump can't clip a barrier.
    s.obstacles = [];
    jump(s);
    for (let t = 0; t < 0.85; t += 1 / 60) stepRun(s, 1 / 60);
    expect(s.grounded).toBe(false);
    jump(s); // airborne: buffered
    expect(s.buffer).toBeGreaterThan(0);
    for (let t = 0; t < 0.3; t += 1 / 60) stepRun(s, 1 / 60);
    // The buffered tap fired on touchdown: airborne again, no new input.
    expect(s.grounded).toBe(false);
    expect(s.playerY).toBeLessThan(groundRestY());
    expect(JUMP_BUFFER_S).toBeGreaterThan(0);
  });

  it("crashes into a barrier hit head-on", () => {
    const s = createRun(7);
    const ob = s.obstacles[0]!;
    ob.x = PLAYER_X;
    stepRun(s, 1 / 60);
    expect(s.status).toBe("crashed");
  });

  it("one jump clears the tallest and widest barriers from the casual trigger", () => {
    // Worst-case dims of every kind, front edge ~0.40s out at start speed.
    const cases = OBSTACLE_KINDS.map((k) => ({ w: k.wMax, h: k.hMax }));
    for (const { w, h } of cases) {
      const s = createRun(7);
      s.obstacles = [{ x: PLAYER_X + 72, w, h, kind: 0, passed: false }];
      s.stars = [];
      jump(s);
      for (let t = 0; t < 1.3; t += 1 / 60) stepRun(s, 1 / 60);
      expect(s.status).toBe("running");
      expect(s.obstacles[0]!.passed).toBe(true);
    }
  });

  it("jumping far too late still hits — timing matters, loosely", () => {
    const s = createRun(7);
    const ob = s.obstacles[0]!;
    ob.x = PLAYER_X + 10; // ~0.05s out: no jump saves this
    ob.w = 34;
    ob.h = 66;
    jump(s);
    for (let t = 0; t < 0.5; t += 1 / 60) stepRun(s, 1 / 60);
    expect(s.status).toBe("crashed");
  });

  it("hitboxes forgive: drawn bodies are bigger than the collision boxes", () => {
    expect(HITBOX_INSET_X).toBeGreaterThan(0);
    expect(HITBOX_INSET_TOP).toBeGreaterThan(0);
    // Clipping the visual top edge of a barrier still passes.
    const s = createRun(7);
    s.obstacles = [{ x: PLAYER_X - 15, w: 30, h: 60, kind: 0, passed: false }];
    s.stars = [];
    // Feet 4px below the drawn top (h=60): inside the forgiven inset band.
    s.playerY = GROUND_Y - 56 - PLAYER_H / 2;
    s.playerVY = 0;
    s.grounded = false;
    s.coyote = 0;
    stepRun(s, 1 / 60);
    expect(s.status).toBe("running");
  });

  it("stars sit along the run and collect on touch", () => {
    const s = createRun(7);
    expect(s.stars.length).toBeGreaterThan(30);
    expect(s.starsCollected).toBe(0);
    const star = s.stars[0]!;
    star.x = PLAYER_X;
    star.y = s.playerY;
    stepRun(s, 1 / 60);
    expect(star.taken).toBe(true);
    expect(s.starsCollected).toBe(1);
    expect(STAR_COLLECT_R).toBeGreaterThanOrEqual(30);
    expect(runProgress(s)).toBeGreaterThan(0);
  });

  it("speed ramps gently across the run", () => {
    expect(speedAt(0)).toBe(SPEED_START_PX_S);
    expect(speedAt(RUN_DURATION_S)).toBe(SPEED_END_PX_S);
    expect(SPEED_END_PX_S).toBeGreaterThan(SPEED_START_PX_S);
    expect(SPEED_END_PX_S / SPEED_START_PX_S).toBeLessThan(1.6);
  });

  it("world geometry is sane", () => {
    expect(WORLD_W).toBe(480);
    expect(WORLD_H).toBe(640);
    expect(GROUND_H).toBeGreaterThan(0);
    expect(GROUND_Y).toBe(WORLD_H - GROUND_H);
    expect(PLAYER_HW * 2).toBeLessThan(OBSTACLE_KINDS[0]!.wMin);
    // The jump clears double the tallest barrier: generous by the numbers.
    const apex = (JUMP_VY * JUMP_VY) / (2 * GRAVITY);
    const tallest = Math.max(...OBSTACLE_KINDS.map((k) => k.hMax));
    expect(apex).toBeGreaterThan(tallest * 2);
    // ...and stays airborne long enough to float over the widest one.
    const airtime = (-2 * JUMP_VY) / GRAVITY;
    expect((airtime * SPEED_END_PX_S)).toBeGreaterThan(
      OBSTACLE_KINDS[2]!.wMax + PLAYER_HW * 2 + 60,
    );
  });

  it("a casual player with a 250ms reaction delay clears 85% of the stars", () => {
    // The difficulty test is a human thumb, not an autopilot: this bot
    // jumps on 250ms-stale observations and still passes every seed —
    // surviving the cap AND clearing the star bar at story end.
    const REACT_S = 0.25;
    const TRIGGER_S = 0.65; // observed time-to-front that fires a jump
    let survivals = 0;
    let passes = 0;
    let minPct = Infinity;
    for (let seed = 0; seed < 8; seed++) {
      const s: RunState = createRun(seed * 101 + 3);
      const dt = 1 / 60;
      const hist: { t: number; ttf: number; grounded: boolean }[] = [];
      let lastJump = -10;
      const frames = Math.ceil((RUN_DURATION_S + 1) / dt);
      for (let i = 0; i < frames && s.status === "running"; i++) {
        const speed = speedAt(s.t, s.targetS);
        const next = s.obstacles.find(
          (o) => o.x + o.w - HITBOX_INSET_X > PLAYER_X - PLAYER_HW,
        );
        const ttf = next
          ? (next.x + HITBOX_INSET_X - (PLAYER_X + PLAYER_HW)) / speed
          : Infinity;
        hist.push({ t: s.t, ttf, grounded: s.grounded });
        const obs = hist.find((h) => h.t >= s.t - REACT_S) ?? hist[0]!;
        if (
          obs.ttf <= TRIGGER_S &&
          obs.grounded &&
          (s.grounded || s.coyote > 0) &&
          s.t - lastJump > 0.3
        ) {
          jump(s);
          lastJump = s.t;
        }
        stepRun(s, dt);
      }
      if (s.status === "survived") survivals++;
      // Score like the game view: stars still ahead at the cap never
      // counted, what reached the player gates the quiz.
      if (evaluateStoryEnd(s)) passes++;
      minPct = Math.min(minPct, (s.starsCollected / s.stars.length) * 100);
    }
    expect(survivals).toBe(8);
    expect(passes).toBe(8);
    expect(minPct).toBeGreaterThanOrEqual(STAR_PASS_RATE * 100);
  });
});

describe("star threshold + sized runs", () => {
  it("85% exactly passes, a hair below fails", () => {
    expect(STAR_PASS_RATE).toBe(0.85);
    expect(passesStarThreshold(17, 20)).toBe(true);
    expect(passesStarThreshold(85, 100)).toBe(true);
    expect(passesStarThreshold(16, 20)).toBe(false);
    expect(passesStarThreshold(84, 100)).toBe(false);
    expect(passesStarThreshold(0, 10)).toBe(false);
    // No stars presented (story ended before the first arrival): pass.
    expect(passesStarThreshold(0, 0)).toBe(true);
  });

  it("story end drops unreached stars, scores what reached the player", () => {
    const s = createRun(7);
    // 17 taken + 3 reached-but-missed + 10 still ahead: 17/20 = 85%.
    s.stars = [
      ...Array.from({ length: 17 }, (_, i) => ({
        x: PLAYER_X - 100 - i,
        y: GROUND_Y - 44,
        taken: true,
      })),
      ...Array.from({ length: 3 }, (_, i) => ({
        x: PLAYER_X - 50 - i,
        y: GROUND_Y - 44,
        taken: false,
      })),
      ...Array.from({ length: 10 }, (_, i) => ({
        x: PLAYER_X + 5000 + i,
        y: GROUND_Y - 44,
        taken: false,
      })),
    ];
    s.starsCollected = 17;
    expect(evaluateStoryEnd(s)).toBe(true);
    expect(s.stars.length).toBe(20);

    // One fewer taken is 16/20 — a fail on the same layout.
    const f = createRun(7);
    f.stars = s.stars.map((star, i) => ({
      ...star,
      taken: i < 16,
    }));
    f.starsCollected = 16;
    expect(evaluateStoryEnd(f)).toBe(false);
    expect(f.stars.length).toBe(20);
  });

  it("shorter stories lay shorter tracks (same seed, shared prefix)", () => {
    const full = createRun(11);
    const short = createRun(11, 12);
    expect(full.targetS).toBe(RUN_DURATION_S);
    expect(short.targetS).toBe(12);
    expect(short.obstacles.length).toBeLessThan(full.obstacles.length);
    expect(short.stars.length).toBeLessThan(full.stars.length);
    expect(short.obstacles.length).toBeGreaterThan(2);
    // Same seed: the short track is the full track's opening.
    for (let i = 0; i < short.obstacles.length; i++) {
      expect(short.obstacles[i]!.x).toBe(full.obstacles[i]!.x);
      expect(short.obstacles[i]!.w).toBe(full.obstacles[i]!.w);
    }
    // The ramp and progress bar run over the sized span, not the cap.
    expect(runDistance(12)).toBeLessThan(runDistance());
    expect(speedAt(6, 12)).toBeGreaterThan(speedAt(6));
    const s = createRun(11, 12);
    s.t = 6;
    expect(runProgress(s)).toBeCloseTo(0.5, 9);
  });

  it("the cap still ends a run the narration never finishes", () => {
    const s = createRun(7, 12);
    s.obstacles = [];
    s.stars = [];
    for (let t = 0; t < RUN_DURATION_S + 1; t += 1 / 60) stepRun(s, 1 / 60);
    expect(s.t).toBeGreaterThanOrEqual(RUN_DURATION_S);
    expect(s.status).toBe("survived");
  });
});
