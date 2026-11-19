/**
 * Era theming for the mini-game: palette, obstacle skins, and player glyph,
 * all procedural — one runner core, reskinned per marker by era.
 */
import type { EraTheme } from "./types.js";

export interface EraSkin {
  label: string;
  skyTop: string;
  skyBottom: string;
  ground: string;
  groundStripe: string;
  obstacle: string;
  obstacleEdge: string;
  /** Flavor label drawn on obstacles (stenciled). */
  obstacleLabel: string;
  player: string;
  playerGlow: string;
  accent: string;
}

export const ERA_SKINS: Record<EraTheme, EraSkin> = {
  "civil-war": {
    label: "Civil War / Antebellum",
    skyTop: "#2b2f4a",
    skyBottom: "#6b5a43",
    ground: "#3a2f23",
    groundStripe: "#54432f",
    obstacle: "#4d5a6a",
    obstacleEdge: "#c9a227",
    obstacleLabel: "★",
    player: "#e8c85a",
    playerGlow: "#fff3c4",
    accent: "#c9a227",
  },
  bayou: {
    label: "Bayou / Maritime",
    skyTop: "#0e2a33",
    skyBottom: "#1f5a4e",
    ground: "#123326",
    groundStripe: "#1d4a35",
    obstacle: "#2e6b4f",
    obstacleEdge: "#9fe0c0",
    obstacleLabel: "≈",
    player: "#ffd97a",
    playerGlow: "#fff6dd",
    accent: "#7fd6a4",
  },
  modern: {
    label: "Modern / Highway",
    skyTop: "#101828",
    skyBottom: "#3b2d5c",
    ground: "#1c1c22",
    groundStripe: "#c9a227",
    obstacle: "#b03a5b",
    obstacleEdge: "#ffd1dc",
    obstacleLabel: "◆",
    player: "#7df0ff",
    playerGlow: "#e2fbff",
    accent: "#ff5d7e",
  },
};
