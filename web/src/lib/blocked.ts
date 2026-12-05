import { useExplicit } from "../stores/explicit";
import type { Blocked, Track } from "./types";

/**
 * "Don't recommend": artists and channels the user doesn't want in radio, mixes and charts. A track matches by its
 * artist or channel id, or by any of its artists' names (songs credit several: "A, B & C").
 */

const nameKey = (name: string) => `name:${name.trim().toLowerCase()}`;

/** The artists a track credits, by name. */
export const artistsOf = (track: Track): string[] =>
  track.artist
    .split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bx\b|\/)\s*/i)
    .map((a) => a.trim())
    .filter(Boolean);

/** Every key a track can be blocked by. */
function keysOf(track: Track): string[] {
  return [track.artistId, track.channelId, ...artistsOf(track).map(nameKey)].filter((k): k is string => !!k);
}

/** The entry that blocks this track's artist (songs) or channel (videos). */
export function blockFor(track: Track, kind: Blocked["kind"]): Blocked {
  const name = kind === "artist" ? (artistsOf(track)[0] ?? track.artist) : track.artist;
  const id = kind === "artist" ? (track.artistId ?? track.channelId) : (track.channelId ?? track.artistId);
  return { key: id ?? nameKey(name), name, kind };
}

/** A matcher for a blocked list, fast enough for long lists of tracks. */
export function blockedMatcher(blocked: Blocked[]): (track: Track) => boolean {
  if (!blocked.length) return () => false;
  const keys = new Set(blocked.flatMap((b) => [b.key, nameKey(b.name)]));
  return (track) => keysOf(track).some((k) => keys.has(k));
}

/** The tracks left once blocked artists and channels are taken out (and explicit songs, when hidden in Settings). */
export function withoutBlocked(tracks: Track[], blocked: Blocked[]): Track[] {
  const hit = blockedMatcher(blocked);
  const hideExplicit = useExplicit.getState().hide;
  if (!blocked.length && !hideExplicit) return tracks;
  return tracks.filter((t) => !hit(t) && !(hideExplicit && t.explicit));
}
