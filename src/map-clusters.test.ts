import { describe, expect, it } from "vitest";
import {
  CLUSTER_CELL_PX,
  clusteringActive,
  clusterDots,
  HIT_RADIUS_PX,
  hitTestScreen,
  type ClusterItem,
  type ScreenDot,
} from "./map-clusters.js";
import { localTorchCamera, usOverviewCamera } from "./map-camera.js";

const dot = (id: string, x: number, y: number): ScreenDot => ({ id, x, y });

describe("clusterDots", () => {
  it("leaves spread-out markers as singles", () => {
    const items = clusterDots([
      dot("a", 10, 10),
      dot("b", 200, 200),
      dot("c", 350, 10),
    ]);
    expect(items.every((i) => i.kind === "single")).toBe(true);
    expect(items).toHaveLength(3);
  });

  it("groups nearby markers into one badge at the centroid", () => {
    const items = clusterDots([
      dot("a", 10, 10),
      dot("b", 20, 14),
      dot("c", 14, 20),
      dot("far", 300, 300),
    ]);
    expect(items).toHaveLength(2);
    const cluster = items.find((i) => i.kind === "cluster");
    expect(cluster).toBeDefined();
    if (cluster?.kind !== "cluster") throw new Error("unreachable");
    expect(cluster.members.map((m) => m.id).sort()).toEqual(["a", "b", "c"]);
    expect(cluster.x).toBeCloseTo((10 + 20 + 14) / 3, 9);
    expect(cluster.y).toBeCloseTo((10 + 14 + 20) / 3, 9);
    expect(items.find((i) => i.kind === "single")).toBeDefined();
  });

  it("is deterministic regardless of input order for membership", () => {
    const dots = [dot("a", 10, 10), dot("b", 12, 12), dot("c", 300, 300)];
    const fwd = clusterDots(dots);
    const rev = clusterDots([...dots].reverse());
    const canon = (items: ClusterItem[]): string =>
      JSON.stringify(
        items.map((i) =>
          i.kind === "single" ? i.dot.id : i.members.map((m) => m.id).sort(),
        ),
      );
    expect(canon(fwd)).toBe(canon(rev));
  });

  it("clusters at national zoom but not at Local Torch zoom", () => {
    // Two markers ~120km apart at Baton Rouge: one screen cell at US zoom.
    expect(clusteringActive(usOverviewCamera(390, 500), 390, 500)).toBe(true);
    const local = localTorchCamera(30.45, -91.15, 170, 390, 500);
    expect(clusteringActive(local, 390, 500)).toBe(false);
    expect(CLUSTER_CELL_PX).toBe(56);
  });
});

describe("hitTestScreen", () => {
  const items: ClusterItem[] = [
    { kind: "single", dot: dot("a", 100, 100) },
    { kind: "single", dot: dot("b", 200, 200) },
  ];

  it("enforces a 44px touch target (22px radius)", () => {
    expect(HIT_RADIUS_PX).toBe(22);
    // 20px off-center still hits — thumbs never miss.
    expect(hitTestScreen(items, 120, 100)?.kind).toBe("single");
    // 30px off-center misses.
    expect(hitTestScreen(items, 130, 100)).toBeNull();
  });

  it("picks the nearest marker when targets overlap", () => {
    const hit = hitTestScreen(items, 190, 200);
    expect(hit?.kind).toBe("single");
    if (hit?.kind === "single") expect(hit.dot.id).toBe("b");
  });

  it("hits cluster badges too", () => {
    const clusters: ClusterItem[] = [
      { kind: "cluster", members: [dot("a", 0, 0)], x: 50, y: 50 },
    ];
    expect(hitTestScreen(clusters, 60, 55)?.kind).toBe("cluster");
    expect(hitTestScreen(clusters, 200, 200)).toBeNull();
  });

  it("returns null on empty land", () => {
    expect(hitTestScreen([], 100, 100)).toBeNull();
  });
});
