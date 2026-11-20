/**
 * Hand-rolled map camera: world projection + center/zoom transform.
 * No library, fully offline. World space is a fixed equirectangular
 * projection of MAP_BOUNDS; the camera maps world → CSS screen pixels.
 * Pure functions — fully testable, no DOM.
 */
import { MAP_BOUNDS } from "./data/us-outline.js";

/** Fixed world size (px). Aspect follows the lat/lng bounds exactly. */
export const WORLD_W = 2048;
export const WORLD_H = Math.round(
  (WORLD_W * (MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat)) /
    (MAP_BOUNDS.maxLng - MAP_BOUNDS.minLng),
);

export interface Camera {
  /** World-space center. */
  cx: number;
  cy: number;
  /** Screen CSS px per world px. */
  zoom: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Project lat/lng to world px (outliers clamp to edges, like project()). */
export function projectWorld(lat: number, lng: number): Point {
  const { minLat, maxLat, minLng, maxLng } = MAP_BOUNDS;
  const cl = Math.min(maxLng, Math.max(minLng, lng));
  const ca = Math.min(maxLat, Math.max(minLat, lat));
  return {
    x: ((cl - minLng) / (maxLng - minLng)) * WORLD_W,
    y: ((maxLat - ca) / (maxLat - minLat)) * WORLD_H,
  };
}

/** Inverse of projectWorld. */
export function unprojectWorld(x: number, y: number): {
  lat: number;
  lng: number;
} {
  const { minLat, maxLat, minLng, maxLng } = MAP_BOUNDS;
  return {
    lng: minLng + (x / WORLD_W) * (maxLng - minLng),
    lat: maxLat - (y / WORLD_H) * (maxLat - minLat),
  };
}

/** Approximate world-px-per-km scale at the map's vertical center. */
export function kmToWorld(km: number): number {
  const midLat = (MAP_BOUNDS.minLat + MAP_BOUNDS.maxLat) / 2;
  const kmPerDegLng = 111.32 * Math.cos((midLat * Math.PI) / 180);
  const mapKmWide = (MAP_BOUNDS.maxLng - MAP_BOUNDS.minLng) * kmPerDegLng;
  return (km / mapKmWide) * WORLD_W;
}

/** World → screen CSS px for a viewport of viewW×viewH. */
export function worldToScreen(
  cam: Camera,
  x: number,
  y: number,
  viewW: number,
  viewH: number,
): Point {
  return {
    x: (x - cam.cx) * cam.zoom + viewW / 2,
    y: (y - cam.cy) * cam.zoom + viewH / 2,
  };
}

/** Screen CSS px → world. */
export function screenToWorld(
  cam: Camera,
  sx: number,
  sy: number,
  viewW: number,
  viewH: number,
): Point {
  return {
    x: (sx - viewW / 2) / cam.zoom + cam.cx,
    y: (sy - viewH / 2) / cam.zoom + cam.cy,
  };
}

/** Camera fitting a world rect into the viewport with padding. */
export function fitCamera(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  viewW: number,
  viewH: number,
  padPx = 0,
): Camera {
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);
  const zoom = Math.min(
    (viewW - padPx * 2) / w,
    (viewH - padPx * 2) / h,
  );
  return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, zoom };
}

/** National overview: the whole US fits the viewport. */
export function usOverviewCamera(viewW: number, viewH: number): Camera {
  return fitCamera(0, 0, WORLD_W, WORLD_H, viewW, viewH, 8);
}

/**
 * "Local Torch" default: centered on the player's active region, zoomed so
 * the lit circle's diameter fills most of the smaller viewport dimension.
 */
export function localTorchCamera(
  lat: number,
  lng: number,
  radiusKm: number,
  viewW: number,
  viewH: number,
): Camera {
  const c = projectWorld(lat, lng);
  const diameterWorld = kmToWorld(radiusKm) * 2;
  const zoom = (Math.min(viewW, viewH) * 0.92) / diameterWorld;
  return { cx: c.x, cy: c.y, zoom };
}

/** Max zoom-in relative to the overview fit (keeps pins crisp, not silly). */
export const MAX_ZOOM_FACTOR = 48;

/**
 * Clamp zoom to [overview fit, overview fit × MAX] and keep the center
 * near the map so the player can't get lost in the void.
 */
export function clampCamera(cam: Camera, viewW: number, viewH: number): Camera {
  const minZoom = usOverviewCamera(viewW, viewH).zoom;
  const maxZoom = minZoom * MAX_ZOOM_FACTOR;
  const zoom = Math.min(maxZoom, Math.max(minZoom, cam.zoom));
  const marginX = WORLD_W * 0.15;
  const marginY = WORLD_H * 0.15;
  return {
    cx: Math.min(WORLD_W + marginX, Math.max(-marginX, cam.cx)),
    cy: Math.min(WORLD_H + marginY, Math.max(-marginY, cam.cy)),
    zoom,
  };
}

/** Zoom by a factor around a screen anchor (pinch / wheel / double-tap). */
export function zoomAt(
  cam: Camera,
  sx: number,
  sy: number,
  factor: number,
  viewW: number,
  viewH: number,
): Camera {
  const before = screenToWorld(cam, sx, sy, viewW, viewH);
  const next: Camera = { ...cam, zoom: cam.zoom * factor };
  // Keep the anchor's world point under the cursor.
  const cx = before.x - (sx - viewW / 2) / next.zoom;
  const cy = before.y - (sy - viewH / 2) / next.zoom;
  return clampCamera({ cx, cy, zoom: next.zoom }, viewW, viewH);
}

/** Pan by a screen-space delta (drag). */
export function panBy(cam: Camera, dxPx: number, dyPx: number): Camera {
  return {
    ...cam,
    cx: cam.cx - dxPx / cam.zoom,
    cy: cam.cy - dyPx / cam.zoom,
  };
}

/** Linear camera tween step (t in [0,1], eased by the caller). */
export function lerpCamera(a: Camera, b: Camera, t: number): Camera {
  return {
    cx: a.cx + (b.cx - a.cx) * t,
    cy: a.cy + (b.cy - a.cy) * t,
    zoom: a.zoom + (b.zoom - a.zoom) * t,
  };
}
