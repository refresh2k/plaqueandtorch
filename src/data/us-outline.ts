/**
 * Map projection bounds + the legacy flat projector. The actual boundary
 * geometry lives in ./us-geometry.ts (real Census/Natural Earth data);
 * this module keeps the bounds both projectors and the camera share.
 */

/** Map projection bounds (equirectangular; outliers clamp to edges). */
export const MAP_BOUNDS = {
  minLat: 24.0,
  maxLat: 50.0,
  minLng: -126.0,
  maxLng: -66.0,
};

export function project(
  lat: number,
  lng: number,
  width: number,
  height: number,
): { x: number; y: number } {
  const { minLat, maxLat, minLng, maxLng } = MAP_BOUNDS;
  const cl = Math.min(maxLng, Math.max(minLng, lng));
  const ca = Math.min(maxLat, Math.max(minLat, lat));
  return {
    x: ((cl - minLng) / (maxLng - minLng)) * width,
    y: ((maxLat - ca) / (maxLat - minLat)) * height,
  };
}

/** Approximate km-per-pixel scale at the map's vertical center. */
export function kmToPixels(km: number, width: number): number {
  const midLat = (MAP_BOUNDS.minLat + MAP_BOUNDS.maxLat) / 2;
  const kmPerDegLng = 111.32 * Math.cos((midLat * Math.PI) / 180);
  const mapKmWide = (MAP_BOUNDS.maxLng - MAP_BOUNDS.minLng) * kmPerDegLng;
  return (km / mapKmWide) * width;
}
