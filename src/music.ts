/**
 * Procedural era music motifs via Web Audio — no audio files.
 * One motif family per theme; the quest arc escalates tempo across the chain.
 */
import type { EraTheme } from "./types.js";

export interface Motif {
  /** Frequencies in Hz, looped. */
  notes: number[];
  /** Beats per minute. */
  bpm: number;
  /** Oscillator timbre per era. */
  wave: OscillatorType;
}

const A = 220.0;
const step = (n: number): number => A * Math.pow(2, n / 12);

export const MOTIFS: Record<EraTheme, Motif> = {
  // Fife-and-drum-ish: bright pentatonic climb.
  "civil-war": {
    notes: [step(12), step(14), step(16), step(19), step(16), step(14), step(12), step(7)],
    bpm: 132,
    wave: "triangle",
  },
  // Bayou accordion-ish: minor sway with a low drone feel.
  bayou: {
    notes: [step(0), step(3), step(5), step(7), step(5), step(3), step(2), step(0)],
    bpm: 96,
    wave: "sawtooth",
  },
  // Highway twang: major-key road riff.
  modern: {
    notes: [step(5), step(5), step(9), step(7), step(5), step(2), step(0), step(2)],
    bpm: 120,
    wave: "square",
  },
};

export class MotifPlayer {
  private ctx: AudioContext | null = null;
  private timer: number | null = null;
  private stepIdx = 0;

  /** Start looping a motif; `energy` 1..N raises bpm along a quest arc. */
  start(era: EraTheme, energy = 1): void {
    this.stop();
    try {
      const Ctor: typeof AudioContext | undefined =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      if (this.ctx.state === "suspended") void this.ctx.resume();
      const motif = MOTIFS[era];
      const bpm = motif.bpm + Math.min(energy - 1, 4) * 8;
      const intervalMs = 60000 / bpm / 2;
      this.stepIdx = 0;
      this.timer = window.setInterval(() => this.pluck(motif), intervalMs);
    } catch {
      this.ctx = null;
    }
  }

  private pluck(motif: Motif): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = motif.wave;
    osc.frequency.value = motif.notes[this.stepIdx % motif.notes.length] ?? 220;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.08, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.3);
    this.stepIdx++;
  }

  stop(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }
}
