#!/usr/bin/env node
/**
 * Build the bundled offline US map geometry for Plaque & Torch.
 *
 * Sources (both public domain):
 *  - US state boundaries: us-atlas states-10m TopoJSON, derived from the US
 *    Census Bureau cartographic boundary files (1:10m) + NWS forecast zones.
 *    https://cdn.jsdelivr.net/npm/us-atlas@3/states-10m.json
 *  - Great Lakes: Natural Earth 50m lakes (ne_50m_lakes), exterior rings of
 *    the five Great Lakes only.
 *    https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_lakes.geojson
 *
 * Usage:
 *   node scripts/build-map-geometry.mjs \
 *     [--states <path-or-url>] [--lakes <path-or-url>] [--eps <degrees>] \
 *     [--out <path>]
 * Defaults fetch the URLs above to the OS temp dir and write
 * src/data/us-geometry.ts. Re-run to regenerate; the output header records
 * the exact inputs, epsilon, and point counts.
 *
 * No dependencies — minimal TopoJSON arc decoder + Douglas-Peucker inline.
 */
import { createWriteStream } from "node:fs";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(HERE);

const DEFAULT_STATES_URL = "https://cdn.jsdelivr.net/npm/us-atlas@3/states-10m.json";
const DEFAULT_LAKES_URL =
  "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_lakes.geojson";

/** CONUS + DC only: AK/HI/territories fall outside MAP_BOUNDS and would smear on the clamp edges. */
const EXCLUDED_STATE_IDS = new Set(["02", "15", "60", "66", "69", "72", "78"]);

const GREAT_LAKES = new Set(["superior", "michigan", "huron", "erie", "ontario"]);

/** Keep nation polygons touching the CONUS window (drops AK/HI/PR/etc.). */
const KEEP = { minLng: -126.5, maxLng: -65.5, minLat: 23.5, maxLat: 50.5 };

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : fallback;
}

async function loadJson(pathOrUrl, cacheName) {
  if (!/^https?:\/\//.test(pathOrUrl)) return JSON.parse(await readFile(pathOrUrl, "utf8"));
  const cache = join(tmpdir(), cacheName);
  try {
    return JSON.parse(await readFile(cache, "utf8"));
  } catch {
    /* fetch below */
  }
  console.error(`fetching ${pathOrUrl}`);
  const res = await fetch(pathOrUrl);
  if (!res.ok) throw new Error(`fetch ${pathOrUrl}: ${res.status}`);
  const text = await res.text();
  await writeFile(cache, text);
  return JSON.parse(text);
}

/** Decode quantized delta-encoded TopoJSON arcs to absolute [lng, lat] points. */
function decodeArcs(topology) {
  const { scale, translate } = topology.transform;
  return topology.arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => {
      x += dx;
      y += dy;
      return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
    });
  });
}

/** Resolve an arc index (negative = reversed, per the TopoJSON spec). */
function arcPoints(arcs, index) {
  const pts = index >= 0 ? arcs[index] : [...arcs[~index]].reverse();
  return pts;
}

/** Stitch a ring's arcs into one point list, dropping shared joints. */
function ringPoints(arcs, ring) {
  const out = [];
  ring.forEach((arcIdx, k) => {
    const pts = arcPoints(arcs, arcIdx);
    for (let i = k === 0 ? 0 : 1; i < pts.length; i++) out.push(pts[i]);
  });
  return out;
}

/** Extract every polygon (list of rings) from a TopoJSON geometry object. */
function polygonsOf(arcs, geom) {
  if (geom.type === "Polygon") return [geom.arcs.map((ring) => ringPoints(arcs, ring))];
  if (geom.type === "MultiPolygon") {
    return geom.arcs.map((poly) => poly.map((ring) => ringPoints(arcs, ring)));
  }
  if (geom.type === "GeometryCollection") return geom.geometries.flatMap((g) => polygonsOf(arcs, g));
  return [];
}

function bboxOf(ring) {
  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of ring) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return { minLng, maxLng, minLat, maxLat };
}

function touchesKeepWindow(ring) {
  const b = bboxOf(ring);
  return !(
    b.maxLng < KEEP.minLng ||
    b.minLng > KEEP.maxLng ||
    b.maxLat < KEEP.minLat ||
    b.minLat > KEEP.maxLat
  );
}

/** Perpendicular distance in degrees (equirectangular approx — fine for simplification). */
function perpDist(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  const cx = a[0] + t * dx;
  const cy = a[1] + t * dy;
  return Math.hypot(p[0] - cx, p[1] - cy);
}

function douglasPeucker(points, eps) {
  if (points.length <= 2) return points.slice();
  const keep = new Array(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const stack = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop();
    let maxDist = 0;
    let maxIdx = -1;
    for (let i = first + 1; i < last; i++) {
      const d = perpDist(points[i], points[first], points[last]);
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }
    if (maxDist > eps && maxIdx > 0) {
      keep[maxIdx] = true;
      stack.push([first, maxIdx], [maxIdx, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

function cleanRing(points, eps) {
  let pts = douglasPeucker(points, eps);
  // Round to ~100 m and drop consecutive duplicates.
  pts = pts.map(([lng, lat]) => [Math.round(lng * 1000) / 1000, Math.round(lat * 1000) / 1000]);
  const out = [];
  for (const p of pts) {
    const prev = out[out.length - 1];
    if (!prev || prev[0] !== p[0] || prev[1] !== p[1]) out.push(p);
  }
  // Re-close rings whose closure point was a dropped duplicate.
  const first = out[0];
  const last = out[out.length - 1];
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) out.push([...first]);
  return out;
}

function fmtRing(points, indent) {
  const pairs = points.map(([lng, lat]) => `[${lng},${lat}]`).join(",");
  return `${indent}[${pairs}]`;
}

async function main() {
  const statesSrc = arg("states", DEFAULT_STATES_URL);
  const lakesSrc = arg("lakes", DEFAULT_LAKES_URL);
  const eps = Number(arg("eps", "0.012"));
  const outPath = resolve(ROOT, arg("out", "src/data/us-geometry.ts"));

  const topo = await loadJson(statesSrc, "plaque-torch-states-10m.json");
  const lakes = await loadJson(lakesSrc, "plaque-torch-ne50-lakes.geojson");
  const arcs = decodeArcs(topo);

  // Land: nation polygons touching the CONUS window (mainland + coastal islands).
  const nationPolys = polygonsOf(arcs, topo.objects.nation).filter((poly) =>
    touchesKeepWindow(poly[0]),
  );
  const land = nationPolys.map((poly) => cleanRing(poly[0], eps)).filter((r) => r.length >= 4);

  // State borders: every exterior ring of every kept state (shared borders
  // are drawn twice — visually identical overlap, no cracking risk).
  const stateBorders = [];
  const keptStates = [];
  for (const geom of topo.objects.states.geometries) {
    if (EXCLUDED_STATE_IDS.has(String(geom.id))) continue;
    keptStates.push(String(geom.id).padStart(2, "0"));
    for (const poly of polygonsOf(arcs, geom)) {
      if (!touchesKeepWindow(poly[0])) continue;
      const ring = cleanRing(poly[0], eps);
      if (ring.length >= 4) stateBorders.push(ring);
    }
  }
  keptStates.sort();

  // Great Lakes: Natural Earth 50m exterior rings.
  const greatLakes = [];
  const lakeNames = [];
  for (const f of lakes.features ?? []) {
    const name = String(f.properties?.name_en ?? f.properties?.name ?? "").toLowerCase();
    const hit = [...GREAT_LAKES].find((want) => name.includes(want));
    if (!hit) continue;
    const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys) {
      const ring = cleanRing(poly[0], eps);
      if (ring.length >= 4 && touchesKeepWindow(ring)) {
        greatLakes.push(ring);
        lakeNames.push(f.properties?.name ?? hit);
      }
    }
  }

  const count = (rings) => rings.reduce((n, r) => n + r.length, 0);
  const stats = {
    landRings: land.length,
    landPoints: count(land),
    borderRings: stateBorders.length,
    borderPoints: count(stateBorders),
    lakeRings: greatLakes.length,
    lakePoints: count(greatLakes),
    keptStates,
    lakeNames,
  };
  console.error(JSON.stringify(stats, null, 1));

  await mkdir(dirname(outPath), { recursive: true });
  const stream = createWriteStream(outPath);
  stream.write(`/**
 * REAL US map geometry — GENERATED, do not hand-edit.
 * Regenerate: \`node scripts/build-map-geometry.mjs --eps ${eps}\`
 *
 * Sources (both public domain):
 *  - State boundaries + national land outline: us-atlas states-10m TopoJSON,
 *    derived from the US Census Bureau cartographic boundary files (1:10m)
 *    with NWS forecast zones. ${statesSrc}
 *  - Great Lakes: Natural Earth 50m lakes (ne_50m_lakes), exterior rings of
 *    the five Great Lakes. ${lakesSrc}
 *
 * Processing: TopoJSON arc decode → keep CONUS+DC only (AK/HI/territories
 * fall outside MAP_BOUNDS) → Douglas-Peucker eps=${eps}° → round to 3
 * decimals (~100 m) → drop consecutive duplicates.
 * ${stats.landRings} land rings / ${stats.landPoints} pts · ` +
    `${stats.borderRings} state-border rings / ${stats.borderPoints} pts · ` +
    `${stats.lakeRings} lake rings / ${stats.lakePoints} pts.\n */\n`);
  stream.write(`export type GeoRing = [number, number][];\n\n`);
  stream.write(`/** National land outline (CONUS mainland + coastal islands). Fill + coast stroke. */\n`);
  stream.write(`export const US_LAND: GeoRing[] = [\n`);
  for (const ring of land) stream.write(`${fmtRing(ring, "")},\n`);
  stream.write(`];\n\n`);
  stream.write(`/** State-border rings for the CONUS states + DC (FIPS ${keptStates.join(",")}). Stroke only. */\n`);
  stream.write(`export const STATE_BORDERS: GeoRing[] = [\n`);
  for (const ring of stateBorders) stream.write(`${fmtRing(ring, "")},\n`);
  stream.write(`];\n\n`);
  stream.write(`/** Great Lakes exterior rings (${lakeNames.join(", ")}). Water fill + faint stroke. */\n`);
  stream.write(`export const GREAT_LAKES: GeoRing[] = [\n`);
  for (const ring of greatLakes) stream.write(`${fmtRing(ring, "")},\n`);
  stream.write(`];\n`);
  await new Promise((resolveWrite, reject) => {
    stream.end((err) => (err ? reject(err) : resolveWrite()));
  });
  console.error(`wrote ${outPath}`);
}

await main();
