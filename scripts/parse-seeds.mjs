#!/usr/bin/env node
/**
 * Parse seed-markers-9-per-state.md into src/data/markers.ts.
 *
 * Usage: npm run parse-seeds
 * The generated module is committed; re-run only when the seed file changes.
 * Coordinates are never guessed — markers without them get lat/lng null and
 * are excluded from map placement (but kept for counts/collection honesty).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const seedPath = join(root, "seed-markers-9-per-state.md");
const outPath = join(root, "src", "data", "markers.ts");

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
  const parts = raw.trim().split(/\s+/);
  if (parts.length >= 2 && parts[parts.length - 1].toLowerCase() === parts[parts.length - 2].toLowerCase()) {
    parts.pop();
  }
  return parts.join(" ");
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
          const comma = loc.lastIndexOf(",");
          county = comma >= 0 ? normalizeCounty(loc.slice(comma + 1)) : "";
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

  const full = markers.filter((m) => m.fullText).length;
  const coords = markers.filter((m) => m.lat !== null).length;
  console.log(`parsed ${markers.length} markers, ${full} full-text, ${coords} with coords`);

  const body = markers.map((m) =>
    `  { id: ${esc(m.id)}, state: ${esc(m.state)}, title: ${esc(m.title)}, location: ${esc(m.location)}, county: ${esc(m.county)}, lat: ${m.lat === null ? "null" : m.lat}, lng: ${m.lng === null ? "null" : m.lng}, fullText: ${m.fullText}, inscription: ${esc(m.inscription)}, source: ${esc(m.source)} },`,
  ).join("\n");

  const out = `/**
 * Seeded marker library — GENERATED by scripts/parse-seeds.mjs from
 * seed-markers-9-per-state.md. Do not hand-edit; re-run the script.
 * ${markers.length} markers, ${full} full-text, ${coords} with coordinates.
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
