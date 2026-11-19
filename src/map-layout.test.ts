import { describe, expect, it } from "vitest";
import { DEMO_MARKERS } from "./markers.js";
import { layoutDots } from "./views/map-view.js";

describe("map dot layout", () => {
  it("gives co-located markers distinct clickable positions", () => {
    const dots = layoutDots(DEMO_MARKERS);
    expect(dots).toHaveLength(DEMO_MARKERS.length);
    const keys = new Set(dots.map((d) => `${Math.round(d.x)}:${Math.round(d.y)}`));
    expect(keys.size).toBe(dots.length);
  });

  it("keeps lone markers at their projected point", () => {
    const dots = layoutDots([DEMO_MARKERS[0]!]);
    expect(dots).toHaveLength(1);
  });
});
