import { cn } from "../lib/format";
import { useLibrary } from "../stores/library";

/**
 * How much of a long video was played, as YouTube shows it: a thin bar along the bottom of its thumbnail (full once
 * finished). Nothing for tracks never played or that don't resume. Place it inside a `relative` thumbnail.
 */
export function WatchedBar({ id, className }: { id: string; className?: string }) {
  const fraction = useLibrary((s) => {
    const p = s.progress[id];
    return p && p.duration > 0 ? Math.min(1, p.position / p.duration) : 0;
  });
  if (fraction <= 0) return null;
  return (
    <span className={cn("pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-white/35", className)} aria-hidden>
      <span className="block h-full bg-danger" style={{ width: `${Math.max(4, fraction * 100)}%` }} />
    </span>
  );
}
