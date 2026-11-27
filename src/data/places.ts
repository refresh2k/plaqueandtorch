/**
 * Offline starting-point search — no network, no geocoding API, no GPS.
 * The city + ZIP tables are the Brass Booth's bundled gazetteer snapshot
 * (see ../geo-data/ATTRIBUTION.md), loaded lazily so the game boots
 * without them; whole-state entries come from the game's own gazetteer.
 * Search tiers mirror the Booth's place step: exact ZIP first, then
 * prefix > word-start > substring, ranked by population — plus exact
 * state-name matches and 2-letter "City, ST" regions, which stay valid
 * starting points here.
 */

import { stateAbbr, stateEntry } from "./gazetteer.js";

export type PlaceKind = "city" | "zip" | "state";

export interface PlaceHit {
  kind: PlaceKind;
  /** City name, ZIP code, or state name. */
  name: string;
  /** Disambiguator: "ST", "City, ST", or "" for states. */
  sub: string;
  /** Saved starting-point label. */
  label: string;
  /** Suggestion-chip text. */
  chip: string;
  lat: number;
  lng: number;
}

interface CityFile {
  v: number;
  tz: string[];
  rows: [string, string, number, number, number, number][];
}

interface ZipFile {
  v: number;
  tz: string[];
  rows: [string, string, number, number, number][];
}

interface CityEntry {
  name: string;
  folded: string;
  sub: string;
  foldedSub: string;
  abbr: string;
  lat: number;
  lng: number;
  pop: number;
}

interface ZipEntry {
  zip: string;
  sub: string;
  lat: number;
  lng: number;
}

export interface PlaceIndex {
  cities: CityEntry[];
  zips: ZipEntry[];
}

let indexPromise: Promise<PlaceIndex> | null = null;

function fold(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/** Load (once) the bundled city + ZIP tables. Local files, no network. */
export function loadPlaces(): Promise<PlaceIndex> {
  if (!indexPromise) {
    indexPromise = Promise.all([
      import("../geo-data/us-cities.json"),
      import("../geo-data/us-zips.json"),
    ]).then(([us, zips]) => {
      const cities = (us.default as CityFile).rows.map(
        ([name, sub, lat, lon, _tz, pop]): CityEntry => ({
          name,
          folded: fold(name),
          sub,
          foldedSub: fold(sub),
          abbr: stateAbbr(sub) ?? "",
          lat,
          lng: lon,
          pop,
        }),
      );
      return {
        cities,
        zips: (zips.default as ZipFile).rows.map(
          ([zip, label, lat, lon, _tz]): ZipEntry => ({
            zip,
            sub: label,
            lat,
            lng: lon,
          }),
        ),
      };
    });
  }
  return indexPromise;
}

interface Scored {
  hit: PlaceHit;
  tier: number;
  pop: number;
}

/**
 * Type-ahead search. `City, region` queries filter by both parts (the
 * region takes a full state name or a 2-letter code); all-digit queries
 * search ZIP codes, and a leading 5-digit ZIP resolves to that ZIP
 * whatever follows it (a saved ZIP label re-submits as-is). Results are
 * tiered (exact ZIP first, then prefix > word-start > substring) and
 * ranked by population; an exact state name or code leads with the
 * whole-state chip.
 */
export function searchPlaces(
  index: PlaceIndex,
  query: string,
  limit = 3,
): PlaceHit[] {
  const trimmed = query.trim();
  const q = fold(trimmed);
  if (q.length < 2) return [];

  // A saved ZIP hometown ("70507 · Lafayette, LA") re-submits verbatim —
  // the leading ZIP is unambiguous, so it resolves to that ZIP.
  const zipLead = trimmed.match(/^(\d{5})\b/);
  if (zipLead) {
    const exact = index.zips.find((z) => z.zip === zipLead[1]);
    return exact ? [zipHit(exact)] : [];
  }

  if (/^\d{2,5}$/.test(q)) {
    const out: Scored[] = [];
    for (const z of index.zips) {
      if (z.zip === q) {
        out.push({ hit: zipHit(z), tier: 0, pop: 0 });
      } else if (z.zip.startsWith(q)) {
        out.push({ hit: zipHit(z), tier: 1, pop: 0 });
      }
      if (out.length > 60) break;
    }
    return out
      .sort((a, b) => a.tier - b.tier)
      .slice(0, limit)
      .map((s) => s.hit);
  }

  const comma = q.indexOf(",");
  const namePart = (comma >= 0 ? q.slice(0, comma) : q).trim();
  const subPart = comma >= 0 ? q.slice(comma + 1).trim() : "";
  const subAbbr = subPart ? (subPart.length === 2 ? stateAbbr(subPart) : null) : null;
  const out: Scored[] = [];
  for (const c of index.cities) {
    let tier = -1;
    if (c.folded.startsWith(namePart)) tier = 0;
    else if (
      namePart.length >= 3 &&
      c.folded.split(/[\s\-.']+/).some((w) => w.startsWith(namePart))
    )
      tier = 1;
    else if (namePart.length >= 3 && c.folded.includes(namePart)) tier = 2;
    if (tier < 0) continue;
    if (subPart) {
      const ok = subAbbr ? c.abbr === subAbbr : c.foldedSub.includes(subPart);
      if (!ok) continue;
    }
    out.push({ hit: cityHit(c), tier, pop: c.pop });
  }
  out.sort((a, b) => a.tier - b.tier || b.pop - a.pop);
  const hits = out.slice(0, limit).map((s) => s.hit);

  // A whole state stays a valid starting point — lead with it.
  const state = comma < 0 ? stateEntry(trimmed) : null;
  if (state) {
    hits.unshift({
      kind: "state",
      name: state.label,
      sub: "",
      label: state.label,
      chip: state.label,
      lat: state.lat,
      lng: state.lng,
    });
  }
  return hits.slice(0, limit);
}

/**
 * An exact 5-digit ZIP is unambiguous — the view confirms it and moves
 * on instead of showing chips. A saved ZIP label ("70507 · Lafayette,
 * LA") confirms too, but only on submit (`labelOk`): mid-keystroke it
 * stays a chip so editing the label never yanks the player away. Null
 * for anything else.
 */
export function exactZipHit(
  hits: PlaceHit[],
  query: string,
  opts: { labelOk?: boolean } = {},
): PlaceHit | null {
  const q = query.trim();
  const first = hits[0];
  if (first?.kind !== "zip") return null;
  if (/^\d{5}$/.test(q)) return first.name === q ? first : null;
  if (opts.labelOk) {
    const lead = q.match(/^(\d{5})\b/);
    return lead && first.name === lead[1] ? first : null;
  }
  return null;
}

function cityHit(c: CityEntry): PlaceHit {
  const region = c.abbr || c.sub;
  const label = `${c.name}, ${region}`;
  return {
    kind: "city",
    name: c.name,
    sub: region,
    label,
    chip: label,
    lat: c.lat,
    lng: c.lng,
  };
}

function zipHit(z: ZipEntry): PlaceHit {
  const label = `${z.zip} · ${z.sub}`;
  return {
    kind: "zip",
    name: z.zip,
    sub: z.sub,
    label,
    chip: label,
    lat: z.lat,
    lng: z.lng,
  };
}
