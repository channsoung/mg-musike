import { config } from "./config.js";
import { withClient } from "./search.js";
import type { Lang } from "./i18n.js";

/**
 * Lyrics for a track, time-synced where a source has them, down to the word where it can. Runs on the server and, in
 * the Android app, on the phone.
 *
 * Sources, asked all at once; the first word-timed answer wins, then the first line-timed one, then plain text:
 * - BetterLyrics (lyrics-api.boidu.dev): Apple-style TTML, timed word by word, with duet sides and background vocals.
 * - LyricsPlus (lyricsplus.binimum.org): the same detail as JSON, from a different catalog.
 * - Unison (unison.betterlyrics.org): the Better Lyrics community's lyrics, keyed by the YouTube video, LRC or TTML.
 * - LRCLIB (lrclib.net): free, no key, synced LRC (sometimes word-timed) for a large catalog. The exact lookup is quick;
 *   its fuzzy search is slow, so it only runs when nothing else had synced lyrics.
 * - NetEase Cloud Music and KuGou: big Chinese catalogs with line-synced LRC, strong for Asian songs and covers.
 * - YouTube Music's own Lyrics tab: plain text only, but it covers songs the others don't.
 *
 * The user can reorder the sources and turn some off, or pick one source for one song (LyricsOptions).
 */

/** A word, or a syllable of one, with when it is sung. Its text keeps the space after it, if one follows. */
export interface LyricWord {
  time: number;
  end: number;
  text: string;
}

export interface LyricLine {
  /** Seconds from the start of the track. */
  time: number;
  text: string;
  /** When the line's singing ends, where the source says. */
  end?: number;
  /** Word (or syllable) timings, where the source has them. */
  words?: LyricWord[];
  /** The answering, background vocal sung over the line: "(oh, oh)". */
  bg?: { text: string; words?: LyricWord[] };
  /** "end" for the second voice of a duet, shown on the other side. */
  side?: "end";
  /** The song part the line opens, where the source names it ("Verse", "Chorus"). */
  part?: string;
}

export type LyricsSource = "BetterLyrics" | "LyricsPlus" | "LRCLIB" | "Unison" | "NetEase" | "KuGou" | "YouTube Music";

/** Every source, in the order asked by default (the user can reorder them and turn some off). */
export const LYRICS_SOURCES: LyricsSource[] = ["BetterLyrics", "LyricsPlus", "Unison", "LRCLIB", "NetEase", "KuGou", "YouTube Music"];

export interface LyricsOptions {
  /** The sources to ask, best first; the others are skipped. */
  order?: LyricsSource[];
  /** Just this source (the per-song picker). */
  only?: LyricsSource;
}

export interface Lyrics {
  source: LyricsSource;
  /** Lines with their start times, or null when the source only has plain text. */
  synced: LyricLine[] | null;
  plain: string | null;
  /** "word" when the lines carry word timings. */
  timing?: "word" | "line";
  /** Who wrote the song, where the source credits them. */
  writers?: string[];
}

export interface LyricsQuery {
  id: string;
  title: string;
  artist: string;
  album?: string;
  /** Seconds; 0 when unknown. */
  duration: number;
  /** Picked by hand: a match of another length will do (a music video runs longer than the song). */
  loose?: boolean;
}

const UA = "Musike (personal music player)";
const LRCLIB = "https://lrclib.net/api";
const UNISON = "https://unison.betterlyrics.org/lyrics";
const BETTER_LYRICS = "https://lyrics-api.boidu.dev/getLyrics";
const LYRICS_PLUS = ["https://lyricsplus.binimum.org", "https://lyricsplus.prjktla.my.id"];

// ------------------------------------------------------------------- parsing

/** "01:02.34", "1:02", "00:01:02.345" or "62.3s" to seconds; NaN when it's none of those. */
function toSeconds(stamp: string): number {
  const s = stamp.trim();
  if (s.endsWith("s") && !s.includes(":")) return Number(s.slice(0, -1));
  const parts = s.split(":").map(Number);
  if (parts.some((n) => Number.isNaN(n))) return Number.NaN;
  return parts.reduce((total, n) => total * 60 + n, 0);
}

const WORD_STAMP = /<(\d+:\d+(?:\.\d+)?)>/g;

/**
 * LRC, including several stamps on one line and enhanced LRC's word timings (`<00:01.20>word`), which become words
 * ending where the next one starts (the last ends where the next line starts).
 */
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
    // Word stamps: each one starts the text up to the next.
    const pieces = [...rest.matchAll(WORD_STAMP)];
    let words: LyricWord[] | undefined;
    if (pieces.length >= 2 || (pieces.length === 1 && rest.replace(WORD_STAMP, "").trim())) {
      words = [];
      for (let i = 0; i < pieces.length; i++) {
        const from = pieces[i]!.index! + pieces[i]![0].length;
        const to = i + 1 < pieces.length ? pieces[i + 1]!.index! : rest.length;
        const t = toSeconds(pieces[i]![1]!) - offset;
        const piece = rest.slice(from, to);
        if (piece.trim()) words.push({ time: t, end: t, text: piece.replace(/\s+/g, " ").replace(/^ /, "") });
      }
      for (let i = 0; i < words.length; i++) words[i]!.end = words[i + 1]?.time ?? words[i]!.time + 0.6;
      if (!words.length) words = undefined;
    }
    const plain = rest.replace(WORD_STAMP, "").replace(/\s+/g, " ").trim();
    for (const time of stamps) {
      if (Number.isNaN(time)) continue;
      lines.push({ time: Math.max(0, time - offset), text: plain, ...(words ? { words } : {}) });
    }
  }
  lines.sort((a, b) => a.time - b.time);
  // The last word of a word-timed line runs until the next line starts (or a little after its own start).
  for (let i = 0; i < lines.length; i++) {
    const w = lines[i]!.words;
    const next = lines[i + 1]?.time;
    if (w?.length && next !== undefined) w[w.length - 1]!.end = Math.min(next, Math.max(w[w.length - 1]!.end, w[w.length - 1]!.time + 0.3));
  }
  return lines;
}

export const decodeEntities = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");

const attr = (attrs: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1];

/**
 * One `<p>`'s body: its words (timed spans; text between them is the space after the word before), and the
 * background vocal's (a span with `ttm:role="x-bg"` holding timed spans of its own).
 */
function ttmlWords(body: string): { main: LyricWord[]; bg: LyricWord[]; text: string; bgText: string } {
  const main: LyricWord[] = [];
  const bg: LyricWord[] = [];
  let text = "";
  let bgText = "";
  // Open spans, innermost last: whether each is the background vocal, and its timing if it has one.
  const open: { bg: boolean; begin?: number; end?: number }[] = [];
  for (const m of body.matchAll(/<(\/?)span\b([^>]*)>|<br\s*\/?>|<[^>]+>|([^<]+)/g)) {
    if (m[0].startsWith("<span")) {
      const a = m[2] ?? "";
      const begin = attr(a, "begin");
      const end = attr(a, "end");
      open.push({
        bg: /x-bg/.test(a) || (open.at(-1)?.bg ?? false),
        begin: begin ? toSeconds(begin) : undefined,
        end: end ? toSeconds(end) : undefined,
      });
      continue;
    }
    if (m[1] === "/") {
      open.pop();
      continue;
    }
    if (m[3] === undefined) {
      if (/^<br/.test(m[0])) text += " ";
      continue;
    }
    const piece = decodeEntities(m[3]).replace(/\s+/g, " ");
    const here = open.at(-1);
    const inBg = open.some((o) => o.bg);
    const list = inBg ? bg : main;
    if (here?.begin !== undefined && !Number.isNaN(here.begin) && piece.trim()) {
      list.push({ time: here.begin, end: here.end ?? here.begin, text: piece });
    } else if (list.length && /^\s+$/.test(piece)) {
      // The space between two words.
      list[list.length - 1]!.text = list[list.length - 1]!.text.replace(/\s*$/, " ");
    }
    if (inBg) bgText += piece;
    else text += piece;
  }
  return { main, bg, text: text.replace(/\s+/g, " ").trim(), bgText: bgText.replace(/\s+/g, " ").trim() };
}

/**
 * TTML as Apple's lyrics are written (BetterLyrics, Unison): `<p begin end ttm:agent>` per line, words in timed
 * `<span>`s, background vocals in an `x-bg` span, `<div itunes:songPart>` around song parts, songwriters in the head.
 */
export function parseTtml(text: string): { lines: LyricLine[]; writers: string[] } {
  const lines: LyricLine[] = [];
  // Agents: the first person to sing stays on the left; the other person goes on the right. Groups stay left.
  const types = new Map<string, string>();
  for (const m of text.matchAll(/<ttm:agent\b([^>]*)>/g)) {
    const id = attr(m[1]!, "xml:id");
    if (id) types.set(id, attr(m[1]!, "type") ?? "person");
  }
  let first: string | undefined;
  const divs = [...text.matchAll(/<div\b([^>]*)>([\s\S]*?)<\/div>/g)];
  const blocks = divs.length ? divs.map((d) => ({ part: /songPart="([^"]*)"/.exec(d[1]!)?.[1], body: d[2]! })) : [{ part: undefined, body: text }];
  for (const block of blocks) {
    let opened = false;
    for (const m of block.body.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)) {
      const begin = attr(m[1]!, "begin");
      if (!begin) continue;
      const time = toSeconds(begin);
      if (Number.isNaN(time)) continue;
      const end = attr(m[1]!, "end");
      const agent = attr(m[1]!, "ttm:agent");
      const { main, bg, text: words, bgText } = ttmlWords(m[2]!);
      if (!words && !bgText) continue;
      let side: "end" | undefined;
      if (agent && types.get(agent) !== "group") {
        first ??= agent;
        if (agent !== first) side = "end";
      }
      lines.push({
        time: main[0] ? Math.min(time, main[0].time) : time,
        text: words || bgText,
        ...(end && !Number.isNaN(toSeconds(end)) ? { end: toSeconds(end) } : {}),
        ...(main.length ? { words: main.map((w) => ({ ...w, text: w.text })) } : {}),
        ...(words && bgText ? { bg: { text: bgText, ...(bg.length ? { words: bg } : {}) } } : {}),
        ...(side ? { side } : {}),
        ...(block.part && !opened ? { part: block.part } : {}),
      });
      opened = true;
    }
  }
  // Last words of each run lose the space after them (the line ends there).
  for (const l of lines) {
    if (l.words?.length) l.words[l.words.length - 1]!.text = l.words[l.words.length - 1]!.text.trimEnd();
    if (l.bg?.words?.length) l.bg.words[l.bg.words.length - 1]!.text = l.bg.words[l.bg.words.length - 1]!.text.trimEnd();
  }
  const writers = [...text.matchAll(/<songwriter>([^<]+)<\/songwriter>/g)].map((m) => decodeEntities(m[1]!).trim()).filter(Boolean);
  return { lines: lines.sort((a, b) => a.time - b.time), writers };
}

const usable = (lines: LyricLine[]) => (lines.filter((l) => l.text).length >= 2 ? lines : null);
const wordTimed = (lines: LyricLine[]) => lines.filter((l) => l.words?.length).length >= lines.length / 2;

function synced(source: LyricsSource, lines: LyricLine[] | null, writers?: string[]): Lyrics | null {
  if (!lines) return null;
  return {
    source,
    synced: lines,
    plain: lines.map((l) => l.text).join("\n"),
    timing: wordTimed(lines) ? "word" : "line",
    ...(writers?.length ? { writers } : {}),
  };
}

// ------------------------------------------------------------------- what to search for

const NOISE =
  /\s*[([【]([^)\]】]*\b(official|video|audio|lyrics?|lyric video|mv|m\/v|hd|hq|4k|visuali[sz]er|explicit|clean|remaster(ed)?|live|color coded)\b[^)\]】]*)[)\]】]/gi;

/**
 * Where a song comes from rather than what it's called: "(From "Emily in Paris" Soundtrack)", "[Original Motion
 * Picture Soundtrack]", "- From The Lion King". Lyrics databases list the song by its own name; with these left in
 * they match a different entry (line timing only) or none at all.
 */
const ORIGIN =
  /\s*[([](?:from|taken from|theme from|music from)\s[^)\]]*[)\]]|\s*[([][^)\]]*\b(?:soundtrack|o\.?s\.?t\.?|motion picture|original score)\b[^)\]]*[)\]]|\s+[-–—]\s+from\s.+$/gi;

/** The title with every bracketed part gone ("Song (Acoustic) [2020]" → "Song"), to ask again when nothing matched. */
export const bareTitle = (title: string) => title.replace(/\s*[([【][^)\]】]*[)\]】]/g, "").replace(/\s{2,}/g, " ").trim();

/** Title and artist as a lyrics database would list them, from what YouTube shows. */
export function cleanQuery(q: LyricsQuery): { title: string; artist: string } {
  let artist = q.artist.split(",")[0].replace(/\s*-\s*Topic$/i, "").replace(/VEVO$/i, "").trim();
  let title = q.title.replace(NOISE, "").replace(ORIGIN, "").replace(/\s*\|.*$/, "").trim();
  // "Artist - Song" from a video title. The channel's name often differs from the artist's ("Queen Official",
  // "LuisFonsiVEVO"), so the title's own artist wins.
  const dash = /^(.+?)\s+[-–—]\s+(.+)$/.exec(title);
  if (dash) {
    artist = dash[1].trim();
    title = dash[2].trim();
  }
  // "(feat. X)" or "[ft. X]" goes whole, brackets and all; a bare "feat. X" at the end too.
  title = title
    .replace(ORIGIN, "")
    .replace(/\s*[([](?:ft|feat|featuring)\.?\s[^)\]]*[)\]]/gi, "")
    .replace(/\s*\b(ft|feat|featuring)\.?\s.*$/i, "")
    .replace(/["“”]/g, "")
    .trim();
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
  const lines = hit.syncedLyrics ? usable(parseLrc(hit.syncedLyrics)) : null;
  const plain = hit.plainLyrics?.trim() || null;
  if (lines) return { ...synced("LRCLIB", lines)!, plain: plain ?? lines.map((l) => l.text).join("\n") };
  return plain ? { source: "LRCLIB", synced: null, plain } : null;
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
  if (data.format === "ttml") {
    const { lines, writers } = parseTtml(data.lyrics);
    return synced("Unison", usable(lines), writers);
  }
  return synced("Unison", usable(parseLrc(data.lyrics)));
}

/**
 * BetterLyrics' Apple-style TTML, matched by title, artist and length. A music video runs longer than the song (an
 * intro, an ending), so when the length finds nothing it asks again without it.
 */
async function betterLyrics(title: string, artist: string, q: LyricsQuery, signal?: AbortSignal): Promise<Lyrics | null> {
  const p = new URLSearchParams({ s: title, a: artist });
  if (q.album) p.set("al", q.album);
  type Answer = { ttml?: string } | null;
  const ask = async (extra: string) => (await getJson(`${BETTER_LYRICS}?${p}${extra}`, 8000, signal)) as Answer;
  let body: Answer = q.duration ? await ask(`&d=${Math.round(q.duration)}`) : null;
  if (!body?.ttml) body = await ask("");
  if (!body?.ttml) return null;
  const { lines, writers } = parseTtml(body.ttml);
  return synced("BetterLyrics", usable(lines), writers);
}

interface LyricsPlusLine {
  time?: number;
  duration?: number;
  text?: string;
  syllabus?: { time?: number; duration?: number; text?: string; isBackground?: boolean }[];
  element?: { singer?: string; songPart?: string } | string[];
}

/** LyricsPlus' JSON (times in milliseconds), the same detail as the TTML. */
export function parseLyricsPlus(body: {
  lyrics?: LyricsPlusLine[];
  metadata?: { agents?: Record<string, { type?: string; alias?: string }>; songWriters?: string[] };
}): { lines: LyricLine[]; writers: string[] } {
  const types = new Map<string, string>();
  for (const [id, a] of Object.entries(body.metadata?.agents ?? {})) types.set(a.alias ?? id, a.type ?? "person");
  let first: string | undefined;
  const lines: LyricLine[] = [];
  for (const l of body.lyrics ?? []) {
    if (typeof l.time !== "number") continue;
    const runs = (l.syllabus ?? []).filter((s) => typeof s.time === "number" && typeof s.text === "string" && s.text.trim());
    const toWord = (s: (typeof runs)[number]): LyricWord => ({ time: s.time! / 1000, end: (s.time! + (s.duration ?? 0)) / 1000, text: s.text! });
    const main = runs.filter((s) => !s.isBackground).map(toWord);
    const bg = runs.filter((s) => s.isBackground).map(toWord);
    const text = main.length ? main.map((w) => w.text).join("").replace(/\s+/g, " ").trim() : (l.text ?? "").trim();
    if (!text) continue;
    const singer = !Array.isArray(l.element) ? l.element?.singer : undefined;
    let side: "end" | undefined;
    if (singer && types.get(singer) !== "group") {
      first ??= singer;
      if (singer !== first) side = "end";
    }
    if (Array.isArray(l.element) && l.element.some((tag) => tag === "opposite" || tag === "right")) side = "end";
    if (main.length) main[main.length - 1]!.text = main[main.length - 1]!.text.trimEnd();
    if (bg.length) bg[bg.length - 1]!.text = bg[bg.length - 1]!.text.trimEnd();
    lines.push({
      time: main[0] ? Math.min(l.time / 1000, main[0].time) : l.time / 1000,
      text,
      ...(l.duration ? { end: (l.time + l.duration) / 1000 } : {}),
      ...(main.length ? { words: main } : {}),
      ...(bg.length ? { bg: { text: bg.map((w) => w.text).join("").trim(), words: bg } } : {}),
      ...(side ? { side } : {}),
    });
  }
  return { lines: lines.sort((a, b) => a.time - b.time), writers: body.metadata?.songWriters ?? [] };
}

/**
 * LyricsPlus picks one copy of the lyrics by itself, and sometimes a line-timed one (Apple's) when a word-timed one of
 * the same recording exists elsewhere (QQ Music's): "La Vie En Rose" from the Emily in Paris soundtrack is one. So a
 * line-timed answer is followed by asking Apple Music and QQ Music by name, and a word-timed copy wins.
 */
async function lyricsPlus(title: string, artist: string, q: LyricsQuery, signal?: AbortSignal): Promise<Lyrics | null> {
  const first = await lyricsPlusOnce(title, artist, q, {}, signal);
  if (first?.timing === "word") return first;
  // One at a time, and each tried twice: the service tends to turn away questions about a song it's still looking up.
  for (const source of ["qq", "apple", "qq", "apple"]) {
    const named = await lyricsPlusOnce(title, artist, q, { source, noAlbum: true }, signal).catch(() => null);
    if (named?.timing === "word") return named;
  }
  return first;
}

/** Lyrics that go on past the end of the track are another recording's (a longer version, a remix). */
const fits = (lyrics: Lyrics | null, q: LyricsQuery) => !lyrics?.synced || !q.duration || (lyrics.synced.at(-1)?.time ?? 0) <= q.duration + 5;

async function lyricsPlusOnce(
  title: string,
  artist: string,
  q: LyricsQuery,
  ask: { source?: string; noAlbum?: boolean },
  signal?: AbortSignal,
): Promise<Lyrics | null> {
  const p = new URLSearchParams({ title, artist });
  if (q.duration) p.set("duration", String(Math.round(q.duration)));
  if (q.album && !ask.noAlbum) p.set("album", q.album);
  if (ask.source) p.set("source", ask.source);
  // Spaces as %20: LyricsPlus reads a "+" as a plus sign, so "La+Vie+En+Rose" finds nothing by source and can match
  // a worse copy otherwise.
  const query = p.toString().replace(/\+/g, "%20");
  let lineTimed: Lyrics | null = null;
  for (const host of LYRICS_PLUS) {
    try {
      const body = (await getJson(`${host}/v2/lyrics/get?${query}`, 8000, signal)) as Parameters<typeof parseLyricsPlus>[0] | null;
      if (!body) continue;
      const { lines, writers } = parseLyricsPlus(body);
      const found = synced("LyricsPlus", usable(lines), writers);
      if (!fits(found, q)) continue;
      if (found?.timing === "word") return found;
      // Line timing: kept, but the next mirror may have it word by word.
      lineTimed ??= found;
    } catch {
      // The next mirror.
    }
  }
  return lineTimed;
}

async function youtubeMusic(q: LyricsQuery, lang?: Lang): Promise<Lyrics | null> {
  const shelf = await withClient((yt) => yt.music.getLyrics(q.id), lang);
  const plain = shelf?.description?.toString().trim();
  return plain ? { source: "YouTube Music", synced: null, plain } : null;
}

// NetEase and KuGou: no key; both answer with LRC.

const foldName = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const sameArtist = (a: string, b: string) => {
  const x = foldName(a);
  const y = foldName(b);
  return !x || !y || x.includes(y.slice(0, 12)) || y.includes(x.slice(0, 12));
};

/** Credit lines some LRC files open with ("作词 : …", "Composer: …"): not lyrics. */
const CREDIT = /^[^:：]{1,24}[:：]\s*\S/;
/** Drops the credit lines and a "Title - Artist" header (KuGou) from the start of the lyrics. */
const withoutCredits = (lines: LyricLine[], title = "") => {
  let i = 0;
  const head = foldName(title);
  while (
    i < Math.min(lines.length, 16) &&
    (CREDIT.test(lines[i]!.text) || (i === 0 && head && / - /.test(lines[0]!.text) && foldName(lines[0]!.text).startsWith(head)))
  )
    i++;
  return lines.slice(i);
};

async function netease(title: string, artist: string, q: LyricsQuery, signal?: AbortSignal): Promise<Lyrics | null> {
  const p = new URLSearchParams({ s: `${title} ${artist}`.trim(), type: "1", limit: "8" });
  const found = (await getJson(`https://music.163.com/api/cloudsearch/pc?${p}`, 8000, signal)) as {
    result?: { songs?: { id: number; name: string; ar?: { name: string }[]; dt?: number }[] };
  } | null;
  const off = (dt?: number) => (q.duration && dt ? Math.abs(dt / 1000 - q.duration) : 0);
  const songs = (found?.result?.songs ?? []).filter((x) => sameArtist(x.ar?.map((a) => a.name).join(" ") ?? "", artist));
  const song = songs.find((x) => off(x.dt) <= 6) ?? (q.loose ? songs[0] : undefined);
  if (!song) return null;
  const body = (await getJson(`https://music.163.com/api/song/lyric?id=${song.id}&lv=1&kv=1&tv=-1`, 8000, signal)) as {
    lrc?: { lyric?: string };
  } | null;
  const lrc = body?.lrc?.lyric;
  return lrc ? synced("NetEase", usable(withoutCredits(parseLrc(lrc), title))) : null;
}

async function kugou(title: string, artist: string, q: LyricsQuery, signal?: AbortSignal): Promise<Lyrics | null> {
  // Spaces as %20: KuGou reads a "+" as a plus sign.
  const keyword = encodeURIComponent(`${title} ${artist}`.trim());
  const found = (await getJson(`https://mobileservice.kugou.com/api/v3/search/song?format=json&keyword=${keyword}&page=1&pagesize=8&showtype=1`, 8000, signal)) as {
    data?: { info?: { hash: string; songname: string; singername?: string; duration?: number }[] };
  } | null;
  const off = (d?: number) => (q.duration && d ? Math.abs(d - q.duration) : 0);
  const songs = (found?.data?.info ?? []).filter((x) => sameArtist(x.singername ?? "", artist));
  const song = songs.find((x) => off(x.duration) <= 6) ?? (q.loose ? songs[0] : undefined);
  if (!song) return null;
  const ms = song.duration ? String(Math.round(song.duration * 1000)) : "";
  const list = (await getJson(`https://krcs.kugou.com/search?ver=1&man=yes&client=mobi&keyword=&duration=${ms}&hash=${song.hash}`, 8000, signal)) as {
    candidates?: { id: string; accesskey: string }[];
  } | null;
  const pick = list?.candidates?.[0];
  if (!pick) return null;
  const file = (await getJson(
    `https://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(pick.id)}&accesskey=${encodeURIComponent(pick.accesskey)}&fmt=lrc&charset=utf8`,
    8000,
    signal,
  )) as { content?: string } | null;
  if (!file?.content) return null;
  const text = new TextDecoder().decode(Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0))).replace(/^\uFEFF/, "");
  return synced("KuGou", usable(withoutCredits(parseLrc(text), title)));
}

// ------------------------------------------------------------------- the lookup

const cache = new Map<string, Lyrics | null>();
const CACHE_SIZE = 60;

const quiet = <T>(job: Promise<T>): Promise<T | null> => job.catch(() => null);

/** One source's answer (LRCLIB: its exact lookup; the fuzzy search runs later if needed). */
function ask(source: LyricsSource, title: string, artist: string, q: LyricsQuery, lang?: Lang, signal?: AbortSignal): Promise<Lyrics | null> {
  switch (source) {
    case "BetterLyrics":
      return quiet(betterLyrics(title, artist, q, signal));
    case "LyricsPlus":
      return quiet(lyricsPlus(title, artist, q, signal));
    case "Unison":
      return quiet(unison(title, artist, q, signal));
    case "LRCLIB":
      return quiet(lrclibGet(title, artist, q, signal));
    case "NetEase":
      return quiet(netease(title, artist, q, signal));
    case "KuGou":
      return quiet(kugou(title, artist, q, signal));
    case "YouTube Music":
      return quiet(youtubeMusic(q, lang));
  }
}

/**
 * The best lyrics there are for a track, or null when no source has any: the first word-timed answer in the user's
 * order, then the first line-timed one, then plain text. With `only`, that source's answer alone.
 */
export async function lyricsFor(query: LyricsQuery, lang?: Lang, signal?: AbortSignal, opts: LyricsOptions = {}): Promise<Lyrics | null> {
  const q = opts.only ? { ...query, loose: true } : query;
  const order = opts.only ? [opts.only] : (opts.order?.filter((x) => LYRICS_SOURCES.includes(x)) ?? LYRICS_SOURCES);
  const key = `${q.id}|${order.join(",")}`;
  if (cache.has(key)) return cache.get(key) ?? null;
  const { title, artist } = cleanQuery(q);
  if (!title || !order.length) return null;

  const answers = await Promise.all(order.map((source) => ask(source, title, artist, q, lang, signal)));
  // No word timing yet: the word-timed sources once more with the bare title, since a leftover "(Remastered 2011)"
  // or "(Acoustic)" is often all that kept them from the karaoke version.
  const bare = bareTitle(title);
  if (!answers.some((l) => l?.timing === "word") && bare && bare !== title) {
    const again = await Promise.all(
      order.map((source, i) => (source === "BetterLyrics" || source === "LyricsPlus" ? ask(source, bare, artist, q, lang, signal) : Promise.resolve(answers[i] ?? null))),
    );
    again.forEach((l, i) => {
      if (l?.timing === "word" || (!answers[i] && l)) answers[i] = l;
    });
  }
  let found = answers.find((l) => l?.timing === "word") ?? answers.find((l) => l?.synced) ?? null;
  if (!found && order.includes("LRCLIB")) {
    const searched = await quiet(lrclibSearch(title, artist, q, signal));
    if (searched?.synced) found = searched;
    else answers.splice(order.indexOf("LRCLIB") + 1, 0, searched);
  }
  found ??= answers.find((l) => l?.plain) ?? null;
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");

  cache.set(key, found);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value as string);
  return found;
}
