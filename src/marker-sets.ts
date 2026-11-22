/**
 * One national marker set for the whole country. Every marker in the game
 * ships in this single set — there is no set picker and no set switching
 * anywhere: pick a starting point anywhere in the US and you are playing
 * the full national set.
 *
 * The legacy Remote Config parameter (`active_marker_set`) and any stored
 * set preference are inert: they never crash and never narrow the set.
 * The exported function signatures stay so the views keep working.
 */
import { PLACED_MARKERS } from "./markers.js";
import type { Marker } from "./types.js";

export interface MarkerSet {
  id: string;
  name: string;
  topic: string;
  markers: Marker[];
}

/** Legacy Remote Config parameter — inert, kept so old configs parse. */
export const ACTIVE_SET_PARAM = "active_marker_set";

/** The one and only set ID. */
export const DEFAULT_MARKER_SET_ID = "united-states";

/** State name → USPS postal code. */
const STATE_POSTAL: Record<string, string> = {
  Alabama: "al", Alaska: "ak", Arizona: "az", Arkansas: "ar", California: "ca",
  Colorado: "co", Connecticut: "ct", Delaware: "de", Florida: "fl", Georgia: "ga",
  Hawaii: "hi", Idaho: "id", Illinois: "il", Indiana: "in", Iowa: "ia",
  Kansas: "ks", Kentucky: "ky", Louisiana: "la", Maine: "me", Maryland: "md",
  Massachusetts: "ma", Michigan: "mi", Minnesota: "mn", Mississippi: "ms",
  Missouri: "mo", Montana: "mt", Nebraska: "ne", Nevada: "nv", "New Hampshire": "nh",
  "New Jersey": "nj", "New Mexico": "nm", "New York": "ny",
  "North Carolina": "nc", "North Dakota": "nd", Ohio: "oh", Oklahoma: "ok",
  Oregon: "or", Pennsylvania: "pa", "Rhode Island": "ri",
  "South Carolina": "sc", "South Dakota": "sd", Tennessee: "tn", Texas: "tx",
  Utah: "ut", Vermont: "vt", Virginia: "va", Washington: "wa",
  "West Virginia": "wv", Wisconsin: "wi", Wyoming: "wy",
};

/** Postal code for a state name, e.g. Missouri → `mo`. */
export function statePostal(state: string): string {
  const postal = STATE_POSTAL[state];
  if (!postal) throw new Error(`unknown state: ${state}`);
  return postal;
}

/** Legacy set ID for a state name — resolves to the national set. */
export function stateSetId(state: string): string {
  return `state-${statePostal(state)}`;
}

/** THE national set: every placed marker in the country. */
const NATIONAL_SET: MarkerSet = {
  id: DEFAULT_MARKER_SET_ID,
  name: "United States",
  topic: "United States",
  markers: PLACED_MARKERS,
};

const listeners = new Set<(set: MarkerSet) => void>();

/** IDs of the sets bundled with the app: exactly one. */
export function bundledMarkerSetIds(): string[] {
  return [NATIONAL_SET.id];
}

/** Bundled sets: exactly one — the national set. */
export function bundledMarkerSets(): MarkerSet[] {
  return [NATIONAL_SET];
}

/** Every ID resolves to the national set; nothing narrows it. */
export function resolveMarkerSet(_id: string): MarkerSet {
  return NATIONAL_SET;
}

export function activeMarkerSet(): MarkerSet {
  return NATIONAL_SET;
}

/** THE loading path: every view reads the national set's markers here. */
export function activeMarkers(): Marker[] {
  return NATIONAL_SET.markers;
}

/**
 * Legacy no-op kept for signature compatibility: the argument (a stored
 * preference or a Remote Config value) is ignored and the national set
 * is returned. Listeners are still notified with the national set.
 */
export function setActiveMarkerSetId(_id: string): MarkerSet {
  for (const cb of listeners) cb(NATIONAL_SET);
  return NATIONAL_SET;
}

export function onActiveSetChange(cb: (set: MarkerSet) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Test-only no-op: fixture sets never ship. */
export function registerMarkerSetForTest(_set: MarkerSet): void {}

/** Test-only no-op. */
export function unregisterMarkerSetForTest(_id: string): void {}

/** Test-only no-op: the national set is always active. */
export function resetActiveMarkerSetForTest(): void {}
