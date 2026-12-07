import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { lyricsFor, type Lyrics } from "../../../server/src/lyrics";
import { romanizeLines, translateLines, type Translated } from "../../../server/src/translate";
import { getLang } from "../i18n";
import type { DownloadEntry, DownloadProgress, Downloader } from "../lib/apiTypes";
import type { Track } from "../lib/types";
import { forgetUrl, resolveAudio } from "./streams";

/**
 * Offline downloads on Android. The native side (MusikeDownloadPlugin.java) writes the files into the app's private
 * storage; this module decides what to save and keeps the index, downloads.json, next to the library:
 *
 *   downloads/<id>.m4a (or .webm)   the audio exactly as YouTube serves it, not re-encoded
 *   downloads/<id>.jpg              the cover
 *   downloads.json                  { [id]: { track, file, art?, size, at, lyrics } }
 *
 * A downloaded track plays from its file (see streamSource in native/api.ts) and keeps its lyrics, so both work with
 * no connection.
 */

interface DownloadPlugin {
  download(options: { id: string; url: string; path: string; ranged?: boolean }): Promise<{ size: number }>;
  /** keep: true pauses (the partial file stays, to resume later); otherwise the download is discarded. */
  cancel(options: { id: string; keep?: boolean }): Promise<void>;
  addListener(
    event: "progress",
    fn: (e: { id: string; done: number; total: number }) => void,
  ): Promise<PluginListenerHandle>;
}

const Native = registerPlugin<DownloadPlugin>("MusikeDownload");

interface Stored {
  track: Track;
  file: string;
  art?: string;
  size: number;
  at: number;
  lyrics: Lyrics | null;
  /** Loudness relative to YouTube's reference (dB), for volume levelling offline. */
  loudness?: number;
  /** The lyrics translated ("translate:<language>") and romanized ("romanize", pinyin for Chinese), for offline. */
  extras?: Record<string, Translated>;
}

const INDEX = "downloads.json";
const INDEX_TMP = "downloads.tmp.json";
const DIR = "downloads";
const data = { directory: Directory.Data } as const;

let index: Record<string, Stored> = {};
/** File URLs the web view can load, by path. */
const srcs = new Map<string, string>();

async function srcOf(path: string): Promise<string> {
  let src = srcs.get(path);
  if (!src) {
    const { uri } = await Filesystem.getUri({ path, ...data });
    src = Capacitor.convertFileSrc(uri);
    srcs.set(path, src);
  }
  return src;
}

async function readIndex(name: string): Promise<Record<string, Stored> | null> {
  try {
    const { data: text } = await Filesystem.readFile({ path: name, ...data, encoding: Encoding.UTF8 });
    const parsed = JSON.parse(typeof text === "string" ? text : await text.text()) as Record<string, Stored>;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

const loaded: Promise<void> = (async () => {
  index = (await readIndex(INDEX)) ?? (await readIndex(INDEX_TMP)) ?? {};
})();

/** Written to a temp file first, then swapped in, like the library. */
let writing = Promise.resolve();
function saveIndex(): Promise<void> {
  const json = JSON.stringify(index);
  writing = writing
    .catch(() => {})
    .then(async () => {
      await Filesystem.writeFile({ path: INDEX_TMP, data: json, ...data, encoding: Encoding.UTF8 });
      await Filesystem.deleteFile({ path: INDEX, ...data }).catch(() => {});
      await Filesystem.rename({ from: INDEX_TMP, to: INDEX, directory: Directory.Data, toDirectory: Directory.Data });
    });
  return writing;
}

async function entryOf(s: Stored): Promise<DownloadEntry> {
  return { track: s.track, size: s.size, at: s.at, artSrc: s.art ? await srcOf(s.art) : undefined };
}

/** The local file to play for a track, or null when it isn't downloaded. */
export async function localSource(id: string): Promise<string | null> {
  await loaded;
  const s = index[id];
  if (!s) return null;
  // The iPhone plays through its native player (lib/audio.ts), which wants the file itself, not the web view's
  // address for it; Android's player is the web view's own <audio>.
  if (Capacitor.getPlatform() === "ios") return (await Filesystem.getUri({ path: s.file, ...data })).uri;
  return srcOf(s.file);
}

/** The saved cover of a downloaded track, as a web view address; null when there is none. */
export async function localArtwork(id: string): Promise<string | null> {
  await loaded;
  const art = index[id]?.art;
  return art ? srcOf(art) : null;
}

/** The saved lyrics of a downloaded track; undefined when it isn't downloaded. */
/** A downloaded track's loudness (dB, relative to YouTube's reference), saved with it; null when unknown. */
export function savedLoudness(id: string): number | null {
  return index[id]?.loudness ?? null;
}

export async function localLyrics(id: string): Promise<Lyrics | null | undefined> {
  await loaded;
  return index[id] ? index[id].lyrics : undefined;
}

// Translations and romanizations of downloaded lyrics: saved with the download, so they show offline too. The lyrics
// view asks by the lines themselves (components/Lyrics.tsx), so a saved one is found by its lines.

/** The lines the lyrics view translates: the synced lines' text, or the plain text line by line. */
const textsOf = (l: Lyrics | null): string[] => (l?.synced ? l.synced.map((x) => x.text) : l?.plain ? l.plain.split(/\r?\n/) : []);
const extraKey = (kind: "translate" | "romanize", to: string) => (kind === "translate" ? `translate:${to}` : "romanize");
const sameLines = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
/** Worth romanizing: some letter outside the Latin alphabet. */
const nonLatin = (texts: string[]) => texts.some((t) => [...t].some((c) => /\p{L}/u.test(c) && !/\p{Script=Latin}/u.test(c)));

/** A saved translation (or romanization) of these lines, from a downloaded track; null when there is none. */
export async function savedExtra(kind: "translate" | "romanize", to: string, lines: string[]): Promise<Translated | null> {
  await loaded;
  const key = extraKey(kind, to);
  for (const s of Object.values(index)) {
    const hit = s.extras?.[key];
    if (hit && sameLines(textsOf(s.lyrics), lines)) return hit;
  }
  return null;
}

/** Keeps a translation made online with every downloaded track whose lyrics are these lines. */
export async function keepExtra(kind: "translate" | "romanize", to: string, lines: string[], value: Translated): Promise<void> {
  await loaded;
  const key = extraKey(kind, to);
  let changed = false;
  for (const s of Object.values(index)) {
    if (s.extras?.[key] || !sameLines(textsOf(s.lyrics), lines)) continue;
    s.extras = { ...s.extras, [key]: value };
    changed = true;
  }
  if (changed) await saveIndex();
}

/** The language lyrics are translated into: Settings' choice, or the app's language. */
function translateTo(): string {
  try {
    const look = JSON.parse(localStorage.getItem("musike:look") ?? "{}") as { lyricTranslateTo?: unknown };
    if (typeof look.lyricTranslateTo === "string" && look.lyricTranslateTo) return look.lyricTranslateTo;
  } catch {
    /* the app's language */
  }
  return getLang();
}

/** At download: the lyrics' translation, and their romanization when they aren't in Latin letters. */
async function extrasFor(lyrics: Lyrics | null): Promise<Record<string, Translated> | undefined> {
  const texts = textsOf(lyrics);
  if (!texts.some((t) => t.trim())) return undefined;
  const to = translateTo();
  const [translated, romanized] = await Promise.all([
    translateLines(texts, to).catch(() => null),
    nonLatin(texts) ? romanizeLines(texts).catch(() => null) : Promise.resolve(null),
  ]);
  const out: Record<string, Translated> = {};
  if (translated) out[extraKey("translate", to)] = translated;
  if (romanized) out[extraKey("romanize", "")] = romanized;
  return Object.keys(out).length ? out : undefined;
}

// Progress events from the native side, routed to whoever started that download.
const listeners = new Map<string, (p: DownloadProgress) => void>();
let subscribed: Promise<unknown> | null = null;
function subscribe() {
  subscribed ??= Native.addListener("progress", (e) => listeners.get(e.id)?.({ done: e.done, total: e.total }));
  return subscribed;
}

const cancelled = new Set<string>();
const paused = new Set<string>();
/** The error name of a download that was paused (not failed, not cancelled). */
export const PAUSED = "PausedError";

async function fetchAudio(track: Track, onProgress: (p: DownloadProgress) => void): Promise<{ path: string; size: number; loudness?: number }> {
  await subscribe();
  listeners.set(track.id, onProgress);
  try {
    // A link can expire or be refused partway through; a fresh one resumes from the bytes already saved.
    for (let attempt = 0; ; attempt++) {
      const stream = await resolveAudio(track.id);
      // Paused while its address was being looked up: the native side never started, so stop here.
      if (paused.has(track.id)) throw new DOMException("Paused", PAUSED);
      const path = `${DIR}/${track.id}.${stream.mime === "audio/webm" ? "webm" : "m4a"}`;
      try {
        const { size } = await Native.download({ id: track.id, url: stream.url, path, ranged: true });
        return { path, size, loudness: stream.loudness };
      } catch (e) {
        const code = (e as { code?: string }).code ?? "";
        if (code === "PAUSED" || paused.has(track.id)) throw new DOMException("Paused", PAUSED);
        if (cancelled.has(track.id) || code === "CANCELLED") throw new DOMException("Cancelled", "AbortError");
        if (attempt >= 2 || !code.startsWith("HTTP_4")) throw e;
        forgetUrl(stream.url);
      }
    }
  } finally {
    listeners.delete(track.id);
  }
}

async function fetchArt(track: Track): Promise<{ path: string; size: number } | null> {
  const url = track.art || track.thumb;
  if (!url) return null;
  const path = `${DIR}/${track.id}.jpg`;
  try {
    const { size } = await Native.download({ id: `${track.id}:art`, url, path });
    return { path, size };
  } catch {
    return null;
  }
}

async function removeFiles(s: Stored) {
  for (const path of [s.file, s.art]) {
    if (path) await Filesystem.deleteFile({ path, ...data }).catch(() => {});
  }
}

export const nativeDownloader: Downloader = {
  async list() {
    await loaded;
    const entries = await Promise.all(Object.values(index).map(entryOf));
    return entries.sort((a, b) => b.at - a.at);
  },

  async download(track, onProgress) {
    await loaded;
    cancelled.delete(track.id);
    paused.delete(track.id);
    const existing = index[track.id];
    if (existing) return entryOf(existing);
    const audio = await fetchAudio(track, onProgress);
    if (cancelled.has(track.id)) {
      await Filesystem.deleteFile({ path: audio.path, ...data }).catch(() => {});
      throw new DOMException("Cancelled", "AbortError");
    }
    const [art, lyrics] = await Promise.all([
      fetchArt(track),
      lyricsFor({ id: track.id, title: track.title, artist: track.artist, album: track.album, duration: track.duration }, getLang()).catch(
        () => null,
      ),
    ]);
    const extras = await extrasFor(lyrics).catch(() => undefined);
    const stored: Stored = {
      track,
      file: audio.path,
      art: art?.path,
      size: audio.size + (art?.size ?? 0),
      loudness: audio.loudness,
      at: Date.now(),
      lyrics,
      ...(extras ? { extras } : {}),
    };
    index[track.id] = stored;
    await saveIndex();
    return entryOf(stored);
  },

  cancel(id) {
    cancelled.add(id);
    paused.delete(id);
    void Native.cancel({ id });
    // A paused download has nothing running to cancel, only its partial file to throw away.
    for (const ext of ["m4a", "webm"]) void Filesystem.deleteFile({ path: `${DIR}/${id}.${ext}.part`, ...data }).catch(() => {});
  },

  pause(id) {
    paused.add(id);
    void Native.cancel({ id, keep: true });
  },

  async remove(id) {
    await loaded;
    const s = index[id];
    if (!s) return;
    delete index[id];
    await saveIndex();
    // A few seconds later: if it was playing, the player first moves over to the stream (stores/downloads.ts).
    setTimeout(() => void removeFiles(s), 4000);
  },
};
