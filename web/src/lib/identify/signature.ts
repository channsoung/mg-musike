/**
 * Shazam's audio fingerprint ("signature"), made on the device from 16 kHz mono audio.
 *
 * A TypeScript port of the open-source SongRec (Rust, GPL-3.0) and ShazamIO (Python, MIT) signature generators, which
 * reverse-engineered the format the Shazam app sends. The audio itself never leaves the phone: only these few hundred
 * spectral peaks do.
 *
 * Every 128 samples (8 ms) the last 2048 samples go through a windowed FFT; peaks that stand out from their neighbours
 * in frequency and in time are kept, sorted into four frequency bands, and packed in Shazam's binary layout.
 */

export const SAMPLE_RATE = 16000;
const FFT_SIZE = 2048;
const BINS = FFT_SIZE / 2 + 1; // 1025
const RING = 256;

enum Band {
  B250_520 = 0,
  B520_1450 = 1,
  B1450_3500 = 2,
  B3500_5500 = 3,
}

interface Peak {
  fftPass: number;
  magnitude: number;
  bin: number;
}

// numpy.hanning(2050)[1:-1]: a Hann window without its zero ends.
const WINDOW = Float64Array.from({ length: FFT_SIZE }, (_, n) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (n + 1)) / (FFT_SIZE + 1)));

// Radix-2 FFT tables for 2048 points.
const BITS = Math.log2(FFT_SIZE);
const REVERSED = Uint16Array.from({ length: FFT_SIZE }, (_, i) => {
  let r = 0;
  for (let b = 0; b < BITS; b++) r = (r << 1) | ((i >> b) & 1);
  return r;
});
const COS = Float64Array.from({ length: FFT_SIZE / 2 }, (_, i) => Math.cos((-2 * Math.PI * i) / FFT_SIZE));
const SIN = Float64Array.from({ length: FFT_SIZE / 2 }, (_, i) => Math.sin((-2 * Math.PI * i) / FFT_SIZE));

/** Power spectrum of a real 2048-sample frame: (re² + im²) / 2^17, floored at 1e-10 (as numpy's rfft path does). */
function powerSpectrum(frame: Float64Array, re: Float64Array, im: Float64Array, out: Float64Array) {
  for (let i = 0; i < FFT_SIZE; i++) {
    re[REVERSED[i]] = frame[i];
    im[REVERSED[i]] = 0;
  }
  for (let size = 2; size <= FFT_SIZE; size <<= 1) {
    const half = size >> 1;
    const step = FFT_SIZE / size;
    for (let start = 0; start < FFT_SIZE; start += size) {
      for (let j = 0; j < half; j++) {
        const k = j * step;
        const a = start + j;
        const b = a + half;
        const tr = re[b] * COS[k] - im[b] * SIN[k];
        const ti = re[b] * SIN[k] + im[b] * COS[k];
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
  for (let i = 0; i < BINS; i++) out[i] = Math.max((re[i] * re[i] + im[i] * im[i]) / (1 << 17), 1e-10);
}

const mod = (n: number, m: number) => ((n % m) + m) % m;
const NEIGHBOURS = [-10, -7, -4, -3, 1, 2, 5, 8];
const OTHER_FFTS = [-53, -45, 165, 172, 179, 186, 193, 200, 214, 221, 228, 235, 242, 249];

/** Peaks of 16 kHz mono samples (−32768…32767), and how many samples they came from. */
function findPeaks(samples: Int16Array): Map<Band, Peak[]> {
  const ring = new Float64Array(FFT_SIZE);
  let ringPos = 0;
  const ffts = Array.from({ length: RING }, () => new Float64Array(BINS));
  let fftPos = 0;
  const spread = Array.from({ length: RING }, () => new Float64Array(BINS));
  let spreadPos = 0;
  let spreadWritten = 0;

  const frame = new Float64Array(FFT_SIZE);
  const re = new Float64Array(FFT_SIZE);
  const im = new Float64Array(FFT_SIZE);
  const bands = new Map<Band, Peak[]>();

  for (let chunk = 0; chunk + 128 <= samples.length; chunk += 128) {
    // FFT of the latest 2048 samples, oldest first, windowed.
    ring.set(samples.subarray(chunk, chunk + 128), ringPos);
    ringPos = (ringPos + 128) % FFT_SIZE;
    const tail = FFT_SIZE - ringPos;
    for (let i = 0; i < tail; i++) frame[i] = ring[ringPos + i] * WINDOW[i];
    for (let i = tail; i < FFT_SIZE; i++) frame[i] = ring[i - tail] * WINDOW[i];
    const fft = ffts[fftPos];
    powerSpectrum(frame, re, im, fft);
    fftPos = (fftPos + 1) % RING;

    // Spread peaks across neighbouring frequencies, and back in time over the last few FFTs.
    const next = spread[spreadPos];
    next.set(fft);
    const back1 = spread[mod(spreadPos - 1, RING)];
    const back3 = spread[mod(spreadPos - 3, RING)];
    const back6 = spread[mod(spreadPos - 6, RING)];
    for (let p = 0; p < BINS; p++) {
      if (p < BINS - 2) next[p] = Math.max(next[p], next[p + 1], next[p + 2]);
      let max = next[p];
      if (back1[p] > max) max = back1[p];
      back1[p] = max;
      if (back3[p] > max) max = back3[p];
      back3[p] = max;
      if (back6[p] > max) max = back6[p];
      back6[p] = max;
    }
    spreadPos = (spreadPos + 1) % RING;
    spreadWritten++;

    if (spreadWritten < 46) continue;

    // Peaks of the FFT 46 passes ago, compared with the spread spectra around it.
    const f46 = ffts[mod(fftPos - 46, RING)];
    const f49 = spread[mod(spreadPos - 49, RING)];
    for (let bin = 10; bin < 1015; bin++) {
      const v = f46[bin];
      if (v < 1 / 64 || v < f49[bin - 1]) continue;
      let around = 0;
      for (const n of NEIGHBOURS) around = Math.max(f49[bin + n], around);
      if (v <= around) continue;
      for (const o of OTHER_FFTS) around = Math.max(spread[mod(spreadPos + o, RING)][bin - 1], around);
      if (v <= around) continue;

      const level = (x: number) => Math.log(Math.max(1 / 64, x)) * 1477.3 + 6144;
      const magnitude = level(v);
      const before = level(f46[bin - 1]);
      const after = level(f46[bin + 1]);
      const variation1 = magnitude * 2 - before - after;
      if (variation1 <= 0) continue;
      const variation2 = ((after - before) * 32) / variation1;
      const corrected = bin * 64 + variation2;
      const hz = corrected * (SAMPLE_RATE / 2 / 1024 / 64);
      const band =
        hz > 250 && hz < 520
          ? Band.B250_520
          : hz > 520 && hz < 1450
            ? Band.B520_1450
            : hz > 1450 && hz < 3500
              ? Band.B1450_3500
              : hz > 3500 && hz <= 5500
                ? Band.B3500_5500
                : null;
      if (band === null) continue;
      const list = bands.get(band) ?? [];
      list.push({ fftPass: spreadWritten - 46, magnitude: Math.trunc(magnitude), bin: Math.trunc(corrected) });
      bands.set(band, list);
    }
  }
  return bands;
}

// CRC-32 (zlib's), for the signature header.
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

class Writer {
  private bytes: number[] = [];
  u8(v: number) {
    this.bytes.push(v & 0xff);
  }
  u16(v: number) {
    this.u8(v);
    this.u8(v >>> 8);
  }
  u32(v: number) {
    this.u16(v & 0xffff);
    this.u16(v >>> 16);
  }
  put(other: Uint8Array) {
    for (const b of other) this.bytes.push(b);
  }
  get length() {
    return this.bytes.length;
  }
  done() {
    return Uint8Array.from(this.bytes);
  }
}

/** Shazam's binary signature for the peaks of `sampleCount` samples. */
function encode(bands: Map<Band, Peak[]>, sampleCount: number): Uint8Array {
  const contents = new Writer();
  for (const band of [...bands.keys()].sort((a, b) => a - b)) {
    const peaks = new Writer();
    let pass = 0;
    for (const peak of bands.get(band)!) {
      if (peak.fftPass - pass >= 255) {
        peaks.u8(0xff);
        peaks.u32(peak.fftPass);
        pass = peak.fftPass;
      }
      peaks.u8(peak.fftPass - pass);
      peaks.u16(peak.magnitude);
      peaks.u16(peak.bin);
      pass = peak.fftPass;
    }
    contents.u32(0x60030040 + band);
    contents.u32(peaks.length);
    contents.put(peaks.done());
    for (let i = 0; i < mod(-peaks.length, 4); i++) contents.u8(0);
  }
  const body = contents.done();

  const all = new Writer();
  // 48-byte header; the CRC (bytes 4–7) is filled in once the rest is known.
  all.u32(0xcafe2580); // magic
  all.u32(0); // crc32
  all.u32(body.length + 8); // size minus header
  all.u32(0x94119c00); // magic
  all.u32(0);
  all.u32(0);
  all.u32(0);
  all.u32(3 << 27); // sample rate id: 16000 Hz
  all.u32(0);
  all.u32(0);
  all.u32(Math.trunc(sampleCount + SAMPLE_RATE * 0.24));
  all.u32((15 << 19) + 0x40000);
  all.u32(0x40000000);
  all.u32(body.length + 8);
  all.put(body);
  const out = all.done();
  const crc = crc32(out.subarray(8));
  new DataView(out.buffer).setUint32(4, crc, true);
  return out;
}

export interface Signature {
  /** "data:audio/vnd.shazam.sig;base64,…" */
  uri: string;
  /** Length of the audio it was made from. */
  sampleMs: number;
}

/** The signature of 16 kHz mono audio (Shazam reads up to about 12 seconds). */
export function makeSignature(samples: Int16Array): Signature {
  const used = samples.length - (samples.length % 128);
  const bytes = encode(findPeaks(samples.subarray(0, used)), used);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { uri: `data:audio/vnd.shazam.sig;base64,${btoa(binary)}`, sampleMs: Math.round((used / SAMPLE_RATE) * 1000) };
}
