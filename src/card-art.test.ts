import { describe, expect, it } from "vitest";
import {
  buildCardImagePrompt,
  canonicalArtFile,
  canonicalArtUrl,
  resolveCardArt,
  type CardArtManifest,
} from "./card-art.js";
import type { RewardCard } from "./types.js";

function card(over: Partial<RewardCard> = {}): RewardCard {
  return {
    id: "card-q1",
    questId: "q1",
    questName: "Echoes of Selma",
    theme: "Freedom Trail",
    era: "civil-war",
    markerNames: ["Edmund Pettus Bridge", "Brown Chapel"],
    storyBeats: ["A march began at the chapel.", "The bridge changed history."],
    earnedAt: 1700000000000,
    imageUrl: null,
    ...over,
  };
}

const manifest: CardArtManifest = { q1: "q1.jpg", "q-abc": "q-abc.jpg" };

describe("reward-card art", () => {
  it("builds the prompt from the cleared markers (one per quest)", () => {
    const prompt = buildCardImagePrompt(card());
    expect(prompt).toContain("Echoes of Selma");
    expect(prompt).toContain("Freedom Trail");
    expect(prompt).toContain("Edmund Pettus Bridge");
    expect(prompt).toContain("Brown Chapel");
    expect(prompt).toContain("no words, no letters");
  });

  it("resolves the canonical file for a covered quest, null otherwise", () => {
    expect(canonicalArtFile("q1", manifest)).toBe("q1.jpg");
    expect(canonicalArtFile("q-missing", manifest)).toBeNull();
    expect(canonicalArtFile("q1", {})).toBeNull();
  });

  it("builds the canonical URL under card-art/", () => {
    expect(canonicalArtUrl("q1", manifest)).toBe("/card-art/q1.jpg");
    expect(canonicalArtUrl("q-missing", manifest)).toBeNull();
  });

  it("lookup order: saved imageUrl first", () => {
    const resolved = resolveCardArt(
      card({ imageUrl: "data:image/png;base64,own" }),
      manifest,
    );
    expect(resolved).toBe("data:image/png;base64,own");
  });

  it("lookup order: canonical art fills cards that have none", () => {
    expect(resolveCardArt(card(), manifest)).toBe("/card-art/q1.jpg");
  });

  it("lookup order: null (procedural card) when neither exists", () => {
    expect(resolveCardArt(card({ questId: "q-missing" }), manifest)).toBeNull();
    expect(resolveCardArt(card(), {})).toBeNull();
  });
});
