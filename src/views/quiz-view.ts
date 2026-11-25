/**
 * Quiz view: 2 questions on the story just heard. Both correct to conquer;
 * one wrong replays the WHOLE run — that is the design intent.
 */
import { gradeQuiz, type QuizAnswers } from "../quiz.js";
import { primeNarration } from "../narrator.js";
import type { GeneratedQuiz, Marker } from "../types.js";
import { badgeHtml } from "../badges.js";
import { escapeHtml } from "./common.js";
import { desktopShellHtml, isDesktopViewport } from "./desktop.js";
import type { RunRecap } from "./game-view.js";

export interface QuizViewOptions {
  /** End-of-run snapshot for the desktop quiz stage (display only). */
  recap?: RunRecap;
}

function quizQuestionsHtml(quiz: GeneratedQuiz): string {
  return quiz.questions
    .map(
      (q, qi) => `<div class="quiz-q" data-q="${qi}">
        <p><b>Q${qi + 1}.</b> ${escapeHtml(q.question)}</p>
        <ul class="quiz-opts">${q.options
          .map((o, oi) => `<li><button data-q="${qi}" data-o="${oi}">${escapeHtml(o)}</button></li>`)
          .join("")}</ul>
      </div>`,
    )
    .join("");
}

/**
 * Desktop (≥1024px) quiz stage: it holds the run's end state — the final
 * score snapshot — while answering happens in the rail.
 */
export function quizStageHtml(marker: Marker, recap?: RunRecap): string {
  const score = recap
    ? `<p class="recap-stars">★ ${recap.collected}/${recap.total} · ${recap.passPct}% to pass</p>
    <p class="progress-line">Attempt ${recap.attempt + 1} · ${recap.timeS.toFixed(1)}s on the track</p>`
    : "";
  return `<div class="run-recap">
    <p class="progress-line">Run complete</p>
    <h2>${escapeHtml(marker.title)}</h2>
    ${score}
    <p class="progress-line">Answer both questions in the rail to conquer.</p>
  </div>`;
}

export function mountQuiz(
  root: HTMLElement,
  marker: Marker,
  quiz: GeneratedQuiz,
  onPass: () => void,
  onFail: () => void,
  opts: QuizViewOptions = {},
): void {
  const picked: (number | null)[] = quiz.questions.map(() => null);
  let submitted = false;

  // Playtest instrumentation (dev server only; absent from prod builds).
  if (import.meta.env.DEV) {
    (window as unknown as { __ptQuiz?: unknown }).__ptQuiz = {
      correct: quiz.questions.map((q) => q.correctIndex),
    };
  }

  // Desktop (≥1024px): answering happens in the rail while the stage
  // holds the run's end state. Mobile markup below is untouched.
  if (isDesktopViewport()) {
    root.classList.add("view-dt");
    root.innerHTML = desktopShellHtml(
      quizStageHtml(marker, opts.recap),
      `<div class="rail-head">
        <h2>Did you listen?</h2>
        <p class="progress-line">${escapeHtml(marker.title)} · both questions correct to conquer ·
          ${badgeHtml(quiz.source, quiz.modelNote)}</p>
      </div>
      <div class="rail-fill">
        ${quizQuestionsHtml(quiz)}
        <p class="error" id="quiz-error" role="alert"></p>
      </div>
      <div class="btn-row rail-actions"><button class="btn" id="quiz-submit">Answer</button></div>`,
      "dt-quiz",
    );
  } else {
  root.innerHTML = `<div class="panel">
    <h2>Did you listen?</h2>
    <p class="progress-line">${escapeHtml(marker.title)} · both questions correct to conquer ·
      ${badgeHtml(quiz.source, quiz.modelNote)}</p>
    ${quizQuestionsHtml(quiz)}
    <p class="error" id="quiz-error" role="alert"></p>
    <div class="btn-row"><button class="btn" id="quiz-submit">Answer</button></div>
  </div>`;
  }

  const error = root.querySelector("#quiz-error") as HTMLElement;

  root.querySelectorAll(".quiz-opts button").forEach((b) => {
    b.addEventListener("click", () => {
      if (submitted) return;
      const qi = Number((b as HTMLElement).dataset.q);
      const oi = Number((b as HTMLElement).dataset.o);
      picked[qi] = oi;
      root
        .querySelectorAll(`.quiz-opts button[data-q="${qi}"]`)
        .forEach((x) => x.classList.remove("picked"));
      b.classList.add("picked");
      error.textContent = "";
    });
  });

  root.querySelector("#quiz-submit")!.addEventListener("click", () => {
    if (submitted) return;
    if (picked.some((p) => p === null)) {
      error.textContent = "Answer both questions first.";
      return;
    }
    submitted = true;
    const answers: QuizAnswers = { picked: picked as number[] };
    const pass = gradeQuiz(quiz, answers);
    // Reveal correct answers.
    quiz.questions.forEach((q, qi) => {
      root
        .querySelectorAll(`.quiz-opts button[data-q="${qi}"]`)
        .forEach((x) => {
          const el = x as HTMLButtonElement;
          el.disabled = true;
          const oi = Number(el.dataset.o);
          if (oi === q.correctIndex) el.classList.add("right");
          else if (oi === picked[qi]) el.classList.add("wrong");
        });
    });
    const btn = root.querySelector("#quiz-submit") as HTMLButtonElement;
    if (pass) {
      btn.textContent = "Conquer the marker →";
      btn.addEventListener("click", onPass, { once: true });
    } else {
      error.textContent =
        "One wrong — you replay the WHOLE run, story and all. That is the point.";
      btn.textContent = "Replay the whole run";
      // Re-bless the narration element inside the replay tap (attached
      // first, so it runs before onFail mounts the run on this stack).
      btn.addEventListener("click", () => primeNarration(marker.id), {
        once: true,
      });
      btn.addEventListener("click", onFail, { once: true });
    }
  });
}
