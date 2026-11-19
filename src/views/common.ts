/** Shared view helpers: escaping, nav, save warnings. */
import type { GameProgress } from "../types.js";

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export type Route = "map" | "collection";

export function topnavHtml(active: Route): string {
  return `<nav class="topnav" aria-label="Primary">
    <button data-nav="map" ${active === "map" ? 'aria-current="page"' : ""}>Map</button>
    <button data-nav="collection" ${active === "collection" ? 'aria-current="page"' : ""}>Collection</button>
  </nav>`;
}

export function wireTopnav(
  root: HTMLElement,
  go: (r: "map" | "collection") => void,
): void {
  root.querySelectorAll("[data-nav]").forEach((b) => {
    b.addEventListener("click", () => go((b as HTMLElement).dataset.nav as Route));
  });
}

/** Append a visible save-failure warning (never dropped silently). */
export function showSaveWarning(root: HTMLElement, err: unknown): void {
  const div = document.createElement("div");
  div.className = "save-warning";
  div.setAttribute("role", "alert");
  div.textContent =
    `Progress could not be saved on this device (${String(err)}). ` +
    `Your conquests this session may not persist.`;
  root.prepend(div);
}

export function formatProgress(p: GameProgress, totalPlaced: number): string {
  const pct = totalPlaced === 0
    ? 0
    : Math.round((p.conquered.length / totalPlaced) * 100);
  return `${p.conquered.length}/${totalPlaced} markers · ${p.litCounties.length} counties · ${p.litStates.length} states · ${pct}%`;
}
