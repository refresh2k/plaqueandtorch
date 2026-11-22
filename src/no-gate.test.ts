import "fake-indexeddb/auto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";
import * as gameConfig from "./game-config.js";
import { resetProgress } from "./store.js";

// Remote Config never affects boot routing; keep the boot test offline and
// deterministic regardless of local .env values.
vi.mock("./remote-config.js", () => ({
  fetchActiveMarkerSetId: async () => ({
    id: "gulf-south-demo",
    source: "default",
  }),
}));

interface StubDocument {
  querySelector: (sel: string) => unknown;
}

/** Captured DOM writes from the real boot. */
const captured = {
  appHtml: "",
  viewHtml: "",
  scrolls: 0,
};

function installDomStubs(): void {
  const input = {
    value: "",
    addEventListener: () => {},
    focus: () => {},
  };
  const results = { innerHTML: "" };
  const findButton = { addEventListener: () => {} };
  const view = {
    innerHTML: "",
    querySelector: (sel: string): unknown => {
      if (sel === "#start-input") return input;
      if (sel === "#start-results") return results;
      if (sel === "#start-find") return findButton;
      return null;
    },
  };
  const app = {
    innerHTML: "",
    querySelector: (sel: string): unknown =>
      sel === "#view" ? view : null,
  };
  // Capture writes through accessors so the test reads final HTML.
  Object.defineProperty(app, "innerHTML", {
    get: () => captured.appHtml,
    set: (v: string) => {
      captured.appHtml = v;
    },
  });
  Object.defineProperty(view, "innerHTML", {
    get: () => captured.viewHtml,
    set: (v: string) => {
      captured.viewHtml = v;
    },
  });
  const doc: StubDocument = {
    querySelector: (sel: string): unknown =>
      sel === "#app" ? app : null,
  };
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", {
    scrollTo: () => {
      captured.scrolls++;
    },
  });
  // NOTE: no localStorage / sessionStorage stub on purpose. The removed
  // gate was the only reader/writer of the stored adult flag; any boot
  // path touching storage now throws and fails this suite.
}

async function waitForBoot(): Promise<void> {
  for (let i = 0; i < 200 && captured.viewHtml === ""; i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
}

beforeAll(async () => {
  installDomStubs();
  // Fresh profile: no hometown, no stored flags of any kind.
  await resetProgress();
  await import("./main.js");
  await waitForBoot();
});

describe("no age gate", () => {
  it("boots a fresh profile straight to the starting-point screen", () => {
    expect(captured.scrolls).toBeGreaterThan(0);
    expect(captured.viewHtml).toContain("Pick your starting point");
    expect(captured.viewHtml).toContain('id="start-input"');
    expect(captured.viewHtml).toContain("Light the map");
  });

  it("shows no birthdate prompt, 18+ copy, or redirect anywhere", () => {
    const html = `${captured.appHtml}\n${captured.viewHtml}`;
    const lower = html.toLowerCase();
    expect(html).not.toContain('type="date"');
    expect(html).not.toContain("gate-birth");
    expect(lower).not.toContain("birthdate");
    expect(html).not.toContain("18+");
    expect(lower).not.toContain("disney");
  });

  it("exposes no redirect URL or adult-flag key", () => {
    expect("MINOR_REDIRECT" in gameConfig).toBe(false);
    expect("ADULT_FLAG_KEY" in gameConfig).toBe(false);
  });

  it("leaves no gate route, import, or module behind", () => {
    const mainSrc = readFileSync(
      fileURLToPath(new URL("./main.ts", import.meta.url)),
      "utf8",
    );
    for (const token of [
      "gate-view",
      "hasGatePass",
      "mountGate",
      "disney",
      "ADULT_FLAG",
      "MINOR_REDIRECT",
      'name: "gate"',
    ]) {
      expect(mainSrc).not.toContain(token);
    }
    const gateViewPath = fileURLToPath(
      new URL("./views/gate-view.ts", import.meta.url),
    );
    expect(existsSync(gateViewPath)).toBe(false);
  });
});
