/**
 * 18+ gate, same as the Booth: confirm an adult birthdate (computed
 * locally, never stored); under-18 exits to disney.com.
 */
import { ADULT_FLAG_KEY, MINOR_REDIRECT } from "../game-config.js";

export function hasGatePass(): boolean {
  try {
    return localStorage.getItem(ADULT_FLAG_KEY) === "1";
  } catch {
    return false;
  }
}

export function calcAgeYears(dateISO: string, nowMs = Date.now()): number {
  const [y, m, d] = dateISO.split("-").map(Number);
  if (!y || !m || !d) return -1;
  const now = new Date(nowMs);
  let age = now.getFullYear() - y;
  const month = now.getMonth() + 1;
  if (month < m || (month === m && now.getDate() < d)) age--;
  return age;
}

export function mountGate(root: HTMLElement, onPass: () => void): void {
  root.innerHTML = `<div class="gate-wrap">
    <h2>Plaque &amp; Torch is 18+</h2>
    <p>This game is for adults. Confirm your birthdate — it is checked on
    this device and never stored or sent anywhere.</p>
    <label class="field" for="gate-birth">Birthdate</label>
    <input type="date" id="gate-birth" max="2026-11-18" />
    <div class="btn-row" style="justify-content:center">
      <button class="btn" id="gate-confirm">Enter</button>
    </div>
    <p class="error" id="gate-error" role="alert"></p>
  </div>`;
  const input = root.querySelector("#gate-birth") as HTMLInputElement;
  const error = root.querySelector("#gate-error") as HTMLElement;
  root.querySelector("#gate-confirm")!.addEventListener("click", () => {
    const age = calcAgeYears(input.value);
    if (age < 0) {
      error.textContent = "Pick your birthdate to enter.";
      return;
    }
    if (age < 18) {
      window.location.href = MINOR_REDIRECT;
      return;
    }
    try {
      localStorage.setItem(ADULT_FLAG_KEY, "1");
    } catch {
      // Private mode: the gate still passes for this session.
    }
    onPass();
  });
}
