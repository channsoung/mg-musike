import { FastForwardIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { useT } from "../i18n";
import { api } from "../lib/api";
import { cn } from "../lib/format";
import { selectCurrent, usePlayer } from "../player/player";
import { usePlayback } from "../stores/playback";

const memo = new Map<string, number | null>();

/**
 * "Skip to chorus": jumps to the most replayed part of the song (YouTube's graph), shown until the song gets there.
 * Songs only (not long videos, podcasts or radio), and only when Settings → Playback has it on.
 */
export function ChorusButton({ className }: { className?: string }) {
  const t = useT();
  const on = usePlayback((s) => s.chorus);
  const track = usePlayer(selectCurrent);
  const duration = usePlayer((s) => s.duration);
  const seek = usePlayer((s) => s.seek);
  const id = on && track && !track.station && (track.duration || duration) < 12 * 60 ? track.id : "";
  const [start, setStart] = useState<number | null>(() => (id ? (memo.get(id) ?? null) : null));

  // Whether the song is still before the chorus: a yes/no, so position updates don't re-render the button.
  const before = usePlayer((s) => start != null && s.position < start - 3);

  useEffect(() => {
    if (!id) return setStart(null);
    if (memo.has(id)) return setStart(memo.get(id)!);
    setStart(null);
    let live = true;
    api
      .chorus(id)
      .catch(() => null)
      .then((s) => {
        memo.set(id, s);
        if (live) setStart(s);
      });
    return () => {
      live = false;
    };
  }, [id]);

  if (start == null || !before) return null;
  return (
    <button
      type="button"
      onClick={() => seek(start)}
      className={cn(
        "flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-surface-3 px-3 text-xs font-semibold text-fg transition-colors hover:bg-surface-4 active:scale-[0.97]",
        className,
      )}
    >
      <FastForwardIcon size={14} weight="fill" /> {t.playback.skipToChorus}
    </button>
  );
}
