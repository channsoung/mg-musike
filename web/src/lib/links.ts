import { api } from "./api";
import type { Track, TrackLinks } from "./types";

// Asked once per track per session: the answer doesn't change.
const memo = new Map<string, Promise<TrackLinks>>();

/**
 * A track's artist page and album. Tracks from YouTube Music carry them; older saved tracks and plain YouTube videos
 * are looked up (their own entry in a song search) the first time someone asks.
 */
export function linksOf(track: Track): Promise<TrackLinks> {
  if (track.artistId && track.albumId) return Promise.resolve({ artistId: track.artistId, albumId: track.albumId });
  let job = memo.get(track.id);
  if (!job) {
    job = api
      .trackLinks(track)
      .then((found) => ({ artistId: track.artistId ?? found.artistId, albumId: track.albumId ?? found.albumId }))
      .catch(() => ({ artistId: track.artistId ?? null, albumId: track.albumId ?? null }));
    memo.set(track.id, job);
  }
  return job;
}
