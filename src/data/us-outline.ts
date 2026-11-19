/**
 * Coarse continental-US boundary polygon ([lng, lat] pairs, clockwise from
 * the Pacific Northwest). Hand-authored for the offline fog-of-war map —
 * recognizable, not survey data. Great Lakes are filled as land.
 */
export const US_OUTLINE: [number, number][] = [
  [-124.7, 48.4], [-124.0, 46.2], [-124.4, 43.3], [-124.2, 40.4],
  [-122.5, 37.8], [-121.9, 36.6], [-120.6, 34.6], [-117.1, 32.5],
  [-114.7, 32.5], [-111.0, 31.3], [-108.2, 31.8], [-106.4, 31.8],
  [-104.0, 29.8], [-102.5, 29.8], [-100.9, 28.9], [-99.1, 26.4],
  [-97.2, 25.9], [-94.7, 29.7], [-92.0, 29.5], [-89.6, 29.2],
  [-89.0, 30.3], [-88.0, 30.3], [-85.4, 29.7], [-84.3, 30.0],
  [-82.8, 28.0], [-81.7, 25.9], [-80.1, 26.8], [-80.0, 29.4],
  [-81.4, 30.4], [-81.0, 32.0], [-79.0, 33.2], [-78.5, 33.9],
  [-75.7, 35.2], [-75.5, 37.0], [-74.0, 39.4], [-73.9, 40.6],
  [-71.9, 41.1], [-70.0, 41.7], [-69.9, 42.9], [-70.7, 43.6],
  [-69.0, 44.3], [-68.2, 44.3], [-67.8, 44.8], [-67.0, 45.1],
  [-67.8, 47.1], [-69.0, 47.5], [-71.5, 45.0], [-74.5, 45.0],
  [-76.0, 44.0], [-79.0, 43.2], [-83.0, 42.0], [-84.8, 41.7],
  [-87.5, 41.7], [-90.6, 42.5], [-92.1, 46.7], [-94.6, 48.3],
  [-97.0, 49.0], [-104.0, 48.9], [-110.0, 48.9], [-116.0, 49.0],
  [-123.0, 49.0],
];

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
