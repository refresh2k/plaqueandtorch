import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { emptyProgress, type GameProgress } from "../types.js";
import { mountHometown } from "./home-view.js";

type Listener = (e?: unknown) => void;

interface FakeButton {
  dataset: { i?: string };
  label: string;
  click: Listener | null;
  addEventListener: (type: string, fn: Listener) => void;
}

interface FakeInput {
  value: string;
  listeners: Map<string, Listener[]>;
  addEventListener: (type: string, fn: Listener) => void;
  focus: () => void;
  fire: (type: string, e?: unknown) => void;
}

interface FakeResults {
  innerHTML: string;
  querySelectorAll: (sel: string) => FakeButton[];
}

function fakeButton(i: string, label = ""): FakeButton {
  return {
    dataset: { i },
    label,
    click: null,
    addEventListener(type: string, fn: Listener): void {
      if (type === "click") this.click = fn;
    },
  };
}

function fakeInput(): FakeInput {
  const listeners = new Map<string, Listener[]>();
  return {
    value: "",
    listeners,
    addEventListener(type: string, fn: Listener): void {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    focus(): void {},
    fire(type: string, e?: unknown): void {
      for (const fn of listeners.get(type) ?? []) fn(e);
    },
  };
}

/** Mounts the real view against fake DOM nodes; chips parse from results HTML. */
function mount(progress?: GameProgress): {
  html: () => string;
  input: FakeInput;
  results: FakeResults;
  find: FakeButton;
  saved: () => GameProgress[];
  done: () => number;
} {
  let rootHtml = "";
  const input = fakeInput();
  let lastHtml = "\0";
  let lastButtons: FakeButton[] = [];
  const results: FakeResults = {
    innerHTML: "",
    querySelectorAll(sel: string): FakeButton[] {
      if (sel !== "button") return [];
      // Same instances while the HTML stands, so the test clicks the
      // buttons the view wired.
      if (results.innerHTML === lastHtml) return lastButtons;
      lastHtml = results.innerHTML;
      lastButtons = [];
      const re = /<button[^>]*data-i="(\d+)"[^>]*>([\s\S]*?)<\/button>/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(results.innerHTML)) !== null) {
        lastButtons.push(fakeButton(m[1] as string, m[2] as string));
      }
      return lastButtons;
    },
  };
  const find = fakeButton("");
  const root = {
    set innerHTML(v: string) {
      rootHtml = v;
    },
    get innerHTML(): string {
      return rootHtml;
    },
    querySelector(sel: string): unknown {
      if (sel === "#start-input") return input;
      if (sel === "#start-results") return results;
      if (sel === "#start-find") return find;
      return null;
    },
  };
  const saved: GameProgress[] = [];
  let done = 0;
  mountHometown(
    root as unknown as HTMLElement,
    progress ?? emptyProgress(),
    (p: GameProgress) => {
      saved.push(p);
      return Promise.resolve();
    },
    () => {
      done++;
    },
  );
  return {
    html: () => rootHtml,
    input,
    results,
    find,
    saved: () => saved,
    done: () => done,
  };
}

async function waitFor(cond: () => boolean, what: string): Promise<void> {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > 5000) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe("starting-point view", () => {
  it("renders starting-point wording with no home/hometown text", () => {
    const v = mount();
    expect(v.html()).toContain("Pick your starting point");
    expect(v.html()).toContain("Starting point");
    expect(v.html()).toContain("e.g. 70507 or Lafayette, LA");
    expect(v.html()).not.toMatch(/home/i);
  });

  it("auto-confirms an exact 5-digit ZIP with no chips", async () => {
    const v = mount();
    v.input.value = "70507";
    v.find.click?.();
    await waitFor(() => v.saved().length > 0, "auto-confirm save");
    expect(v.saved()).toHaveLength(1);
    expect(v.saved()[0]!.hometown?.label).toBe("70507 · Lafayette, LA");
    expect(v.saved()[0]!.hometown?.lat).toBeCloseTo(30.28, 1);
    expect(v.saved()[0]!.lit).toHaveLength(1);
    expect(v.done()).toBe(1);
    expect(v.results.innerHTML).not.toContain("<button");
  });

  it("suggests chips while typing and sets the point on pick", async () => {
    const v = mount();
    v.input.value = "Lafa";
    v.input.fire("input");
    await waitFor(() => v.results.innerHTML.includes("<button"), "chips");
    expect(v.results.innerHTML).toContain("Lafayette, LA");
    const chips = v.results.querySelectorAll("button");
    expect(chips.length).toBeGreaterThan(0);
    expect(chips.length).toBeLessThanOrEqual(3);
    const lafayette = chips.find((c) => c.label === "Lafayette, LA");
    expect(lafayette).toBeDefined();
    lafayette!.click?.();
    await waitFor(() => v.saved().length > 0, "chip save");
    expect(v.saved()[0]!.hometown?.label).toBe("Lafayette, LA");
    expect(v.saved()[0]!.hometown?.lat).toBeCloseTo(30.2, 1);
    expect(v.done()).toBe(1);
  });

  it("re-lights the map from a pre-filled ZIP hometown label", async () => {
    const home = { label: "70507 · Lafayette, LA", lat: 30.28, lng: -92.02 };
    const v = mount({ ...emptyProgress(), hometown: home });
    expect(v.html()).toContain('value="70507 · Lafayette, LA"');
    // The input comes pre-filled with the saved label; submitting it
    // re-resolves instead of erroring with "No match".
    v.input.value = "70507 · Lafayette, LA";
    v.find.click?.();
    await waitFor(() => v.saved().length > 0, "prefill save");
    expect(v.saved()[0]!.hometown?.label).toBe("70507 · Lafayette, LA");
    expect(v.saved()[0]!.hometown?.lat).toBeCloseTo(30.28, 1);
    expect(v.done()).toBe(1);
    expect(v.results.innerHTML).not.toContain("No match");
  });

  it("shows the ZIP-mentioning error for an unknown ZIP", async () => {
    const v = mount();
    v.input.value = "00000";
    v.find.click?.();
    await waitFor(() => v.results.innerHTML.includes("No match"), "error");
    expect(v.results.innerHTML).toMatch(/ZIP/);
    expect(v.results.innerHTML).toMatch(/city|name/i);
    expect(v.saved()).toHaveLength(0);
  });

  it("keeps whole-state starting points as a pickable chip", async () => {
    const v = mount();
    v.input.value = "Louisiana";
    v.find.click?.();
    await waitFor(() => v.results.innerHTML.includes("<button"), "state chip");
    expect(v.results.innerHTML).toContain(">Louisiana<");
    v.results.querySelectorAll("button")[0]!.click?.();
    await waitFor(() => v.saved().length > 0, "state save");
    expect(v.saved()[0]!.hometown?.label).toBe("Louisiana");
    expect(v.done()).toBe(1);
  });

  it("leaves no home/hometown wording in selector or map chrome", () => {
    const here = (p: string): string =>
      readFileSync(fileURLToPath(new URL(p, import.meta.url)), "utf8");
    const chrome = `${here("./home-view.ts")}\n${here("./map-view.ts")}`;
    for (const token of [
      "Where is home",
      "Type your hometown",
      "Move hometown",
      "Move starting point",
      ">Hometown<",
      ">Home:",
      ">home<",
      "from home",
      "home-input",
      "home-find",
      "home-results",
      "change-home",
      "change-start",
      "dot--home",
    ]) {
      expect(chrome).not.toContain(token);
    }
    expect(chrome).toContain("Pick your starting point");
    expect(chrome).toContain("Starting point:");
  });
});
