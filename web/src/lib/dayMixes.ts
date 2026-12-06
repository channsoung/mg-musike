import { artistsOf, withoutBlocked } from "./blocked";
import { shuffled } from "./format";
import { plain } from "./smart";
import type { Blocked, Track } from "./types";

/**
 * Mixes made on this device from History alone (songs carry no genre here, so they go by artist and by when you
 * play): a Daylist for this part of the day, what's On repeat, Old favorites you stopped playing, and Discover, the
 * songs of your artist mixes you've never played.
 */

export type DayPart = "morning" | "afternoon" | "evening" | "night";

export const dayPartOf = (hour: number): DayPart =>
  hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 17 ? "afternoon" : hour >= 17 && hour < 21 ? "evening" : "night";

export type DayMixKey = "daylist" | "repeat" | "old" | "discover";

export interface DayMix {
  key: DayMixKey;
  /** A few artists it plays, for the card. */
  artists: string[];
  tracks: Track[];
}

const LENGTH = 30;
const DAY = 86_400_000;

const songs = (history: Track[], blocked: Blocked[]) => withoutBlocked(history.filter((t) => t.kind !== "video" && !t.station), blocked);

function topArtists(tracks: Track[], n = 4): string[] {
  const count = new Map<string, number>();
  for (const t of tracks) {
    const a = artistsOf(t)[0];
    if (a) count.set(a, (count.get(a) ?? 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([a]) => a);
}

/** No artist twice in a row where it can be helped. */
function spread(tracks: Track[]): Track[] {
  const left = [...tracks];
  const out: Track[] = [];
  while (left.length) {
    const last = out.length ? artistsOf(out[out.length - 1]!)[0] : undefined;
    const i = left.findIndex((t) => artistsOf(t)[0] !== last);
    out.push(left.splice(i < 0 ? 0 : i, 1)[0]!);
  }
  return out;
}

const mix = (key: DayMixKey, tracks: Track[]): DayMix | null =>
  tracks.length >= 5 ? { key, artists: topArtists(tracks), tracks: tracks.slice(0, LENGTH) } : null;

/** The songs you play at this part of the day (by when each was last played), most played first. */
export function daylistSeeds(history: Track[], blocked: Blocked[], now = new Date()): Track[] {
  const part = dayPartOf(now.getHours());
  const all = songs(history, blocked);
  const atThisTime = all.filter((t) => t.playedAt && dayPartOf(new Date(t.playedAt).getHours()) === part);
  const pool = atThisTime.length >= 5 ? atThisTime : all;
  return [...pool].sort((a, b) => (b.plays ?? 1) - (a.plays ?? 1)).slice(0, 15).map(plain);
}

/** The Daylist: your songs for this time of day, every other one a new song from a radio off the first. */
export function daylist(seeds: Track[], radio: Track[], history: Track[], blocked: Blocked[]): DayMix | null {
  const known = new Set(history.map((t) => t.id));
  const fresh = withoutBlocked(radio.filter((t) => !known.has(t.id) && t.kind !== "video"), blocked);
  const mine = shuffled(seeds);
  const out: Track[] = [];
  for (let i = 0; out.length < LENGTH && (i < mine.length || i < fresh.length); i++) {
    if (mine[i]) out.push(mine[i]!);
    if (fresh[i]) out.push(fresh[i]!);
  }
  return mix("daylist", spread(out));
}

/** The mixes that need nothing from the network. */
export function historyMixes(history: Track[], blocked: Blocked[], madeForYou: Track[], now = Date.now()): DayMix[] {
  const all = songs(history, blocked);
  const byPlays = (a: Track, b: Track) => (b.plays ?? 1) - (a.plays ?? 1);
  const repeat = all.filter((t) => (t.plays ?? 1) >= 3 && (t.playedAt ?? 0) > now - 30 * DAY).sort(byPlays).map(plain);
  const old = all.filter((t) => (t.plays ?? 1) >= 3 && (t.playedAt ?? now) < now - 60 * DAY).sort(byPlays).map(plain);
  const known = new Set(history.map((t) => t.id));
  const seen = new Set<string>();
  const discover = withoutBlocked(
    madeForYou.filter((t) => !known.has(t.id) && t.kind !== "video" && !seen.has(t.id) && seen.add(t.id)),
    blocked,
  );
  return [mix("repeat", spread(repeat)), mix("old", spread(old)), mix("discover", spread(shuffled(discover)))].filter(
    (m): m is DayMix => !!m,
  );
}
