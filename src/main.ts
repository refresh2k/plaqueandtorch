/**
 * Plaque & Torch — app shell and router.
 * starting point → map ⇄ collection, map → plaque → game → quiz → conquered.
 */
import "./fonts.css";
import "./style.css";
import {
  activeMarkerSet,
  registerMarkerSetForTest,
  setActiveMarkerSetId,
  type MarkerSet,
} from "./marker-sets.js";
import { fetchActiveMarkerSetId } from "./remote-config.js";
import { generateMissingCardArt, generateQuestCardArt } from "./card-art.js";
import { loadProgress, resetProgress, saveProgress } from "./store.js";
import type { GameProgress, Marker } from "./types.js";
import { showSaveWarning } from "./views/common.js";
import { mountHometown } from "./views/home-view.ts";
import { mountSetup } from "./views/setup-view.ts";
import { mountMap } from "./views/map-view.ts";
import { mountPlaque, type RunPrep } from "./views/plaque-view.ts";
import { buildRetryRun, mountGame, type RunContext, type RunRecap } from "./views/game-view.ts";
import { mountQuiz } from "./views/quiz-view.ts";
import { applyConquer, mountConquered, type ConquerResult } from "./views/conquered-view.ts";
import { mountCollection } from "./views/collection-view.ts";

type Screen =
  | { name: "home" }
  | { name: "setup" }
  | { name: "map" }
  | { name: "collection" }
  | { name: "plaque"; marker: Marker }
  | { name: "game"; run: RunContext }
  | { name: "quiz"; run: RunContext; recap?: RunRecap }
  | { name: "conquered"; marker: Marker; result: ConquerResult };

async function boot(): Promise<void> {
  const app = document.querySelector("#app") as HTMLElement;
  app.innerHTML = `<header class="masthead">
      <div class="masthead-inner">
        <div class="brand">
          <span class="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 28 28" width="22" height="22" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M14 2.5C16.8 6.4 20.5 9.2 20.5 13.8a6.5 6.5 0 1 1-13 0C7.5 9.2 11.2 6.4 14 2.5Z" fill="url(#pt-flame)"/>
              <path d="M14 8.2c1.4 2 3 3.6 3 5.7a3 3 0 1 1-6 0c0-2.1 1.6-3.7 3-5.7Z" fill="#FFF7D6"/>
              <rect x="12.1" y="20.4" width="3.8" height="5.4" rx="1.4" fill="#D8AF47"/>
              <defs>
                <linearGradient id="pt-flame" x1="14" y1="2.5" x2="14" y2="20.3" gradientUnits="userSpaceOnUse">
                  <stop stop-color="#FFE599"/>
                  <stop offset="0.55" stop-color="#F59E0B"/>
                  <stop offset="1" stop-color="#D97706"/>
                </linearGradient>
              </defs>
            </svg>
          </span>
          <div class="brand-copy">
            <h1>Plaque <span class="torch">&amp;</span> Torch</h1>
            <p>Light up America, one marker at a time.</p>
          </div>
        </div>
      </div>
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
    // Card-art triggers live at the conquer and collection branches
    // below (mint-time generation for art-less quests, shelf-view retry
    // for already-earned ones) — never here, so routine saves stay quiet.
  };

  const show = (screen: Screen): void => {
    cleanup?.();
    cleanup = null;
    // Desktop shell marker is per-screen: drop the stale one so screens
    // without a desktop composition (home, collection) never inherit it.
    // (Optional-chained: real elements always carry classList; the boot
    // test's stub view does not.)
    view.classList?.remove("view-dt");
    window.scrollTo(0, 0);

    if (screen.name === "home") {
      mountHometown(
        view,
        progress,
        save,
        () => show({ name: "map" }),
        () => show({ name: "setup" }),
      );
    } else if (screen.name === "setup") {
      mountSetup(view, () => show({ name: "home" }));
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
    } else if (screen.name === "collection") {
      mountCollection(
        view,
        progress,
        (r) => show({ name: r }),
        () => {
          void resetProgress().then(() => window.location.reload());
        },
      );
      // Shelf-view retry: an already-earned art-less card gets an
      // attempt on view (quiet period applies). The art saves through
      // `save` and shows on revisit — generation never gates the shelf.
      void generateMissingCardArt(() => progress, save);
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
        (quiz, recap) => show({ name: "quiz", run: { ...screen.run, quiz }, recap }),
        () => show({ name: "map" }),
      );
    } else if (screen.name === "quiz") {
      mountQuiz(
        view,
        screen.run.marker,
        screen.run.quiz,
        () => {
          const result = applyConquer(progress, screen.run.marker);
          void save(result.progress).then(() => {
            // Mint-time generation: each newly completed quest whose
            // card has no saved and no manifest art starts its own
            // generation flight. Fire-and-forget — the conquered screen
            // mounts immediately and the art lands via `save`.
            for (const q of result.completedQuests) {
              void generateQuestCardArt(q.id, () => progress, save);
            }
            show({ name: "conquered", marker: screen.run.marker, result });
          });
        },
        () => {
          // One wrong: streak breaks, the WHOLE run replays with a FRESH
          // quiz (the retry never reuses this run's questions). Mounted
          // on this stack for the same reason as the plaque tap: the
          // replay tap's activation must still cover the narration
          // play() — the fresh quiz generates in the background.
          const run: RunContext = buildRetryRun(screen.run);
          show({ name: "game", run });
          void save({
            ...progress,
            streakCurrent: 0,
            attempts: progress.attempts + 1,
          });
        },
        { recap: screen.recap },
      );
    } else if (screen.name === "conquered") {
      mountConquered(view, screen.marker, screen.result, (r) => show({ name: r }));
    }
  };

  if (!progress.hometown) show({ name: "home" });
  else show({ name: "map" });
}

void boot();
