import { create } from "zustand";
import { setRemixRate } from "../player/player";
import { audioGraph, effectsAvailable } from "./equalizer";

/**
 * The remix sheet: speed (with the pitch following it, for slowed and nightcore, or not), reverb, bass boost and 8D,
 * with presets. Speed and pitch work everywhere; the effects run through Web Audio after the equalizer, so only in a
 * browser and the desktop app (see `audioGraph`).
 */

export type Reverb = "off" | "room" | "hall" | "cathedral";

export interface RemixSettings {
  speed: number;
  /** The pitch goes up and down with the speed (slowed, nightcore); off keeps the voice where it was. */
  pitchWithSpeed: boolean;
  reverb: Reverb;
  /** Bass boost in dB, 0 to 12. */
  bass: number;
  /** The sound circling your head. */
  eightD: boolean;
}

export const REMIX_PRESETS = {
  slowedReverb: { speed: 0.85, pitchWithSpeed: true, reverb: "hall", bass: 3, eightD: false },
  nightcore: { speed: 1.25, pitchWithSpeed: true, reverb: "off", bass: 2, eightD: false },
  spedUp: { speed: 1.15, pitchWithSpeed: true, reverb: "off", bass: 0, eightD: false },
  daycore: { speed: 0.8, pitchWithSpeed: true, reverb: "room", bass: 0, eightD: false },
  vaporwave: { speed: 0.75, pitchWithSpeed: true, reverb: "cathedral", bass: 4, eightD: false },
  eightD: { speed: 1, pitchWithSpeed: false, reverb: "room", bass: 0, eightD: true },
} as const satisfies Record<string, RemixSettings>;
export type RemixPreset = keyof typeof REMIX_PRESETS;

export const OFF: RemixSettings = { speed: 1, pitchWithSpeed: false, reverb: "off", bass: 0, eightD: false };

const KEY = "musike:remix";
const SECONDS: Record<Exclude<Reverb, "off">, number> = { room: 1.2, hall: 2.6, cathedral: 4.5 };
const WET: Record<Reverb, number> = { off: 0, room: 0.25, hall: 0.35, cathedral: 0.42 };

function read(): RemixSettings {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<RemixSettings> | null;
    if (!v) return OFF;
    return {
      speed: typeof v.speed === "number" ? Math.min(2, Math.max(0.5, v.speed)) : 1,
      pitchWithSpeed: v.pitchWithSpeed === true,
      reverb: v.reverb && v.reverb in WET ? v.reverb : "off",
      bass: typeof v.bass === "number" ? Math.min(12, Math.max(0, v.bass)) : 0,
      eightD: v.eightD === true,
    };
  } catch {
    return OFF;
  }
}

export const isOff = (s: RemixSettings) => s.speed === 1 && s.reverb === "off" && s.bass === 0 && !s.eightD;

// The effects: tail → dry + reverb → bass shelf → 8D panner → speakers. Built the first time an effect is used.
let fx: { ctx: AudioContext; dry: GainNode; wet: GainNode; convolver: ConvolverNode; bass: BiquadFilterNode; pan: StereoPannerNode; depth: GainNode } | null =
  null;
let impulseFor: Reverb = "off";

/** A made-up room: stereo noise fading away over `seconds`. */
function impulse(ctx: AudioContext, seconds: number): AudioBuffer {
  const length = Math.round(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 3);
  }
  return buffer;
}

function build() {
  if (fx) return fx;
  const graph = audioGraph();
  if (!graph) return null;
  const { ctx, tail } = graph;
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  const convolver = ctx.createConvolver();
  const bass = ctx.createBiquadFilter();
  bass.type = "lowshelf";
  bass.frequency.value = 120;
  const pan = ctx.createStereoPanner();
  // 8D: a slow wave moving the sound from ear to ear, once every ~8 seconds.
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.125;
  const depth = ctx.createGain();
  depth.gain.value = 0;
  lfo.connect(depth).connect(pan.pan);
  lfo.start();
  tail.disconnect();
  tail.connect(dry);
  tail.connect(convolver);
  convolver.connect(wet);
  dry.connect(bass);
  wet.connect(bass);
  bass.connect(pan).connect(ctx.destination);
  fx = { ctx, dry, wet, convolver, bass, pan, depth };
  return fx;
}

function applyFx(s: RemixSettings) {
  setRemixRate(s.speed, !s.pitchWithSpeed);
  if (!effectsAvailable) return;
  if (!fx && s.reverb === "off" && s.bass === 0 && !s.eightD) return;
  const f = build();
  if (!f) return;
  const now = f.ctx.currentTime;
  if (s.reverb !== "off" && impulseFor !== s.reverb) {
    f.convolver.buffer = impulse(f.ctx, SECONDS[s.reverb]);
    impulseFor = s.reverb;
  }
  f.wet.gain.setTargetAtTime(WET[s.reverb], now, 0.08);
  f.dry.gain.setTargetAtTime(1 - WET[s.reverb] * 0.5, now, 0.08);
  f.bass.gain.setTargetAtTime(s.bass, now, 0.08);
  f.depth.gain.setTargetAtTime(s.eightD ? 0.9 : 0, now, 0.2);
}

interface RemixState extends RemixSettings {
  preset: RemixPreset | null;
  set: (patch: Partial<RemixSettings>) => void;
  usePreset: (p: RemixPreset) => void;
  reset: () => void;
}

function persist(s: RemixSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ speed: s.speed, pitchWithSpeed: s.pitchWithSpeed, reverb: s.reverb, bass: s.bass, eightD: s.eightD }));
  } catch {
    /* this session only */
  }
}

export const useRemix = create<RemixState>((set, get) => ({
  ...read(),
  preset: null,
  set: (patch) => {
    set({ ...patch, preset: null });
    persist(get());
    applyFx(get());
  },
  usePreset: (preset) => {
    set({ ...REMIX_PRESETS[preset], preset });
    persist(get());
    applyFx(get());
  },
  reset: () => {
    set({ ...OFF, preset: null });
    persist(get());
    applyFx(get());
  },
}));

// A saved remix comes back: the speed now, the effects at the first play (Web Audio needs a tap to start).
{
  const s = useRemix.getState();
  if (!isOff(s)) {
    setRemixRate(s.speed, !s.pitchWithSpeed);
    if (effectsAvailable && (s.reverb !== "off" || s.bass > 0 || s.eightD)) {
      const start = () => applyFx(useRemix.getState());
      window.addEventListener("pointerdown", start, { once: true });
    }
  }
}
