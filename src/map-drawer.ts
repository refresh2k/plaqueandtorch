/**
 * Bottom-sheet drawer model: marker status, distance copy, and neighbor
 * ordering for the Prev/Next arrows. Pure functions — the view renders.
 */
import { isLit } from "./fog.js";
import { haversineKm } from "./geo.js";
import type { GameProgress, Marker } from "./types.js";

export type MarkerStatus = "open" | "rumored" | "conquered";

export const STATUS_LABEL: Record<MarkerStatus, string> = {
  open: "Open",
  rumored: "Heard about",
  conquered: "Conquered",
};

/** Same rule the canvas uses to draw pins: conquered > rumored > open. */
export function markerStatus(m: Marker, progress: GameProgress): MarkerStatus {
  if (progress.conquered.includes(m.id)) return "conquered";
  if (
    progress.rumored.includes(m.id) &&
    m.lat !== null &&
    m.lng !== null &&
    !isLit(m.lat, m.lng, progress.lit)
  ) {
    return "rumored";
  }
  return "open";
}

const KM_PER_MILE = 1.609344;

export function kmToMiles(km: number): number {
  return km / KM_PER_MILE;
}

/** "0.4 mi" under 10 miles, whole miles above. */
export function formatDistanceKm(km: number): string {
  const mi = kmToMiles(km);
  return mi < 10 ? `${mi.toFixed(1)} mi` : `${Math.round(mi)} mi`;
}

/** Great-circle distance from home to a marker (null when unplaced). */
export function distanceFromHomeKm(
  m: Marker,
  home: { lat: number; lng: number },
): number | null {
  if (m.lat === null || m.lng === null) return null;
  return haversineKm(home.lat, home.lng, m.lat, m.lng);
}

/**
 * Neighbors sorted by distance from the current marker, current first —
 * the drawer Prev/Next arrows walk this list so thumbs never re-aim.
 */
export function orderNeighbors(markers: Marker[], currentId: string): Marker[] {
  const current = markers.find((m) => m.id === currentId);
  if (!current || current.lat === null || current.lng === null) {
    return [...markers].sort((a, b) => a.id.localeCompare(b.id));
  }
  const dist = (m: Marker): number =>
    m.lat === null || m.lng === null
      ? Number.POSITIVE_INFINITY
      : haversineKm(
          current.lat as number,
          current.lng as number,
          m.lat,
          m.lng,
        );
  return [...markers].sort((a, b) => dist(a) - dist(b) || a.id.localeCompare(b.id));
}
