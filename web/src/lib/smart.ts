import type { Progress, Track } from "./types";

/**
 * Smart playlists: made from what you play, never edited by hand, always up to date (like Apple Music's).
 * Built from History's play counts, Favorites and how far videos were watched.
 */

export const SMART_IDS = ["most-played", "on-repeat", "forgotten", "unfinished"] as const;
export type SmartId = (typeof SMART_IDS)[number];

const DAY = 86_400_000;

/** A history entry as a plain track (play time and count belong to the entry). */
export const plain = ({ playedAt: _, plays: __, ...track }: Track): Track => track;

interface Sources {
  history: Track[];
  favorites: Track[];
  progress: Record<string, Progress>;
}

export function smartTracks(id: SmartId, { history, favorites, progress }: Sources, now = Date.now()): Track[] {
  switch (id) {
    // Played twice or more, most first.
    case "most-played":
      return history
        .filter((t) => (t.plays ?? 1) >= 2)
        .sort((a, b) => (b.plays ?? 1) - (a.plays ?? 1) || (b.playedAt ?? 0) - (a.playedAt ?? 0))
        .slice(0, 50)
        .map(plain);
    // What you keep coming back to lately: three plays or more, the last one in the past 30 days.
    case "on-repeat":
      return history
        .filter((t) => (t.plays ?? 1) >= 3 && now - (t.playedAt ?? 0) < 30 * DAY)
        .sort((a, b) => (b.plays ?? 1) - (a.plays ?? 1))
        .slice(0, 30)
        .map(plain);
    // Favorites not played in two months (or never since they were saved).
    case "forgotten": {
      const lastPlay = new Map(history.map((t) => [t.id, t.playedAt ?? 0]));
      return favorites.filter((t) => now - (lastPlay.get(t.id) ?? 0) > 60 * DAY).slice(0, 50);
    }
    // Videos started and left before the end, most recent first.
    case "unfinished":
      return Object.values(progress)
        .filter((p) => p.position > 15 && p.position < p.duration - Math.min(30, p.duration / 10))
        .sort((a, b) => b.at - a.at)
        .map((p) => p.track);
  }
}
