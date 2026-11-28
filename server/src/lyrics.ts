import { config } from "./config.js";
import { withClient } from "./search.js";
import type { Lang } from "./i18n.js";

/**
 * Lyrics for a track, time-synced where a source has them. Runs on the server and, in the Android app, on the phone.
 *
 * Sources, best first:
 * - LRCLIB (lrclib.net): free, no key, synced LRC for a large catalog. The exact lookup (title, artist, duration) is
 *   quick; its fuzzy search is slow, so it only runs when nothing else had synced lyrics.
 * - Unison (unison.betterlyrics.org): the Better Lyrics community's lyrics, keyed by the YouTube video, as LRC or TTML.
 * - YouTube Music's own Lyrics tab: plain text only, but it covers songs the others don't.
 */

export interface LyricLine {
  /** Seconds from the start of the track. */
  time: number;
  text: string;
}

export interface Lyrics {
  source: "LRCLIB" | "Unison" | "YouTube Music";
  /** Lines with their start times, or null when the source only has plain text. */
  synced: LyricLine[] | null;
  plain: string | null;
}

export interface LyricsQuery {
  id: string;
  title: string;
  artist: string;
  album?: string;
  /** Seconds; 0 when unknown. */
  duration: number;
}

const UA = "Musike (personal music player)";
const LRCLIB = "https://lrclib.net/api";
const UNISON = "https://unison.betterlyrics.org/lyrics";

// ------------------------------------------------------------------- parsing

/** "01:02.34", "1:02", "00:01:02.345" or "62.3s" to seconds; NaN when it's none of those. */
function toSeconds(stamp: string): number {
  const s = stamp.trim();
  if (s.endsWith("s") && !s.includes(":")) return Number(s.slice(0, -1));
  const parts = s.split(":").map(Number);
  if (parts.some((n) => Number.isNaN(n))) return Number.NaN;
  return parts.reduce((total, n) => total * 60 + n, 0);
}

/** LRC, including several stamps on one line and word timings (`<00:01.20>`), which are dropped. */
export function parseLrc(text: string): LyricLine[] {
  const lines: LyricLine[] = [];
  let offset = 0;
  for (const raw of text.split(/\r?\n/)) {
    const tag = /^\[offset:\s*([+-]?\d+)\]/i.exec(raw);
    if (tag) {
      offset = Number(tag[1]) / 1000;
      continue;
    }
    const stamps: number[] = [];
    let rest = raw;
    for (let m = /^\s*\[(\d+:\d+(?:[.:]\d+)?)\]/.exec(rest); m; m = /^\s*\[(\d+:\d+(?:[.:]\d+)?)\]/.exec(rest)) {
      // "[01:02:34]" in some files means minutes:seconds:hundredths.
      const parts = m[1].split(":");
      const stamp = parts.length === 3 && parts[2].length === 2 ? `${parts[0]}:${parts[1]}.${parts[2]}` : m[1];
      stamps.push(toSeconds(stamp));
      rest = rest.slice(m[0].length);
    }
    if (!stamps.length) continue;
    const words = rest.replace(/<\d+:\d+(?:\.\d+)?>/g, "").replace(/\s+/g, " ").trim();
    for (const time of stamps) if (!Number.isNaN(time)) lines.push({ time: Math.max(0, time - offset), text: words });
  }
  return lines.sort((a, b) => a.time - b.time);
}

const decodeEntities = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");

/** TTML as Unison serves it: one `<p begin=…>` per line, words in `<span>`s. Background vocals are left out. */
export function parseTtml(text: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const m of text.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)) {
    const begin = /\bbegin="([^"]+)"/.exec(m[1])?.[1];
    if (!begin) continue;
    // Background vocals: a span with nested word spans.
    const body = m[2].replace(/<span[^>]*x-bg[^>]*>(?:<span[^>]*>[^<]*<\/span>|[^<])*<\/span>/g, "");
    const words = decodeEntities(body.replace(/<br\s*\/?>/g, " ").replace(/<[^>]+>/g, ""))
      .replace(/\s+/g, " ")
      .trim();
    const time = toSeconds(begin);
    if (!Number.isNaN(time)) lines.push({ time, text: words });
  }
  return lines.sort((a, b) => a.time - b.time);
}

const usable = (lines: LyricLine[]) => (lines.filter((l) => l.text).length >= 2 ? lines : null);

// ------------------------------------------------------------------- what to search for

const NOISE =
  /\s*[([【]([^)\]】]*\b(official|video|audio|lyrics?|lyric video|mv|m\/v|hd|hq|4k|visuali[sz]er|explicit|clean|remaster(ed)?|live|color coded)\b[^)\]】]*)[)\]】]/gi;

/** Title and artist as a lyrics database would list them, from what YouTube shows. */
export function cleanQuery(q: LyricsQuery): { title: string; artist: string } {
  let artist = q.artist.split(",")[0].replace(/\s*-\s*Topic$/i, "").replace(/VEVO$/i, "").trim();
  let title = q.title.replace(NOISE, "").replace(/\s*\|.*$/, "").trim();
  // "Artist - Song" from a video title. The channel's name often differs from the artist's ("Queen Official",
  // "LuisFonsiVEVO"), so the title's own artist wins.
  const dash = /^(.+?)\s+[-–—]\s+(.+)$/.exec(title);
  if (dash) {
    artist = dash[1].trim();
    title = dash[2].trim();
  }
  title = title.replace(/\s*\b(ft|feat)\.?\s.*$/i, "").replace(/["“”]/g, "").trim();
  return { title, artist };
}

// ------------------------------------------------------------------- sources

async function getJson(url: string, ms: number, signal?: AbortSignal): Promise<unknown> {
  const timer = AbortSignal.timeout(ms);
  const res = await (config.fetch ?? fetch)(url, {
    headers: { "user-agent": UA, accept: "application/json" },
    signal: signal && "any" in AbortSignal ? AbortSignal.any([signal, timer]) : timer,
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

interface LrclibHit {
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

function fromLrclib(hit: LrclibHit | null): Lyrics | null {
  if (!hit || hit.instrumental) return null;
  const synced = hit.syncedLyrics ? usable(parseLrc(hit.syncedLyrics)) : null;
  const plain = hit.plainLyrics?.trim() || null;
  return synced || plain ? { source: "LRCLIB", synced, plain } : null;
}

function lrclibGet(title: string, artist: string, q: LyricsQuery, signal?: AbortSignal) {
  const p = new URLSearchParams({ track_name: title, artist_name: artist });
  if (q.album) p.set("album_name", q.album);
  if (q.duration) p.set("duration", String(Math.round(q.duration)));
  return getJson(`${LRCLIB}/get?${p}`, 8000, signal).then((hit) => fromLrclib(hit as LrclibHit | null));
}

/** The fuzzy search: the synced hit closest in length, or else any with plain lyrics. */
async function lrclibSearch(title: string, artist: string, q: LyricsQuery, signal?: AbortSignal) {
  const p = new URLSearchParams({ track_name: title });
  if (artist) p.set("artist_name", artist);
  const hits = ((await getJson(`${LRCLIB}/search?${p}`, 15000, signal)) ?? []) as LrclibHit[];
  const off = (h: LrclibHit) => (q.duration && h.duration ? Math.abs(h.duration - q.duration) : 0);
  const close = hits.filter((h) => !h.instrumental && off(h) <= 8).sort((a, b) => off(a) - off(b));
  return fromLrclib(close.find((h) => h.syncedLyrics) ?? close.find((h) => h.plainLyrics) ?? null);
}

async function unison(title: string, artist: string, q: LyricsQuery, signal?: AbortSignal): Promise<Lyrics | null> {
  const p = new URLSearchParams({ v: q.id, song: title, artist, duration: String(Math.round(q.duration || 0)) });
  const body = (await getJson(`${UNISON}?${p}`, 8000, signal)) as {
    success?: boolean;
    data?: { format?: string; lyrics?: string };
  } | null;
  const data = body?.success ? body.data : undefined;
  if (!data?.lyrics) return null;
  if (data.format === "plain") return { source: "Unison", synced: null, plain: data.lyrics.trim() };
  const synced = usable(data.format === "ttml" ? parseTtml(data.lyrics) : parseLrc(data.lyrics));
  return synced ? { source: "Unison", synced, plain: synced.map((l) => l.text).join("\n") } : null;
}

async function youtubeMusic(q: LyricsQuery, lang?: Lang): Promise<Lyrics | null> {
  const shelf = await withClient((yt) => yt.music.getLyrics(q.id), lang);
  const plain = shelf?.description?.toString().trim();
  return plain ? { source: "YouTube Music", synced: null, plain } : null;
}

// ------------------------------------------------------------------- the lookup

const cache = new Map<string, Lyrics | null>();
const CACHE_SIZE = 60;

const quiet = <T>(job: Promise<T>): Promise<T | null> => job.catch(() => null);

/** The best lyrics there are for a track, or null when no source has any. */
export async function lyricsFor(q: LyricsQuery, lang?: Lang, signal?: AbortSignal): Promise<Lyrics | null> {
  if (cache.has(q.id)) return cache.get(q.id) ?? null;
  const { title, artist } = cleanQuery(q);
  if (!title) return null;

  const [lrclib, community, ytm] = await Promise.all([
    quiet(lrclibGet(title, artist, q, signal)),
    quiet(unison(title, artist, q, signal)),
    quiet(youtubeMusic(q, lang)),
  ]);
  let found = [lrclib, community].find((l) => l?.synced) ?? null;
  if (!found) {
    const searched = await quiet(lrclibSearch(title, artist, q, signal));
    found = (searched?.synced ? searched : null) ?? lrclib ?? community ?? searched ?? ytm;
  }
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");

  cache.set(q.id, found);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value as string);
  return found;
}
