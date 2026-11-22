/**
 * Enriched marker index: seeds + deterministic era/year, demo-slice
 * selectors, and lookup helpers. All 450 place on the map now (92 at
 * town-level coordinates, flagged approxCoords); the Sampler stays frozen
 * at its 25 seed-placed Gulf South markers.
 */
import { SEED_MARKERS } from "./data/markers.js";
import { DEMO_SLICE_STATES } from "./game-config.js";
import { classifyEra, extractYear } from "./era.js";
import type { Marker } from "./types.js";

function enrich(): Marker[] {
  return SEED_MARKERS.map((s) => ({
    ...s,
    era: classifyEra(s),
    year: extractYear(s),
  }));
}

export const ALL_MARKERS: Marker[] = enrich();

export const PLACED_MARKERS: Marker[] = ALL_MARKERS.filter(
  (m) => m.lat !== null && m.lng !== null,
);

/**
 * The Gulf South Sampler's frozen 25: seed-placed markers in the demo
 * slice states only. Town-resolved markers (approxCoords) belong to their
 * state sets, never to the Sampler.
 */
export const DEMO_MARKERS: Marker[] = PLACED_MARKERS.filter(
  (m) => DEMO_SLICE_STATES.includes(m.state) && !m.approxCoords,
);

const byId = new Map(ALL_MARKERS.map((m) => [m.id, m]));

export function getMarker(id: string): Marker | undefined {
  return byId.get(id);
}

/** County key is state + county so Dallas County, TX ≠ Dallas County, AL. */
export function countyKey(m: Pick<Marker, "state" | "county">): string {
  return `${m.state}||${m.county || "(unknown county)"}`;
}

export function countyLabel(key: string): string {
  const [state, county] = key.split("||");
  return `${county}, ${state}`;
}
