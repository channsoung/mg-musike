import { create } from "zustand";
import { nativeEqualizer } from "../lib/api";
import { audioClock, videoEl } from "../player/player";

/**
 * The equalizer: ten sliders that turn ranges of the sound up or down (bass on the left, treble on the right), with
 * ready-made settings for common tastes.
 *
 * In a browser and the desktop app the sound runs through the Web Audio API's filters. The Android app hands the
 * same settings to the phone's own equalizer (MusikeEqualizerPlugin.java). The iPhone app plays through a native
 * player the page can't reach, so it has none.
 */

/** Centre of each band (Hz): the ISO octaves from deep bass to air. */
export const BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;
export const MAX_DB = 12;

export const PRESETS = {
  flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bass: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  treble: [0, 0, 0, 0, 0, 1, 2, 4, 5, 6],
  vocal: [-2, -2, -1, 1, 3, 4, 3, 1, 0, -1],
  rock: [4, 3, 2, 0, -1, -1, 1, 2, 3, 4],
  pop: [-1, 0, 2, 3, 4, 3, 1, 0, 0, -1],
  jazz: [3, 2, 1, 2, -1, -1, 0, 1, 2, 3],
  classical: [4, 3, 2, 1, 0, 0, 0, 2, 3, 4],
  electronic: [5, 4, 1, 0, -2, 1, 0, 1, 4, 5],
  speech: [-4, -3, -1, 1, 3, 4, 4, 2, 0, -2],
  smallSpeakers: [5, 4, 3, 2, 0, 0, 0, 0, -1, -2],
} as const satisfies Record<string, readonly number[]>;
export type Preset = keyof typeof PRESETS | "custom";

const KEY = "musike:equalizer";

interface Saved {
  on: boolean;
  preset: Preset;
  gains: number[];
}

const clampDb = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(-MAX_DB, Math.min(MAX_DB, Math.round(v))) : 0);

function read(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Saved>;
    const preset = typeof v.preset === "string" && (v.preset === "custom" || v.preset in PRESETS) ? v.preset : "flat";
    const gains = Array.isArray(v.gains) && v.gains.length === BANDS.length ? v.gains.map(clampDb) : [...PRESETS.flat];
    return { on: v.on === true, preset, gains };
  } catch {
    return { on: false, preset: "flat", gains: [...PRESETS.flat] };
  }
}

// Web Audio: the media elements' sound runs through a chain of filters. Built the first time it's needed (and only
// then: once an element is routed into an AudioContext it can't leave it).
const webAudioPossible = typeof AudioContext !== "undefined" && audioClock instanceof HTMLMediaElement;
let ctx: AudioContext | null = null;
let filters: BiquadFilterNode[] = [];
/** The end of the chain, before the speakers: stores/remix.ts routes it through its effects. */
let tail: GainNode | null = null;

function buildGraph(): boolean {
  if (ctx) return true;
  if (!webAudioPossible) return false;
  try {
    ctx = new AudioContext();
    filters = BANDS.map((freq, i) => {
      const f = ctx!.createBiquadFilter();
      f.type = i === 0 ? "lowshelf" : i === BANDS.length - 1 ? "highshelf" : "peaking";
      f.frequency.value = freq;
      f.Q.value = 1.1;
      f.gain.value = 0;
      return f;
    });
    filters.slice(0, -1).forEach((f, i) => f.connect(filters[i + 1]!));
    tail = ctx.createGain();
    filters[filters.length - 1]!.connect(tail);
    tail.connect(ctx.destination);
    for (const el of [audioClock, videoEl]) ctx.createMediaElementSource(el).connect(filters[0]!);
    // A context started without a tap stays suspended (and silent): wake it whenever playback starts.
    for (const el of [audioClock, videoEl]) el.addEventListener("play", () => void ctx?.resume());
    void ctx.resume();
    return true;
  } catch {
    ctx = null;
    return false;
  }
}

/**
 * The Web Audio chain for other effects (the remix sheet), built on first use: null where there is none. Not on
 * Android: there the sound comes straight from YouTube's servers, and a cross-origin stream run through Web Audio
 * plays as silence, so the phone's own effects are used instead.
 */
export function audioGraph(): { ctx: AudioContext; tail: GainNode } | null {
  if (nativeEqualizer || !buildGraph() || !ctx || !tail) return null;
  return { ctx, tail };
}
export const effectsAvailable = !nativeEqualizer && webAudioPossible;

/** Whether this build can shape the sound. */
export const equalizerAvailable = !!nativeEqualizer || webAudioPossible;

interface EqualizerState extends Saved {
  setOn(on: boolean): void;
  setPreset(preset: Exclude<Preset, "custom">): void;
  setGain(band: number, db: number): void;
}

function persist(s: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ on: s.on, preset: s.preset, gains: s.gains }));
  } catch {
    /* this session only */
  }
}

function apply(s: Saved) {
  const gains = s.on ? s.gains : BANDS.map(() => 0);
  if (nativeEqualizer) {
    void nativeEqualizer.apply({ enabled: s.on, bands: [...BANDS], gains }).catch(() => {});
    return;
  }
  if (!ctx && !s.on) return;
  if (!buildGraph()) return;
  const now = ctx!.currentTime;
  filters.forEach((f, i) => f.gain.setTargetAtTime(gains[i] ?? 0, now, 0.05));
}

export const useEqualizer = create<EqualizerState>((set, get) => ({
  ...read(),
  setOn: (on) => {
    set({ on });
    persist(get());
    apply(get());
  },
  setPreset: (preset) => {
    set({ preset, gains: [...PRESETS[preset]], on: true });
    persist(get());
    apply(get());
  },
  setGain: (band, db) => {
    const gains = get().gains.slice();
    gains[band] = clampDb(db);
    set({ gains, preset: "custom", on: true });
    persist(get());
    apply(get());
  },
}));

// A saved equalizer comes back on: right away on Android; in a browser at the first play (an AudioContext made before
// any tap would start silent).
if (useEqualizer.getState().on) {
  if (nativeEqualizer) apply(useEqualizer.getState());
  else if (webAudioPossible) {
    const start = () => {
      if (useEqualizer.getState().on) apply(useEqualizer.getState());
    };
    audioClock.addEventListener("play", start, { once: true });
    videoEl.addEventListener("play", start, { once: true });
  }
}
