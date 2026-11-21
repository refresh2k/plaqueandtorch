import { afterEach, describe, expect, it, vi } from "vitest";
import type { Marker } from "./types.js";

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

function marker(over: Partial<Marker> = {}): Marker {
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
    ...over,
  };
}

const VISIBLE = [
  marker({ id: "la-01" }),
  marker({ id: "la-02", title: "Second Marker" }),
  marker({ id: "la-03", title: "Third Marker" }),
];

describe("cloud quest linking", () => {
  it("lists the visible markers with ids and sources for grounding", async () => {
    const { buildQuestLinkPrompt } = await import("./cloud-quests.js");
    const prompt = buildQuestLinkPrompt(VISIBLE);
    expect(prompt).toContain("la-01");
    expect(prompt).toContain("la-02");
    expect(prompt).toContain("la-03");
    expect(prompt).toContain("hmdb.org");
    expect(prompt).toContain("markerIds");
  });

  it("parses a valid quest chain with origin cloud", async () => {
    const { parseCloudQuests } = await import("./cloud-quests.js");
    const quests = parseCloudQuests(
      `{"name":"Bayou Crossing","theme":"Civil War",` +
        `"markerIds":["la-01","la-02","la-03"],"summary":"Three river crossings."}`,
      VISIBLE,
    );
    expect(quests).toHaveLength(1);
    const q = quests[0]!;
    expect(q.origin).toBe("cloud");
    expect(q.name).toBe("Bayou Crossing");
    expect(q.markerIds).toEqual(["la-01", "la-02", "la-03"]);
    expect(q.completedAt).toBeNull();
    expect(q.id.startsWith("q-cloud-")).toBe(true);
  });

  it("tolerates prose around the JSON object", async () => {
    const { parseCloudQuests } = await import("./cloud-quests.js");
    const quests = parseCloudQuests(
      `Here is the chain: {"name":"N","theme":"T",` +
        `"markerIds":["la-01","la-02","la-03"],"summary":"S"} Enjoy!`,
      VISIBLE,
    );
    expect(quests).toHaveLength(1);
  });

  it("rejects chains reaching into the dark (unknown ids)", async () => {
    const { parseCloudQuests } = await import("./cloud-quests.js");
    expect(
      parseCloudQuests(
        `{"name":"N","theme":"T",` +
          `"markerIds":["la-01","la-02","xx-99"],"summary":"S"}`,
        VISIBLE,
      ),
    ).toEqual([]);
  });

  it("rejects wrong-sized chains, bad JSON, and missing fields", async () => {
    const { parseCloudQuests } = await import("./cloud-quests.js");
    const cases = [
      "not json at all",
      `{"name":"N","theme":"T","markerIds":["la-01","la-02"],"summary":"S"}`,
      `{"name":"N","theme":"T","markerIds":["la-01","la-02","la-03"],"summary":""}`,
      `{"name":"","theme":"T","markerIds":["la-01","la-02","la-03"],"summary":"S"}`,
      `{"name":"N","theme":"T","markerIds":"la-01","summary":"S"}`,
    ];
    for (const raw of cases) {
      expect(parseCloudQuests(raw, VISIBLE)).toEqual([]);
    }
  });

  it("dedupes repeated ids before the size check", async () => {
    const { parseCloudQuests } = await import("./cloud-quests.js");
    // Four entries, three unique — still a valid chain of three.
    expect(
      parseCloudQuests(
        `{"name":"N","theme":"T",` +
          `"markerIds":["la-01","la-02","la-02","la-03"],"summary":"S"}`,
        VISIBLE,
      ),
    ).toHaveLength(1);
    // Three entries, two unique — too small.
    expect(
      parseCloudQuests(
        `{"name":"N","theme":"T",` +
          `"markerIds":["la-01","la-02","la-02"],"summary":"S"}`,
        VISIBLE,
      ),
    ).toEqual([]);
  });

  it("short-circuits below three visible markers without calling", async () => {
    const { linkCloudQuests } = await import("./cloud-quests.js");
    const quests = await linkCloudQuests(VISIBLE.slice(0, 2));
    expect(quests).toEqual([]);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("links through Flash with Search + URL-context tools", async () => {
    const { linkCloudQuests } = await import("./cloud-quests.js");
    const aiMod = await import("firebase/ai");
    generateContent.mockResolvedValueOnce({
      response: {
        text: () =>
          `{"name":"Bayou Crossing","theme":"Civil War",` +
          `"markerIds":["la-01","la-02","la-03"],"summary":"S"}`,
      },
    });
    const quests = await linkCloudQuests(VISIBLE);
    expect(quests).toHaveLength(1);
    expect(quests[0]!.origin).toBe("cloud");
    const params = vi.mocked(aiMod.getGenerativeModel).mock.calls[0]![1] as {
      model: string;
      tools: unknown[];
    };
    expect(params.model).toBe("gemini-3.5-flash-lite");
    expect(params.tools).toEqual([{ googleSearch: {} }, { urlContext: {} }]);
  });

  it("propagates transport errors (caller keeps local chains)", async () => {
    const { linkCloudQuests } = await import("./cloud-quests.js");
    generateContent.mockRejectedValueOnce(new Error("network down"));
    await expect(linkCloudQuests(VISIBLE)).rejects.toThrow("network down");
  });
});
