/**
 * Map + right-rail translucency: the map stage, the map canvas paint, and
 * the desktop rail panels stay readable but let the generated cartography
 * backdrop show through. The fog itself stays dark — fog of war must read.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MAP_FOG_FILL, MAP_LAND_FILL, MAP_WATER_FILL } from "./views/map-view.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const css = (): string => readFileSync(join(root, "src", "style.css"), "utf8");

/** All declaration blocks for one selector. */
function blocksOf(selector: string): string[] {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return [...css().matchAll(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, "g"))].map(
    (m) => m[1] as string,
  );
}

/** Alpha of the rgb triple's background fill inside a selector's rules. */
function backgroundAlpha(selector: string, rgb: string): number {
  const block = blocksOf(selector).find((b) => b.includes("background"));
  expect(block, `${selector} has a background`).toBeDefined();
  const m = (block as string).match(
    new RegExp(`rgba\\(${rgb},\\s*([\\d.]+)\\)`),
  );
  expect(m, `${selector} background is rgba(${rgb}, …)`).not.toBeNull();
  return Number(m![1]);
}

function fillAlpha(fill: string): number {
  const m = fill.match(/rgba\(\d+,\s*\d+,\s*\d+,\s*([\d.]+)\)/);
  expect(m, `translucent canvas fill: ${fill}`).not.toBeNull();
  return Number(m![1]);
}

describe("rail + stage translucency", () => {
  it("keeps the desktop rail translucent but readable", () => {
    const alpha = backgroundAlpha(".dt-rail", String.raw`17,\s*22,\s*34`);
    expect(alpha).toBeGreaterThanOrEqual(0.4);
    expect(alpha).toBeLessThanOrEqual(0.65);
  });

  it("keeps the desktop stage translucent", () => {
    const alpha = backgroundAlpha(".dt-stage", String.raw`6,\s*9,\s*17`);
    expect(alpha).toBeGreaterThanOrEqual(0.2);
    expect(alpha).toBeLessThanOrEqual(0.4);
  });

  it("keeps the map stage and canvas translucent", () => {
    for (const selector of [".map-stage", "#map-canvas"]) {
      const alpha = backgroundAlpha(selector, String.raw`6,\s*9,\s*17`);
      expect(alpha).toBeGreaterThanOrEqual(0.2);
      expect(alpha).toBeLessThanOrEqual(0.45);
    }
  });

  it("keeps the rail text wells translucent", () => {
    for (const selector of [".run-story", ".drawer-summary"]) {
      const alpha = backgroundAlpha(selector, String.raw`8,\s*10,\s*16`);
      expect(alpha).toBeLessThanOrEqual(0.45);
    }
  });
});

describe("map canvas fills", () => {
  it("paints water and land translucent so the backdrop shows through", () => {
    expect(fillAlpha(MAP_WATER_FILL)).toBeGreaterThanOrEqual(0.4);
    expect(fillAlpha(MAP_WATER_FILL)).toBeLessThanOrEqual(0.6);
    expect(fillAlpha(MAP_LAND_FILL)).toBeGreaterThanOrEqual(0.45);
    expect(fillAlpha(MAP_LAND_FILL)).toBeLessThanOrEqual(0.65);
  });

  it("keeps the fog dark enough to read as fog", () => {
    expect(fillAlpha(MAP_FOG_FILL)).toBeGreaterThanOrEqual(0.55);
    expect(fillAlpha(MAP_FOG_FILL)).toBeLessThanOrEqual(0.8);
  });
});
