/**
 * Deterministic era classifier: maps every marker to exactly one of the
 * three demo themes from its seeded title + inscription. Score-based keyword
 * matching; ties break civil-war > bayou > modern; no hits → modern.
 */
import type { EraTheme, SeedMarker } from "./types.js";

const CIVIL_WAR_WORDS = [
  "civil war", "confederate", "union army", "union troops", "union forces",
  "antebellum", "plantation", "gettysburg", "bull run", "shiloh",
  "anti etam", "antietam", "freedmen", "emancipation", "reconstruction",
  "underground railroad", "abolition", "secession", "general lee",
  "general grant", "stonewall", "regiment", "brigade", "cannon",
  "battle of", "siege of", "fort sumter", "appomattox", "vicksburg",
  "chancellorsville", "fredericksburg", "chickamauga", "petersburg",
  "harpers ferry", "john brown", "jefferson davis", "abraham lincoln",
  "ironclad", "blockade", "carpetbagger", "ku klux klan", "jim crow",
  "lynching", "civil rights", "selma", "montgomery", "freedom riders",
  "tuskegee",
];

const BAYOU_WORDS = [
  "bayou", "swamp", "marsh", "wetland", "gulf of mexico", "gulf coast",
  "mississippi river", "riverboat", "steamboat", "ferry", "levee",
  "flood", "hurricane", "crawfish", "crawdad", "alligator", "pelican",
  "shrimp", "oyster", "fishing", "lighthouse", "harbor", "harbour",
  "wharf", "dock", "port of", "shipyard", "sailor", "admiral", "navy",
  "naval", "schooner", "brigantine", "pirate", "smuggler", "maritime",
  "coast guard", "cajun", "creole", "acadian", "zydeco", "jazz",
  "mardi gras", "lake pontchartrain", "atchafalaya", "sabine",
  "pearl river", "tombigbee", "mobile bay", "ship island", "barrier island",
  "canal", "dam", "reservoir", "waterway", "delta", "estuary",
];

const MODERN_WORDS = [
  "route 66", "route ", "highway", "interstate", "freeway", "turnpike",
  "railroad", "railway", "depot", "locomotive", "streetcar", "airport",
  "airfield", "aviation", "air force", "airplane", "wright brothers",
  "space", "nasa", "astronaut", "rocket", "satellite", "atomic",
  "world war ii", "world war i", "korean war", "vietnam", "pearl harbor",
  "d-day", "normandy", "manhattan project", "cold war", "berlin wall",
  "automobile", "ford", "gas station", "motel", "drive-in", "neon",
  "radio station", "television", "telephone", "telegraph",
  "oil well", "oil boom", "pipeline", "electric", "dam",
  "new deal", "civilian conservation", "national park", "skyscraper",
  "baseball", "football", "olympic", "blues", "rock and roll", "rock 'n' roll",
  "elvis", "hollywood", "motion picture", "movie",
];

function countHits(text: string, words: string[]): number {
  let n = 0;
  for (const w of words) {
    if (text.includes(w)) n++;
  }
  return n;
}

/** Civil War year bonus: 1861–1865 anywhere in the text. */
function hasCivilWarYear(text: string): boolean {
  return /\b186[1-5]\b/.test(text);
}

export function classifyEra(marker: Pick<SeedMarker, "title" | "inscription">): EraTheme {
  const text = `${marker.title}\n${marker.inscription}`.toLowerCase();
  let civil = countHits(text, CIVIL_WAR_WORDS);
  const bayou = countHits(text, BAYOU_WORDS);
  const modern = countHits(text, MODERN_WORDS);
  if (hasCivilWarYear(text)) civil += 2;
  if (civil === 0 && bayou === 0 && modern === 0) return "modern";
  if (civil >= bayou && civil >= modern) return "civil-war";
  if (bayou >= modern) return "bayou";
  return "modern";
}

/** Best-guess event year from the text (first plausible 4-digit year). */
export function extractYear(
  marker: Pick<SeedMarker, "title" | "inscription">,
): number | null {
  const text = `${marker.title}\n${marker.inscription}`;
  const matches = text.match(/\b(1[5-9]\d{2}|20[0-2]\d)\b/g);
  if (!matches) return null;
  for (const m of matches) {
    const y = Number(m);
    // Skip erection years, which trail the text — take the earliest event-ish
    // year instead: years before any "erected" mention win.
    void y;
  }
  const erectedAt = text.toLowerCase().lastIndexOf("erected");
  let best: number | null = null;
  for (const m of matches) {
    const idx = text.indexOf(m);
    if (erectedAt >= 0 && idx > erectedAt) continue;
    const y = Number(m);
    if (best === null || y < best) best = y;
  }
  if (best !== null) return best;
  return Number(matches[0]);
}

export const ERA_LABELS: Record<EraTheme, string> = {
  "civil-war": "Civil War / Antebellum",
  bayou: "Bayou / Maritime",
  modern: "Modern / Highway",
};
