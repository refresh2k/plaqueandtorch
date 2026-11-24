import { beforeEach, describe, expect, it, vi } from "vitest";
import { isQuotaConfigured } from "./quota-app.js";
import type { Marker, Quest } from "./types.js";

vi.mock("./quota-app.js", () => ({
  getQuotaAI: vi.fn(() => ({ ai: { mockedAI: true } })),
  isQuotaConfigured: vi.fn(() => true),
}));

const fakeQuest: Quest = {
  id: "q-cloud-x",
  name: "Cloud Chain",
  theme: "River & Gulf",
  markerIds: ["la-01", "la-02", "la-03"],
  summary: "Linked in the cloud.",
  origin: "cloud",
  completedAt: null,
};
vi.mock("./cloud-quests.js", () => ({
  linkCloudQuests: vi.fn(async () => [fakeQuest]),
  QUEST_LINK_MODEL: "gemini-3.5-flash-lite",
}));

const generateContent = vi.fn();
vi.mock("firebase/ai", () => ({
  getGenerativeModel: vi.fn(() => ({ generateContent })),
  ResponseModality: { AUDIO: "AUDIO", TEXT: "TEXT", IMAGE: "IMAGE" },
}));

function marker(): Marker {
  return {
    id: "la-01",
    state: "Louisiana",
    title: "Test Marker",
    location: "Lafayette",
    county: "Lafayette Parish",
    lat: 30.22,
    lng: -92.02,
    fullText: true,
    inscription: "In 1863 the troops crossed the bayou at dawn.",
    source: "https://www.hmdb.org/m.asp?m=1",
    era: "civil-war",
    year: 1863,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isQuotaConfigured).mockReturnValue(true);
});

describe("cloud call sites", () => {
  it("every job throws CloudNotReadyError without quota config", async () => {
    vi.mocked(isQuotaConfigured).mockReturnValue(false);
    const cloud = await import("./cloud.js");
    await expect(cloud.linkQuestsInCloud([marker()])).rejects.toMatchObject({
      name: "CloudNotReadyError",
    });
    await expect(cloud.generateQuizInCloud(marker())).rejects.toMatchObject({
      name: "CloudNotReadyError",
    });
    await expect(cloud.testMapsGrounding()).rejects.toMatchObject({
      name: "CloudNotReadyError",
    });
  });

  it("links quests through the cloud linker", async () => {
    const cloud = await import("./cloud.js");
    const quests = await cloud.linkQuestsInCloud([marker()]);
    expect(quests).toEqual([fakeQuest]);
  });

  it("falls back to cloud Flash quizzes with validated questions", async () => {
    const cloud = await import("./cloud.js");
    generateContent.mockResolvedValueOnce({
      response: {
        text: () =>
          `[{"q":"In what year did the troops cross?","options":["1863","1864","1865","1866"],"answer":0},` +
          `{"q":"What did they cross?","options":["bayou","river","bridge","road"],"answer":0}]`,
      },
    });
    const questions = await cloud.generateQuizInCloud(marker());
    expect(questions).toHaveLength(2);
    expect(questions[0]?.correctIndex).toBe(0);
  });

  it("salts the cloud prompt so every attempt asks differently", async () => {
    const cloud = await import("./cloud.js");
    const reply = {
      response: {
        text: () =>
          `[{"q":"In what year did the troops cross?","options":["1863","1864","1865","1866"],"answer":0},` +
          `{"q":"What water did they cross at dawn?","options":["bayou","river","bridge","road"],"answer":0}]`,
      },
    };
    generateContent.mockResolvedValueOnce(reply).mockResolvedValueOnce(reply);
    await cloud.generateQuizInCloud(marker(), { attempt: 0, salt: "salt-a" });
    await cloud.generateQuizInCloud(marker(), { attempt: 1, salt: "salt-b" });
    // The salt is part of what the model is asked — the cloud cannot
    // return its canonical answer to an identical prompt twice.
    const promptA = generateContent.mock.calls[0]![0] as string;
    const promptB = generateContent.mock.calls[1]![0] as string;
    expect(promptA).toContain("salt-a");
    expect(promptB).toContain("salt-b");
    expect(promptB).not.toBe(promptA);
  });

  it("keeps the historical cloud prompt when unseeded", async () => {
    const cloud = await import("./cloud.js");
    generateContent.mockResolvedValueOnce({
      response: {
        text: () =>
          `[{"q":"In what year did the troops cross?","options":["1863","1864","1865","1866"],"answer":0},` +
          `{"q":"What water did they cross at dawn?","options":["bayou","river","bridge","road"],"answer":0}]`,
      },
    });
    await cloud.generateQuizInCloud(marker());
    const prompt = generateContent.mock.calls[0]![0] as string;
    expect(prompt).not.toContain("variation");
  });

  it("rejects unusable cloud quiz replies", async () => {
    const cloud = await import("./cloud.js");
    generateContent.mockResolvedValueOnce({
      response: { text: () => "no questions here" },
    });
    await expect(cloud.generateQuizInCloud(marker())).rejects.toThrow(
      /unusable/,
    );
  });

  it("runs the Maps grounding probe on the Gemini 3 Flash path", async () => {
    const cloud = await import("./cloud.js");
    const aiMod = await import("firebase/ai");
    generateContent.mockResolvedValueOnce({
      response: { text: () => "Two markers stand nearby." },
    });
    await expect(cloud.testMapsGrounding()).resolves.toBe(
      "Two markers stand nearby.",
    );
    const params = vi.mocked(aiMod.getGenerativeModel).mock.calls[0]![1] as {
      model: string;
      tools: unknown[];
    };
    expect(params.model).toBe("gemini-3.5-flash-lite");
    expect(params.tools).toEqual([{ googleMaps: {} }]);
    expect(generateContent.mock.calls[0]![0]).toContain("Lafayette");
  });

  it("treats an empty Maps reply as a failed probe", async () => {
    const cloud = await import("./cloud.js");
    generateContent.mockResolvedValueOnce({ response: { text: () => "  " } });
    await expect(cloud.testMapsGrounding()).rejects.toThrow(/empty/);
  });
});
