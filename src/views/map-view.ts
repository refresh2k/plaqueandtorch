/**
 * Fog-of-war US map (custom canvas, fully offline) with a hand-rolled
 * camera: full-bleed stage, Local Torch default zoom, pinch + inertia,
 * wide-zoom clustering, and a bottom-sheet drawer. Lit circles punch soft
 * torchlight holes in the dark; only visible markers draw — no spoilers.
 * Clicking a visible marker opens its drawer. Quest generation triggers
 * here and sees only the visible set.
 */
import { linkQuestsInCloud } from "../cloud.js";
import { ERA_LABELS } from "../era.js";
import { isLit, uncoveredFraction, visibleMarkers } from "../fog.js";
import { isQuotaConfigured } from "../quota-app.js";
import { STARTING_LIT_RADIUS_KM } from "../game-config.js";
import { paintLitGlowRim, paintLitSilhouette, punchFogWithUnion } from "../map-glow.js";
import {
  clampCamera,
  kmToWorld,
  lerpCamera,
  localTorchCamera,
  panBy,
  projectWorld,
  usOverviewCamera,
  worldToScreen,
  zoomAt,
  type Camera,
} from "../map-camera.js";
import {
  CLUSTER_ZOOM_FACTOR,
  clusterDots,
  clusteringActive,
  hitTestScreen,
  itemPosition,
  type ClusterItem,
  type ScreenDot,
} from "../map-clusters.js";
import {
  distanceFromHomeKm,
  formatDistanceKm,
  markerStatus,
  orderNeighbors,
  STATUS_LABEL,
} from "../map-drawer.js";
import type { MarkerStatus } from "../map-drawer.js";
import {
  reassertStageFocus,
  scrollDrawerIntoView,
  scrollStageIntoView,
} from "../map-focus.js";
import { countyLabel, getMarker } from "../markers.js";
import { activeMarkers, activeMarkerSet } from "../marker-sets.js";
import { groupQuestsVisibleOnly, mergeQuests, pickableQuests, questProgress } from "../quests.js";
import { stripMarkdown } from "../story.js";
import { HIGHWAYS, RIVERS } from "../data/us-detail.js";
import { GREAT_LAKES, STATE_BORDERS, US_LAND } from "../data/us-geometry.js";
import type { GameProgress, Marker, Quest } from "../types.js";
import { escapeHtml, formatProgress, topnavHtml, wireTopnav } from "./common.js";
import { desktopShellHtml, isDesktopViewport } from "./desktop.js";

export interface MapCallbacks {
  go: (r: "map" | "collection") => void;
  play: (marker: Marker) => void;
  /** Re-home route — kept for the router; no map UI currently invokes it. */
  changeHome: () => void;
  save: (p: GameProgress) => Promise<void>;
}

interface Dot {
  marker: Marker;
  /** World-space coords (see map-camera.ts). */
  x: number;
  y: number;
}

/**
 * Dot layout: markers sharing a projected point (e.g. the Natchez cluster)
 * fan out on a small deterministic ring so every one stays individually
 * tappable. Shared by draw + hit-test + the dev hook.
 */
export function layoutDots(visible: Marker[]): Dot[] {
  const groups = new Map<string, Marker[]>();
  for (const m of visible) {
    if (m.lat === null || m.lng === null) continue;
    const { x, y } = projectWorld(m.lat, m.lng);
    const key = `${Math.round(x)}:${Math.round(y)}`;
    const list = groups.get(key) ?? [];
    list.push(m);
    groups.set(key, list);
  }
  const dots: Dot[] = [];
  for (const list of groups.values()) {
    const first = list[0] as Marker;
    const { x, y } = projectWorld(
      first.lat as number,
      first.lng as number,
    );
    if (list.length === 1) {
      dots.push({ marker: first, x, y });
      continue;
    }
    const ring = list.length > 4 ? 32 : 24;
    list.forEach((m, i) => {
      const a = (2 * Math.PI * i) / list.length - Math.PI / 2;
      dots.push({
        marker: m,
        x: x + Math.cos(a) * ring,
        y: y + Math.sin(a) * ring,
      });
    });
  }
  return dots.sort((a, b) => a.marker.id.localeCompare(b.marker.id));
}

/**
 * Session quest selection — the view's own state, not saved progress: it
 * survives map remounts for the session, one quest at a time (null = none).
 */
let selectedQuestId: string | null = null;

/** Reset the session selection (tests only — the view never calls this). */
export function resetQuestSelectionForTest(): void {
  selectedQuestId = null;
}

/** Canvas highlight for the selected quest's pins: a gold ring. */
export const QUEST_HIGHLIGHT = "#ffd766";
export const QUEST_PIN_RING_R = 10;
export const QUEST_CLUSTER_RING_R = 17;

/**
 * Map paint, translucent so the generated cartography page backdrop shows
 * through the water and land. The fog stays dark — fog of war must read.
 */
export const MAP_WATER_FILL = "rgba(6, 9, 17, 0.5)";
export const MAP_LAND_FILL = "rgba(23, 32, 51, 0.55)";
export const MAP_FOG_FILL = "rgba(3, 5, 10, 0.7)";

/**
 * Map-head progress, one fact per line: the starting point, the conquest
 * counts, and the map-uncovered share. Shared by the desktop rail and the
 * mobile head so the two never drift.
 */
function mapProgressHtml(
  progress: GameProgress,
  total: number,
  uncovered: number,
  setName: string,
): string {
  return `<p class="progress-line">Starting point: ${escapeHtml(progress.hometown?.label ?? "—")}</p>
    <p class="progress-line">${formatProgress(progress, total)}</p>
    <p class="progress-line">${uncovered}% of the ${escapeHtml(setName)} map uncovered</p>`;
}

/**
 * Legend, one entry per canvas pin style: gold-centered open pins, hollow
 * heard-about rings, solid conquered dots, numbered cluster badges, and
 * the parchment home star. Shared by the desktop stage and mobile so the
 * two never drift from each other — or the canvas.
 */
function mapLegendHtml(): string {
  return `<details class="map-legend-pill">
    <summary>Legend</summary>
    <div class="map-legend-body">
      <span><span class="dot dot--open"></span>Open</span>
      <span><span class="dot dot--rumor"></span>Heard about</span>
      <span><span class="dot dot--done"></span>Conquered</span>
      <span><span class="dot dot--cluster">3</span>Marker cluster</span>
      <span><span class="legend-star">★</span>Starting point</span>
    </div>
  </details>`;
}

export function mountMap(
  root: HTMLElement,
  progress: GameProgress,
  cb: MapCallbacks,
): () => void {
  return mountMapInner(root, progress, cb);
}

function mountMapInner(
  root: HTMLElement,
  progress: GameProgress,
  cb: MapCallbacks,
): () => void {
  // Markers come from the ONE national set — one path.
  const setMarkers = activeMarkers();
  // Quest trigger: regenerate from the visible set only, merge w/ cache.
  // Cached uncompleted cloud chains ride along so the refresh never drops
  // them (completed ones are preserved by mergeQuests itself).
  const visible = visibleMarkers(setMarkers, progress);
  const cachedCloud = progress.quests.filter(
    (q) => q.origin === "cloud" && !q.completedAt,
  );
  const merged = mergeQuests(progress.quests, [
    ...groupQuestsVisibleOnly(visible),
    ...cachedCloud,
  ]);
  if (JSON.stringify(merged) !== JSON.stringify(progress.quests)) {
    progress = { ...progress, quests: merged };
    void cb.save(progress);
  }
  // A regenerated list can drop the session's quest — clear, don't dangle.
  if (selectedQuestId !== null && !merged.some((q) => q.id === selectedQuestId)) {
    selectedQuestId = null;
  }

  const conquered = new Set(progress.conquered);
  const uncovered = Math.round(uncoveredFraction(setMarkers, progress) * 100);

  // Trailing room below the quests (see #view.view-map): guarantees the
  // document is tall enough to scroll the head fully out of the way, so the
  // mount focus can actually reach the stage top instead of clamping short.
  root.classList.add("view-map");
  // Desktop (≥1024px): the same stage + rail shell every game-loop phase
  // renders — the map fills the stage, the head/quests/actions fill the
  // rail full-height, and the marker detail docks into the rail instead of
  // floating over the map. Mobile markup below is untouched.
  const desktop = isDesktopViewport();
  if (desktop) {
    root.classList.add("view-dt");
    root.innerHTML = desktopShellHtml(
      `<div class="map-bleed">
        <div class="map-stage" id="map-stage">
          <canvas id="map-canvas" role="img"
            aria-label="Fog-of-war map. Drag to pan, pinch or use the buttons to zoom, tap a marker for details."></canvas>
          ${mapLegendHtml()}
          <div class="map-zoom" role="group" aria-label="Map zoom">
            <button id="zoom-in" aria-label="Zoom in" title="Zoom in">+</button>
            <button id="zoom-out" aria-label="Zoom out" title="Zoom out">−</button>
            <button id="zoom-us" aria-label="Zoom to US" title="Zoom to US">US</button>
            <button id="zoom-torch" aria-label="Center on home" title="Center on home">Home</button>
          </div>
        </div>
      </div>`,
      `<div class="map-head">
        <div class="map-headrow">
          <h2>The dark, receding</h2>
          ${topnavHtml("map")}
        </div>
        ${mapProgressHtml(progress, setMarkers.length, uncovered, activeMarkerSet().name)}
      </div>
      <div class="rail-fill" id="rail-quests">
        <div class="rail-panel">
          <h2>Quest chains</h2>
          <div id="quests"></div>
        </div>
      </div>
      <div class="rail-fill" id="rail-detail" hidden></div>`,
      "dt-map",
    );
  } else {
  root.innerHTML = `<div class="map-screen">
    <div class="map-head">
      <div class="map-headrow">
        <h2>The dark, receding</h2>
        ${topnavHtml("map")}
      </div>
      ${mapProgressHtml(progress, setMarkers.length, uncovered, activeMarkerSet().name)}
    </div>
    <div class="map-bleed">
      <div class="map-stage" id="map-stage">
        <canvas id="map-canvas" role="img"
          aria-label="Fog-of-war map. Drag to pan, pinch or use the buttons to zoom, tap a marker for details."></canvas>
        ${mapLegendHtml()}
        <div class="map-zoom" role="group" aria-label="Map zoom">
          <button id="zoom-in" aria-label="Zoom in" title="Zoom in">+</button>
          <button id="zoom-out" aria-label="Zoom out" title="Zoom out">−</button>
          <button id="zoom-us" aria-label="Zoom to US" title="Zoom to US">US</button>
          <button id="zoom-torch" aria-label="Center on home" title="Center on home">Home</button>
        </div>
        <div id="drawer" class="drawer" hidden></div>
      </div>
    </div>
  </div>
  <div class="panel">
    <h2>Quest chains</h2>
    <div id="quests"></div>
  </div>`;
  }

  wireTopnav(root, cb.go);

  const stage = root.querySelector("#map-stage") as HTMLElement;
  const canvas = root.querySelector("#map-canvas") as HTMLCanvasElement;
  // Mobile marker detail floats over the stage (#drawer); desktop docks it
  // into the rail (#rail-detail), swapping out the quest list.
  const drawer = desktop
    ? null
    : (root.querySelector("#drawer") as HTMLElement);
  const railDetail = desktop
    ? (root.querySelector("#rail-detail") as HTMLElement)
    : null;
  const railQuests = desktop
    ? (root.querySelector("#rail-quests") as HTMLElement)
    : null;
  const layout = layoutDots(visible);
  const byId = new Map(layout.map((d) => [d.marker.id, d.marker]));

  // Camera: Local Torch on the hometown (or the first lit circle).
  const homeCircle = progress.lit.find((c) => c.reason === "home") ?? progress.lit[0];
  const homeFocus = progress.hometown
    ? { lat: progress.hometown.lat, lng: progress.hometown.lng }
    : homeCircle
      ? { lat: homeCircle.lat, lng: homeCircle.lng }
      : null;
  const homeRadiusKm = homeCircle?.radiusKm ?? STARTING_LIT_RADIUS_KM;
  let cam: Camera = { cx: 0, cy: 0, zoom: 1 };
  let camInit = false;
  let selectedId: string | null = null;
  let items: ClusterItem[] = [];
  let raf = 0;
  let tween: { from: Camera; to: Camera; t0: number; ms: number } | null = null;
  // Marker ids of the session-selected quest — ringed gold on the canvas.
  let questIds: Set<string> = new Set();
  const syncQuestIds = (): void => {
    const q = progress.quests.find((x) => x.id === selectedQuestId);
    questIds = new Set(q?.markerIds ?? []);
  };
  syncQuestIds();

  const viewSize = (): { w: number; h: number } => ({
    w: Math.max(1, stage.clientWidth),
    h: Math.max(1, stage.clientHeight),
  });

  const ensureCam = (): void => {
    if (camInit) return;
    camInit = true;
    const { w, h } = viewSize();
    cam = homeFocus
      ? localTorchCamera(homeFocus.lat, homeFocus.lng, homeRadiusKm, w, h)
      : usOverviewCamera(w, h);
  };

  const layoutScreen = (outW: number, outH: number): ScreenDot[] => {
    const dots: ScreenDot[] = [];
    for (const d of layout) {
      const s = worldToScreen(cam, d.x, d.y, outW, outH);
      if (s.x < -60 || s.y < -60 || s.x > outW + 60 || s.y > outH + 60) continue;
      dots.push({ id: d.marker.id, x: s.x, y: s.y });
    }
    return dots;
  };

  const fogCanvas = document.createElement("canvas");
  const litCanvas = document.createElement("canvas");
  const glowCanvas = document.createElement("canvas");
  const draw = (): void => {
    ensureCam();
    const { w, h } = viewSize();
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Start from a clean transparent bitmap: every cover below is
    // translucent (the cartography backdrop shows through), so without a
    // clear each frame composites over the last and every pan/zoom freezes
    // stepped ghosts of the glow rim and the geography. Clear in device
    // pixels — dpr can be fractional, and a user-space clear could miss a
    // sub-pixel edge strip.
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    ctx.fillStyle = MAP_WATER_FILL;
    ctx.fillRect(0, 0, w, h);

    const toScreen = (lat: number, lng: number): { x: number; y: number } => {
      const p = projectWorld(lat, lng);
      return worldToScreen(cam, p.x, p.y, w, h);
    };
    const traceLine = (line: [number, number][]): void => {
      line.forEach(([lng, lat], i) => {
        const s = toScreen(lat, lng);
        if (i === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      });
    };
    const traceRings = (rings: [number, number][][]): void => {
      for (const ring of rings) {
        traceLine(ring);
        ctx.closePath();
      }
    };

    // Land (real boundary data: mainland + coastal islands, one path).
    ctx.beginPath();
    traceRings(US_LAND);
    ctx.fillStyle = MAP_LAND_FILL;
    ctx.fill();
    ctx.strokeStyle = "#4d6491";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Great Lakes punch back to water.
    ctx.beginPath();
    traceRings(GREAT_LAKES);
    ctx.fillStyle = MAP_WATER_FILL;
    ctx.fill();
    ctx.strokeStyle = "#4d6491";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Lit circles in screen space.
    const circles = progress.lit
      .map((c) => {
        const s = toScreen(c.lat, c.lng);
        return { x: s.x, y: s.y, r: kmToWorld(c.radiusKm) * cam.zoom };
      })
      .filter((c) => c.r > 1.5);

    // Terrain reward inside lit zones: highways, state lines, dot texture.
    if (circles.length > 0) {
      ctx.save();
      ctx.beginPath();
      for (const c of circles) {
        ctx.moveTo(c.x + c.r, c.y);
        ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
      }
      ctx.clip();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "rgba(230,200,122,0.22)";
      for (const line of HIGHWAYS) {
        ctx.beginPath();
        traceLine(line);
        ctx.stroke();
      }
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(150,175,220,0.25)";
      for (const line of STATE_BORDERS) {
        ctx.beginPath();
        traceLine(line);
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(180,200,240,0.10)";
      const step = 26;
      for (let gy = step / 2; gy < h; gy += step) {
        for (let gx = step / 2; gx < w; gx += step) {
          ctx.fillRect(gx, gy, 1.5, 1.5);
        }
      }
      ctx.restore();
    }

    // Fog layer on an offscreen canvas: dark fill, one torchlight hole
    // punched with the same union path the glow rim hugs — the fog edge
    // and the rim coincide, so overlapping spots leave no interior arcs
    // and the outline never doubles.
    // (Render-only: the reveal RULES live in fog.ts and are untouched.)
    fogCanvas.width = canvas.width;
    fogCanvas.height = canvas.height;
    const fctx = fogCanvas.getContext("2d");
    if (fctx) {
      fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      fctx.fillStyle = MAP_FOG_FILL;
      fctx.fillRect(0, 0, w, h);
      if (circles.length > 0) punchFogWithUnion(fctx, circles);
    }
    ctx.drawImage(fogCanvas, 0, 0, w, h);

    // Unified torchlight edge: one silhouette for all lit zones, glowing
    // only along its outer outline — overlapping spots merge with no
    // interior rings.
    if (circles.length > 0) {
      litCanvas.width = canvas.width;
      litCanvas.height = canvas.height;
      glowCanvas.width = canvas.width;
      glowCanvas.height = canvas.height;
      const sctx = litCanvas.getContext("2d");
      const gctx = glowCanvas.getContext("2d");
      if (sctx && gctx) {
        paintLitSilhouette(sctx, circles, w, h, dpr);
        paintLitGlowRim(gctx, litCanvas, w, h, dpr);
        ctx.drawImage(glowCanvas, 0, 0, w, h);
      }
    }

    // Through-fog orientation: coastline ghost, state borders, lakes, rivers.
    ctx.beginPath();
    traceRings(US_LAND);
    ctx.strokeStyle = "rgba(140,165,210,0.28)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();
    traceRings(GREAT_LAKES);
    ctx.strokeStyle = "rgba(140,165,210,0.28)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(140,165,210,0.30)";
    for (const line of STATE_BORDERS) {
      ctx.beginPath();
      traceLine(line);
      ctx.stroke();
    }
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "rgba(120,170,220,0.38)";
    for (const line of RIVERS) {
      ctx.beginPath();
      traceLine(line);
      ctx.stroke();
    }

    // Visible markers only — the dark shows nothing.
    const screen = layoutScreen(w, h);
    items = clusteringActive(cam, w, h)
      ? clusterDots(screen)
      : screen.map((dot): ClusterItem => ({ kind: "single", dot }));
    const rumored = new Set(progress.rumored);
    for (const item of items) {
      const p = itemPosition(item);
      if (item.kind === "cluster") {
        const n = item.members.length;
        const glow = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, 26);
        glow.addColorStop(0, "rgba(255,190,90,0.55)");
        glow.addColorStop(0.6, "rgba(255,170,60,0.22)");
        glow.addColorStop(1, "rgba(255,170,60,0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 26, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#14100a";
        ctx.beginPath();
        ctx.arc(p.x, p.y, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#c9a227";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = "#ffe9ad";
        ctx.font = "bold 13px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(n), p.x, p.y + 0.5);
        if (questIds.size > 0 && item.members.some((mm) => questIds.has(mm.id))) {
          ctx.strokeStyle = QUEST_HIGHLIGHT;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(p.x, p.y, QUEST_CLUSTER_RING_R, 0, Math.PI * 2);
          ctx.stroke();
        }
        continue;
      }
      const m = byId.get(item.dot.id);
      if (!m) continue;
      const { x, y } = p;
      if (selectedId === m.id) {
        ctx.strokeStyle = "#ffe9ad";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, 11, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (conquered.has(m.id)) {
        ctx.fillStyle = "#7fd6a4";
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
      } else if (
        rumored.has(m.id) && m.lat !== null && m.lng !== null && !isLit(m.lat, m.lng, progress.lit)
      ) {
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
      if (questIds.size > 0 && questIds.has(m.id)) {
        ctx.strokeStyle = QUEST_HIGHLIGHT;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, QUEST_PIN_RING_R, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Home star.
    if (progress.hometown) {
      const s = toScreen(progress.hometown.lat, progress.hometown.lng);
      if (s.x > -20 && s.y > -20 && s.x < w + 20 && s.y < h + 20) {
        ctx.fillStyle = "#f2e9d4";
        ctx.font = "16px Georgia, serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "alphabetic";
        ctx.fillText("★", s.x, s.y - 10);
      }
    }

    // Playtest instrumentation (dev server only; absent from prod builds).
    if (import.meta.env.DEV) {
      (window as unknown as { __ptMap?: unknown }).__ptMap = {
        dots: screen.map((d) => ({ id: d.id, x: d.x, y: d.y })),
        clusters: items
          .filter((i) => i.kind === "cluster")
          .map((i) => {
            const p = itemPosition(i);
            return {
              x: p.x,
              y: p.y,
              n: i.kind === "cluster" ? i.members.length : 0,
            };
          }),
        camera: { ...cam },
      };
    }
  };

  // ---- Bottom-sheet drawer (mobile) / docked rail detail (desktop) ----
  const closeDrawer = (): void => {
    selectedId = null;
    if (desktop) {
      if (railDetail) {
        railDetail.hidden = true;
        railDetail.innerHTML = "";
      }
      if (railQuests) railQuests.hidden = false;
    } else if (drawer) {
      drawer.hidden = true;
      drawer.innerHTML = "";
    }
    draw();
  };

  const ensureVisible = (m: Marker): void => {
    if (m.lat === null || m.lng === null) return;
    ensureCam();
    const { w, h } = viewSize();
    const p = projectWorld(m.lat, m.lng);
    const s = worldToScreen(cam, p.x, p.y, w, h);
    const margin = 70;
    if (s.x > margin && s.y > margin && s.x < w - margin && s.y < h - margin) return;
    tweenTo({ ...cam, cx: p.x, cy: p.y }, 250);
  };

  const openDrawer = (id: string): void => {
    const m = byId.get(id);
    if (!m) return;
    selectedId = id;
    const order = orderNeighbors(visible, id);
    const idx = order.findIndex((o) => o.id === id);
    const prev = order[(idx - 1 + order.length) % order.length] as Marker;
    const next = order[(idx + 1) % order.length] as Marker;
    const status = markerStatus(m, progress);
    const distKm = progress.hometown ? distanceFromHomeKm(m, progress.hometown) : null;
    const county =
      m.county && !m.location.includes(m.county) ? ` · ${escapeHtml(m.county)}` : "";
    const done = status === "conquered";
    const host = desktop ? railDetail : drawer;
    if (!host) return;
    if (desktop) {
      const flat = stripMarkdown(m.inscription).replace(/\s+/g, " ").trim();
      const summary =
        flat.length > 220 ? `${flat.slice(0, 219).trimEnd()}…` : flat;
      host.innerHTML = dockedDetailHtml({
        marker: m,
        status,
        subLine: `${escapeHtml(m.location)}${county} · ${ERA_LABELS[m.era]}${m.year ? ` · about ${m.year}` : ""}${distKm !== null ? ` · ${formatDistanceKm(distKm)} from your starting point` : ""}`,
        done,
        summary,
      });
      host.hidden = false;
      if (railQuests) railQuests.hidden = true;
    } else {
      host.innerHTML = `<div class="drawer-card" role="dialog" aria-label="${escapeHtml(m.title)}">
      <button class="drawer-x" id="drawer-x" aria-label="Close">×</button>
      <span class="drawer-status drawer-status--${status}">${STATUS_LABEL[status]}</span>
      <h3>${escapeHtml(m.title)}</h3>
      <p class="progress-line">${escapeHtml(m.location)}${county} ·
        ${ERA_LABELS[m.era]}${m.year ? ` · about ${m.year}` : ""}${distKm !== null ? ` · ${formatDistanceKm(distKm)} from your starting point` : ""}</p>
      <div class="drawer-row">
        <button class="drawer-nav" id="drawer-prev" aria-label="Previous marker">‹</button>
        ${done
          ? `<span class="progress-line">Conquered — the torch stays lit.</span>`
          : `<button class="btn drawer-cta" id="drawer-play">Light Torch · Read the Plaque</button>`}
        <button class="drawer-nav" id="drawer-next" aria-label="Next marker">›</button>
      </div>
    </div>`;
      host.hidden = false;
    }
    host.querySelector("#drawer-x")!.addEventListener("click", closeDrawer);
    host
      .querySelector("#drawer-prev")!
      .addEventListener("click", () => openDrawer(prev.id));
    host
      .querySelector("#drawer-next")!
      .addEventListener("click", () => openDrawer(next.id));
    host.querySelector("#drawer-play")?.addEventListener("click", () => cb.play(m));
    // Desktop only: the docked detail carries its own way back to the
    // quest chain (absent on mobile, where the no-op keeps behavior).
    host.querySelector("#rail-back")?.addEventListener("click", closeDrawer);
    ensureVisible(m);
    draw();
    if (desktop) return;
    // The drawer stays anchored to the stage bottom — the PAGE scrolls just
    // enough to reveal the whole card. A no-op when it already fits.
    const card = host.querySelector(".drawer-card") as HTMLElement | null;
    if (card) scrollDrawerIntoView(card);
  };

  // ---- Quest selection: the list drives the map ----
  const paintQuests = (): void => {
    const questsEl = root.querySelector("#quests");
    if (questsEl) {
      renderQuests(questsEl as HTMLElement, progress, {
        selectedId: selectedQuestId,
        onSelect: selectQuest,
        onMarker: openQuestMarker,
      });
    }
  };

  /** Pan/zoom to the quest's next unplayed marker (first stop when complete). */
  const focusQuest = (q: Quest): void => {
    const qp = questProgress(q, progress.conquered);
    const targetId = qp.nextId ?? q.markerIds[0] ?? null;
    const m = targetId ? (byId.get(targetId) ?? getMarker(targetId)) : undefined;
    if (!m || m.lat === null || m.lng === null) return;
    ensureCam();
    const { w, h } = viewSize();
    const p = projectWorld(m.lat, m.lng);
    const declustered = usOverviewCamera(w, h).zoom * CLUSTER_ZOOM_FACTOR;
    tweenTo({ cx: p.x, cy: p.y, zoom: Math.max(cam.zoom, declustered) }, 320);
  };

  const selectQuest = (id: string): void => {
    const q = progress.quests.find((x) => x.id === id);
    if (!q) return;
    selectedQuestId = id;
    syncQuestIds();
    paintQuests();
    focusQuest(q);
    draw();
  };

  /** Pan/zoom to the tapped marker itself (marker-name tap path). */
  const focusTappedMarker = (markerId: string): void => {
    const m = byId.get(markerId) ?? getMarker(markerId);
    if (!m || m.lat === null || m.lng === null) return;
    ensureCam();
    const { w, h } = viewSize();
    const p = projectWorld(m.lat, m.lng);
    const declustered = usOverviewCamera(w, h).zoom * CLUSTER_ZOOM_FACTOR;
    tweenTo({ cx: p.x, cy: p.y, zoom: Math.max(cam.zoom, declustered) }, 320);
  };

  const openQuestMarker = (questId: string, markerId: string): void => {
    const q = progress.quests.find((x) => x.id === questId);
    if (q && selectedQuestId !== questId) {
      selectedQuestId = questId;
      syncQuestIds();
      paintQuests();
    }
    openDrawer(markerId);
    focusTappedMarker(markerId);
  };

  // ---- Camera tweens (buttons, cluster taps) ----
  const stopMotion = (): void => {
    tween = null;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };

  function tweenTo(target: Camera, ms = 320): void {
    stopMotion();
    ensureCam();
    const { w, h } = viewSize();
    tween = { from: { ...cam }, to: clampCamera(target, w, h), t0: performance.now(), ms };
    const step = (now: number): void => {
      if (!tween) return;
      const t = Math.min(1, (now - tween.t0) / tween.ms);
      const e = 1 - (1 - t) ** 3;
      cam = lerpCamera(tween.from, tween.to, e);
      draw();
      if (t < 1) raf = requestAnimationFrame(step);
      else {
        tween = null;
        raf = 0;
      }
    };
    raf = requestAnimationFrame(step);
  }

  const zoomStep = (factor: number): void => {
    ensureCam();
    const { w, h } = viewSize();
    tweenTo(zoomAt(cam, w / 2, h / 2, factor, w, h), 220);
  };

  // ---- Gestures: drag-pan with inertia, pinch-zoom, tap ----
  canvas.style.touchAction = "none";
  const pointers = new Map<number, { x: number; y: number }>();
  let downAt = 0;
  let downX = 0;
  let downY = 0;
  let lastPinch = 0;
  let velX = 0;
  let velY = 0;
  let velAt = 0;
  let inertia: { vx: number; vy: number } | null = null;

  const canvasPos = (e: PointerEvent): { x: number; y: number } => {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onPointerDown = (e: PointerEvent): void => {
    stopMotion();
    inertia = null;
    canvas.setPointerCapture(e.pointerId);
    const p = canvasPos(e);
    pointers.set(e.pointerId, p);
    if (pointers.size === 1) {
      downAt = performance.now();
      downX = p.x;
      downY = p.y;
      velX = 0;
      velY = 0;
      velAt = downAt;
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()] as [
        { x: number; y: number },
        { x: number; y: number },
      ];
      lastPinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };

  const onPointerMove = (e: PointerEvent): void => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const p = canvasPos(e);
    pointers.set(e.pointerId, p);
    ensureCam();
    const { w, h } = viewSize();
    if (pointers.size === 1) {
      const dx = p.x - prev.x;
      const dy = p.y - prev.y;
      cam = clampCamera(panBy(cam, dx, dy), w, h);
      const now = performance.now();
      const dt = Math.max(1, now - velAt);
      velX = dx / dt;
      velY = dy / dt;
      velAt = now;
      draw();
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()] as [
        { x: number; y: number },
        { x: number; y: number },
      ];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      // Pan by midpoint drift, zoom by span change.
      const prevMid = {
        x: mid.x - (p.x - prev.x) / 2,
        y: mid.y - (p.y - prev.y) / 2,
      };
      cam = clampCamera(
        panBy(cam, mid.x - prevMid.x, mid.y - prevMid.y),
        w,
        h,
      );
      if (lastPinch > 0) cam = zoomAt(cam, mid.x, mid.y, dist / lastPinch, w, h);
      lastPinch = dist;
      draw();
    }
  };

  const startInertia = (): void => {
    const speed = Math.hypot(velX, velY);
    if (speed < 0.12) return;
    inertia = { vx: velX, vy: velY };
    const step = (): void => {
      if (!inertia) return;
      const { w, h } = viewSize();
      cam = clampCamera(panBy(cam, inertia.vx * 16, inertia.vy * 16), w, h);
      inertia.vx *= 0.94;
      inertia.vy *= 0.94;
      draw();
      if (Math.hypot(inertia.vx, inertia.vy) > 0.02) {
        raf = requestAnimationFrame(step);
      } else {
        inertia = null;
        raf = 0;
      }
    };
    raf = requestAnimationFrame(step);
  };

  const handleTap = (sx: number, sy: number): void => {
    const hit = hitTestScreen(items, sx, sy);
    if (!hit) {
      if (selectedId !== null) closeDrawer();
      return;
    }
    if (hit.kind === "cluster") {
      ensureCam();
      const { w, h } = viewSize();
      const p = itemPosition(hit);
      tweenTo(zoomAt(cam, p.x, p.y, 2.4, w, h), 300);
      return;
    }
    openDrawer(hit.dot.id);
  };

  const onPointerUp = (e: PointerEvent): void => {
    const p = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    if (pointers.size === 1) {
      // Pinch ended: re-anchor the remaining finger to avoid a jump.
      const [rest] = [...pointers.entries()];
      if (rest) {
        const pos = canvasPos(e);
        pointers.set(rest[0], { x: pos.x, y: pos.y });
      }
      lastPinch = 0;
      velX = 0;
      velY = 0;
      return;
    }
    if (pointers.size > 1) return;
    lastPinch = 0;
    if (!p) return;
    const pos = canvasPos(e);
    const moved = Math.hypot(pos.x - downX, pos.y - downY);
    const dt = performance.now() - downAt;
    if (moved < 8 && dt < 400) handleTap(pos.x, pos.y);
    else startInertia();
  };

  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    stopMotion();
    ensureCam();
    const { w, h } = viewSize();
    const rect = canvas.getBoundingClientRect();
    cam = zoomAt(
      cam,
      e.clientX - rect.left,
      e.clientY - rect.top,
      Math.exp(-e.deltaY * 0.0015),
      w,
      h,
    );
    draw();
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });

  // ---- Buttons + resize ----
  root.querySelector("#zoom-in")!.addEventListener("click", () => zoomStep(1.5));
  root.querySelector("#zoom-out")!.addEventListener("click", () => zoomStep(1 / 1.5));
  root.querySelector("#zoom-us")!.addEventListener("click", () => {
    const { w, h } = viewSize();
    tweenTo(usOverviewCamera(w, h));
  });
  root.querySelector("#zoom-torch")!.addEventListener("click", () => {
    const { w, h } = viewSize();
    if (homeFocus) tweenTo(localTorchCamera(homeFocus.lat, homeFocus.lng, homeRadiusKm, w, h));
    else tweenTo(usOverviewCamera(w, h));
  });

  const ro = new ResizeObserver(() => draw());
  ro.observe(stage);

  paintQuests();
  draw();
  // The map owns the screen on arrival: head copy scrolls above the fold
  // (still reachable by scrolling up). A no-op when the stage already fits.
  const yBeforeMount = window.scrollY;
  scrollStageIntoView(stage);
  // Late layout shifts (font-driven line wraps above the stage) can nudge
  // the stage down after the mount scroll — finish the job once layout
  // settles. Never yanks: skipped on desktop (no mount scroll), after any
  // user scroll, or once the stage unmounts (see reassertStageFocus).
  const mountScrolled = window.scrollY !== yBeforeMount;
  const lockedY = window.scrollY;
  const reassertMount = (): void =>
    reassertStageFocus(stage, lockedY, mountScrolled);
  requestAnimationFrame(reassertMount);
  const fontsReady = (
    document as Document & { fonts?: { ready: Promise<unknown> } }
  ).fonts?.ready;
  if (fontsReady) void fontsReady.then(reassertMount, () => {});

  // Cloud quest linking (live project): one async pass per mount while no
  // uncompleted cloud chain is cached. Sees only the visible set, never
  // gates the map, and failure keeps the local chains standing.
  let cloudCancelled = false;
  if (
    isQuotaConfigured() &&
    !progress.quests.some((q) => q.origin === "cloud" && !q.completedAt)
  ) {
    void linkQuestsInCloud(visible)
      .then((cloudQuests) => {
        if (cloudCancelled || cloudQuests.length === 0) return;
        const next = mergeQuests(progress.quests, [
          ...groupQuestsVisibleOnly(visible),
          ...cloudQuests,
        ]);
        if (JSON.stringify(next) === JSON.stringify(progress.quests)) return;
        progress = { ...progress, quests: next };
        void cb.save(progress);
        if (selectedQuestId !== null && !next.some((q) => q.id === selectedQuestId)) {
          selectedQuestId = null;
        }
        syncQuestIds();
        paintQuests();
        draw();
      })
      .catch(() => {
        // Cloud linking failed: the local chains stand.
      });
  }

  return () => {
    cloudCancelled = true;
    root.classList.remove("view-map");
    root.classList.remove("view-dt");
    stopMotion();
    inertia = null;
    ro.disconnect();
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointercancel", onPointerUp);
    canvas.removeEventListener("wheel", onWheel);
  };
}

export interface DockedDetailInput {
  marker: Marker;
  status: MarkerStatus;
  /** Escaped location/era/distance line (same content as the drawer). */
  subLine: string;
  /** True when the marker is conquered (no Light Torch action). */
  done: boolean;
  /** Raw inscription excerpt; escaped inside. */
  summary: string;
}

/**
 * Desktop (≥1024px) marker detail: the drawer's content re-composed as the
 * rail's content — back-to-quests, status, title, sub-line, plaque
 * summary, and the Light Torch / prev-next row. Same control ids as the
 * mobile drawer, so the same wiring serves both.
 */
export function dockedDetailHtml(d: DockedDetailInput): string {
  const m = d.marker;
  return `<button class="btn btn--ghost rail-back" id="rail-back">← Quest chains</button>
  <div class="drawer-card drawer-card--docked" role="dialog" aria-label="${escapeHtml(m.title)}">
    <button class="drawer-x" id="drawer-x" aria-label="Close">×</button>
    <span class="drawer-status drawer-status--${d.status}">${STATUS_LABEL[d.status]}</span>
    <h3>${escapeHtml(m.title)}</h3>
    <p class="progress-line">${d.subLine}</p>
    <p class="drawer-summary">${escapeHtml(d.summary)}</p>
    <div class="drawer-row">
      <button class="drawer-nav" id="drawer-prev" aria-label="Previous marker">‹</button>
      ${d.done
        ? `<span class="progress-line">Conquered — the torch stays lit.</span>`
        : `<button class="btn drawer-cta" id="drawer-play">Light Torch · Read the Plaque</button>`}
      <button class="drawer-nav" id="drawer-next" aria-label="Next marker">›</button>
    </div>
  </div>`;
}

export interface QuestListHooks {
  /** Session-selected quest id (null = none). */
  selectedId: string | null;
  /** Card tap: select the quest. */
  onSelect: (questId: string) => void;
  /** Marker-name tap: open that marker's drawer. */
  onMarker: (questId: string, markerId: string) => void;
}

/**
 * Quest chains list: every quest is a real button (keyboard-focusable,
 * aria-pressed), and every marker name inside is tappable. One delegated
 * click listener per render — taps on a marker row open the marker, taps
 * anywhere else on the card select the quest.
 */
export function renderQuests(
  root: HTMLElement,
  progress: GameProgress,
  hooks: QuestListHooks,
): void {
  type HookedRoot = HTMLElement & { __ptQuestClick?: (e: Event) => void };
  const hooked = root as HookedRoot;
  if (hooked.__ptQuestClick) root.removeEventListener("click", hooked.__ptQuestClick);
  if (progress.quests.length === 0) {
    root.innerHTML = `<p class="progress-line">No quests here yet —
      conquer markers to light up more of the map and new quests will appear.</p>`;
    return;
  }
  // Fully-conquered chains leave the pickable list. This sits at
  // presentation: every render filters the CURRENT grouping (mount
  // regroups, cloud regroups, post-conquer refreshes), so a completed
  // chain never reappears no matter what a map open produces.
  const pickable = pickableQuests(progress.quests, progress.conquered);
  if (pickable.length === 0) {
    root.innerHTML = `<p class="progress-line">Nothing left to chase here —
      every chain in sight is complete. Explore the map to reveal more quests.</p>`;
    return;
  }
  root.innerHTML = pickable
    .map((q) => {
      const qp = questProgress(q, progress.conquered);
      const selected = hooks.selectedId === q.id;
      const items = q.markerIds
        .map((id) => {
          const m = getMarker(id);
          const name = m ? escapeHtml(m.title) : escapeHtml(id);
          const done = progress.conquered.includes(id);
          const next = !done && qp.nextId === id;
          const cls = ["q-marker", done ? "q-done" : "", next ? "q-next" : ""]
            .filter(Boolean)
            .join(" ");
          return `<li data-marker-id="${escapeHtml(id)}" class="${cls}">${next ? "→ " : ""}${name}${done ? " ✓" : ""}</li>`;
        })
        .join("");
      const cls = ["quest", qp.complete ? "" : "quest--next", selected ? "quest--selected" : ""]
        .filter(Boolean)
        .join(" ");
      return `<button type="button" class="${cls}" data-quest-id="${escapeHtml(q.id)}" aria-pressed="${selected ? "true" : "false"}" aria-label="${escapeHtml(q.name)}, ${qp.done} of ${qp.total} markers${selected ? ", selected" : ""}">
        <h4>${escapeHtml(q.name)}${qp.complete ? " ✓" : ""}${selected ? ' <span class="quest-selected-label">Selected</span>' : ""}</h4>
        <p>${escapeHtml(q.theme)} · ${qp.done}/${qp.total} markers · ${escapeHtml(q.summary)}</p>
        <ol>${items}</ol>
      </button>`;
    })
    .join("");
  const onClick = (e: Event): void => {
    const t = e.target as Element | null;
    if (!t || typeof t.closest !== "function") return;
    const card = t.closest("[data-quest-id]");
    if (!card) return;
    const qid = card.getAttribute("data-quest-id");
    if (!qid) return;
    const li = t.closest("li[data-marker-id]");
    const mid = li?.getAttribute("data-marker-id");
    if (li && mid) {
      hooks.onMarker(qid, mid);
      return;
    }
    hooks.onSelect(qid);
  };
  root.addEventListener("click", onClick);
  hooked.__ptQuestClick = onClick;
}

export function litCountyLabels(progress: GameProgress): string[] {
  return progress.litCounties.map(countyLabel);
}
