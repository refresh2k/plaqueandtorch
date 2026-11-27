import { describe, expect, it, vi } from "vitest";
import { mintRewardCard } from "./cards.js";
import { homeLitCircle, visibleMarkers } from "./fog.js";
import { DEMO_MARKERS, getMarker } from "./markers.js";
import { groupQuestsVisibleOnly, pickableQuests } from "./quests.js";
import { emptyProgress, type GameProgress, type Quest } from "./types.js";
import { mountCollection } from "./views/collection-view.js";
import { renderQuests } from "./views/map-view.js";

const QUEST_A: Quest = {
  id: "q-a",
  name: "Quest A",
  theme: "River & Gulf",
  markerIds: ["ms-09", "al-05", "ms-04"],
  summary: "Follow the river thread.",
  origin: "local",
  completedAt: null,
};

const QUEST_B: Quest = {
  id: "q-b",
  name: "Quest B",
  theme: "Music & Culture",
  markerIds: ["ms-02", "ms-03"],
  summary: "Follow the music thread.",
  origin: "local",
  completedAt: null,
};

function progressWith(conquered: string[], quests: Quest[] = [QUEST_A, QUEST_B]): GameProgress {
  return { ...emptyProgress(), quests, conquered };
}

function stubRoot(): HTMLElement & { html: () => string } {
  const listeners = new Map<string, ((e: never) => void)[]>();
  const el = {
    innerHTML: "",
    addEventListener: (type: string, fn: (e: never) => void) => {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
    removeEventListener: (type: string, fn: (e: never) => void) => {
      listeners.set(
        type,
        (listeners.get(type) ?? []).filter((f) => f !== fn),
      );
    },
    querySelector: (sel: string) =>
      sel === "#coll-reset" ? { addEventListener: () => {} } : null,
    querySelectorAll: () => [] as unknown as NodeList,
    html: () => el.innerHTML as string,
  };
  return el as unknown as HTMLElement & { html: () => string };
}

function hooks() {
  return { selectedId: null, onSelect: vi.fn(), onMarker: vi.fn() };
}

function lafayetteQuests(): Quest[] {
  const p = {
    ...emptyProgress(),
    lit: [homeLitCircle(30.2241, -92.0198)],
  };
  return groupQuestsVisibleOnly(visibleMarkers(DEMO_MARKERS, p));
}

describe("completed quest chains leave the pickable list", () => {
  it("pickableQuests excludes fully-conquered quests and keeps partial ones", () => {
    // All of A's markers conquered: A is done, B untouched.
    expect(pickableQuests([QUEST_A, QUEST_B], [...QUEST_A.markerIds])).toEqual([QUEST_B]);
    // One of A's markers conquered: partial quest stays pickable.
    expect(
      pickableQuests([QUEST_A, QUEST_B], [QUEST_A.markerIds[0] as string]),
    ).toEqual([QUEST_A, QUEST_B]);
    // Nothing conquered: everything stays.
    expect(pickableQuests([QUEST_A, QUEST_B], [])).toEqual([QUEST_A, QUEST_B]);
  });

  it("the filter holds for fresh runtime groupings, stamp or no stamp", () => {
    const quests = lafayetteQuests();
    expect(quests.length).toBeGreaterThan(0);
    const first = quests[0]!;
    // Fresh groupings carry no completedAt stamp — the filter keys on
    // conquered markers (the same state that mints the card), so a
    // regroup can never resurrect a finished chain.
    expect(first.completedAt).toBeNull();
    const done = pickableQuests(quests, [...first.markerIds]);
    expect(done.find((q) => q.id === first.id)).toBeUndefined();
    const partial = pickableQuests(quests, first.markerIds.slice(0, -1));
    expect(partial.find((q) => q.id === first.id)).toBeDefined();
  });

  it("renderQuests hides the finished chain and keeps the partial one", () => {
    const root = stubRoot();
    // A fully conquered (no stamp — as a fresh regroup would hold it),
    // B partially conquered.
    renderQuests(
      root,
      progressWith([...QUEST_A.markerIds, QUEST_B.markerIds[0] as string]),
      hooks(),
    );
    const html = root.html();
    expect(html).not.toContain('data-quest-id="q-a"');
    expect(html).not.toContain("Quest A");
    expect(html).toContain('data-quest-id="q-b"');
    expect(html.match(/<button/g)?.length).toBe(1);
  });

  it("renderQuests hides a stamped finished chain too", () => {
    const root = stubRoot();
    const stamped: Quest = { ...QUEST_A, completedAt: Date.now() };
    renderQuests(root, progressWith([...QUEST_A.markerIds], [stamped, QUEST_B]), hooks());
    const html = root.html();
    expect(html).not.toContain('data-quest-id="q-a"');
    expect(html).toContain('data-quest-id="q-b"');
  });

  it("renderQuests shows the in-voice empty state when every quest is complete", () => {
    const root = stubRoot();
    renderQuests(
      root,
      progressWith([...QUEST_A.markerIds, ...QUEST_B.markerIds]),
      hooks(),
    );
    const html = root.html();
    expect(html).toContain("Nothing left to chase here");
    expect(html).toContain("Explore the map to reveal more quests");
    expect(html).not.toContain("<button");
  });

  it("renderQuests keeps the original empty state when no quests exist", () => {
    const root = stubRoot();
    renderQuests(root, progressWith([], []), hooks());
    expect(root.html()).toContain("No quests here yet");
  });

  it("the collection still shows completed quests and their cards", () => {
    const root = stubRoot();
    const done: Quest = { ...QUEST_A, completedAt: Date.now() };
    const progress: GameProgress = {
      ...emptyProgress(),
      quests: [done, QUEST_B],
      conquered: [...QUEST_A.markerIds],
      cards: [mintRewardCard(done, getMarker)],
    };
    mountCollection(
      root,
      progress,
      () => {},
      () => {},
    );
    const html = root.html();
    expect(html).toContain("<b>1</b><span>quests done</span>");
    expect(html).toContain("card-shelf");
    expect(html).toContain("Quest A");
  });

  it("drops the conquered-markers and lit-territory lists (counts stay in the stats)", () => {
    const root = stubRoot();
    const done: Quest = { ...QUEST_A, completedAt: Date.now() };
    const progress: GameProgress = {
      ...emptyProgress(),
      quests: [done, QUEST_B],
      conquered: [...QUEST_A.markerIds],
      litCounties: ["Louisiana||Lafayette Parish"],
      cards: [mintRewardCard(done, getMarker)],
    };
    mountCollection(
      root,
      progress,
      () => {},
      () => {},
    );
    const html = root.html();
    expect(html).not.toContain("Conquered markers");
    expect(html).not.toContain("Lit territory");
    expect(html).not.toContain("conquered-list");
    // The counts survive in the stat grid.
    expect(html).toContain("<b>3</b><span>markers</span>");
    expect(html).toContain("<b>1</b><span>counties lit</span>");
  });
});
