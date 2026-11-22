/**
 * Config-driven marker sets: the app loads ONE waypoint set at a time,
 * resolved from the `active_marker_set` Remote Config parameter through
 * this registry — the single loading path for set data.
 *
 * The Gulf South Sampler stays the default; every state also ships its own
 * bundled 9-marker set (`state-<postal-lowercase>`), selectable in the map
 * header picker or by Remote Config. The game stays fully playable offline:
 * every set is bundled, and unknown IDs fall back to the Sampler.
 */
import { ALL_MARKERS, DEMO_MARKERS } from "./markers.js";
import type { Marker } from "./types.js";

export interface MarkerSet {
  id: string;
  name: string;
  topic: string;
  markers: Marker[];
}

/** Remote Config parameter naming the active set. */
export const ACTIVE_SET_PARAM = "active_marker_set";

/** In-app default: the Gulf South Sampler's ID (unchanged). */
export const DEFAULT_MARKER_SET_ID = "gulf-south-demo";

/** State name → USPS postal code, for `state-<xx>` set IDs. */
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

/** Set ID for a state name, e.g. Missouri → `state-mo`. */
export function stateSetId(state: string): string {
  const postal = STATE_POSTAL[state];
  if (!postal) throw new Error(`unknown state for marker set: ${state}`);
  return `state-${postal}`;
}

function buildStateSets(): MarkerSet[] {
  const states = [...new Set(ALL_MARKERS.map((m) => m.state))].sort();
  return states.map((state) => ({
    id: stateSetId(state),
    name: state,
    topic: state,
    markers: ALL_MARKERS.filter((m) => m.state === state),
  }));
}

const bundledSets: MarkerSet[] = [
  {
    id: DEFAULT_MARKER_SET_ID,
    name: "Gulf South Sampler",
    topic: "Louisiana · Mississippi · Alabama",
    markers: DEMO_MARKERS,
  },
  ...buildStateSets(),
];

const registry = new Map<string, MarkerSet>(bundledSets.map((s) => [s.id, s]));
let activeSetId: string = DEFAULT_MARKER_SET_ID;
const listeners = new Set<(set: MarkerSet) => void>();

/** IDs of the sets bundled with the app: the Sampler + all 50 states. */
export function bundledMarkerSetIds(): string[] {
  return bundledSets.map((s) => s.id);
}

/** Bundled sets in picker order: the Sampler first, then states A–Z. */
export function bundledMarkerSets(): MarkerSet[] {
  return [...bundledSets];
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
 * Flip the active set (at boot from the fetched Remote Config value, or
 * from the map header's state picker). Listeners update so the active-set
 * name follows; the map remounts to reload markers, quests, and progress.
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
