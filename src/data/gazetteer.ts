/**
 * Offline hometown gazetteer — no network, no geocoding API, no GPS.
 * Covers Louisiana/Gulf towns generously (the demo slice), every state
 * capital, and major metros. State-name input falls back to the state
 * centroid. Coordinates are approximate map centers, not survey data.
 */

export interface GazetteerHit {
  label: string;
  lat: number;
  lng: number;
}

// [city, ST, lat, lng]
const ROWS: [string, string, number, number][] = [
  // Louisiana (demo home turf)
  ["New Orleans", "LA", 29.95, -90.07],
  ["Baton Rouge", "LA", 30.45, -91.15],
  ["Shreveport", "LA", 32.51, -93.75],
  ["Lafayette", "LA", 30.22, -92.02],
  ["Lake Charles", "LA", 30.23, -93.22],
  ["Kenner", "LA", 29.99, -90.24],
  ["Bossier City", "LA", 32.52, -93.67],
  ["Monroe", "LA", 32.51, -92.12],
  ["Alexandria", "LA", 31.31, -92.45],
  ["Houma", "LA", 29.6, -90.72],
  ["Slidell", "LA", 30.28, -89.78],
  ["Ruston", "LA", 32.52, -92.64],
  ["Natchitoches", "LA", 31.76, -93.09],
  ["Opelousas", "LA", 30.53, -92.08],
  ["Thibodaux", "LA", 29.8, -90.82],
  ["Bogue Chitto", "LA", 30.78, -90.44],
  ["Zachary", "LA", 30.65, -91.16],
  ["Tallulah", "LA", 32.41, -91.19],
  ["Pineville", "LA", 31.32, -92.43],
  ["Avery Island", "LA", 29.9, -91.91],
  ["Minden", "LA", 32.62, -93.29],
  ["Grand Isle", "LA", 29.24, -89.99],
  ["St. Francisville", "LA", 30.78, -91.38],
  ["New Iberia", "LA", 30.0, -91.82],
  ["Crowley", "LA", 30.21, -92.37],
  ["Abbeville", "LA", 29.97, -92.13],
  ["Jennings", "LA", 30.22, -92.65],
  ["DeRidder", "LA", 30.85, -93.29],
  ["Bastrop", "LA", 32.78, -91.91],
  ["Ville Platte", "LA", 30.69, -92.28],
  ["Morgan City", "LA", 29.7, -91.2],
  ["Gretna", "LA", 29.91, -90.05],
  ["Metairie", "LA", 29.98, -90.1],
  ["Marrero", "LA", 29.89, -90.11],
  ["Chalmette", "LA", 29.94, -89.96],
  ["Covington", "LA", 30.48, -90.1],
  ["Hammond", "LA", 30.5, -90.46],
  // Mississippi
  ["Jackson", "MS", 32.3, -90.18],
  ["Gulfport", "MS", 30.37, -89.09],
  ["Biloxi", "MS", 30.4, -88.89],
  ["Hattiesburg", "MS", 31.33, -89.29],
  ["Tupelo", "MS", 34.26, -88.7],
  ["Natchez", "MS", 31.56, -91.4],
  ["Vicksburg", "MS", 32.35, -90.88],
  ["Oxford", "MS", 34.37, -89.52],
  ["Starkville", "MS", 33.45, -88.82],
  ["Greenville", "MS", 33.4, -91.06],
  ["Meridian", "MS", 32.36, -88.7],
  ["Columbus", "MS", 33.49, -88.43],
  ["Clarksdale", "MS", 34.2, -90.57],
  ["Ocean Springs", "MS", 30.38, -88.83],
  ["Pascagoula", "MS", 30.37, -88.56],
  // Alabama
  ["Montgomery", "AL", 32.38, -86.3],
  ["Birmingham", "AL", 33.52, -86.8],
  ["Mobile", "AL", 30.69, -88.04],
  ["Huntsville", "AL", 34.73, -86.59],
  ["Tuscaloosa", "AL", 33.21, -87.53],
  ["Hoover", "AL", 33.41, -86.81],
  ["Auburn", "AL", 32.61, -85.48],
  ["Dothan", "AL", 31.22, -85.39],
  ["Decatur", "AL", 34.61, -86.98],
  ["Selma", "AL", 32.41, -87.02],
  ["Gulf Shores", "AL", 30.25, -87.7],
  ["Moundville", "AL", 33.0, -87.62],
  ["Tuscumbia", "AL", 34.74, -87.71],
  ["Dadeville", "AL", 32.83, -85.76],
  // Gulf neighbors
  ["Houston", "TX", 29.76, -95.37],
  ["Beaumont", "TX", 30.08, -94.13],
  ["Port Arthur", "TX", 29.88, -93.94],
  ["Galveston", "TX", 29.3, -94.8],
  ["Pensacola", "FL", 30.42, -87.22],
  ["Tallahassee", "FL", 30.44, -84.28],
  ["Jacksonville", "FL", 30.33, -81.66],
  ["Orlando", "FL", 28.54, -81.38],
  ["Tampa", "FL", 27.95, -82.46],
  ["Miami", "FL", 25.76, -80.19],
  ["Little Rock", "AR", 34.75, -92.29],
  ["Texarkana", "AR", 33.43, -94.04],
  ["El Dorado", "AR", 33.21, -92.66],
  ["Memphis", "TN", 35.15, -90.05],
  ["Nashville", "TN", 36.16, -86.78],
  ["Chattanooga", "TN", 35.05, -85.31],
  ["Knoxville", "TN", 35.96, -83.92],
  // State capitals (remaining)
  ["Montpelier", "VT", 44.26, -72.58],
  ["Augusta", "ME", 44.31, -69.78],
  ["Concord", "NH", 43.21, -71.54],
  ["Boston", "MA", 42.36, -71.06],
  ["Providence", "RI", 41.82, -71.41],
  ["Hartford", "CT", 41.77, -72.67],
  ["Albany", "NY", 42.65, -73.75],
  ["Trenton", "NJ", 40.22, -74.76],
  ["Harrisburg", "PA", 40.27, -76.88],
  ["Dover", "DE", 39.16, -75.53],
  ["Annapolis", "MD", 38.98, -76.49],
  ["Richmond", "VA", 37.54, -77.44],
  ["Charleston", "WV", 38.35, -81.63],
  ["Raleigh", "NC", 35.78, -78.64],
  ["Columbia", "SC", 34.0, -81.03],
  ["Atlanta", "GA", 33.75, -84.39],
  ["Frankfort", "KY", 38.2, -84.87],
  ["Columbus", "OH", 39.96, -83.0],
  ["Indianapolis", "IN", 39.77, -86.16],
  ["Springfield", "IL", 39.78, -89.65],
  ["Lansing", "MI", 42.73, -84.56],
  ["Madison", "WI", 43.07, -89.4],
  ["St. Paul", "MN", 44.95, -93.09],
  ["Des Moines", "IA", 41.59, -93.62],
  ["Jefferson City", "MO", 38.58, -92.17],
  ["Topeka", "KS", 39.05, -95.68],
  ["Lincoln", "NE", 40.81, -96.7],
  ["Pierre", "SD", 44.37, -100.35],
  ["Bismarck", "ND", 46.81, -100.78],
  ["Helena", "MT", 46.59, -112.04],
  ["Cheyenne", "WY", 41.14, -104.82],
  ["Denver", "CO", 39.74, -104.99],
  ["Salt Lake City", "UT", 40.76, -111.89],
  ["Boise", "ID", 43.62, -116.2],
  ["Carson City", "NV", 39.16, -119.77],
  ["Sacramento", "CA", 38.58, -121.49],
  ["Salem", "OR", 44.94, -123.03],
  ["Olympia", "WA", 47.04, -122.9],
  ["Phoenix", "AZ", 33.45, -112.07],
  ["Santa Fe", "NM", 35.69, -105.94],
  ["Austin", "TX", 30.27, -97.74],
  ["Oklahoma City", "OK", 35.47, -97.52],
  ["Juneau", "AK", 58.3, -134.42],
  ["Honolulu", "HI", 21.31, -157.86],
  // Major metros (remaining)
  ["New York", "NY", 40.71, -74.0],
  ["Buffalo", "NY", 42.89, -78.88],
  ["Philadelphia", "PA", 39.95, -75.17],
  ["Pittsburgh", "PA", 40.44, -79.99],
  ["Baltimore", "MD", 39.29, -76.61],
  ["Washington", "DC", 38.9, -77.04],
  ["Norfolk", "VA", 36.85, -76.29],
  ["Charlotte", "NC", 35.23, -80.84],
  ["Greensboro", "NC", 36.07, -79.79],
  ["Charleston", "SC", 32.78, -79.93],
  ["Savannah", "GA", 32.08, -81.09],
  ["Louisville", "KY", 38.25, -85.76],
  ["Lexington", "KY", 38.04, -84.5],
  ["Cincinnati", "OH", 39.1, -84.51],
  ["Cleveland", "OH", 41.5, -81.69],
  ["Detroit", "MI", 42.33, -83.05],
  ["Grand Rapids", "MI", 42.96, -85.67],
  ["Chicago", "IL", 41.88, -87.63],
  ["Milwaukee", "WI", 43.04, -87.91],
  ["Minneapolis", "MN", 44.98, -93.27],
  ["Duluth", "MN", 46.79, -92.1],
  ["Fargo", "ND", 46.88, -96.79],
  ["Sioux Falls", "SD", 43.55, -96.73],
  ["Omaha", "NE", 41.26, -95.93],
  ["Wichita", "KS", 37.69, -97.34],
  ["Kansas City", "MO", 39.1, -94.58],
  ["St. Louis", "MO", 38.63, -90.2],
  ["Dallas", "TX", 32.78, -96.8],
  ["San Antonio", "TX", 29.42, -98.49],
  ["El Paso", "TX", 31.76, -106.49],
  ["Tulsa", "OK", 36.15, -95.99],
  ["Albuquerque", "NM", 35.08, -106.65],
  ["Tucson", "AZ", 32.22, -110.97],
  ["Las Vegas", "NV", 36.17, -115.14],
  ["Reno", "NV", 39.53, -119.81],
  ["Salt Lake", "UT", 40.76, -111.89],
  ["Billings", "MT", 45.78, -108.5],
  ["Boise City", "ID", 43.62, -116.2],
  ["Portland", "OR", 45.52, -122.68],
  ["Seattle", "WA", 47.61, -122.33],
  ["Spokane", "WA", 47.66, -117.43],
  ["Los Angeles", "CA", 34.05, -118.24],
  ["San Francisco", "CA", 37.77, -122.42],
  ["San Diego", "CA", 32.72, -117.16],
  ["Fresno", "CA", 36.74, -119.79],
  ["Anchorage", "AK", 61.22, -149.9],
  ["Fairbanks", "AK", 64.84, -147.72],
  ["Hilo", "HI", 19.72, -155.09],
  ["Burlington", "VT", 44.48, -73.21],
  ["Portland", "ME", 43.66, -70.26],
  ["Manchester", "NH", 42.99, -71.46],
  ["New Haven", "CT", 41.31, -72.92],
  ["Newark", "NJ", 40.74, -74.17],
  ["Wilmington", "DE", 39.75, -75.55],
  ["Fayetteville", "AR", 36.06, -94.16],
  ["Hot Springs", "AR", 34.5, -93.05],
  ["Casper", "WY", 42.87, -106.31],
  ["Colorado Springs", "CO", 38.83, -104.82],
  ["Fort Collins", "CO", 40.59, -105.08],
  ["Provo", "UT", 40.23, -111.66],
];

const STATE_NAMES: Record<string, string> = {
  al: "Alabama", ak: "Alaska", az: "Arizona", ar: "Arkansas", ca: "California",
  co: "Colorado", ct: "Connecticut", de: "Delaware", dc: "District of Columbia",
  fl: "Florida", ga: "Georgia", hi: "Hawaii", id: "Idaho", il: "Illinois",
  in: "Indiana", ia: "Iowa", ks: "Kansas", ky: "Kentucky", la: "Louisiana",
  me: "Maine", md: "Maryland", ma: "Massachusetts", mi: "Michigan",
  mn: "Minnesota", ms: "Mississippi", mo: "Missouri", mt: "Montana",
  ne: "Nebraska", nv: "Nevada", nh: "New Hampshire", nj: "New Jersey",
  nm: "New Mexico", ny: "New York", nc: "North Carolina", nd: "North Dakota",
  oh: "Ohio", ok: "Oklahoma", or: "Oregon", pa: "Pennsylvania",
  ri: "Rhode Island", sc: "South Carolina", sd: "South Dakota", tn: "Tennessee",
  tx: "Texas", ut: "Utah", vt: "Vermont", va: "Virginia", wa: "Washington",
  wv: "West Virginia", wi: "Wisconsin", wy: "Wyoming",
};

const STATE_BY_NAME = new Map(
  Object.entries(STATE_NAMES).map(([abbr, name]) => [name.toLowerCase(), abbr]),
);

/** Approximate state centroids for state-name fallback. */
const STATE_CENTROIDS: Record<string, [number, number]> = {
  al: [32.78, -86.83], ak: [64.0, -150.0], az: [34.27, -111.66],
  ar: [34.9, -92.44], ca: [37.18, -119.42], co: [39.0, -105.55],
  ct: [41.62, -72.66], de: [39.0, -75.5], dc: [38.9, -77.04],
  fl: [28.09, -81.56], ga: [32.64, -83.44], hi: [20.0, -157.86],
  id: [44.35, -114.61], il: [40.1, -89.2], in: [39.89, -86.15],
  ia: [42.08, -93.5], ks: [38.49, -98.38], ky: [37.53, -85.3],
  la: [30.97, -92.0], me: [45.37, -69.45], md: [39.06, -76.79],
  ma: [42.26, -71.8], mi: [44.35, -85.41], mn: [46.39, -94.37],
  ms: [32.74, -89.69], mo: [38.36, -92.46], mt: [47.05, -110.04],
  ne: [41.54, -99.8], nv: [39.33, -116.63], nh: [43.68, -71.58],
  nj: [40.19, -74.67], nm: [34.42, -106.11], ny: [42.95, -75.53],
  nc: [35.54, -79.39], nd: [47.45, -100.46], oh: [40.29, -82.89],
  ok: [35.59, -97.49], or: [43.94, -120.55], pa: [41.0, -77.85],
  ri: [41.68, -71.55], sc: [33.92, -80.87], sd: [44.44, -100.23],
  tn: [35.86, -86.36], tx: [31.48, -99.33], ut: [39.3, -111.67],
  vt: [44.06, -72.67], va: [37.52, -78.44], wa: [47.38, -120.45],
  wv: [38.64, -80.62], wi: [44.63, -89.99], wy: [42.99, -107.55],
};

function norm(s: string): string {
  return s.toLowerCase().replace(/[.'-]/g, "").replace(/\s+/g, " ").trim();
}

/**
 * 2-letter code or full state name → uppercase 2-letter code.
 * Null when the input names no state. Shared with the
 * starting-point place search (city "City, ST" labels + sub filters).
 */
export function stateAbbr(input: string): string | null {
  const n = norm(input.trim());
  if (n.length === 2) return STATE_CENTROIDS[n] ? n.toUpperCase() : null;
  const abbr = STATE_BY_NAME.get(n);
  return abbr ? abbr.toUpperCase() : null;
}

/**
 * Whole-state starting-point entry for an exact state name or 2-letter
 * code (no comma). Null when the input names no state.
 */
export function stateEntry(input: string): GazetteerHit | null {
  const cleaned = input.trim();
  if (!cleaned || cleaned.includes(",")) return null;
  const abbr = stateAbbr(cleaned);
  if (!abbr) return null;
  const centroid = STATE_CENTROIDS[abbr.toLowerCase()];
  const name = STATE_NAMES[abbr.toLowerCase()];
  if (!centroid || !name) return null;
  return { label: name, lat: centroid[0], lng: centroid[1] };
}

/**
 * Look up a typed hometown. Returns exact city+state hits first, then
 * city-only candidates, then a state-centroid fallback. Empty = unknown.
 */
export function lookupHometown(input: string): GazetteerHit[] {
  const cleaned = input.trim();
  if (!cleaned) return [];
  const comma = cleaned.lastIndexOf(",");
  let cityPart = cleaned;
  let statePart = "";
  if (comma >= 0) {
    cityPart = cleaned.slice(0, comma).trim();
    statePart = cleaned.slice(comma + 1).trim();
  }
  const cityNorm = norm(cityPart);
  const stateNorm = norm(statePart);
  const stateAbbr = stateNorm.length === 2
    ? stateNorm
    : (STATE_BY_NAME.get(stateNorm) ?? "");

  const hits: GazetteerHit[] = [];
  for (const [city, st, lat, lng] of ROWS) {
    if (norm(city) !== cityNorm) continue;
    if (stateAbbr && st.toLowerCase() !== stateAbbr) continue;
    hits.push({ label: `${city}, ${st}`, lat, lng });
  }
  if (hits.length > 0) {
    // Prefer demo-slice + exact-state hits first for stable UX.
    hits.sort((a, b) => {
      const score = (h: GazetteerHit): number =>
        (["LA", "MS", "AL"].some((s) => h.label.endsWith(s)) ? 0 : 1);
      return score(a) - score(b);
    });
    return hits;
  }
  // State-name fallback ("Louisiana" / "LA").
  const abbr = cityNorm.length === 2 ? cityNorm : STATE_BY_NAME.get(cityNorm);
  if (abbr && STATE_CENTROIDS[abbr]) {
    const [lat, lng] = STATE_CENTROIDS[abbr];
    return [{ label: STATE_NAMES[abbr], lat, lng }];
  }
  return [];
}
