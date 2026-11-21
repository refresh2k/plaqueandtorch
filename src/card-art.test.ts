import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyProgress, type RewardCard } from "./types.js";

vi.mock("./quota-app.js", () => ({
  getQuotaAI: vi.fn(() => ({ ai: { mockedAI: true } })),
  isQuotaConfigured: vi.fn(() => true),
}));

const generateContent = vi.fn();
vi.mock("firebase/ai", () => ({
  getGenerativeModel: vi.fn(() => ({ generateContent })),
  ResponseModality: { AUDIO: "AUDIO", TEXT: "TEXT", IMAGE: "IMAGE" },
}));

afterEach(() => {
  vi.clearAllMocks();
});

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

describe("reward-card art", () => {
  it("builds the prompt from the cleared markers (unique per run)", async () => {
    const { buildCardImagePrompt } = await import("./card-art.js");
    const prompt = buildCardImagePrompt(card());
    expect(prompt).toContain("Echoes of Selma");
    expect(prompt).toContain("Freedom Trail");
    expect(prompt).toContain("Edmund Pettus Bridge");
    expect(prompt).toContain("Brown Chapel");
    expect(prompt).toContain("no words, no letters");
  });

  it("returns a data URL for the generated image", async () => {
    const { generateCardArt } = await import("./card-art.js");
    generateContent.mockResolvedValueOnce({
      response: {
        inlineDataParts: () => [
          { inlineData: { data: "aW1hZ2U=", mimeType: "image/png" } },
        ],
      },
    });
    const url = await generateCardArt(card());
    expect(url).toBe("data:image/png;base64,aW1hZ2U=");
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it("throws when the response carries no image", async () => {
    const { generateCardArt } = await import("./card-art.js");
    generateContent.mockResolvedValueOnce({
      response: { inlineDataParts: () => [] },
    });
    await expect(generateCardArt(card())).rejects.toThrow(/no image/);
  });

  it("one-image cap: no candidate once any card has art", async () => {
    const { firstCardNeedingArt } = await import("./card-art.js");
    expect(firstCardNeedingArt([])).toBeNull();
    expect(firstCardNeedingArt([card()])?.id).toBe("card-q1");
    expect(
      firstCardNeedingArt([card(), card({ id: "card-q2" })])?.id,
    ).toBe("card-q1");
    expect(
      firstCardNeedingArt([
        card({ imageUrl: "data:image/png;base64,x" }),
        card({ id: "card-q2" }),
      ]),
    ).toBeNull();
  });

  it("saves generated art onto the first art-less card", async () => {
    const { generateFirstCardArt } = await import("./card-art.js");
    const progress = { ...emptyProgress(), cards: [card()] };
    let saved = progress;
    await generateFirstCardArt(
      () => saved,
      async (p) => {
        saved = p;
      },
      async () => "data:image/png;base64,art",
    );
    expect(saved.cards[0]?.imageUrl).toBe("data:image/png;base64,art");
  });

  it("stays quiet for five minutes after a failure", async () => {
    const { generateFirstCardArt } = await import("./card-art.js");
    const progress = { ...emptyProgress(), cards: [card()] };
    let calls = 0;
    const failing = async (): Promise<string> => {
      calls++;
      throw new Error("billing required");
    };
    // Far-future clock so this attempt runs regardless of test order.
    await generateFirstCardArt(
      () => progress,
      async () => undefined,
      failing,
      Date.now() + 10 * 60 * 1000,
    );
    expect(calls).toBe(1);
    // Immediate retry stays quiet.
    await generateFirstCardArt(
      () => progress,
      async () => undefined,
      failing,
    );
    expect(calls).toBe(1);
  });

  it("never throws: a failed generation leaves the card procedural", async () => {
    const { generateFirstCardArt } = await import("./card-art.js");
    const progress = { ...emptyProgress(), cards: [card()] };
    const saved: typeof progress[] = [];
    let calls = 0;
    await expect(
      generateFirstCardArt(
        () => progress,
        async (p) => {
          saved.push(p);
        },
        async () => {
          calls++;
          throw new Error("billing required");
        },
        // Far-future clock: run the attempt despite the quiet test above.
        Date.now() + 10 * 60 * 1000,
      ),
    ).resolves.toBeUndefined();
    expect(calls).toBe(1);
    expect(saved).toHaveLength(0);
    expect(progress.cards[0]?.imageUrl).toBeNull();
  });
});
