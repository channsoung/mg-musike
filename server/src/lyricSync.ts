import { config } from "./config.js";
import { withClient } from "./search.js";
import { VIDEO_ID } from "./types.js";

/**
 * Lyrics are timed to the song's album recording; a music video often has an intro of its own (Adele's "Hello" sings
 * its first line 75 s later than the album does), so its lyrics would run early. This finds how much later, from the
 * video's own captions: each lyric line is looked for among the caption lines, and the time difference most of the
 * matches agree on is the shift. Manual captions are tried before YouTube's automatic ones.
 *
 * Only the iOS client's player answer lists caption tracks with a usable address. Runs here or on the phone.
 */

export interface TimedText {
  time: number;
  text: string;
}

const memo = new Map<string, Promise<number>>();
/** Lines matched (agreeing within WINDOW) before a shift is believed. */
const MIN_AGREE = 4;
/** Seconds the agreeing matches may spread over. */
const WINDOW = 1.5;
/** Share of a line's words a caption must have to count as the same line. */
const OVERLAP = 0.6;

const words = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

/** Words of a line, or its letters for scripts written without spaces (Japanese, Chinese, Thai, Khmer…). */
function tokens(s: string): string[] {
  const w = words(s);
  if (w.length >= 3 || !w.length) return w;
  return [...w.join("")].length >= 6 ? [...w.join("")] : w;
}

interface Caption {
  t: number;
  w: Set<string>;
}

async function captionsOf(baseUrl: string): Promise<Caption[]> {
  const url = new URL(baseUrl);
  url.searchParams.set("fmt", "json3");
  const res = await (config.fetch ?? fetch)(url.toString(), { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return [];
  const body = (await res.json()) as { events?: { tStartMs?: number; segs?: { utf8?: string }[] }[] };
  return (body.events ?? [])
    .filter((e) => e.segs?.length && typeof e.tStartMs === "number")
    .map((e) => ({ t: e.tStartMs! / 1000, w: new Set(tokens(e.segs!.map((s) => s.utf8 ?? "").join(""))) }))
    .filter((c) => c.w.size);
}

/** The shift most matches agree on, or null when too few do. */
function agreedShift(lines: TimedText[], caps: Caption[]): number | null {
  const deltas: number[] = [];
  for (const line of lines) {
    const w = new Set(tokens(line.text));
    if (w.size < 3) continue;
    for (const c of caps) {
      let shared = 0;
      for (const x of w) if (c.w.has(x)) shared++;
      if (shared / Math.max(w.size, c.w.size) >= OVERLAP) deltas.push(c.t - line.time);
    }
  }
  deltas.sort((a, b) => a - b);
  let best = { n: 0, at: 0 };
  for (let i = 0, k = 0; i < deltas.length; i++) {
    while (k < deltas.length && deltas[k]! - deltas[i]! <= WINDOW) k++;
    if (k - i > best.n) best = { n: k - i, at: i };
  }
  if (best.n < MIN_AGREE) return null;
  const agreed = deltas.slice(best.at, best.at + best.n);
  return agreed[Math.floor(agreed.length / 2)]!;
}

async function find(videoId: string, lines: TimedText[]): Promise<number> {
  const info: any = await withClient((yt) => yt.getBasicInfo(videoId, { client: "IOS" }));
  const tracks: { base_url?: string; kind?: string; language_code?: string }[] = info?.captions?.caption_tracks ?? [];
  // Manual captions first (the video's own lyrics), then the automatic ones; a few tries at most.
  const ordered = [...tracks.filter((t) => t.kind !== "asr"), ...tracks.filter((t) => t.kind === "asr")].filter((t) => t.base_url).slice(0, 4);
  for (const track of ordered) {
    const shift = agreedShift(lines, await captionsOf(track.base_url!).catch(() => []));
    if (shift !== null) return Math.abs(shift) < 0.4 ? 0 : Math.round(shift * 20) / 20;
  }
  return 0;
}

/**
 * Seconds to add to the lyrics' times so they follow the video `videoId` (0 when they already do, or when it can't
 * be told). Remembered per video and lyrics.
 */
export async function videoLyricsShift(videoId: string, lines: TimedText[], lengths?: { song: number; video: number }): Promise<number> {
  const shift = await shiftFor(videoId, lines);
  // The same length as the song: the same recording. A small shift then is captions typed a little early or late.
  if (lengths && lengths.song > 0 && Math.abs(lengths.video - lengths.song) <= 2 && Math.abs(shift) < 5) return 0;
  return shift;
}

function shiftFor(videoId: string, lines: TimedText[]): Promise<number> {
  if (!VIDEO_ID.test(videoId)) return Promise.resolve(0);
  const sung = lines.filter((l) => l.text.trim()).slice(0, 300);
  if (sung.length < MIN_AGREE) return Promise.resolve(0);
  const key = `${videoId}:${sung.length}:${sung[0]!.time}`;
  let hit = memo.get(key);
  if (!hit) {
    // Not tied to this caller's signal: another caller may be waiting on the same answer.
    hit = find(videoId, sung).catch(() => {
      memo.delete(key);
      return 0;
    });
    memo.set(key, hit);
    if (memo.size > 200) memo.delete(memo.keys().next().value!);
  }
  return hit;
}
