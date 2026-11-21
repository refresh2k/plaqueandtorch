/**
 * Plaque & Torch — app shell and router.
 * gate → hometown → map ⇄ collection, map → plaque → game → quiz → conquered.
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
import { preferGeminiTts } from "./narrator.js";
import { isQuotaConfigured } from "./quota-app.js";
import { loadProgress, resetProgress, saveProgress } from "./store.js";
import type { GameProgress, Marker } from "./types.js";
import { showSaveWarning } from "./views/common.js";
import { hasGatePass, mountGate } from "./views/gate-view.ts";
import { mountHometown } from "./views/home-view.ts";
import { mountMap } from "./views/map-view.ts";
import { mountPlaque, type RunPrep } from "./views/plaque-view.ts";
import { mountGame, type RunContext } from "./views/game-view.ts";
import { mountQuiz } from "./views/quiz-view.ts";
import { applyConquer, mountConquered, type ConquerResult } from "./views/conquered-view.ts";
import { mountCollection } from "./views/collection-view.ts";

type Screen =
  | { name: "gate" }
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
  // Quota window: the storyteller voice covers the sample marker run
  // whenever the quota project is configured; Web Speech covers the
  // rest and every failure. Never gates gameplay.
  preferGeminiTts(isQuotaConfigured());
  // Config-driven marker sets: resolve the active set ID from Remote Config
  // (in-app default + bundled set when offline), then load through the one
  // set registry path. Never throws; never blocks boot.
  try {
    const { id } = await fetchActiveMarkerSetId();
    setActiveMarkerSetId(id);
  } catch {
    // Unreachable (fetchActiveMarkerSetId never throws) — default stands.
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

    if (screen.name === "gate") {
      mountGate(view, () => show({ name: "home" }));
    } else if (screen.name === "home") {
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
          void save({ ...progress, attempts: progress.attempts + 1 }).then(() =>
            show({ name: "game", run }),
          );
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
          // One wrong: streak breaks, the WHOLE run replays.
          const run: RunContext = {
            ...screen.run,
            attempt: screen.run.attempt + 1,
          };
          void save({
            ...progress,
            streakCurrent: 0,
            attempts: progress.attempts + 1,
          }).then(() => show({ name: "game", run }));
        },
      );
    } else if (screen.name === "conquered") {
      mountConquered(view, screen.marker, screen.result, (r) => show({ name: r }));
    }
  };

  if (!hasGatePass()) show({ name: "gate" });
  else if (!progress.hometown) show({ name: "home" });
  else show({ name: "map" });
}

void boot();
