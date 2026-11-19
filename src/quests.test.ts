import { describe, expect, it } from "vitest";
import { visibleMarkers, homeLitCircle } from "./fog.js";
import { DEMO_MARKERS, getMarker } from "./markers.js";
import {
  groupQuestsVisibleOnly,
  mergeQuests,
  questProgress,
  QUEST_MIN_MARKERS,
  themeOf,
} from "./quests.js";
import { emptyProgress } from "./types.js";

function lafayetteVisible() {
  const p = {
    ...emptyProgress(),
    lit: [homeLitCircle(30.2241, -92.0198)],
  };
  return { progress: p, visible: visibleMarkers(DEMO_MARKERS, p) };
}

describe("quest grouping", () => {
  it("generates only from the visible set — never from the dark", () => {
    const { visible } = lafayetteVisible();
    const quests = groupQuestsVisibleOnly(visible);
    const ids = new Set(visible.map((m) => m.id));
    for (const q of quests) {
      for (const id of q.markerIds) {
        expect(ids.has(id)).toBe(true);
      }
    }
    // And an empty visible set yields no quests at all.
    expect(groupQuestsVisibleOnly([])).toEqual([]);
  });

  it("needs QUEST_MIN_MARKERS per theme group and caps group size", () => {
    expect(QUEST_MIN_MARKERS).toBe(3);
    const { visible } = lafayetteVisible();
    for (const q of groupQuestsVisibleOnly(visible)) {
      expect(q.markerIds.length).toBeGreaterThanOrEqual(3);
      expect(q.markerIds.length).toBeLessThanOrEqual(5);
      expect(q.origin).toBe("local");
    }
  });

  it("finds at least one quest in the lit Louisiana lands", () => {
    const { visible } = lafayetteVisible();
    expect(groupQuestsVisibleOnly(visible).length).toBeGreaterThanOrEqual(1);
  });

  it("orders quest markers chronologically when years exist", () => {
    const { visible } = lafayetteVisible();
    for (const q of groupQuestsVisibleOnly(visible)) {
      const years = q.markerIds
        .map((id) => getMarker(id)?.year)
        .filter((y): y is number => y !== null && y !== undefined);
      const sorted = [...years].sort((a, b) => a - b);
      // Years present in the quest appear in nondecreasing order.
      const questYears = q.markerIds
        .map((id) => getMarker(id)?.year)
        .filter((y): y is number => y !== null && y !== undefined);
      expect(questYears).toEqual(sorted);
    }
  });

  it("tracks progress and completion", () => {
    const { visible } = lafayetteVisible();
    const quests = groupQuestsVisibleOnly(visible);
    expect(quests.length).toBeGreaterThan(0);
    const q = quests[0]!;
    const fresh = questProgress(q, []);
    expect(fresh.done).toBe(0);
    expect(fresh.complete).toBe(false);
    expect(fresh.nextId).toBe(q.markerIds[0]);
    const done = questProgress(q, q.markerIds);
    expect(done.complete).toBe(true);
    expect(done.nextId).toBeNull();
  });

  it("merge preserves completion across regenerations", () => {
    const { visible } = lafayetteVisible();
    const fresh = groupQuestsVisibleOnly(visible);
    const cached = fresh.map((q, i) => (i === 0 ? { ...q, completedAt: 123 } : q));
    const merged = mergeQuests(cached, groupQuestsVisibleOnly(visible));
    expect(merged[0]!.completedAt).toBe(123);
    expect(merged).toHaveLength(fresh.length);
  });

  it("themes markers sanely", () => {
    const civil = getMarker("la-01")!;
    expect(themeOf(civil)).toBe("Civil War");
  });
});
