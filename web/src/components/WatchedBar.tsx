import { useT } from "../i18n";
import { cn } from "../lib/format";
import { useLibrary } from "../stores/library";

/**
 * How much of a video was watched, as YouTube shows it: a red bar along the bottom of its thumbnail (full once
 * finished). Nothing for tracks never played. Place it inside a `relative` thumbnail.
 */
export function WatchedBar({ id, className }: { id: string; className?: string }) {
  const fraction = useLibrary((s) => {
    const p = s.progress[id];
    return p && p.duration > 0 ? Math.min(1, p.position / p.duration) : 0;
  });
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
  const left = useLibrary((s) => {
    const p = s.progress[id];
    return p && p.duration > 0 && p.position > 0 ? Math.max(0, p.duration - p.position) : null;
  });
  if (left === null) return null;
  return (
    <span className={cn("shrink-0 text-[11px] font-medium", left === 0 ? "text-fg-3" : "text-danger", className)}>
      {left === 0 ? t.trackList.watched : t.trackList.left(left)}
    </span>
  );
}
