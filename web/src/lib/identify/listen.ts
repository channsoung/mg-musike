import { SAMPLE_RATE } from "./signature";

/** The iPhone app's native audio bridge (absent elsewhere). */
const iosAudio = (globalThis as { webkit?: { messageHandlers?: { musikeAudio?: { postMessage(m: unknown): void } } } }).webkit?.messageHandlers
  ?.musikeAudio;

/**
 * Records the microphone as raw samples (not a compressed file), and hands them over at 16 kHz mono for the signature.
 * Echo cancellation, noise suppression and automatic gain are off: they are made for voices and smear music.
 */
export class Listener {
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private node: ScriptProcessorNode | null = null;
  private chunks: Float32Array[] = [];
  private rate = 48000;

  async start(): Promise<void> {
    if (iosAudio) {
      // The iPhone app's audio session is playback-only (MusikeAudio.swift): switch it to recording first.
      iosAudio.postMessage({ cmd: "record" });
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error("No microphone access here."), { name: "NotAllowedError" });
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    });
    const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.context = new Context();
    await this.context.resume();
    this.rate = this.context.sampleRate;
    const source = this.context.createMediaStreamSource(this.stream);
    // ScriptProcessor is old but works in every web view (AudioWorklet needs a separate module file).
    this.node = this.context.createScriptProcessor(4096, 1, 1);
    this.node.onaudioprocess = (e) => this.chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    source.connect(this.node);
    // Connected to the output (silently: it writes nothing) or some browsers never run it.
    this.node.connect(this.context.destination);
  }

  /** Seconds recorded so far. */
  get seconds(): number {
    return this.chunks.reduce((n, c) => n + c.length, 0) / this.rate;
  }

  /** Loudness of the last bit recorded, 0…1, for the listening animation. */
  get level(): number {
    const last = this.chunks[this.chunks.length - 1];
    if (!last) return 0;
    let sum = 0;
    for (const v of last) sum += v * v;
    return Math.min(1, Math.sqrt(sum / last.length) * 4);
  }

  /** Everything recorded so far, as 16 kHz mono 16-bit samples (the last `maxSeconds` only). */
  samples(maxSeconds = 12): Int16Array {
    const total = this.chunks.reduce((n, c) => n + c.length, 0);
    const keep = Math.min(total, Math.round(maxSeconds * this.rate));
    const input = new Float32Array(keep);
    let at = keep;
    for (let i = this.chunks.length - 1; i >= 0 && at > 0; i--) {
      const c = this.chunks[i];
      const take = Math.min(c.length, at);
      input.set(c.subarray(c.length - take), at - take);
      at -= take;
    }
    return resample(input, this.rate);
  }

  stop() {
    this.node?.disconnect();
    if (this.node) this.node.onaudioprocess = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.context?.close().catch(() => {});
    this.node = null;
    this.stream = null;
    this.context = null;
    iosAudio?.postMessage({ cmd: "recordDone" });
  }
}

/**
 * Resamples to 16 kHz with a windowed-sinc low-pass (cut just under 8 kHz), so higher sounds don't fold back into the
 * frequencies the signature looks at.
 */
export function resample(input: Float32Array, rate: number): Int16Array {
  const ratio = rate / SAMPLE_RATE;
  const length = Math.floor(input.length / ratio);
  const out = new Int16Array(length);
  const cutoff = Math.min(1, 1 / ratio) * 0.95; // relative to the input's Nyquist frequency
  const reach = Math.ceil(12 * Math.max(1, ratio)); // input samples on each side
  const taps = 2 * reach + 1;

  // The filter only depends on where between two input samples an output sample falls: precomputed for 64 such
  // positions (and normalised), so the loop below is just multiply-and-add.
  const PHASES = 64;
  const kernels = new Float32Array(PHASES * taps);
  for (let p = 0; p < PHASES; p++) {
    const frac = p / PHASES;
    let total = 0;
    for (let k = 0; k < taps; k++) {
      const x = k - reach - frac;
      const t = x * cutoff;
      const sinc = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
      const w = sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / (reach + 1)));
      kernels[p * taps + k] = w;
      total += w;
    }
    for (let k = 0; k < taps; k++) kernels[p * taps + k] /= total;
  }

  for (let i = 0; i < length; i++) {
    const center = i * ratio;
    const base = Math.floor(center);
    const phase = Math.min(PHASES - 1, Math.round((center - base) * PHASES));
    const kernel = phase * taps;
    const first = base - reach;
    let sum = 0;
    for (let k = 0; k < taps; k++) {
      const n = first + k;
      if (n >= 0 && n < input.length) sum += input[n] * kernels[kernel + k];
    }
    const v = Math.round(sum * 32767);
    out[i] = v > 32767 ? 32767 : v < -32768 ? -32768 : v;
  }
  return out;
}
