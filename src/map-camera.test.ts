import { describe, expect, it } from "vitest";
import {
  clampCamera,
  fitCamera,
  kmToWorld,
  lerpCamera,
  localTorchCamera,
  panBy,
  projectWorld,
  screenToWorld,
  unprojectWorld,
  usOverviewCamera,
  WORLD_H,
  WORLD_W,
  zoomAt,
} from "./map-camera.js";

describe("world projection", () => {
  it("round-trips lat/lng through world space", () => {
    for (const [lat, lng] of [
      [30.22, -92.02],
      [32.35, -90.88],
      [48.0, -124.0],
      [25.0, -80.0],
    ]) {
      const w = projectWorld(lat, lng);
      const back = unprojectWorld(w.x, w.y);
      expect(back.lat).toBeCloseTo(lat, 6);
      expect(back.lng).toBeCloseTo(lng, 6);
    }
  });

  it("clamps outliers to the world edges", () => {
    const w = projectWorld(70, -170);
    expect(w.x).toBe(0);
    expect(w.y).toBe(0);
  });

  it("scales km linearly and sanely (~170km is a small patch of the US)", () => {
    const r = kmToWorld(170);
    expect(r).toBeGreaterThan(0);
    expect(kmToWorld(340)).toBeCloseTo(r * 2, 9);
    expect(r / WORLD_W).toBeLessThan(0.05);
  });

  it("round-trips world through screen space", () => {
    const cam = { cx: 1000, cy: 400, zoom: 1.3 };
    const w = screenToWorld(cam, 123, 321, 390, 500);
    expect(w.x).toBeCloseTo(
      (123 - 390 / 2) / 1.3 + 1000,
      9,
    );
    expect(w.y).toBeCloseTo(
      (321 - 500 / 2) / 1.3 + 400,
      9,
    );
  });
});

describe("framing cameras", () => {
  it("fits the whole US inside the viewport", () => {
    const cam = usOverviewCamera(390, 500);
    // World corners land inside the viewport (with 8px pad).
    expect(cam.zoom * WORLD_W).toBeLessThanOrEqual(390 - 16 + 1);
    expect(cam.zoom * WORLD_H).toBeLessThanOrEqual(500 - 16 + 1);
    expect(cam.cx).toBeCloseTo(WORLD_W / 2, 9);
    expect(cam.cy).toBeCloseTo(WORLD_H / 2, 9);
  });

  it("lands the Local Torch on the player's region, zoomed in", () => {
    const home = { lat: 30.22, lng: -92.02 };
    const cam = localTorchCamera(home.lat, home.lng, 170, 390, 500);
    const homeW = projectWorld(home.lat, home.lng);
    expect(cam.cx).toBeCloseTo(homeW.x, 9);
    expect(cam.cy).toBeCloseTo(homeW.y, 9);
    const over = usOverviewCamera(390, 500);
    expect(cam.zoom).toBeGreaterThan(over.zoom * 6);
    // The 170km lit circle spans most of the smaller viewport dimension.
    expect(kmToWorld(170) * 2 * cam.zoom).toBeCloseTo(390 * 0.92, 0);
  });

  it("fitCamera centers an arbitrary rect", () => {
    const cam = fitCamera(100, 100, 300, 200, 400, 400, 0);
    expect(cam.cx).toBe(200);
    expect(cam.cy).toBe(150);
    expect(cam.zoom).toBeCloseTo(2, 9);
  });
});

describe("camera motion", () => {
  it("zoomAt keeps the anchor fixed on screen", () => {
    const cam = usOverviewCamera(390, 500);
    // Zoom in 4x around a central point: anchor world point must not move.
    const next = zoomAt(cam, 240, 260, 4, 390, 500);
    const before = screenToWorld(cam, 240, 260, 390, 500);
    const after = screenToWorld(next, 240, 260, 390, 500);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
  });

  it("clamps runaway zoom and wandering centers", () => {
    const over = usOverviewCamera(390, 500);
    const tiny = clampCamera({ cx: 0, cy: 0, zoom: 0.0001 }, 390, 500);
    expect(tiny.zoom).toBeCloseTo(over.zoom, 9);
    const huge = clampCamera({ cx: 0, cy: 0, zoom: 9999 }, 390, 500);
    expect(huge.zoom).toBeCloseTo(over.zoom * 48, 6);
    const lost = clampCamera(
      { cx: -99999, cy: 99999, zoom: over.zoom },
      390,
      500,
    );
    expect(lost.cx).toBeGreaterThan(-WORLD_W);
    expect(lost.cy).toBeLessThan(WORLD_H * 2);
  });

  it("pans in screen space scaled by zoom", () => {
    const cam = { cx: 1000, cy: 400, zoom: 2 };
    const next = panBy(cam, 20, -10);
    expect(next.cx).toBe(990);
    expect(next.cy).toBe(405);
  });

  it("lerps between cameras for button tweens", () => {
    const a = { cx: 0, cy: 0, zoom: 1 };
    const b = { cx: 100, cy: 50, zoom: 3 };
    expect(lerpCamera(a, b, 0)).toEqual(a);
    expect(lerpCamera(a, b, 1)).toEqual(b);
    expect(lerpCamera(a, b, 0.5)).toEqual({ cx: 50, cy: 25, zoom: 2 });
  });
});
