import { describe, expect, it } from "vitest";
import { condenseLocally, stripMarkdown, wordCount } from "./story.js";
import { ALL_MARKERS } from "./markers.js";
import { STORY_WORDS_MAX } from "./game-config.js";

describe("story", () => {
  it("strips markdown to plain speech text", () => {
    expect(stripMarkdown("**Bold** and *italic* [link](http://x)")).toBe("Bold and italic link");
  });

  it("counts words", () => {
    expect(wordCount("  one two  three ")).toBe(3);
    expect(wordCount("")).toBe(0);
  });

  it("condenses every marker within the word budget", () => {
    for (const m of ALL_MARKERS) {
      const script = condenseLocally(m);
      expect(script.length).toBeGreaterThan(0);
      expect(wordCount(script)).toBeLessThanOrEqual(STORY_WORDS_MAX);
    }
  });

  it("leads with the marker title", () => {
    const script = condenseLocally(ALL_MARKERS[0]!);
    expect(script.startsWith(ALL_MARKERS[0]!.title)).toBe(true);
  });
});
