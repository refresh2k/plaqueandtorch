# Plaque & Torch — Marker text fits inside the plaque, and the plaque pops big like a tarot card (Nov 21, 2026)

## Goal
The inscription text sits inside the plaque face with nothing running past the edges, and tapping the plaque pops it big full-screen like the tarot cards. Deploy when done.

## Context (James, Nov 21, phone screenshot)
- Stop LA-04 (Baileys Dam, Pineville, bronze-portrait template): the title and body text run past the plaque's right edge and clip, and the text is small. James's direction: crop the marker images so the plaque is bigger, and pop it big like the tarot cards.

## Code facts (verified Nov 21)
- `src/views/plaque-view.ts` renders the inscription as real DOM text over a blank template image, positioned by a percentage box from `src/views/plaques.ts`. Bronze-portrait box: left 45.5%, top 21%, width 24.5%, height 54%. The other three: blue/brown-landscape left 26%, width 43.5%; green-hanging left 29%, width 35.5%.
- CSS (`src/style.css`): `.plaque-text` is absolute with `overflow-y: auto`, portrait font `clamp(11px, 1.9vw, 16px)`, landscape `clamp(13px, 2.6vw, 21px)`. No horizontal-overflow guard and no shrink-to-fit — long text can spill past the plaque face.
- Templates are 2048x1117/1143 with the plaque centered in a lot of dead white space, so the plaque renders small in the frame and the text box is small in absolute pixels. The box percentages were measured from the staged art, but the screenshot proves the bronze-portrait box does not sit inside the actual plaque face.
- No big-view affordance exists for the plaque. The tarot card focus (`.card-focus`: fixed inset 0, dim backdrop, big centered image, tap to dismiss) is the reference presentation.

## Steps
1. Safety snapshot first: commit the current tree before changing anything.
2. Crop all 4 template images so the plaque fills the frame — cut the dead space around the plaque, keep the aspect honest (no stretching). Then re-measure each template's text box against the cropped art and update `plaques.ts` so every box sits fully inside its plaque face. Verify the new boxes visually on all 4 templates.
3. Make the text fit the box: shrink-to-fit the inscription (measure against the box and reduce the font until it fits, with a sane floor) so no line runs past the plaque face horizontally. Text stays centered, gold/cream on the dark plaque, same styling. A long inscription must fit or scroll cleanly INSIDE the plaque — never spill outside it.
4. Big view: tapping the plaque opens it full-screen like the tarot card focus (fixed inset 0, dimmed backdrop, big plaque with the text still overlaid and fitted at the larger size, tap or X to dismiss). Unlike the tarot overlay's 2.6 s auto-dismiss, this one stays up until dismissed — reading takes time. The Play run and Back to map buttons stay reachable after dismissing.
5. Do NOT touch: the inscription text itself (marker data unchanged), fog.ts rules, camera/clusters/drawer, the runner engine/tuning, quiz logic, story text/TTS, cloud quest linking, Remote Config, the game's own App Check, marker sets, the plaque-step flow (read → play run → quiz), or the generation window (story + quiz prep run in the background while the player reads).
6. Tests: keep the baseline green; add tests — every template's box sits inside its plaque face; the longest seeded inscriptions fit without horizontal overflow at 390/320/desktop (including LA-04 Baileys Dam); big view opens and closes and keeps the text fitted; prep still completes. `tsc` clean, `npm run build` passes.
7. Headless verification (system Chrome) at 390px, 320px, desktop: render LA-04 plus the longest inscriptions on all 4 templates and confirm the text sits inside the plaque face with nothing clipped past any edge; open the big view and confirm the full-screen plaque with fitted, readable text; run the play flow once to confirm prep still completes. Zero console errors, zero overflow. Screenshots: `/tmp/plaque-text-fit-390.png`, `/tmp/plaque-text-fit-320.png`, `/tmp/plaque-text-fit-desktop.png`, plus big-view shots (visually inspect them).
8. Deploy hosting to `plaque-and-torch.web.app` when done.
9. Report: what changed (files), test count, headless results, deploy URL + live bundle hash, and deferred items listed explicitly.

## Baseline
159/159 tests green at commit `e909d84` (quota proofs run, Nov 21, 2026). This run starts AFTER the map-focus run finishes — same repo, shared files (style.css), sequential. It runs in parallel with the Booth interview queue (different repo).
