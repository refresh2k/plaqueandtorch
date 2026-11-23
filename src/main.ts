/**
 * Plaque & Torch — app shell and router.
 * starting point → map ⇄ collection, map → plaque → game → quiz → conquered.
 */
import "./style.css";
import {
  activeMarkerSet,
  registerMarkerSetForTest,
  setActiveMarkerSetId,
  type MarkerSet,
} from "./marker-sets.js";
import { fetchActiveMarkerSetId } from "./remote-config.js";
import { generateFirstCardArt } from "./card-art.js";
import { loadProgress, resetProgress, saveProgress } from "./store.js";
import type { GameProgress, Marker } from "./types.js";
import { showSaveWarning } from "./views/common.js";
import { mountHometown } from "./views/home-view.ts";
import { mountMap } from "./views/map-view.ts";
import { mountPlaque, type RunPrep } from "./views/plaque-view.ts";
import { mountGame, type RunContext } from "./views/game-view.ts";
import { mountQuiz } from "./views/quiz-view.ts";
import { applyConquer, mountConquered, type ConquerResult } from "./views/conquered-view.ts";
import { mountCollection } from "./views/collection-view.ts";

type Screen =
  | { name: "home" }
  | { name: "map" }
  | { name: "collection" }
  | { name: "plaque"; marker: Marker }
  | { name: "game"; run: RunContext }
  | { name: "quiz"; run: RunContext }
  | { name: "conquered"; marker: Marker; result: ConquerResult };

async function boot(): Promise<void> {
  const app = document.querySelector("#app") as HTMLElement;
  app.innerHTML = `<header class="masthead">
      <h1>Plaque <span class="torch">&amp;</span> Torch</h1>
      <p>Light up America, one marker at a time.</p>
    </header><main id="view"></main>`;
  const view = app.querySelector("#view") as HTMLElement;

  let progress = await loadProgress();
  // Narration needs no boot wiring: every marker plays its pre-generated
  // storyteller file, Web Speech covers every file failure. Never gates
  // gameplay.
  // One national marker set: the fetched Remote Config value is inert
  // (kept for backward compatibility — it never narrows the set). Never
  // throws; never blocks boot.
  try {
    const { id } = await fetchActiveMarkerSetId();
    setActiveMarkerSetId(id);
  } catch {
    // Unreachable (fetchActiveMarkerSetId never throws) — national set stands.
  }
  if (import.meta.env.DEV) {
    (window as unknown as { __ptMarkerSets?: unknown }).__ptMarkerSets = {
      active: () => activeMarkerSet(),
      setActive: (id: string) => setActiveMarkerSetId(id),
      registerForTest: (set: MarkerSet) => registerMarkerSetForTest(set),
    };
  }
  let cleanup: (() => void) | null = null;

  const save = async (p: GameProgress): Promise<void> => {
    progress = p;
    try {
      await saveProgress(p);
    } catch (err) {
      showSaveWarning(view, err);
      return;
    }
    // Card art arrives after the reveal — generation never gates
    // gameplay, and the one-image cap + failure quiet period live in
    // card-art. Retried on every save so an interrupted flight (reload,
    // crash) still lands the art later.
    void generateFirstCardArt(() => progress, save);
  };

  const show = (screen: Screen): void => {
    cleanup?.();
    cleanup = null;
    window.scrollTo(0, 0);

    if (screen.name === "home") {
      mountHometown(view, progress, save, () => show({ name: "map" }));
    } else if (screen.name === "map") {
      if (!progress.hometown) {
        show({ name: "home" });
        return;
      }
      cleanup = mountMap(view, progress, {
        go: (r) => show({ name: r }),
        play: (marker) => show({ name: "plaque", marker }),
        changeHome: () => show({ name: "home" }),
        save,
      }) ?? null;
      // Retry card art on every map visit (interrupted flights land late).
      void generateFirstCardArt(() => progress, save);
    } else if (screen.name === "collection") {
      mountCollection(
        view,
        progress,
        (r) => show({ name: r }),
        () => {
          void resetProgress().then(() => window.location.reload());
        },
      );
      // Same retry on the shelf itself: art lands, revisit to see it.
      void generateFirstCardArt(() => progress, save);
    } else if (screen.name === "plaque") {
      mountPlaque(
        view,
        screen.marker,
        (prep: RunPrep) => {
          const run: RunContext = { marker: screen.marker, ...prep, attempt: 0 };
          // Mount the run on this stack: the plaque tap calls here
          // synchronously when prep is ready, and the narration play()
          // must keep that tap's user activation — gating the mount on
          // the attempts write re-opens the async gap strict Android
          // Chrome silences. The write lands in the background; `save`
          // snapshots attempts in memory first, so nothing is lost.
          show({ name: "game", run });
          void save({ ...progress, attempts: progress.attempts + 1 });
        },
        () => show({ name: "map" }),
      );
    } else if (screen.name === "game") {
      cleanup = mountGame(
        view,
        screen.run,
        () => show({ name: "quiz", run: screen.run }),
        () => show({ name: "map" }),
      );
    } else if (screen.name === "quiz") {
      mountQuiz(
        view,
        screen.run.marker,
        screen.run.quiz,
        () => {
          const result = applyConquer(progress, screen.run.marker);
          void save(result.progress).then(() =>
            show({ name: "conquered", marker: screen.run.marker, result }),
          );
        },
        () => {
          // One wrong: streak breaks, the WHOLE run replays. Mounted on
          // this stack for the same reason as the plaque tap: the replay
          // tap's activation must still cover the narration play().
          const run: RunContext = {
            ...screen.run,
            attempt: screen.run.attempt + 1,
          };
          show({ name: "game", run });
          void save({
            ...progress,
            streakCurrent: 0,
            attempts: progress.attempts + 1,
          });
        },
      );
    } else if (screen.name === "conquered") {
      mountConquered(view, screen.marker, screen.result, (r) => show({ name: r }));
    }
  };

  if (!progress.hometown) show({ name: "home" });
  else show({ name: "map" });
}

void boot();
