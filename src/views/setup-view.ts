/**
 * On-device AI setup instructions — one page, linked from the starting-point
 * view. Copy follows the shared instructions draft: the same Chrome/Gemini
 * Nano setup steps as the sibling apps, plus the Plaque & Torch note (quiz
 * questions are written on-device when Nano is ready, cloud or marker-text
 * otherwise — the game plays the same either way). The status box at the
 * top runs the app's own Nano probe so the visitor sees their own state.
 */
import { checkNanoAvailability, type NanoReport } from "../nano.js";
import { escapeHtml } from "./common.js";

/** Plain-language status lines for the visitor's own probe result. */
export function setupStatusCopy(report: NanoReport): { title: string; body: string } {
  if (report.status === "available") {
    return {
      title: "Ready on this device.",
      body: "Chrome's built-in AI answered right here, so your quiz questions are written on this device.",
    };
  }
  if (report.status === "downloadable") {
    return {
      title: "Still downloading.",
      body: "The built-in model is still downloading in the background. Keep Chrome open a while, then come back to this page and check again.",
    };
  }
  if (report.api === "none") {
    return {
      title: "This browser doesn't have built-in AI.",
      body: "You're not in a Chrome that carries the built-in model — use Chrome 139 or newer on a desktop or laptop and work through the steps below. The game still works either way.",
    };
  }
  return {
    title: "Not available on this computer.",
    body: "Chrome is here but the built-in model can't run on this computer — usually the graphics or memory bar. On a laptop, try plugging in; Chrome can switch the model off while Battery Saver is on. The game still works: questions come from the cloud instead, or from the marker text itself.",
  };
}

function statusHtml(report: NanoReport): string {
  const copy = setupStatusCopy(report);
  return `<p class="setup-status-line"><strong>${escapeHtml(copy.title)}</strong> ${escapeHtml(copy.body)}</p>
    <p class="setup-status-detail">Technical detail: ${escapeHtml(report.detail)}</p>`;
}

export function mountSetup(root: HTMLElement, onBack: () => void): void {
  root.innerHTML = `<section class="setup-wrap">
    <div class="panel setup-panel">
      <button class="btn btn--ghost setup-back" id="setup-back" type="button">‹ Back to start</button>
      <h2>Set up Chrome's built-in AI</h2>
      <div class="setup-status" id="setup-status" role="status">
        <p class="setup-status-line">Checking this device…</p>
      </div>
      <h3>What this is</h3>
      <p>After each run, the game writes your two quiz questions right on your
      device, inside Chrome, using a small built-in model called Gemini Nano.
      Nothing about your run has to leave the device for that work. But Chrome
      doesn't ship the model ready to go — you switch it on once, and this
      page shows how.</p>
      <h3>What this changes in the game</h3>
      <p>If Nano isn't ready, the questions come from the cloud instead, and if
      neither is available the game makes them from the marker text itself. The
      game plays the same either way — setting up built-in AI just keeps the
      quiz on your device.</p>
      <h3>You need</h3>
      <p>Chrome on a desktop or laptop (Windows, Mac, Linux, or Chromebook),
      version 139 or newer. Built-in AI doesn't run in Chrome on a phone or
      tablet. Your computer needs a decent graphics card (more than 4&nbsp;GB
      of video memory) or 16&nbsp;GB of memory.</p>
      <h3>Steps</h3>
      <ol class="setup-steps">
        <li>Open Chrome and go to
          <code>chrome://flags/#prompt-api-for-gemini-nano-multimodal-input</code>.
          Set it to Enabled.</li>
        <li>Also enable
          <code>chrome://flags/#prompt-api-for-gemini-nano</code> and
          <code>chrome://flags/#optimization-guide-on-device-model</code>
          (pick “Enabled BypassPerfRequirement” for the last one if you see
          that option — it stops Chrome from quietly deciding your computer
          isn't good enough).</li>
        <li>Click Relaunch at the bottom of the flags page to restart
          Chrome.</li>
        <li>The model (about 2–4&nbsp;GB) downloads in the background. Give it
          10–30 minutes on a decent connection. You can hurry it along: go
          to <code>chrome://components</code>, find “Optimization Guide On
          Device Model”, and click “Check for update”. Keep Chrome open until
          it shows a version number instead of 0.0.0.0.</li>
        <li>Check it worked: open any page, press F12, and in the Console
          type <code>await LanguageModel.availability()</code> and press
          Enter. If it says “available”, you're done.</li>
      </ol>
      <h3>If it doesn't say “available”</h3>
      <ul class="setup-troubleshoot">
        <li><strong>“downloadable” or “downloading”</strong> — the model is
          still coming down. Wait a bit and check again.</li>
        <li><strong>“unavailable”</strong> — this computer can't run the model
          (usually the graphics/memory bar). The game still works — it just
          writes the quiz in the cloud instead, or from the marker text.</li>
        <li>On a laptop, plug in — Chrome can switch the model off while
          Battery Saver is on.</li>
      </ul>
    </div>
  </section>`;
  root.querySelector("#setup-back")?.addEventListener("click", onBack);
  const statusEl = root.querySelector("#setup-status");
  if (statusEl) {
    void checkNanoAvailability().then((report) => {
      statusEl.innerHTML = statusHtml(report);
    });
  }
}
