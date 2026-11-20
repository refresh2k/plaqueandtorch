/**
 * Config-driven marker sets (concept build): the app loads ONE waypoint set
 * at a time, resolved from the `active_marker_set` Remote Config parameter
 * through this registry — the single loading path for set data.
 *
 * The current demo slice stays the default and the ONLY real set. No second
 * set of real markers, no new waypoint data, no rotation schedule: the set
 * MECHANISM is the feature; the second set comes later.
 */
import { DEMO_MARKERS } from "./markers.js";
import type { Marker } from "./types.js";

export interface MarkerSet {
  id: string;
  name: string;
  topic: string;
  markers: Marker[];
}

/** Remote Config parameter naming the active set. */
export const ACTIVE_SET_PARAM = "active_marker_set";

/** In-app default: the current demo set's ID. */
export const DEFAULT_MARKER_SET_ID = "gulf-south-demo";

const bundledSets: MarkerSet[] = [
  {
    id: DEFAULT_MARKER_SET_ID,
    name: "Gulf South Sampler",
    topic: "Louisiana · Mississippi · Alabama",
    markers: DEMO_MARKERS,
  },
];

const registry = new Map<string, MarkerSet>(bundledSets.map((s) => [s.id, s]));
let activeSetId: string = DEFAULT_MARKER_SET_ID;
const listeners = new Set<(set: MarkerSet) => void>();

/** IDs of the sets bundled with the app — exactly one until set two ships. */
export function bundledMarkerSetIds(): string[] {
  return bundledSets.map((s) => s.id);
}

/** Resolve a set ID to its set; unknown IDs fall back to the default set. */
export function resolveMarkerSet(id: string): MarkerSet {
  return (
    registry.get(id) ?? (registry.get(DEFAULT_MARKER_SET_ID) as MarkerSet)
  );
}

export function activeMarkerSet(): MarkerSet {
  return resolveMarkerSet(activeSetId);
}

/** THE loading path: every view reads the active set's markers here. */
export function activeMarkers(): Marker[] {
  return activeMarkerSet().markers;
}

/**
 * Flip the active set (called once at boot from the fetched Remote Config
 * value). Listeners update so the active-set name follows the config.
 */
export function setActiveMarkerSetId(id: string): MarkerSet {
  activeSetId = id;
  const set = activeMarkerSet();
  for (const cb of listeners) cb(set);
  return set;
}

export function onActiveSetChange(cb: (set: MarkerSet) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Test-only: register a fixture set. Never ships real markers. */
export function registerMarkerSetForTest(set: MarkerSet): void {
  registry.set(set.id, set);
}

export function unregisterMarkerSetForTest(id: string): void {
  if (id !== DEFAULT_MARKER_SET_ID) registry.delete(id);
  if (activeSetId === id) setActiveMarkerSetId(DEFAULT_MARKER_SET_ID);
}

/** Test-only: restore the default active set. */
export function resetActiveMarkerSetForTest(): void {
  activeSetId = DEFAULT_MARKER_SET_ID;
}
