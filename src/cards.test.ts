import { describe, expect, it } from "vitest";
import { cardHtml } from "./cards.js";
import type { RewardCard } from "./types.js";

function card(over: Partial<RewardCard> = {}): RewardCard {
  return {
    id: "card-q1",
    questId: "q1",
    questName: "Echoes of Selma",
    theme: "Freedom Trail",
    era: "civil-war",
    markerNames: ["Edmund Pettus Bridge"],
    storyBeats: ["A march began at the chapel."],
    earnedAt: 1700000000000,
    imageUrl: null,
    ...over,
  };
}

describe("reward-card rendering", () => {
  it("prefers the card's saved imageUrl over canonical art", () => {
    const html = cardHtml(card({ imageUrl: "data:image/png;base64,own" }), {
      q1: "q1.jpg",
    });
    expect(html).toContain('src="data:image/png;base64,own"');
    expect(html).not.toContain("card-art--procedural");
  });

  it("renders canonical manifest art when the card has none saved", () => {
    const html = cardHtml(card(), { q1: "q1.jpg" });
    expect(html).toContain('src="/card-art/q1.jpg"');
    expect(html).not.toContain("card-art--procedural");
  });

  it("falls back to the placeholder image with no art anywhere", () => {
    const html = cardHtml(card({ questId: "q-missing" }), { q1: "q1.jpg" });
    expect(html).toContain('src="/card-art/placeholder.jpg"');
    // The gradient container stays behind the image as the final fallback.
    expect(html).toContain("card-art--procedural");
    expect(html).toContain("onerror");
  });
});
