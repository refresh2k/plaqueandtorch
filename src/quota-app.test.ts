import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

// Node has no DOM, so real reCAPTCHA init cannot run here. Mock the
// SDK boundary and assert the wiring logic: what gets constructed,
// with which key and flags.
vi.mock("firebase/app-check", () => ({
  initializeAppCheck: vi.fn(() => ({ mockedAppCheck: true })),
  ReCaptchaEnterpriseProvider: vi.fn(),
}));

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

const QUOTA_SRC = src("quota-app.ts");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.clearAllMocks();
});

describe("quota App Check wiring", () => {
  it("targets the fb-ailogic26vrt-3326 quota project", async () => {
    const { AI_PROJECT_ID } = await import("./quota-app");
    expect(AI_PROJECT_ID).toBe("fb-ailogic26vrt-3326");
  });

  it("initializes App Check with the Enterprise provider and auto-refresh", () => {
    expect(QUOTA_SRC).toContain("initializeAppCheck");
    expect(QUOTA_SRC).toContain("ReCaptchaEnterpriseProvider");
    expect(QUOTA_SRC).toContain("isTokenAutoRefreshEnabled: true");
  });

  it("reads the site key from env, never hard-coded", () => {
    expect(QUOTA_SRC).toContain("VITE_QUOTA_APPCHECK_SITE_KEY");
    expect(QUOTA_SRC).not.toContain(
      "6LcXzDQuAAAAAPoTlO4X_vjUmtvLkA4OE97aVBC_",
    );
  });

  it("reads the quota config from the staged JSON, never hard-coded", () => {
    expect(QUOTA_SRC).toContain("../quota-firebase-config.json");
    expect(QUOTA_SRC).not.toContain("AIzaSyAV9Hxj38fx47fNTs3Sb_prmOuaxmtIvI4");
  });

  it("uses limited-use App Check tokens when App Check is active", () => {
    expect(QUOTA_SRC).toContain(
      "useLimitedUseAppCheckTokens: appCheck !== null",
    );
  });

  it("initializes App Check on the quota app and requests limited-use tokens", async () => {
    vi.stubEnv("VITE_QUOTA_APPCHECK_SITE_KEY", "test-quota-site-key");
    vi.stubGlobal("document", {});
    vi.resetModules();
    const appCheckMod = await import("firebase/app-check");
    const aiMod = await import("firebase/ai");
    const { getQuotaAI } = await import("./quota-app");

    const { app, ai, appCheck } = getQuotaAI();

    expect(app.name).toBe("quota");
    expect(app.options.projectId).toBe("fb-ailogic26vrt-3326");
    expect(appCheck).toEqual({ mockedAppCheck: true });
    expect(appCheckMod.ReCaptchaEnterpriseProvider).toHaveBeenCalledWith(
      "test-quota-site-key",
    );
    expect(appCheckMod.ReCaptchaEnterpriseProvider).toHaveBeenCalledTimes(1);
    const initMock = vi.mocked(appCheckMod.initializeAppCheck);
    expect(initMock).toHaveBeenCalledTimes(1);
    expect(initMock.mock.calls[0][0]).toBe(app);
    expect(initMock.mock.calls[0][1].isTokenAutoRefreshEnabled).toBe(true);
    expect(initMock.mock.calls[0][1].provider).toBe(
      vi.mocked(appCheckMod.ReCaptchaEnterpriseProvider).mock.instances[0],
    );
    expect(aiMod.getAI).toHaveBeenCalledWith(
      app,
      expect.objectContaining({ useLimitedUseAppCheckTokens: true }),
    );
    expect(ai).toEqual({ mockedAI: true });
  });

  it("degrades gracefully without a site key: handle stands, App Check null", async () => {
    vi.stubEnv("VITE_QUOTA_APPCHECK_SITE_KEY", "");
    vi.stubGlobal("document", {});
    vi.resetModules();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const appCheckMod = await import("firebase/app-check");
      const { getQuotaAI } = await import("./quota-app");
      const { app, ai, appCheck } = getQuotaAI();
      expect(app.name).toBe("quota");
      expect(ai).toBeDefined();
      expect(appCheck).toBeNull();
      expect(appCheckMod.initializeAppCheck).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("degrades gracefully without a DOM: key set, init skipped, no throw", async () => {
    vi.stubEnv("VITE_QUOTA_APPCHECK_SITE_KEY", "test-quota-site-key");
    // No stubbed document: plain Node, like SSR or these tests.
    vi.resetModules();
    const appCheckMod = await import("firebase/app-check");
    const { getQuotaAI } = await import("./quota-app");
    let handles: ReturnType<typeof getQuotaAI> | null = null;
    expect(() => {
      handles = getQuotaAI();
    }).not.toThrow();
    expect(handles!.app.name).toBe("quota");
    expect(handles!.ai).toBeDefined();
    expect(handles!.appCheck).toBeNull();
    expect(appCheckMod.initializeAppCheck).not.toHaveBeenCalled();
  });
});
