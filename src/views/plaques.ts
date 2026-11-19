/**
 * Plaque templates: 4 blank markers, each with its own text-area mapping
 * (% of image) measured from the staged art. Picked at random per marker
 * (stable hash), except the green hanging marker, which is era-locked to
 * Revolutionary-era inscriptions via its baked-in 1776 crest.
 */
import { hashString } from "../geo.js";
import type { Marker } from "../types.js";

export interface PlaqueTemplate {
  id: string;
  src: string;
  /** Overlay box as % of the image. */
  box: { left: number; top: number; width: number; height: number };
  portrait: boolean;
}

export const PLAQUE_TEMPLATES: PlaqueTemplate[] = [
  {
    id: "bronze-portrait",
    src: "plaques/plaque-bronze-portrait.png",
    box: { left: 45.5, top: 21, width: 24.5, height: 54 },
    portrait: true,
  },
  {
    id: "blue-landscape",
    src: "plaques/plaque-blue-landscape.jpg",
    box: { left: 26, top: 23.5, width: 43.5, height: 50.5 },
    portrait: false,
  },
  {
    id: "brown-landscape",
    src: "plaques/plaque-brown-landscape.jpg",
    box: { left: 26, top: 23.5, width: 43.5, height: 50.5 },
    portrait: false,
  },
  {
    id: "green-hanging",
    src: "plaques/plaque-green-hanging.png",
    box: { left: 29, top: 35, width: 35.5, height: 37 },
    portrait: false,
  },
];

const REVOLUTIONARY = /1776|revolutionary|declaration of independence|continental army|sons of liberty|boston tea party/i;

export function templateFor(marker: Marker): PlaqueTemplate {
  const text = `${marker.title}\n${marker.inscription}`;
  if (REVOLUTIONARY.test(text)) {
    return PLAQUE_TEMPLATES[3] as PlaqueTemplate;
  }
  const pool = PLAQUE_TEMPLATES.slice(0, 3);
  return pool[hashString(`plaque:${marker.id}`) % pool.length] as PlaqueTemplate;
}
