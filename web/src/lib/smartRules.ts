import { artistsOf } from "./blocked";
import { shuffled } from "./format";
import { plain } from "./smart";
import type { Track } from "./types";
import { fold } from "./librarySearch";

/**
 * Smart playlists you make yourself: rules over everything you've played, liked or downloaded, re-run every time
 * the list opens, so it stays up to date.
 */

export type SmartSort = "plays" | "recent" | "oldest" | "title" | "artist" | "random";

export interface SmartRules {
  /** Played in the last N days. */
  playedWithin?: number;
  /** Not played for N days or more (liked or downloaded songs never played count). */
  notPlayedFor?: number;
  /** At least this many plays. */
  minPlays?: number;
  likedOnly?: boolean;
  downloadedOnly?: boolean;
  /** The artist's name contains this. */
  artist?: string;
  kind: "any" | "song" | "video";
  sort: SmartSort;
  limit: number;
}

export interface CustomSmart {
  id: string;
  name: string;
  rules: SmartRules;
}

export const DEFAULT_RULES: SmartRules = { kind: "any", sort: "plays", limit: 50 };

export const SMART_PRESETS = {
  heavy: { minPlays: 5, playedWithin: 14, kind: "song", sort: "plays", limit: 30 },
  rediscover: { minPlays: 3, notPlayedFor: 60, kind: "song", sort: "plays", limit: 50 },
  likedRare: { likedOnly: true, notPlayedFor: 30, kind: "any", sort: "random", limit: 50 },
  offline: { likedOnly: true, downloadedOnly: true, kind: "any", sort: "recent", limit: 100 },
  recentVideos: { playedWithin: 7, kind: "video", sort: "recent", limit: 50 },
} satisfies Record<string, SmartRules>;

export type SmartPreset = keyof typeof SMART_PRESETS;

const DAY = 86_400_000;

export function runRules(
  rules: SmartRules,
  sources: { history: Track[]; favorites: Track[]; downloads: Track[] },
  now = Date.now(),
): Track[] {
  const liked = new Set(sources.favorites.map((t) => t.id));
  const downloaded = new Set(sources.downloads.map((t) => t.id));
  // Every track once; the history entry (with its plays and last play) wins.
  const pool = new Map<string, Track>();
  for (const t of [...sources.history, ...sources.favorites, ...sources.downloads]) if (!pool.has(t.id)) pool.set(t.id, t);
  const artist = rules.artist ? fold(rules.artist) : "";
  let out = [...pool.values()].filter((t) => {
    if (t.station) return false;
    if (rules.kind !== "any" && (t.kind === "video" ? "video" : "song") !== rules.kind) return false;
    if (rules.likedOnly && !liked.has(t.id)) return false;
    if (rules.downloadedOnly && !downloaded.has(t.id)) return false;
    const plays = t.plays ?? 0;
    const last = t.playedAt ?? 0;
    if (rules.minPlays && plays < rules.minPlays) return false;
    if (rules.playedWithin && (!last || now - last > rules.playedWithin * DAY)) return false;
    if (rules.notPlayedFor && last && now - last < rules.notPlayedFor * DAY) return false;
    if (artist && !artistsOf(t).concat(t.artist).some((a) => fold(a).includes(artist))) return false;
    return true;
  });
  const by: Record<SmartSort, (a: Track, b: Track) => number> = {
    plays: (a, b) => (b.plays ?? 0) - (a.plays ?? 0) || (b.playedAt ?? 0) - (a.playedAt ?? 0),
    recent: (a, b) => (b.playedAt ?? 0) - (a.playedAt ?? 0),
    oldest: (a, b) => (a.playedAt ?? 0) - (b.playedAt ?? 0),
    title: (a, b) => a.title.localeCompare(b.title),
    artist: (a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title),
    random: () => 0,
  };
  out = rules.sort === "random" ? shuffled(out) : out.sort(by[rules.sort]);
  return out.slice(0, Math.max(1, rules.limit)).map(plain);
}
