/**
 * Conquered screen: a finished chain always banners under the name the
 * player saw (even when the regroup renames its group), and the banner
 * names the chain on its own line.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { getMarker } from "../markers.js";
import { emptyProgress, type Marker, type Quest } from "../types.js";
import { applyConquer, mountConquered } from "./conquered-view.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

const IDS = ["la-01", "la-02", "la-03"] as const;

function shownQuest(): Quest {
  return {
    // A custom id the grouping can never reproduce, so the fresh grouping
    // always "drops" this chain — exactly the reshuffle case.
    id: "q-shown",
    name: "Tales of Lafayette",
    theme: "Local Legends",
    markerIds: [...IDS],
    summary: "Follow the local legends thread through 3 markers, in story order.",
    origin: "local",
    completedAt: null,
  };
}

describe("applyConquer quest completion", () => {
  it("completes the shown chain even when the regroup drops it", () => {
    const progress = {
      ...emptyProgress(),
      conquered: [IDS[0], IDS[1]],
      quests: [shownQuest()],
    };
    const last = getMarker(IDS[2]) as Marker;
    const result = applyConquer(progress, last);
    // The finished chain banners under its shown name…
    expect(result.completedQuests.map((q) => q.name)).toContain(
      "Tales of Lafayette",
    );
    // …stays stamped in progress…
    const stamped = result.progress.quests.find((q) => q.id === "q-shown");
    expect(stamped?.completedAt).toEqual(expect.any(Number));
    // …and mints its reward card.
    expect(
      result.progress.cards.some((c) => c.questId === "q-shown"),
    ).toBe(true);
  });
});

describe("quest completion banner", () => {
  function mounted(wide: boolean): string {
    if (wide) vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
    let html = "";
    const root = {
      set innerHTML(v: string) {
        html = v;
      },
      get innerHTML(): string {
        return html;
      },
      querySelector: () => ({ addEventListener: () => {} }),
      classList: { add: () => {}, remove: () => {} },
    };
    const q = { ...shownQuest(), completedAt: Date.now() };
    const marker = getMarker(IDS[2]) as Marker;
    mountConquered(
      root as unknown as HTMLElement,
      marker,
      {
        progress: {
          ...emptyProgress(),
          conquered: [...IDS],
          quests: [q],
        },
        newlyVisible: 2,
        completedQuests: [q],
        litCountyNow: false,
      },
      () => {},
    );
    return html;
  }

  it("names the completed chain on its own line (mobile)", () => {
    const html = mounted(false);
    expect(html).toContain("Quest chain complete");
    expect(html).toContain("Tales of Lafayette");
    expect(html).toContain("Local Legends");
    expect(html).toContain("quest-done-name");
    expect(html).not.toContain("⛓");
  });

  it("names the completed chain in the desktop rail", () => {
    const html = mounted(true);
    expect(html).toContain("dt-shell");
    expect(html).toContain("Quest chain complete");
    expect(html).toContain("Tales of Lafayette");
    expect(html).not.toContain("⛓");
  });
});
