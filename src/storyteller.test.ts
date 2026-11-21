import { afterEach, describe, expect, it, vi } from "vitest";

// Mock the SDK boundary: quota handles are faked, the model is faked,
// and the pure byte helpers run for real.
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

function wavResponse(base64: string) {
  return {
    response: {
      inlineDataParts: () => [
        { inlineData: { data: base64, mimeType: "audio/wav" } },
      ],
    },
  };
}

describe("storyteller TTS", () => {
  it("builds the TTS part with the verbatim script", async () => {
    const { buildStorytellerPart, STORYTELLER_STYLE } =
      await import("./storyteller.js");
    const part = buildStorytellerPart("Selma, 1965. The march began.");
    expect(part.text).toBe("Selma, 1965. The march began.");
    expect(STORYTELLER_STYLE.length).toBeGreaterThan(10);
  });

  it("uses the docs-current TTS model and a non-Brassmaster voice", async () => {
    const { STORYTELLER_TTS_MODEL, STORYTELLER_VOICE } =
      await import("./storyteller.js");
    expect(STORYTELLER_TTS_MODEL).toBe("gemini-3.8-flash-tts");
    // The narrator is a storyteller, not the Booth's ringmaster.
    expect(STORYTELLER_VOICE).not.toBe("Fenrir");
    expect(STORYTELLER_VOICE.length).toBeGreaterThan(0);
  });

  it("decodes base64 audio bytes losslessly", async () => {
    const { base64ToBytes } = await import("./storyteller.js");
    expect([...base64ToBytes("AP8A")]).toEqual([0, 255, 0]);
  });

  it("wraps headerless PCM in a valid 44-byte RIFF header", async () => {
    const { pcmToWavBytes } = await import("./storyteller.js");
    const wav = pcmToWavBytes(new Uint8Array([1, 2, 3, 4]));
    expect(wav.byteLength).toBe(48);
    const ascii = [...wav.slice(0, 4)]
      .map((b) => String.fromCharCode(b))
      .join("");
    expect(ascii).toBe("RIFF");
    const view = new DataView(wav.buffer);
    expect(view.getUint32(4, true)).toBe(36 + 4);
    expect(view.getUint32(24, true)).toBe(24000);
    expect([...wav.slice(44)]).toEqual([1, 2, 3, 4]);
  });

  it("returns unary WAV bytes untouched (no double header)", async () => {
    const { synthesizeStoryAudio } = await import("./storyteller.js");
    // "RIFF" + 40 zero header bytes + 4 payload bytes.
    const wav64 = btoa("RIFF" + "\0".repeat(40) + "payload!");
    generateContent.mockResolvedValueOnce(wavResponse(wav64));
    const out = await synthesizeStoryAudio("A short script.");
    expect(out.byteLength).toBe(52);
    expect(generateContent).toHaveBeenCalledTimes(1);
    const arg = generateContent.mock.calls[0]![0] as unknown[];
    expect(arg).toHaveLength(1);
  });

  it("headers PCM payloads so streaming-shaped audio still plays", async () => {
    const { synthesizeStoryAudio } = await import("./storyteller.js");
    generateContent.mockResolvedValueOnce({
      response: {
        inlineDataParts: () => [
          { inlineData: { data: btoa("abcd"), mimeType: "audio/L16" } },
        ],
      },
    });
    const out = await synthesizeStoryAudio("A short script.");
    expect(out.byteLength).toBe(44 + 4);
  });

  it("throws when the response carries no audio (narrator falls back)", async () => {
    const { synthesizeStoryAudio } = await import("./storyteller.js");
    generateContent.mockResolvedValueOnce({
      response: { inlineDataParts: () => [] },
    });
    await expect(synthesizeStoryAudio("A short script.")).rejects.toThrow(
      /no audio/,
    );
  });

  it("throws when the model call rejects (narrator falls back)", async () => {
    const { synthesizeStoryAudio } = await import("./storyteller.js");
    generateContent.mockRejectedValueOnce(new Error("quota spent"));
    await expect(synthesizeStoryAudio("A short script.")).rejects.toThrow(
      "quota spent",
    );
  });
});
