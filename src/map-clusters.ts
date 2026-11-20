/**
 * Marker clustering + touch hit-testing in screen space. Pure functions,
 * no DOM — the view projects dots, clusters (or not) by zoom, and draws.
 */
import type { Camera } from "./map-camera.js";
import { usOverviewCamera } from "./map-camera.js";

export interface ScreenDot {
  id: string;
  x: number;
  y: number;
}

export type ClusterItem =
  | { kind: "single"; dot: ScreenDot }
  | { kind: "cluster"; members: ScreenDot[]; x: number; y: number };

/** Grid cell size (CSS px) for wide-zoom grouping. */
export const CLUSTER_CELL_PX = 56;

/**
 * 44×44 CSS px touch target: every interactive marker hit-tests within a
 * 22px radius, however small the visible pin.
 */
export const HIT_RADIUS_PX = 22;

/**
 * Clustering is active while zoomed out: below this multiple of the
 * national-overview zoom, nearby markers group into badges.
 */
export const CLUSTER_ZOOM_FACTOR = 6;

export function clusteringActive(
  cam: Camera,
  viewW: number,
  viewH: number,
): boolean {
  return cam.zoom < usOverviewCamera(viewW, viewH).zoom * CLUSTER_ZOOM_FACTOR;
}

/**
 * Group dots whose screen positions share a grid cell. Deterministic:
 * input order decides membership, output sorted by id for stable tests.
 */
export function clusterDots(
  dots: ScreenDot[],
  cellPx: number = CLUSTER_CELL_PX,
): ClusterItem[] {
  const cells = new Map<string, ScreenDot[]>();
  for (const d of dots) {
    const key = `${Math.floor(d.x / cellPx)}:${Math.floor(d.y / cellPx)}`;
    const list = cells.get(key) ?? [];
    list.push(d);
    cells.set(key, list);
  }
  const items: ClusterItem[] = [];
  for (const list of cells.values()) {
    if (list.length === 1) {
      items.push({ kind: "single", dot: list[0] as ScreenDot });
    } else {
      const x = list.reduce((s, d) => s + d.x, 0) / list.length;
      const y = list.reduce((s, d) => s + d.y, 0) / list.length;
      items.push({ kind: "cluster", members: [...list], x, y });
    }
  }
  const firstId = (i: ClusterItem): string =>
    i.kind === "single" ? i.dot.id : (i.members[0] as ScreenDot).id;
  return items.sort((a, b) => firstId(a).localeCompare(firstId(b)));
}

/** Screen position of any cluster item (badge center or pin). */
export function itemPosition(item: ClusterItem): { x: number; y: number } {
  return item.kind === "single" ? item.dot : item;
}

/**
 * Nearest item within radiusPx of a tap (nearest wins ties). Returns null
 * when nothing is close enough — taps on empty land clear the drawer.
 */
export function hitTestScreen(
  items: ClusterItem[],
  sx: number,
  sy: number,
  radiusPx: number = HIT_RADIUS_PX,
): ClusterItem | null {
  let best: ClusterItem | null = null;
  let bestD = radiusPx;
  for (const item of items) {
    const p = itemPosition(item);
    const d = Math.hypot(sx - p.x, sy - p.y);
    if (d <= bestD) {
      bestD = d;
      best = item;
    }
  }
  return best;
}
