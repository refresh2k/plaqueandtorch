import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

// Run Y point-back: the AI handle runs against the game's own project
// (`plaque-and-torch`) with NO App Check (live enforcement is OFF).
// Mock the SDK boundary and assert the wiring logic.
vi.mock("firebase/ai", () => ({
  getAI: vi.fn(() => ({ mockedAI: true })),
  GoogleAIBackend: vi.fn(),
}));

function src(name: string): string {
  return readFileSync(
    fileURLToPath(new URL(`./${name}`, import.meta.url)),
    "utf8",
  );
}

const AI_SRC = src("quota-app.ts");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.clearAllMocks();
});

describe("AI app wiring (live project point-back)", () => {
  it("targets the live plaque-and-torch project", async () => {
    const { AI_PROJECT_ID } = await import("./quota-app");
    expect(AI_PROJECT_ID).toBe("plaque-and-torch");
  });

  it("reads the live config from env, never hard-coded", () => {
    expect(AI_SRC).toContain("import.meta.env.VITE_FIREBASE_API_KEY");
    expect(AI_SRC).toContain("import.meta.env.VITE_FIREBASE_PROJECT_ID");
    expect(AI_SRC).toContain("import.meta.env.VITE_FIREBASE_APP_ID");
    expect(AI_SRC).not.toContain("../quota-firebase-config.json");
    expect(AI_SRC).not.toContain("VITE_QUOTA_APPCHECK_SITE_KEY");
    expect(AI_SRC).not.toContain("fbailogic26vrt-3073");
    // The live key is public web config, but it still ships via env —
    // never pasted into source.
    expect(AI_SRC).not.toContain("AIzaSyDC7k-VhU7gCwhSo3PRVLF_sgsWNpbaVKs");
  });

  it("carries no App Check: null handle, plain tokens", () => {
    expect(AI_SRC).not.toContain("initializeAppCheck");
    expect(AI_SRC).not.toContain("ReCaptchaEnterpriseProvider");
    expect(AI_SRC).toContain("appCheck: null");
    expect(AI_SRC).toContain("useLimitedUseAppCheckTokens: false");
  });

  it("initializes the AI app from the live env config", async () => {
    vi.stubEnv("VITE_FIREBASE_API_KEY", "test-live-api-key");
    vi.stubEnv("VITE_FIREBASE_AUTH_DOMAIN", "plaque-and-torch.firebaseapp.com");
    vi.stubEnv("VITE_FIREBASE_PROJECT_ID", "plaque-and-torch");
    vi.stubEnv("VITE_FIREBASE_APP_ID", "test-live-app-id");
    vi.resetModules();
    const aiMod = await import("firebase/ai");
    const { getQuotaAI, isQuotaConfigured } = await import("./quota-app");

    expect(isQuotaConfigured()).toBe(true);
    const { app, ai, appCheck } = getQuotaAI();

    expect(app.options.projectId).toBe("plaque-and-torch");
    expect(app.options.apiKey).toBe("test-live-api-key");
    expect(app.options.appId).toBe("test-live-app-id");
    expect(appCheck).toBeNull();
    expect(aiMod.getAI).toHaveBeenCalledWith(
      app,
      expect.objectContaining({ useLimitedUseAppCheckTokens: false }),
    );
    expect(ai).toEqual({ mockedAI: true });
  });

  it("is unconfigured on placeholders and throws with a live-config hint", async () => {
    vi.stubEnv("VITE_FIREBASE_API_KEY", "placeholder");
    vi.stubEnv("VITE_FIREBASE_PROJECT_ID", "placeholder");
    vi.stubEnv("VITE_FIREBASE_APP_ID", "placeholder");
    vi.resetModules();
    const { getQuotaAI, isQuotaConfigured } = await import("./quota-app");

    expect(isQuotaConfigured()).toBe(false);
    expect(() => getQuotaAI()).toThrow(/VITE_FIREBASE_\*/);
  });

  it("is unconfigured when the app id is missing", async () => {
    vi.stubEnv("VITE_FIREBASE_API_KEY", "test-live-api-key");
    vi.stubEnv("VITE_FIREBASE_PROJECT_ID", "plaque-and-torch");
    vi.stubEnv("VITE_FIREBASE_APP_ID", "");
    vi.resetModules();
    const { isQuotaConfigured } = await import("./quota-app");

    expect(isQuotaConfigured()).toBe(false);
  });
});
