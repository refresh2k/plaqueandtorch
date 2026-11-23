import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  condenseLocally,
  getStoredStory,
  stripMarkdown,
  wordCount,
  writeStory,
} from "./story.js";
import STORY_STORE from "./data/stories.json";
import { ALL_MARKERS, getMarker, PLACED_MARKERS } from "./markers.js";
import { STORY_WORDS_MAX } from "./game-config.js";
import type { Marker } from "./types.js";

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

  it("resolves a stored story for a covered marker", () => {
    const ids = Object.keys(
      (STORY_STORE as unknown as { stories: Record<string, unknown> }).stories,
    );
    expect(ids.length).toBeGreaterThan(0);
    const marker = getMarker(ids[0]!)!;
    const stored = getStoredStory(marker.id);
    expect(stored).toBeDefined();
    expect(typeof stored!.text).toBe("string");
    expect(stored!.text.length).toBeGreaterThan(0);
    expect(["plaque", "wikipedia", "brief"]).toContain(stored!.basis);
  });

  it("returns undefined for a marker with no stored story", () => {
    expect(getStoredStory("no-such-marker")).toBeUndefined();
  });

  it("has no duplicated story keys (strict raw scan; JSON.parse hides them)", () => {
    // A normal import silently keeps the last of any duplicated keys, so
    // scan the raw text: every "<id>": { occurrence must be unique and
    // every occurrence must survive parsing (Run Z).
    const raw = readFileSync(new URL("./data/stories.json", import.meta.url), "utf8");
    const keys = [...raw.matchAll(/"([a-z]{2}-\d+)"\s*:\s*\{/g)].map(
      (m) => m[1] as string,
    );
    const dupes = [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))];
    expect(dupes, `duplicated story keys: ${dupes.join(", ")}`).toEqual([]);
    const store = (
      STORY_STORE as unknown as { stories: Record<string, unknown> }
    ).stories;
    expect(keys.length).toBe(Object.keys(store).length);
  });

  it("prefers the stored story over live generation", async () => {
    const ids = Object.keys(
      (STORY_STORE as unknown as { stories: Record<string, unknown> }).stories,
    );
    const marker = getMarker(ids[0]!)!;
    const story = await writeStory(marker);
    expect(story.text).toBe(getStoredStory(marker.id)!.text);
    expect(story.source).toBe("in_cloud");
    expect(story.wordCount).toBe(wordCount(story.text));
  });

  it("falls back to local condensation without a stored story", async () => {
    const marker: Marker = {
      ...ALL_MARKERS[0]!,
      id: "test-no-stored-story",
    };
    expect(getStoredStory(marker.id)).toBeUndefined();
    // Nano is absent in Node, so the fallback is the condensation itself.
    const story = await writeStory(marker);
    expect(story.text).toBe(condenseLocally(marker));
    expect(story.source).toBe("on_device");
  });

  it("moves past a Nano session that never resolves (unready desktop Nano)", async () => {
    // A present-but-unready Nano: create() pends on a model download.
    vi.stubGlobal("LanguageModel", {
      create: () => new Promise(() => {}),
    });
    try {
      const marker: Marker = {
        ...ALL_MARKERS[0]!,
        id: "test-no-stored-story",
      };
      const start = Date.now();
      const story = await writeStory(marker, { nanoTimeoutMs: 15 });
      expect(Date.now() - start).toBeLessThan(2000);
      expect(story.text).toBe(condenseLocally(marker));
      expect(story.modelNote).toBe("local condensation");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("covers every placed marker with a gate-passing story", () => {
    const store = (
      STORY_STORE as unknown as {
        stories: Record<string, { text: string; basis: string; article?: string }>;
      }
    ).stories;
    expect(Object.keys(store).length).toBe(PLACED_MARKERS.length);
    for (const marker of PLACED_MARKERS) {
      const entry = store[marker.id];
      expect(entry, `missing story for ${marker.id}`).toBeDefined();
      expect(getStoredStory(marker.id), `malformed story for ${marker.id}`).toBeDefined();
      const n = wordCount(entry.text);
      const [lo, hi] = entry.basis === "plaque" ? [80, 130] : [50, 130];
      expect(n, `${marker.id} word count ${n}`).toBeGreaterThanOrEqual(lo);
      expect(n, `${marker.id} word count ${n}`).toBeLessThanOrEqual(hi);
      if (entry.basis === "plaque") {
        // Plaque stories must not re-read the inscription: no verbatim
        // run of 8+ words.
        const toks = (t: string): string[] =>
          t
            .toLowerCase()
            .replace(/[^a-z0-9'\s]/g, " ")
            .split(/\s+/)
            .filter(Boolean);
        const src8 = new Set<string>();
        const st = toks(stripMarkdown(marker.inscription));
        for (let i = 0; i + 8 <= st.length; i++) {
          src8.add(st.slice(i, i + 8).join(" "));
        }
        const ht = toks(entry.text);
        for (let i = 0; i + 8 <= ht.length; i++) {
          expect(
            src8.has(ht.slice(i, i + 8).join(" ")),
            `${marker.id} re-reads its inscription`,
          ).toBe(false);
        }
      }
      if (entry.basis === "wikipedia") {
        expect(typeof entry.article).toBe("string");
        expect(entry.article!.length).toBeGreaterThan(0);
      }
    }
  });
});
