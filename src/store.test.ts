import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { loadProgress, resetProgress, saveProgress } from "./store.js";
import { emptyProgress } from "./types.js";

describe("progress store", () => {
  it("round-trips progress through IndexedDB", async () => {
    await resetProgress();
    const fresh = await loadProgress();
    expect(fresh).toEqual({ ...emptyProgress(), updatedAt: fresh.updatedAt });
    const p = {
      ...emptyProgress(),
      hometown: { label: "Lafayette, LA", lat: 30.22, lng: -92.02 },
      conquered: ["la-01"],
    };
    await saveProgress(p);
    const back = await loadProgress();
    expect(back.hometown?.label).toBe("Lafayette, LA");
    expect(back.conquered).toEqual(["la-01"]);
    await resetProgress();
    expect((await loadProgress()).conquered).toEqual([]);
  });
});
