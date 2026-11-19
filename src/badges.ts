/**
 * Inference badges — same as the Booth. ON_DEVICE = gold outline pill,
 * IN_CLOUD = solid gold pill with dark text. Every AI answer wears one.
 */
import type { InferenceSource } from "./types.js";

export function badgeHtml(source: InferenceSource, modelNote?: string): string {
  const cls = source === "on_device" ? "badge--on-device" : "badge--in-cloud";
  const label = source === "on_device" ? "ON_DEVICE" : "IN_CLOUD";
  const note = modelNote ? ` <span class="model-note">${escapeHtml(modelNote)}</span>` : "";
  return `<span class="badge ${cls}">${label}</span>${note}`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
