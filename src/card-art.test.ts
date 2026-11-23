import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ART_RETRY_QUIET_MS,
  buildCardImagePrompt,
  canonicalArtFile,
  canonicalArtUrl,
  cardNeedsArt,
  cardsNeedingArt,
  CARD_IMAGE_MODEL,
  generateCardArt,
  generateMissingCardArt,
  generateQuestCardArt,
  isArtQuiet,
  placeholderArtUrl,
  quietMsForFailures,
  resolveCardArt,
  __resetCardArtRuntimeForTest,
  type CardArtManifest,
} from "./card-art.js";
import { mintRewardCard } from "./cards.js";
import { isQuotaConfigured } from "./quota-app.js";
import { emptyProgress, type Marker, type Quest, type RewardCard } from "./types.js";

vi.mock("./quota-app.js", () => ({
  getQuotaAI: vi.fn(() => ({ ai: { mockedAI: true } })),
  isQuotaConfigured: vi.fn(() => true),
}));

const generateContent = vi.fn();
vi.mock("firebase/ai", () => ({
  getGenerativeModel: vi.fn(() => ({ generateContent })),
  ResponseModality: { AUDIO: "AUDIO", TEXT: "TEXT", IMAGE: "IMAGE" },
}));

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

function marker(over: Partial<Marker> = {}): Marker {
  return {
    id: "al-05",
    state: "Alabama",
    title: "Edmund Pettus Bridge",
    location: "Selma",
    county: "Dallas County",
    lat: 32.41,
    lng: -87.02,
    fullText: true,
    inscription: "In 1965 the march crossed the bridge at dawn.",
    source: "https://www.hmdb.org/m.asp?m=1",
    era: "modern",
    year: 1965,
    ...over,
  };
}

const manifest: CardArtManifest = { q1: "q1.jpg", "q-abc": "q-abc.jpg" };
const T0 = 1_000_000_000_000;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isQuotaConfigured).mockReturnValue(true);
  __resetCardArtRuntimeForTest();
});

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

  it("lookup order: null (placeholder image) when neither exists", () => {
    expect(resolveCardArt(card({ questId: "q-missing" }), manifest)).toBeNull();
    expect(resolveCardArt(card(), {})).toBeNull();
  });

  it("resolution order unchanged: saved → manifest → generation → placeholder image", () => {
    expect(
      resolveCardArt(
        card({ imageUrl: "data:image/png;base64,own" }),
        manifest,
      ),
    ).toBe("data:image/png;base64,own");
    expect(resolveCardArt(card(), manifest)).toBe("/card-art/q1.jpg");
    expect(resolveCardArt(card({ questId: "q-missing" }), manifest)).toBeNull();
    expect(cardNeedsArt(card({ questId: "q-missing" }), manifest)).toBe(true);
    expect(placeholderArtUrl()).toBe("/card-art/placeholder.jpg");
  });

  it("placeholder is a static asset, not a quest painting", () => {
    const dir = fileURLToPath(new URL("../public/card-art/", import.meta.url));
    const shipped = JSON.parse(readFileSync(`${dir}manifest.json`, "utf8"));
    expect(Object.values(shipped)).not.toContain("placeholder.jpg");
    expect(shipped["placeholder"]).toBeUndefined();
    expect(existsSync(`${dir}placeholder.jpg`)).toBe(true);
  });

  it("needs generation only when saved and manifest art are both absent", () => {
    expect(cardNeedsArt(card({ questId: "q-missing" }), manifest)).toBe(true);
    expect(cardNeedsArt(card(), manifest)).toBe(false);
    expect(
      cardNeedsArt(
        card({ questId: "q-missing", imageUrl: "data:image/png;base64,own" }),
        manifest,
      ),
    ).toBe(false);
  });

  it("no cap: every art-less card is a candidate, even with art elsewhere", () => {
    const cards = [
      card({ id: "card-a", questId: "qa", imageUrl: "data:image/png;base64,x" }),
      card({ id: "card-b", questId: "qb" }),
      card({ id: "card-c", questId: "qc" }),
    ];
    expect(cardsNeedingArt(cards, {}).map((c) => c.id)).toEqual([
      "card-b",
      "card-c",
    ]);
  });

  it("generates through the live AI handle as an image data URL", async () => {
    generateContent.mockResolvedValueOnce({
      response: {
        inlineDataParts: () => [
          { inlineData: { data: "aW1hZ2U=", mimeType: "image/png" } },
        ],
      },
    });
    const url = await generateCardArt(card());
    expect(url).toBe("data:image/png;base64,aW1hZ2U=");
    const aiMod = await import("firebase/ai");
    expect(aiMod.getGenerativeModel).toHaveBeenCalledWith(
      { mockedAI: true },
      expect.objectContaining({
        model: CARD_IMAGE_MODEL,
        generationConfig: { responseModalities: ["IMAGE"] },
      }),
    );
    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(String(generateContent.mock.calls[0]![0])).toContain(
      "Echoes of Selma",
    );
  });

  it("throws when the response carries no image", async () => {
    generateContent.mockResolvedValueOnce({
      response: { inlineDataParts: () => [] },
    });
    await expect(generateCardArt(card())).rejects.toThrow(/no image/);
  });

  it("carries no quota-project references: generation runs on the live app", () => {
    const src = readFileSync(
      fileURLToPath(new URL("./card-art.ts", import.meta.url)),
      "utf8",
    );
    expect(src).toContain("getQuotaAI");
    expect(src).not.toContain("fbailogic");
    expect(src).not.toContain("VITE_QUOTA");
  });

  it("mint trigger: an art-less quest card generates and the art is saved", async () => {
    const quest: Quest = {
      id: "q-regional",
      name: "Currents of Natchez",
      theme: "River & Gulf",
      markerIds: ["ms-09", "al-05"],
      summary: "A regional chain.",
      origin: "local",
      completedAt: T0,
    };
    // The real mint path, as conquered-view calls it at quest completion.
    const minted = mintRewardCard(quest, (id) =>
      id === "ms-09"
        ? marker({ id: "ms-09", title: "Natchez Bluff", state: "Mississippi" })
        : marker({ id }),
    );
    expect(minted.imageUrl).toBeNull();
    let saved = { ...emptyProgress(), cards: [minted] };
    await generateQuestCardArt(
      quest.id,
      () => saved,
      async (p) => {
        saved = p;
      },
      async () => "data:image/png;base64,art",
      T0,
      {},
    );
    expect(saved.cards[0]?.imageUrl).toBe("data:image/png;base64,art");
    // Saved art is reused on every later view — never regenerated.
    expect(resolveCardArt(saved.cards[0]!, {})).toBe(
      "data:image/png;base64,art",
    );
    let calls = 0;
    await generateQuestCardArt(
      quest.id,
      () => saved,
      async (p) => {
        saved = p;
      },
      async () => {
        calls++;
        return "data:image/png;base64,again";
      },
      T0,
      {},
    );
    expect(calls).toBe(0);
  });

  it("mint trigger: no generation call for a manifest-covered quest", async () => {
    let saved = { ...emptyProgress(), cards: [card()] };
    let calls = 0;
    await generateQuestCardArt(
      "q1",
      () => saved,
      async (p) => {
        saved = p;
      },
      async () => {
        calls++;
        return "data:image/png;base64,art";
      },
      T0,
      manifest,
    );
    expect(calls).toBe(0);
    expect(saved.cards[0]?.imageUrl).toBeNull();
    expect(resolveCardArt(saved.cards[0]!, manifest)).toBe("/card-art/q1.jpg");
  });

  it("no generation call when art is already saved", async () => {
    let saved = {
      ...emptyProgress(),
      cards: [card({ imageUrl: "data:image/png;base64,own" })],
    };
    let calls = 0;
    await generateQuestCardArt(
      "q1",
      () => saved,
      async (p) => {
        saved = p;
      },
      async () => {
        calls++;
        return "data:image/png;base64,art";
      },
      T0,
      {},
    );
    expect(calls).toBe(0);
  });

  it("no generation call when AI is unconfigured, and never throws", async () => {
    vi.mocked(isQuotaConfigured).mockReturnValue(false);
    const progress = {
      ...emptyProgress(),
      cards: [card({ questId: "q-missing" })],
    };
    let calls = 0;
    await expect(
      generateQuestCardArt(
        "q-missing",
        () => progress,
        async () => undefined,
        async () => {
          calls++;
          return "data:image/png;base64,art";
        },
        T0,
        manifest,
      ),
    ).resolves.toBeUndefined();
    expect(calls).toBe(0);
  });

  it("failure stays silent: placeholder stands, quest goes quiet, then retries", async () => {
    const progress = {
      ...emptyProgress(),
      cards: [card({ questId: "q-missing" })],
    };
    const saved: typeof progress[] = [];
    let calls = 0;
    const failing = async (): Promise<string> => {
      calls++;
      throw new Error("429 quota exceeded");
    };
    await expect(
      generateQuestCardArt(
        "q-missing",
        () => progress,
        async (p) => {
          saved.push(p);
        },
        failing,
        T0,
        manifest,
      ),
    ).resolves.toBeUndefined();
    expect(calls).toBe(1);
    expect(saved).toHaveLength(0);
    expect(progress.cards[0]?.imageUrl).toBeNull();
    expect(resolveCardArt(progress.cards[0]!, manifest)).toBeNull();
    // Immediate retry stays quiet.
    await generateQuestCardArt(
      "q-missing",
      () => progress,
      async (p) => {
        saved.push(p);
      },
      failing,
      T0 + 60 * 1000,
      manifest,
    );
    expect(calls).toBe(1);
    expect(isArtQuiet("q-missing", T0 + 60 * 1000)).toBe(true);
    // After the five-minute quiet period, the quest retries.
    await generateQuestCardArt(
      "q-missing",
      () => progress,
      async (p) => {
        saved.push(p);
      },
      failing,
      T0 + ART_RETRY_QUIET_MS + 1000,
      manifest,
    );
    expect(calls).toBe(2);
  });

  it("repeated failures back off: five minutes, doubling, capped", () => {
    expect(quietMsForFailures(0)).toBe(0);
    expect(quietMsForFailures(1)).toBe(5 * 60 * 1000);
    expect(quietMsForFailures(2)).toBe(10 * 60 * 1000);
    expect(quietMsForFailures(3)).toBe(20 * 60 * 1000);
    expect(quietMsForFailures(100)).toBe(4 * 60 * 60 * 1000);
  });

  it("a second consecutive failure extends the quiet period", async () => {
    const progress = {
      ...emptyProgress(),
      cards: [card({ questId: "q-missing" })],
    };
    let calls = 0;
    const failing = async (): Promise<string> => {
      calls++;
      throw new Error("429 quota exceeded");
    };
    const run = (now: number) =>
      generateQuestCardArt(
        "q-missing",
        () => progress,
        async () => undefined,
        failing,
        now,
        manifest,
      );
    await run(T0);
    const secondAt = T0 + ART_RETRY_QUIET_MS + 1000;
    await run(secondAt);
    expect(calls).toBe(2);
    // Six minutes after the second failure: still quiet (ten-minute window).
    await run(secondAt + 6 * 60 * 1000);
    expect(calls).toBe(2);
    // Past the ten-minute window: retries.
    await run(secondAt + 10 * 60 * 1000 + 1000);
    expect(calls).toBe(3);
  });

  it("one quest's quiet period never blocks another quest's attempt", async () => {
    const progress = {
      ...emptyProgress(),
      cards: [
        card({ id: "card-a", questId: "qa" }),
        card({ id: "card-b", questId: "qb" }),
      ],
    };
    let saved = progress;
    let calls = 0;
    await generateQuestCardArt(
      "qa",
      () => saved,
      async (p) => {
        saved = p;
      },
      async () => {
        calls++;
        throw new Error("429 quota exceeded");
      },
      T0,
      {},
    );
    expect(calls).toBe(1);
    expect(isArtQuiet("qa", T0)).toBe(true);
    await generateQuestCardArt(
      "qb",
      () => saved,
      async (p) => {
        saved = p;
      },
      async () => {
        calls++;
        return "data:image/png;base64,art-b";
      },
      T0,
      {},
    );
    expect(calls).toBe(2);
    expect(
      saved.cards.find((c) => c.questId === "qb")?.imageUrl,
    ).toBe("data:image/png;base64,art-b");
  });

  it("success clears the failure record", async () => {
    let saved = {
      ...emptyProgress(),
      cards: [card({ questId: "q-missing" })],
    };
    await generateQuestCardArt(
      "q-missing",
      () => saved,
      async (p) => {
        saved = p;
      },
      async () => {
        throw new Error("429 quota exceeded");
      },
      T0,
      manifest,
    );
    expect(isArtQuiet("q-missing", T0)).toBe(true);
    await generateQuestCardArt(
      "q-missing",
      () => saved,
      async (p) => {
        saved = p;
      },
      async () => "data:image/png;base64,art",
      T0 + ART_RETRY_QUIET_MS + 1000,
      manifest,
    );
    expect(saved.cards[0]?.imageUrl).toBe("data:image/png;base64,art");
    expect(isArtQuiet("q-missing", T0 + ART_RETRY_QUIET_MS + 1000)).toBe(false);
  });

  it("concurrent attempts for one quest fly once", async () => {
    const progress = {
      ...emptyProgress(),
      cards: [card({ questId: "q-missing" })],
    };
    let saved = progress;
    let calls = 0;
    let release!: (v: string) => void;
    const gate = new Promise<string>((res) => {
      release = res;
    });
    const run = () =>
      generateQuestCardArt(
        "q-missing",
        () => saved,
        async (p) => {
          saved = p;
        },
        async () => {
          calls++;
          return gate;
        },
        T0,
        manifest,
      );
    const first = run();
    const second = run();
    release("data:image/png;base64,art");
    await Promise.all([first, second]);
    expect(calls).toBe(1);
    expect(saved.cards[0]?.imageUrl).toBe("data:image/png;base64,art");
  });

  it("ignores a card that disappears mid-flight instead of clobbering", async () => {
    let saved = {
      ...emptyProgress(),
      cards: [card({ questId: "q-missing" })],
    };
    let release!: (v: string) => void;
    const gate = new Promise<string>((res) => {
      release = res;
    });
    const flight = generateQuestCardArt(
      "q-missing",
      () => saved,
      async (p) => {
        saved = p;
      },
      () => gate,
      T0,
      manifest,
    );
    // A reset lands mid-flight: the progress no longer holds the card.
    saved = { ...emptyProgress(), cards: [] };
    release("data:image/png;base64,art");
    await flight;
    expect(saved.cards).toHaveLength(0);
  });

  it("shelf retry attempts the first eligible art-less card", async () => {
    const progress = {
      ...emptyProgress(),
      cards: [
        card({ id: "card-saved", questId: "q1" }), // manifest-covered: skip
        card({ id: "card-a", questId: "qa" }),
        card({ id: "card-b", questId: "qb" }),
      ],
    };
    let saved = progress;
    const attempted: string[] = [];
    await generateMissingCardArt(
      () => saved,
      async (p) => {
        saved = p;
      },
      async (c) => {
        attempted.push(c.questId);
        return "data:image/png;base64,art";
      },
      T0,
      manifest,
    );
    expect(attempted).toEqual(["qa"]);
    expect(
      saved.cards.find((c) => c.questId === "qa")?.imageUrl,
    ).toBe("data:image/png;base64,art");
  });

  it("shelf retry skips quiet quests and lands on the next eligible card", async () => {
    const progress = {
      ...emptyProgress(),
      cards: [
        card({ id: "card-a", questId: "qa" }),
        card({ id: "card-b", questId: "qb" }),
      ],
    };
    let saved = progress;
    // Fail qa so it goes quiet.
    await generateQuestCardArt(
      "qa",
      () => saved,
      async (p) => {
        saved = p;
      },
      async () => {
        throw new Error("429 quota exceeded");
      },
      T0,
      {},
    );
    const attempted: string[] = [];
    await generateMissingCardArt(
      () => saved,
      async (p) => {
        saved = p;
      },
      async (c) => {
        attempted.push(c.questId);
        return "data:image/png;base64,art";
      },
      T0,
      {},
    );
    expect(attempted).toEqual(["qb"]);
  });

  it("shelf retry is a no-op when no card needs art", async () => {
    const progress = { ...emptyProgress(), cards: [card()] };
    let calls = 0;
    await generateMissingCardArt(
      () => progress,
      async () => undefined,
      async () => {
        calls++;
        return "data:image/png;base64,art";
      },
      T0,
      manifest,
    );
    expect(calls).toBe(0);
  });
});
