/**
 * Page backdrop: the generated cartography image ships in public/ and the
 * stylesheet layers it behind the app background, framing the map stage
 * and game boxes.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("page backdrop", () => {
  it("ships the map backdrop image", () => {
    const p = join(root, "public", "map-backdrop.jpg");
    expect(existsSync(p)).toBe(true);
    expect(statSync(p).size).toBeGreaterThan(10_000);
  });

  it("layers the backdrop behind the body background", () => {
    const css = readFileSync(join(root, "src", "style.css"), "utf8");
    expect(css).toContain("/map-backdrop.jpg");
  });

  it("keeps the veil light enough to see the backdrop", () => {
    const css = readFileSync(join(root, "src", "style.css"), "utf8");
    const veil = css.match(
      /linear-gradient\(rgba\(8,\s*10,\s*16,\s*([\d.]+)\),\s*rgba\(8,\s*10,\s*16,\s*([\d.]+)\)\)/,
    );
    expect(veil).not.toBeNull();
    for (const alpha of [Number(veil![1]), Number(veil![2])]) {
      expect(alpha).toBeLessThanOrEqual(0.6);
    }
  });
});
