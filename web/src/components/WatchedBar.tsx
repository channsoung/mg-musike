import { useT } from "../i18n";
import { cn } from "../lib/format";
import { usePlayer, videoLength } from "../player/player";
import { useLibrary } from "../stores/library";

/**
 * Where a video is: from the player while it's the one playing (saved progress lags by up to 15 s there), otherwise
 * from the saved progress. Null for a video never played. Rounded to `step` seconds, so a list doesn't redraw on
 * every tick.
 */
function useWhere(id: string, step: number): { position: number; duration: number } | null {
  const live = usePlayer((s) => {
    const current = s.queue[s.index];
    if (current?.id !== id || current.kind !== "video" || !(s.duration > 0) || s.position <= 0) return null;
    return `${Math.round(s.position / step) * step}/${Math.round(s.duration)}`;
  });
  const saved = useLibrary((s) => {
    const p = s.progress[id];
    // Saved before videoLength existed, a length can be the part of the video made so far: the listed one wins then.
    const duration = p ? videoLength(p.track, p.duration) : 0;
    if (!p || duration <= 0) return null;
    return `${p.position >= p.duration ? duration : p.position}/${duration}`;
  });
  const where = live ?? saved;
  if (!where) return null;
  const [position, duration] = where.split("/").map(Number) as [number, number];
  return { position: Math.min(position, duration), duration };
}

/**
 * How much of a video was watched, as YouTube shows it: a red bar along the bottom of its thumbnail (full once
 * finished). Nothing for tracks never played. Place it inside a `relative` thumbnail.
 */
export function WatchedBar({ id, className }: { id: string; className?: string }) {
  const where = useWhere(id, 5);
  const fraction = where ? Math.min(1, where.position / where.duration) : 0;
  if (fraction <= 0) return null;
  return (
    <span className={cn("pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-white/40", className)} aria-hidden>
      <span className="block h-full bg-danger" style={{ width: `${Math.max(4, fraction * 100)}%` }} />
    </span>
  );
}

/** The same in words, for a row's subtitle: "Watched", or how long is left ("12 min left"). */
export function WatchedLabel({ id, className }: { id: string; className?: string }) {
  const t = useT();
  const where = useWhere(id, 15);
  if (!where || where.position <= 0) return null;
  const left = Math.max(0, where.duration - where.position);
  return (
    <span className={cn("shrink-0 text-[11px] font-medium", left === 0 ? "text-fg-3" : "text-danger", className)}>
      {left === 0 ? t.trackList.watched : t.trackList.left(left)}
    </span>
  );
}
