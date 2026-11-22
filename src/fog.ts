/**
 * Fog-of-war rules: visibility, conquer/reveal, county lighting.
 * Pure functions over GameProgress + marker lists — fully testable.
 */
import {
  COUNTY_BONUS_REVEAL_KM,
  COUNTY_CONQUER_COUNT,
  MARKER_REVEAL_RADIUS_KM,
  QUEST_REVEAL_BONUS_KM,
  RUMORED_NEXT_COUNT,
  STARTING_LIT_RADIUS_KM,
} from "./game-config.js";
import { haversineKm } from "./geo.js";
import { countyKey } from "./markers.js";
import type { GameProgress, LitCircle, Marker } from "./types.js";

export function isLit(
  lat: number,
  lng: number,
  lit: LitCircle[],
): boolean {
  return lit.some((c) => haversineKm(lat, lng, c.lat, c.lng) <= c.radiusKm);
}

/** Visible = inside a lit circle or explicitly rumored. Never the dark. */
export function visibleMarkers(
  all: Marker[],
  progress: GameProgress,
): Marker[] {
  const rumored = new Set(progress.rumored);
  return all.filter(
    (m) =>
      m.lat !== null &&
      m.lng !== null &&
      (rumored.has(m.id) || isLit(m.lat, m.lng, progress.lit)),
  );
}

export function conquerMarker(
  progress: GameProgress,
  marker: Marker,
  allPlaced: Marker[],
): GameProgress {
  if (marker.lat === null || marker.lng === null) return progress;
  if (progress.conquered.includes(marker.id)) return progress;
  const next: GameProgress = {
    ...progress,
    conquered: [...progress.conquered, marker.id],
    conquers: progress.conquers + 1,
    streakCurrent: progress.streakCurrent + 1,
    streakBest: Math.max(progress.streakBest, progress.streakCurrent + 1),
    lit: [
      ...progress.lit,
      {
        lat: marker.lat,
        lng: marker.lng,
        radiusKm: MARKER_REVEAL_RADIUS_KM,
        reason: marker.id,
      },
    ],
  };
  // Rumor the next-nearest unconquered markers so the chain never breaks.
  // Dark markers sort first: rumors should push into the unknown, not
  // restate what the player already sees.
  const candidates = allPlaced
    .filter(
      (m) =>
        m.lat !== null &&
        m.lng !== null &&
        m.id !== marker.id &&
        !next.conquered.includes(m.id) &&
        !next.rumored.includes(m.id),
    )
    .map((m) => ({
      m,
      dark: !isLit(m.lat as number, m.lng as number, next.lit),
      d: haversineKm(marker.lat as number, marker.lng as number, m.lat as number, m.lng as number),
    }))
    .sort((a, b) => Number(b.dark) - Number(a.dark) || a.d - b.d)
    .slice(0, RUMORED_NEXT_COUNT);
  next.rumored = [...next.rumored, ...candidates.map((c) => c.m.id)];

  // County lighting: COUNTY_CONQUER_COUNT conquered in the county, or every
  // seeded placed marker in that county (never 100% of real-world markers).
  const key = countyKey(marker);
  const inCounty = allPlaced.filter((m) => countyKey(m) === key);
  const conqueredInCounty = inCounty.filter((m) =>
    next.conquered.includes(m.id),
  );
  const lightsCounty =
    conqueredInCounty.length >= COUNTY_CONQUER_COUNT ||
    (inCounty.length > 0 && conqueredInCounty.length === inCounty.length);
  if (lightsCounty && !next.litCounties.includes(key)) {
    next.litCounties = [...next.litCounties, key];
    const pts = conqueredInCounty.filter(
      (m): m is Marker & { lat: number; lng: number } =>
        m.lat !== null && m.lng !== null,
    );
    if (pts.length > 0) {
      const lat = pts.reduce((s, m) => s + m.lat, 0) / pts.length;
      const lng = pts.reduce((s, m) => s + m.lng, 0) / pts.length;
      next.lit = [
        ...next.lit,
        { lat, lng, radiusKm: COUNTY_BONUS_REVEAL_KM, reason: `county:${key}` },
      ];
    }
  }
  // State lights when any county in it lights.
  if (!next.litStates.includes(marker.state) && next.litCounties.some((k) => k.startsWith(`${marker.state}||`))) {
    next.litStates = [...next.litStates, marker.state];
  }
  return next;
}

/** Quest completion bonus: light around the quest centroid. */
export function applyQuestBonus(
  progress: GameProgress,
  questMarkerIds: string[],
  questId: string,
  lookup: (id: string) => Marker | undefined,
): GameProgress {
  const pts = questMarkerIds
    .map(lookup)
    .filter(
      (m): m is Marker & { lat: number; lng: number } =>
        !!m && m.lat !== null && m.lng !== null,
    );
  if (pts.length === 0) return progress;
  const lat = pts.reduce((s, m) => s + m.lat, 0) / pts.length;
  const lng = pts.reduce((s, m) => s + m.lng, 0) / pts.length;
  return {
    ...progress,
    lit: [
      ...progress.lit,
      { lat, lng, radiusKm: QUEST_REVEAL_BONUS_KM, reason: `quest:${questId}` },
    ],
  };
}

/**
 * Fresh-game fog: one lit circle around the starting point. The radius is
 * at least STARTING_LIT_RADIUS_KM, and stretches to (nearest marker + 25
 * km) when the starting point is farther out — so at least one waypoint
 * is always lit at spawn, in any state. Without a marker list the tuned
 * default stands.
 */
export function homeLitCircle(
  lat: number,
  lng: number,
  allPlaced: Marker[] = [],
): LitCircle {
  let radiusKm = STARTING_LIT_RADIUS_KM;
  let nearest = Number.POSITIVE_INFINITY;
  for (const m of allPlaced) {
    if (m.lat === null || m.lng === null) continue;
    const d = haversineKm(lat, lng, m.lat, m.lng);
    if (d < nearest) nearest = d;
  }
  if (nearest !== Number.POSITIVE_INFINITY) {
    radiusKm = Math.max(radiusKm, nearest + 25);
  }
  return { lat, lng, radiusKm, reason: "home" };
}

/** Fraction of placed markers currently visible (progress %). */
export function uncoveredFraction(
  allPlaced: Marker[],
  progress: GameProgress,
): number {
  if (allPlaced.length === 0) return 0;
  return visibleMarkers(allPlaced, progress).length / allPlaced.length;
}
