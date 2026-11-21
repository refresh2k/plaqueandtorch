/**
 * Plaque templates: 4 blank markers, each with its own text-area mapping
 * (% of image). Nov 21, 2026: dead white space cropped out so the plaque
 * fills the frame (no stretching — crops only), and every box re-measured
 * against the cropped art. The `face` rect is the measured flat-face bounds
 * (text-safe region, % of the cropped image); `box` must sit inside `face`.
 * Picked at random per marker (stable hash), except the green hanging
 * marker, which is era-locked to Revolutionary-era inscriptions via its
 * baked-in 1776 crest.
 */
import { hashString } from "../geo.js";
import type { Marker } from "../types.js";

export interface PlaqueRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PlaqueTemplate {
  id: string;
  src: string;
  /** Overlay box as % of the image. Must sit inside `face`. */
  box: PlaqueRect;
  /** Measured flat-face bounds as % of the image (text-safe region). */
  face: PlaqueRect;
  /** Cropped image dimensions in px (guards against art swaps). */
  size: { w: number; h: number };
  portrait: boolean;
}

export const PLAQUE_TEMPLATES: PlaqueTemplate[] = [
  {
    id: "bronze-portrait",
    src: "plaques/plaque-bronze-portrait.jpg",
    box: { left: 21.33, top: 21.07, width: 56.75, height: 68.56 },
    face: { left: 19.88, top: 19.79, width: 59.64, height: 71.12 },
    size: { w: 830, h: 935 },
    portrait: true,
  },
  {
    id: "blue-landscape",
    src: "plaques/plaque-blue-landscape.jpg",
    box: { left: 8.19, top: 31.54, width: 83.62, height: 57.25 },
    face: { left: 6.91, top: 30.22, width: 86.17, height: 59.89 },
    size: { w: 940, h: 910 },
    portrait: false,
  },
  {
    id: "brown-landscape",
    src: "plaques/plaque-brown-landscape.jpg",
    box: { left: 8.19, top: 31.54, width: 83.62, height: 57.25 },
    face: { left: 6.91, top: 30.22, width: 86.17, height: 59.89 },
    size: { w: 940, h: 910 },
    portrait: false,
  },
  {
    id: "green-hanging",
    src: "plaques/plaque-green-hanging.jpg",
    box: { left: 8.7, top: 36.92, width: 67.6, height: 42.72 },
    face: { left: 7.5, top: 35.5, width: 70.0, height: 45.56 },
    size: { w: 1000, h: 845 },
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
