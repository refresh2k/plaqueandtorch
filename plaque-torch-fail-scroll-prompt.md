# Plaque & Torch — After a failed run, land on the retry button, not the panel top (Nov 22, 2026)

## Goal
When a run ends in failure (crash or short of stars), the page ends up scrolled to the BOTTOM of the run panel with the "Run it back" button on screen. Today it lands at the top of the panel and the button is off-screen. Deploy when done.

## Context (James, Nov 22, 00:58 CT, phone screenshot + report)
- James, verbatim: "And when I died it scrolled up to the top instead of showing the actual buttons to continue and try again. So it should definitely be scrolled to the bottom."
- His screenshot: the Fort Concho run panel after a crash — title, HUD ("11.0s / ~35s", "15/75 · 85% to pass"), the "Crashed — run it back ↓" hint, and the canvas. The retry button is nowhere on screen.

## Diagnosis (verified in code Nov 22)
- During a run, `src/run-focus.ts` holds the panel in fullscreen (or a fallback scroll-lock, class `run-focus-lock` on `<html>`).
- On failure, `failRun` in `src/views/game-view.ts` unhides the retry button, calls `releaseFocus()`, and synchronously calls `retryBtn.scrollIntoView({ block: "nearest" })`.
- `release()` exits fullscreen via `document.exitFullscreen()`, which is ASYNC: the scrollIntoView runs while the panel still fills the screen in fullscreen layout — the button is already "in view" there, so `block: "nearest"` scrolls nothing. When the fullscreen exit then completes, the browser restores the pre-run scroll position: the top of the panel. The scroll is not just mistimed, it is computed against the wrong layout and then overwritten.
- The pass path is unaffected (it leaves for the quiz view). `failRun` is the only end-of-run scroll.

## Steps
1. Safety snapshot first: commit the current tree before changing anything.
2. In `failRun` (and any shared helper it uses): release the run focus FIRST, and scroll only after the release has actually settled — wait for the fullscreen exit to complete (the `exitFullscreen()` promise / `fullscreenchange` event, with a bounded timeout fallback) or, in fallback mode where there is no fullscreen to exit, after the scroll-lock class is dropped and a frame has passed. Then scroll the retry button into view with `block: "end"` so the bottom of the panel (button row) is what lands on screen, per James's "scrolled to the bottom."
3. The scroll must fire exactly once per failure, must not fire if the view has already been cleaned up / navigated away, and must not break the retry flow (tapping "Run it back" re-engages focus as a gesture, as today).
4. Do NOT touch: run physics, scoring, narration, the quiz flow, fullscreen/fallback engagement at run start, or the map view's drawer scrolling.
5. Tests: in the run-focus / game-view test area, simulate a failed run in fullscreen mode with a deferred fullscreen exit — assert no scroll is attempted before the exit settles and the retry scroll fires after it, targeting the retry button with block "end"; simulate fallback mode — assert the scroll fires after the lock drops; assert a cleanup before settle produces no scroll. Keep the whole suite green from the starting HEAD. `tsc` clean, `npm run build` passes.
6. Headless verification (system Chrome) at 390px: start a run, force a crash (the test rig's game handle can drive state), and screenshot the settled page: the "Run it back" button is on screen at the bottom of the panel. Also fail by star shortfall at story end if the rig allows, same assertion. Zero console errors. Real-device fullscreen behavior varies — James's phone remains the final acceptance, as with all run-focus work.
7. Deploy hosting to `plaque-and-torch.web.app` when done.
8. Report: what changed (files), test count, headless results, deploy URL + live bundle hash, and deferred items listed explicitly.

## Baseline
HEAD at run start. Standalone run in the plaque-torch repo; serialize with the other queued P&T runs (quest-marker-focus, narration-chunks) — never two builders in one repo at once.
