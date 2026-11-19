/**
 * Fog-of-war US map (canvas, fully offline). Lit circles punch holes in the
 * dark; only visible markers draw — no spoilers in the dark. Clicking a
 * visible marker opens its stop panel. Quest generation triggers here and
 * sees only the visible set.
 */
import { ERA_LABELS } from "../era.js";
import { isLit, uncoveredFraction, visibleMarkers } from "../fog.js";
import { getMarker, countyLabel } from "../markers.js";
import { groupQuestsVisibleOnly, mergeQuests, questProgress } from "../quests.js";
import { DEMO_MARKERS } from "../markers.js";
import { kmToPixels, project, US_OUTLINE } from "../data/us-outline.js";
import type { GameProgress, Marker } from "../types.js";
import { escapeHtml, formatProgress, topnavHtml, wireTopnav } from "./common.js";

const MAP_W = 960;
const MAP_H = 440;

export interface MapCallbacks {
  go: (r: "map" | "collection") => void;
  play: (marker: Marker) => void;
  changeHome: () => void;
  save: (p: GameProgress) => Promise<void>;
}

export function mountMap(
  root: HTMLElement,
  progress: GameProgress,
  cb: MapCallbacks,
): () => void {
  // Quest trigger: regenerate from the visible set only, merge w/ cache.
  const visible = visibleMarkers(DEMO_MARKERS, progress);
  const merged = mergeQuests(progress.quests, groupQuestsVisibleOnly(visible));
  if (JSON.stringify(merged) !== JSON.stringify(progress.quests)) {
    progress = { ...progress, quests: merged };
    void cb.save(progress);
  }

  const conquered = new Set(progress.conquered);
  const uncovered = Math.round(uncoveredFraction(DEMO_MARKERS, progress) * 100);

  root.innerHTML = `${topnavHtml("map")}
  <div class="panel">
    <h2>The dark, receding</h2>
    <p class="progress-line">Home: ${escapeHtml(progress.hometown?.label ?? "—")} ·
      ${formatProgress(progress, DEMO_MARKERS.length)} · ${uncovered}% of the demo map uncovered</p>
    <div class="map-wrap"><canvas id="map-canvas" width="${MAP_W}" height="${MAP_H}"></canvas></div>
    <div class="map-legend">
      <span><span class="dot dot--open"></span>open marker</span>
      <span><span class="dot dot--rumor"></span>rumored</span>
      <span><span class="dot dot--done"></span>conquered</span>
      <span><span class="dot dot--home"></span>home</span>
    </div>
    <div id="stop"></div>
  </div>
  <div class="panel">
    <h2>Quest chains</h2>
    <div id="quests"></div>
  </div>
  <div class="btn-row">
    <button class="btn btn--ghost" id="change-home">Move hometown</button>
  </div>`;

  wireTopnav(root, cb.go);
  root.querySelector("#change-home")!.addEventListener("click", cb.changeHome);

  const canvas = root.querySelector("#map-canvas") as HTMLCanvasElement;
  const stop = root.querySelector("#stop") as HTMLElement;
  const layout = layoutDots(visible);
  drawMap(canvas, progress, layout);

  // Playtest instrumentation (dev server only; absent from prod builds).
  if (import.meta.env.DEV) {
    (window as unknown as { __ptMap?: unknown }).__ptMap = {
      dots: layout.map((d) => ({ id: d.marker.id, x: d.x, y: d.y })),
    };
  }

  canvas.addEventListener("click", (e) => {
    const hit = hitTest(canvas, e, layout);
    if (hit) renderStop(stop, hit, conquered.has(hit.id), cb.play);
    else stop.innerHTML = "";
  });

  renderQuests(root.querySelector("#quests") as HTMLElement, progress);
  return () => undefined;
}

interface Dot {
  marker: Marker;
  x: number;
  y: number;
}

/**
 * Dot layout: markers sharing a projected point (e.g. the Natchez cluster)
 * fan out on a small deterministic ring so every one stays individually
 * clickable. Shared by draw + hit-test + the dev hook.
 */
export function layoutDots(visible: Marker[]): Dot[] {
  const groups = new Map<string, Marker[]>();
  for (const m of visible) {
    if (m.lat === null || m.lng === null) continue;
    const { x, y } = project(m.lat, m.lng, MAP_W, MAP_H);
    const key = `${Math.round(x)}:${Math.round(y)}`;
    const list = groups.get(key) ?? [];
    list.push(m);
    groups.set(key, list);
  }
  const dots: Dot[] = [];
  for (const list of groups.values()) {
    const first = list[0] as Marker;
    const { x, y } = project(first.lat as number, first.lng as number, MAP_W, MAP_H);
    if (list.length === 1) {
      dots.push({ marker: first, x, y });
      continue;
    }
    const ring = list.length > 4 ? 15 : 11;
    list.forEach((m, i) => {
      const a = (2 * Math.PI * i) / list.length - Math.PI / 2;
      dots.push({ marker: m, x: x + Math.cos(a) * ring, y: y + Math.sin(a) * ring });
    });
  }
  return dots.sort((a, b) => a.marker.id.localeCompare(b.marker.id));
}

function drawMap(
  canvas: HTMLCanvasElement,
  progress: GameProgress,
  layout: Dot[],
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "#05070c";
  ctx.fillRect(0, 0, MAP_W, MAP_H);

  // Land.
  ctx.beginPath();
  US_OUTLINE.forEach(([lng, lat], i) => {
    const { x, y } = project(lat, lng, MAP_W, MAP_H);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.fillStyle = "#1b2436";
  ctx.fill();
  ctx.strokeStyle = "#46587e";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Graticule whisper.
  ctx.strokeStyle = "rgba(120,140,180,0.08)";
  ctx.lineWidth = 1;
  for (let i = 1; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo((MAP_W / 6) * i, 0);
    ctx.lineTo((MAP_W / 6) * i, MAP_H);
    ctx.stroke();
  }

  const conquered = new Set(progress.conquered);
  const rumored = new Set(progress.rumored);

  // Fog layer on an offscreen canvas: dark fill, lit holes punched out.
  const fog = document.createElement("canvas");
  fog.width = MAP_W;
  fog.height = MAP_H;
  const fctx = fog.getContext("2d");
  if (fctx) {
    fctx.fillStyle = "rgba(3,5,10,0.86)";
    fctx.fillRect(0, 0, MAP_W, MAP_H);
    fctx.globalCompositeOperation = "destination-out";
    for (const c of progress.lit) {
      const { x, y } = project(c.lat, c.lng, MAP_W, MAP_H);
      const r = kmToPixels(c.radiusKm, MAP_W);
      const g = fctx.createRadialGradient(x, y, r * 0.55, x, y, r);
      g.addColorStop(0, "rgba(0,0,0,1)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      fctx.fillStyle = g;
      fctx.beginPath();
      fctx.arc(x, y, r, 0, Math.PI * 2);
      fctx.fill();
    }
  }
  ctx.drawImage(fog, 0, 0);

  // Coastline ghost: the continent reads even under fog.
  ctx.beginPath();
  US_OUTLINE.forEach(([lng, lat], i) => {
    const { x, y } = project(lat, lng, MAP_W, MAP_H);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.strokeStyle = "rgba(140,165,210,0.28)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Visible markers only — the dark shows nothing.
  for (const d of layout) {
    const m = d.marker;
    const { x, y } = d;
    if (conquered.has(m.id)) {
      ctx.fillStyle = "#7fd6a4";
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    } else if (rumored.has(m.id) && m.lat !== null && m.lng !== null && !isLit(m.lat, m.lng, progress.lit)) {
      ctx.strokeStyle = "#8a93a8";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.fillStyle = "#c9a227";
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffe9ad";
      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Home star.
  if (progress.hometown) {
    const { x, y } = project(progress.hometown.lat, progress.hometown.lng, MAP_W, MAP_H);
    ctx.fillStyle = "#f2e9d4";
    ctx.font = "16px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText("★", x, y - 10);
  }
}

function hitTest(
  canvas: HTMLCanvasElement,
  e: MouseEvent,
  layout: Dot[],
): Marker | null {
  const rect = canvas.getBoundingClientRect();
  const px = ((e.clientX - rect.left) / rect.width) * MAP_W;
  const py = ((e.clientY - rect.top) / rect.height) * MAP_H;
  let best: Marker | null = null;
  let bestD = 16;
  for (const d of layout) {
    const dist = Math.hypot(px - d.x, py - d.y);
    if (dist < bestD) {
      bestD = dist;
      best = d.marker;
    }
  }
  return best;
}

function renderStop(
  stop: HTMLElement,
  m: Marker,
  done: boolean,
  play: (marker: Marker) => void,
): void {
  const county = m.county ? ` · ${escapeHtml(m.county)}` : "";
  stop.innerHTML = `<div class="panel marker-stop">
    <h3>${escapeHtml(m.title)}</h3>
    <p class="progress-line">${escapeHtml(m.location)}${county} ·
      ${ERA_LABELS[m.era]}${m.year ? ` · c. ${m.year}` : ""} ·
      ${m.fullText ? "full inscription" : "summary"}</p>
    <p><a class="src-link" href="${escapeHtml(m.source)}" target="_blank" rel="noopener">
      Source page &amp; photos ↗</a></p>
    <div class="btn-row">
      ${done
        ? `<span class="progress-line">Conquered — the torch stays lit.</span>`
        : `<button class="btn" id="stop-play">Read the plaque</button>`}
    </div>
  </div>`;
  const btn = stop.querySelector("#stop-play");
  btn?.addEventListener("click", () => play(m));
}

function renderQuests(root: HTMLElement, progress: GameProgress): void {
  if (progress.quests.length === 0) {
    root.innerHTML = `<p class="progress-line">No quest threads in the lit lands yet —
      conquer markers to push the light outward and new chains will surface.</p>`;
    return;
  }
  root.innerHTML = progress.quests
    .map((q) => {
      const qp = questProgress(q, progress.conquered);
      const items = q.markerIds
        .map((id) => {
          const m = getMarker(id);
          const name = m ? escapeHtml(m.title) : escapeHtml(id);
          const done = progress.conquered.includes(id);
          const next = !done && qp.nextId === id;
          return `<li class="${done ? "q-done" : ""}">${next ? "→ " : ""}${name}${done ? " ✓" : ""}</li>`;
        })
        .join("");
      return `<div class="quest ${qp.complete ? "" : "quest--next"}">
        <h4>${escapeHtml(q.name)} ${qp.complete ? "✓" : ""}</h4>
        <p>${escapeHtml(q.theme)} · ${qp.done}/${qp.total} markers · ${escapeHtml(q.summary)}</p>
        <ol>${items}</ol>
      </div>`;
    })
    .join("");
}

export function litCountyLabels(progress: GameProgress): string[] {
  return progress.litCounties.map(countyLabel);
}
