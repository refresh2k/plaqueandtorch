import { describe, expect, it } from "vitest";
import { mountHometown } from "./home-view.js";
import { mountSetup, setupStatusCopy } from "./setup-view.js";
import { emptyProgress } from "../types.js";

function fakeButton(): { click: (() => void) | null; addEventListener: (t: string, fn: () => void) => void } {
  return {
    click: null,
    addEventListener(type: string, fn: () => void): void {
      if (type === "click") this.click = fn;
    },
  };
}

function mountSetupPage(): {
  html: () => string;
  back: ReturnType<typeof fakeButton>;
  status: () => string;
  backed: () => number;
} {
  let rootHtml = "";
  let statusHtml = "";
  const back = fakeButton();
  const statusEl = {
    set innerHTML(v: string) {
      statusHtml = v;
    },
    get innerHTML(): string {
      return statusHtml;
    },
  };
  const root = {
    set innerHTML(v: string) {
      rootHtml = v;
    },
    get innerHTML(): string {
      return rootHtml;
    },
    querySelector(sel: string): unknown {
      if (sel === "#setup-back") return back;
      if (sel === "#setup-status") return statusEl;
      return null;
    },
  };
  let backed = 0;
  mountSetup(root as unknown as HTMLElement, () => {
    backed++;
  });
  return { html: () => rootHtml, back, status: () => statusHtml, backed: () => backed };
}

async function waitFor(cond: () => boolean, what: string): Promise<void> {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > 5000) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe("setup instructions page", () => {
  it("renders the shared setup steps with literal chrome URLs", () => {
    const v = mountSetupPage();
    expect(v.html()).toContain("Set up Chrome's built-in AI");
    expect(v.html()).toContain("chrome://flags/#prompt-api-for-gemini-nano-multimodal-input");
    expect(v.html()).toContain("chrome://flags/#prompt-api-for-gemini-nano");
    expect(v.html()).toContain("chrome://flags/#optimization-guide-on-device-model");
    expect(v.html()).toContain("Enabled BypassPerfRequirement");
    expect(v.html()).toContain("chrome://components");
    expect(v.html()).toContain("await LanguageModel.availability()");
    expect(v.html()).toContain("139 or newer");
    expect(v.html()).toContain("Battery Saver");
  });

  it("renders the Plaque & Torch block: cloud then marker text, same game", () => {
    const v = mountSetupPage();
    const flat = v.html().replace(/\s+/g, " ");
    expect(flat).toContain("What this changes in the game");
    expect(flat).toContain("the questions come from the cloud instead");
    expect(flat).toContain("from the marker text itself");
    expect(flat).toContain("The game plays the same either way");
  });

  it("shows the visitor their own probe status, then back goes back", async () => {
    const v = mountSetupPage();
    expect(v.html()).toContain("Checking this device");
    // Node has no Prompt API surface, so the probe lands on api "none".
    await waitFor(() => v.status().includes("doesn't have built-in AI"), "probe status");
    expect(v.status()).toContain("Technical detail:");
    v.back.click?.();
    expect(v.backed()).toBe(1);
  });

  it("maps probe reports to plain language", () => {
    expect(
      setupStatusCopy({ status: "available", detail: "d", api: "language-model" }).title,
    ).toBe("Ready on this device.");
    expect(
      setupStatusCopy({ status: "downloadable", detail: "d", api: "language-model" }).title,
    ).toBe("Still downloading.");
    expect(setupStatusCopy({ status: "unavailable", detail: "d", api: "none" }).title).toBe(
      "This browser doesn't have built-in AI.",
    );
    expect(
      setupStatusCopy({ status: "unavailable", detail: "d", api: "language-model" }).title,
    ).toBe("Not available on this computer.");
  });

  it("is linked from the starting-point view", () => {
    let rootHtml = "";
    const setupBtn = fakeButton();
    const noop = { addEventListener(): void {}, focus(): void {}, value: "" };
    const root = {
      set innerHTML(v: string) {
        rootHtml = v;
      },
      get innerHTML(): string {
        return rootHtml;
      },
      querySelector(sel: string): unknown {
        if (sel === "#start-setup") return setupBtn;
        if (sel === "#start-input" || sel === "#start-find") return noop;
        if (sel === "#start-results") return { innerHTML: "" };
        return null;
      },
    };
    let setups = 0;
    mountHometown(
      root as unknown as HTMLElement,
      emptyProgress(),
      () => Promise.resolve(),
      () => {},
      () => {
        setups++;
      },
    );
    expect(rootHtml).toContain('id="start-setup"');
    expect(rootHtml).toContain("Keep the quiz on your device");
    setupBtn.click?.();
    expect(setups).toBe(1);
  });
});
