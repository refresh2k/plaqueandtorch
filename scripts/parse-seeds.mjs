#!/usr/bin/env node
/**
 * Parse seed-markers-9-per-state.md into src/data/markers.ts.
 *
 * Usage: npm run parse-seeds
 * The generated module is committed; re-run only when the seed file changes.
 *
 * Coordinates: seed Coordinates lines are kept verbatim. The 92 markers
 * whose seed entries carry no Coordinates line (Idaho, Indiana, Kansas and
 * others say so explicitly in the seed notes) resolve to TOWN-level
 * coordinates from the repo's own bundled gazetteer tables
 * (src/geo-data/us-cities.json, then us-zips.json), always constrained to
 * the marker's own state, and are flagged approxCoords so views can tell
 * plaque-exact from town-level. Nothing is guessed: every resolved pair is
 * a real table row for the seed's named place, and the script fails loudly
 * instead of emitting a null or an invented coordinate.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const seedPath = join(root, "seed-markers-9-per-state.md");
const outPath = join(root, "src", "data", "markers.ts");
const citiesPath = join(root, "src", "geo-data", "us-cities.json");
const zipsPath = join(root, "src", "geo-data", "us-zips.json");

const STATE_CODES = {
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

function esc(s) {
  return JSON.stringify(s);
}

function normalizeCounty(raw) {
  // "Dallas County", "East Baton Rouge Parish", dedupe "X Parish Parish".
  // Parenthetical milepost notes ("Clearwater County (Idaho 11, ...)") are
  // stripped first so the county never captures sign numbers.
  const parts = raw.replace(/\s*\([^)]*\)/g, "").trim().split(/\s+/);
  if (parts.length >= 2 && parts[parts.length - 1].toLowerCase() === parts[parts.length - 2].toLowerCase()) {
    parts.pop();
  }
  return parts.join(" ");
}

function fold(s) {
  return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/**
 * Town name from a seed Location: text before the first comma, minus
 * leading directionals ("near ", "west of ") and trailing parentheticals.
 */
function townOf(location) {
  return location
    .split(",")[0]
    .trim()
    .replace(/^(near|north of|south of|east of|west of)\s+/i, "")
    .replace(/\s*\([^)]*\)\s*$/g, "")
    .trim();
}

// Seed locations that name no gazetteer town resolve to their county seat
// (verifiable public fact, same county the seed names):
// - Trading Post is an unincorporated community in Linn County, KS (seat: Mound City)
// - Bentonville is an unincorporated community in Johnston County, NC (seat: Smithfield)
// - "Bracken County line" names the county itself (seat: Brooksville, KY)
// - Bonanzaville is the pioneer-village museum in West Fargo, Cass County, ND
const COUNTY_SEAT_FALLBACK = {
  "Kansas|Trading Post": "Mound City",
  "North Carolina|Bentonville": "Smithfield",
  "Kentucky|Bracken County line": "Brooksville",
  "North Dakota|Bonanzaville": "West Fargo",
};

const STATE_POSTAL = {
  Alabama: "AL", Alaska: "AK", Arizona: "AZ", Arkansas: "AR", California: "CA",
  Colorado: "CO", Connecticut: "CT", Delaware: "DE", Florida: "FL", Georgia: "GA",
  Hawaii: "HI", Idaho: "ID", Illinois: "IL", Indiana: "IN", Iowa: "IA",
  Kansas: "KS", Kentucky: "KY", Louisiana: "LA", Maine: "ME", Maryland: "MD",
  Massachusetts: "MA", Michigan: "MI", Minnesota: "MN", Mississippi: "MS",
  Missouri: "MO", Montana: "MT", Nebraska: "NE", Nevada: "NV", "New Hampshire": "NH",
  "New Jersey": "NJ", "New Mexico": "NM", "New York": "NY",
  "North Carolina": "NC", "North Dakota": "ND", Ohio: "OH", Oklahoma: "OK",
  Oregon: "OR", Pennsylvania: "PA", "Rhode Island": "RI",
  "South Carolina": "SC", "South Dakota": "SD", Tennessee: "TN", Texas: "TX",
  Utah: "UT", Vermont: "VT", Virginia: "VA", Washington: "WA",
  "West Virginia": "WV", Wisconsin: "WI", Wyoming: "WY",
};

/**
 * Resolve town-level coordinates for a marker the seed leaves unlocated.
 * Same-state city-table exact match (highest population) first, then an
 * exact "Town, ST" ZIP-label match, then the documented county-seat
 * fallback. Throws when nothing resolves — never invents, never nulls.
 */
function resolveTownCoords(state, location, citiesByState, zipsByLabel) {
  const town = townOf(location);
  const rows = citiesByState.get(state) ?? [];
  const exact = rows
    .filter((r) => r.folded === fold(town))
    .sort((a, b) => b.pop - a.pop)[0];
  if (exact) return { lat: exact.lat, lng: exact.lon, via: `city:${exact.name}` };
  const zip = zipsByLabel.get(`${fold(town)}, ${STATE_POSTAL[state].toLowerCase()}`);
  if (zip) return { lat: zip.lat, lng: zip.lon, via: `zip:${zip.zip}` };
  const seat = COUNTY_SEAT_FALLBACK[`${state}|${town}`];
  if (seat) {
    const seatRow = rows
      .filter((r) => r.folded === fold(seat))
      .sort((a, b) => b.pop - a.pop)[0];
    if (seatRow) return { lat: seatRow.lat, lng: seatRow.lon, via: `seat:${seatRow.name}` };
  }
  throw new Error(`unresolvable location (no seed coords, no gazetteer town): ${state} | ${location}`);
}

function main() {
  const text = readFileSync(seedPath, "utf8");
  const lines = text.split("\n");
  const markers = [];
  let state = null;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const stateMatch = /^## ([A-Z][A-Za-z ]+)$/.exec(line.trim());
    if (stateMatch && STATE_CODES[stateMatch[1]]) {
      state = stateMatch[1];
      i++;
      continue;
    }
    const entryMatch = /^### (\d+)\.\s+(.*)$/.exec(line.trim());
    if (entryMatch && state) {
      const num = Number(entryMatch[1]);
      const title = entryMatch[2].trim();
      const code = STATE_CODES[state];
      const id = `${code}-${String(num).padStart(2, "0")}`;
      let location = "";
      let county = "";
      let lat = null;
      let lng = null;
      let inscription = "";
      let fullText = true;
      let source = "";
      i++;
      // Consume field lines until next ### / ## or EOF.
      let inQuote = false;
      const quoteLines = [];
      const flushQuote = () => {
        if (quoteLines.length > 0) {
          inscription = quoteLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
          quoteLines.length = 0;
        }
      };
      while (i < lines.length && !/^###?#? \d*\.*\s*\S/.test(lines[i].trim()) && !/^## [A-Z]/.test(lines[i].trim())) {
        const l = lines[i];
        const t = l.trim();
        if (t.startsWith("- **Location:**")) {
          const loc = t.slice("- **Location:**".length).trim();
          location = loc;
          // Strip parenthetical milepost notes BEFORE the last-comma
          // split, or the county captures sign numbers ("sign 307)").
          const noParen = loc.replace(/\s*\([^)]*\)/g, "");
          const comma = noParen.lastIndexOf(",");
          county = comma >= 0 ? normalizeCounty(noParen.slice(comma + 1)) : "";
        } else if (t.startsWith("- **Coordinates:**")) {
          const m = /(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/.exec(t);
          if (m) { lat = Number(m[1]); lng = Number(m[2]); }
        } else if (t.startsWith("- **Inscription:**")) {
          const rest = t.slice("- **Inscription:**".length).trim();
          if (rest.startsWith("SUMMARY")) {
            fullText = false;
            inscription = rest.replace(/^SUMMARY\s*\(full text not found\):\s*/i, "").trim();
          } else if (rest.startsWith(">")) {
            inQuote = true;
            quoteLines.push(rest.slice(1).trim());
          } else if (rest.length > 0) {
            // Plain (non-quote) inscription on the same line.
            inQuote = false;
            inscription = rest;
          } else {
            inQuote = true;
          }
        } else if (t.startsWith("- **Source:**")) {
          flushQuote();
          inQuote = false;
          source = t.slice("- **Source:**".length).trim();
        } else if (inQuote && t.startsWith(">")) {
          quoteLines.push(t.slice(1).trim());
        } else if (inQuote && t === "" && quoteLines.length > 0) {
          quoteLines.push("");
        } else if (t.startsWith("- **")) {
          flushQuote();
          inQuote = false;
        }
        i++;
      }
      flushQuote();
      if (!title || !source) {
        console.error(`SKIP ${id}: missing title/source`);
        continue;
      }
      markers.push({ id, state, title, location, county, lat, lng, fullText, inscription, source });
      continue;
    }
    i++;
  }

  // Town-level resolution for markers the seed leaves unlocated.
  const cityRows = JSON.parse(readFileSync(citiesPath, "utf8")).rows;
  const citiesByState = new Map();
  for (const [name, sub, lat, lon, _tz, pop] of cityRows) {
    if (!citiesByState.has(sub)) citiesByState.set(sub, []);
    citiesByState.get(sub).push({ name, folded: fold(name), lat, lon, pop });
  }
  const zipsByLabel = new Map();
  for (const [zip, label, lat, lon] of JSON.parse(readFileSync(zipsPath, "utf8")).rows) {
    const key = fold(label);
    if (!zipsByLabel.has(key)) zipsByLabel.set(key, { zip, lat, lon });
  }
  let resolved = 0;
  for (const m of markers) {
    if (m.lat !== null) continue;
    const r = resolveTownCoords(m.state, m.location, citiesByState, zipsByLabel);
    m.lat = r.lat;
    m.lng = r.lng;
    m.approxCoords = true;
    resolved++;
    console.log(`resolved ${m.id} (${m.location}) via ${r.via}: ${r.lat}, ${r.lng}`);
  }

  const full = markers.filter((m) => m.fullText).length;
  const coords = markers.filter((m) => m.lat !== null).length;
  console.log(`parsed ${markers.length} markers, ${full} full-text, ${coords} with coords (${resolved} town-resolved)`);

  const body = markers.map((m) =>
    `  { id: ${esc(m.id)}, state: ${esc(m.state)}, title: ${esc(m.title)}, location: ${esc(m.location)}, county: ${esc(m.county)}, lat: ${m.lat === null ? "null" : m.lat}, lng: ${m.lng === null ? "null" : m.lng}, fullText: ${m.fullText}, inscription: ${esc(m.inscription)}, source: ${esc(m.source)}${m.approxCoords ? ", approxCoords: true" : ""} },`,
  ).join("\n");

  const out = `/**
 * Seeded marker library — GENERATED by scripts/parse-seeds.mjs from
 * seed-markers-9-per-state.md. Do not hand-edit; re-run the script.
 * ${markers.length} markers, ${full} full-text, ${coords} with coordinates
 * (${resolved} town-level via the bundled city/ZIP tables, flagged
 * approxCoords; the rest are verbatim seed coordinates).
 */
import type { SeedMarker } from "../types.js";

export const SEED_MARKERS: SeedMarker[] = [
${body}
];
`;
  writeFileSync(outPath, out);
  console.log(`wrote ${outPath}`);
}

main();
