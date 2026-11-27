/**
 * Unified torchlight glow: the lit circles merge into ONE silhouette and
 * only its outer edge glows — overlapping spots blend with no interior
 * rings. The rim is the blurred silhouette with the silhouette itself cut
 * back out, so it hugs the union boundary.
 */
import { describe, expect, it } from "vitest";
import {
  FOG_EDGE_FEATHER,
  FOG_PUNCH_FILL,
  LIT_GLOW_BLUR,
  LIT_GLOW_COLOR,
  LIT_SILHOUETTE_FILL,
  paintLitGlowRim,
  paintLitSilhouette,
  punchFogWithUnion,
  traceLitUnion,
} from "./map-glow.js";

/** Overlapping pair plus a lone spot: the blend case and the solo case. */
const CIRCLES = [
  { x: 100, y: 100, r: 60 },
  { x: 140, y: 110, r: 60 },
  { x: 300, y: 200, r: 40 },
];

interface CtxEvent {
  kind: "call" | "set";
  name: string;
  value: unknown;
}

type SpiedCtx = CanvasRenderingContext2D & { __events: CtxEvent[] };

/** Canvas2d fake recording calls and property writes in order. */
function fakeCtx(): SpiedCtx {
  const events: CtxEvent[] = [];
  return new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === "__events") return events;
        return (...args: unknown[]) => {
          events.push({ kind: "call", name: String(prop), value: args });
          return undefined;
        };
      },
      set(_t, prop, value) {
        events.push({ kind: "set", name: String(prop), value });
        return true;
      },
    },
  ) as unknown as SpiedCtx;
}

function callsOf(ctx: SpiedCtx, name: string): unknown[][] {
  return ctx.__events
    .filter((e) => e.kind === "call" && e.name === name)
    .map((e) => e.value as unknown[]);
}

describe("traceLitUnion", () => {
  it("traces every circle into a single path", () => {
    const ctx = fakeCtx();
    traceLitUnion(ctx, CIRCLES);
    expect(callsOf(ctx, "beginPath")).toHaveLength(1);
    const arcs = callsOf(ctx, "arc");
    expect(arcs).toHaveLength(CIRCLES.length);
    expect(arcs[0]).toEqual([100, 100, 60, 0, Math.PI * 2]);
    expect(arcs[1]).toEqual([140, 110, 60, 0, Math.PI * 2]);
    expect(arcs[2]).toEqual([300, 200, 40, 0, Math.PI * 2]);
  });

  it("traces nothing for no circles", () => {
    const ctx = fakeCtx();
    traceLitUnion(ctx, []);
    expect(callsOf(ctx, "arc")).toHaveLength(0);
    expect(callsOf(ctx, "beginPath")).toHaveLength(1);
  });
});

describe("paintLitSilhouette", () => {
  it("paints overlapping spots with one fill and no gradients", () => {
    const ctx = fakeCtx();
    paintLitSilhouette(ctx, CIRCLES, 800, 600, 1);
    // One fill for the whole union — never one gradient per spot.
    expect(callsOf(ctx, "fill")).toHaveLength(1);
    expect(callsOf(ctx, "createRadialGradient")).toHaveLength(0);
    expect(callsOf(ctx, "clearRect")).toHaveLength(1);
    const fillIdx = ctx.__events.findIndex(
      (e) => e.kind === "call" && e.name === "fill",
    );
    const styleSets = ctx.__events.filter(
      (e, i) => e.kind === "set" && e.name === "fillStyle" && i < fillIdx,
    );
    expect(styleSets.at(-1)?.value).toBe(LIT_SILHOUETTE_FILL);
  });
});

describe("punchFogWithUnion", () => {
  it("punches the fog with one union fill, never per-spot gradients", () => {
    const ctx = fakeCtx();
    punchFogWithUnion(ctx, CIRCLES);
    // One fill for the whole union — per-circle gradients would leave
    // interior arcs and a second outline offset from the rim.
    expect(callsOf(ctx, "fill")).toHaveLength(1);
    expect(callsOf(ctx, "createRadialGradient")).toHaveLength(0);
    expect(callsOf(ctx, "beginPath")).toHaveLength(1);
    expect(callsOf(ctx, "arc")).toHaveLength(CIRCLES.length);
  });

  it("erases with a feathered shadow and restores state", () => {
    const ctx = fakeCtx();
    punchFogWithUnion(ctx, CIRCLES);
    const fillIdx = ctx.__events.findIndex(
      (e) => e.kind === "call" && e.name === "fill",
    );
    const before = ctx.__events.slice(0, fillIdx);
    expect(before).toContainEqual({
      kind: "set",
      name: "globalCompositeOperation",
      value: "destination-out",
    });
    expect(before).toContainEqual({
      kind: "set",
      name: "shadowBlur",
      value: FOG_EDGE_FEATHER,
    });
    expect(before).toContainEqual({
      kind: "set",
      name: "fillStyle",
      value: FOG_PUNCH_FILL,
    });
    const after = ctx.__events.slice(fillIdx + 1);
    expect(after).toContainEqual({
      kind: "set",
      name: "shadowBlur",
      value: 0,
    });
    const composites = ctx.__events.filter(
      (e) => e.kind === "set" && e.name === "globalCompositeOperation",
    );
    expect(composites.at(-1)?.value).toBe("source-over");
  });

  it("keeps the punch opaque and the feather on the rim's band", () => {
    expect(FOG_PUNCH_FILL).toMatch(/,\s*1\)$/);
    expect(FOG_EDGE_FEATHER).toBeGreaterThan(0);
    expect(FOG_EDGE_FEATHER).toBe(LIT_GLOW_BLUR);
  });
});

describe("paintLitGlowRim", () => {
  it("cuts the silhouette out of its own blurred copy", () => {
    const ctx = fakeCtx();
    const shape = {} as HTMLCanvasElement;
    paintLitGlowRim(ctx, shape, 800, 600, 1);
    const draws = ctx.__events.filter(
      (e) => e.kind === "call" && e.name === "drawImage",
    );
    // Blurred copy first, then the crisp cut-out — the rim that remains
    // hugs only the union outline.
    expect(draws).toHaveLength(2);
    const first = ctx.__events.indexOf(draws[0] as CtxEvent);
    const second = ctx.__events.indexOf(draws[1] as CtxEvent);
    const before = ctx.__events.slice(0, first);
    expect(before).toContainEqual({
      kind: "set",
      name: "shadowColor",
      value: LIT_GLOW_COLOR,
    });
    expect(before).toContainEqual({
      kind: "set",
      name: "shadowBlur",
      value: LIT_GLOW_BLUR,
    });
    const between = ctx.__events.slice(first + 1, second);
    expect(between).toContainEqual({
      kind: "set",
      name: "globalCompositeOperation",
      value: "destination-out",
    });
    expect(between).toContainEqual({
      kind: "set",
      name: "shadowBlur",
      value: 0,
    });
    const composites = ctx.__events.filter(
      (e) => e.kind === "set" && e.name === "globalCompositeOperation",
    );
    expect(composites.at(-1)?.value).toBe("source-over");
  });
});

describe("glow constants", () => {
  it("uses a soft translucent rim", () => {
    expect(LIT_GLOW_BLUR).toBeGreaterThan(0);
    const m = LIT_GLOW_COLOR.match(/rgba\(\d+,\s*\d+,\s*\d+,\s*([\d.]+)\)/);
    expect(m).not.toBeNull();
    const alpha = Number(m![1]);
    expect(alpha).toBeGreaterThan(0);
    expect(alpha).toBeLessThan(1);
  });

  it("keeps the silhouette opaque so the cut-out stays crisp", () => {
    expect(LIT_SILHOUETTE_FILL).toMatch(/,\s*1\)$/);
  });
});
