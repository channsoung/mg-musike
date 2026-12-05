import { DotsSixVerticalIcon, PauseIcon, QueueIcon, XIcon } from "@phosphor-icons/react";
import { Reorder, useDragControls } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import type { Track } from "../lib/types";
import { useT } from "../i18n";
import { cn, formatTime } from "../lib/format";
import { usePlayer } from "../player/player";
import { Artwork } from "./Artwork";
import { Marquee } from "./Marquee";
import { Equalizer } from "./Brand";

/** Stable keys for the tracks after the current one (the same track can be queued twice). */
function keysFor(tracks: Track[]): string[] {
  const seen = new Map<string, number>();
  return tracks.map((t) => {
    const n = (seen.get(t.id) ?? 0) + 1;
    seen.set(t.id, n);
    return `${t.id}#${n}`;
  });
}

/** Upcoming tracks shown before "Show all". */
const SHOWN = 60;

/** One row of Up Next that can be dragged by its handle to a new place. */
function UpcomingRow({ value, track, onPlay, onRemove, onDrop }: { value: string; track: Track; onPlay: () => void; onRemove: () => void; onDrop: () => void }) {
  const t = useT();
  const drag = useDragControls();
  return (
    <Reorder.Item
      value={value}
      dragListener={false}
      dragControls={drag}
      onDragEnd={onDrop}
      className="group relative flex items-center gap-2 rounded-xl bg-transparent py-1.5 pr-2 pl-0.5 hover:bg-surface-3 data-[dragging]:bg-surface-3"
      whileDrag={{ scale: 1.02, boxShadow: "0 12px 30px rgb(0 0 0 / 0.35)", zIndex: 20 }}
    >
      <button type="button" onClick={onPlay} className="absolute inset-0 rounded-xl" aria-label={t.common.playX(track.title)} />
      <span
        onPointerDown={(e) => {
          // The phone's player sheet also drags: this drag is the row's only.
          e.stopPropagation();
          drag.start(e);
        }}
        aria-label={t.queue.dragToReorder}
        title={t.queue.dragToReorder}
        className="relative z-10 grid h-10 w-7 shrink-0 cursor-grab touch-none place-items-center text-fg-3 hover:text-fg active:cursor-grabbing"
      >
        <DotsSixVerticalIcon size={18} weight="bold" />
      </span>
      <Artwork src={track.thumb} className="pointer-events-none size-10 rounded-[8px]" />
      <div className="pointer-events-none min-w-0 flex-1">
        <Marquee text={track.title} active={false} className="text-sm font-medium text-fg" />
        <p className="truncate text-xs text-fg-2">{track.artist}</p>
      </div>
      <span className="pointer-events-none font-mono text-xs text-fg-3 tabular-nums group-hover:hidden max-md:hidden">
        {track.duration ? formatTime(track.duration) : ""}
      </span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={t.queue.removeX(track.title)}
        title={t.queue.remove}
        className="relative z-10 hidden size-8 place-items-center rounded-full text-fg-2 hover:bg-surface-4 hover:text-fg group-hover:grid max-md:grid"
      >
        <XIcon size={16} />
      </button>
    </Reorder.Item>
  );
}

export function QueueList({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const live = usePlayer((s) => s.status === "playing" || s.status === "loading");
  const jumpTo = usePlayer((s) => s.jumpTo);
  const removeAt = usePlayer((s) => s.removeAt);
  const clearUpcoming = usePlayer((s) => s.clearUpcoming);
  const autoRadio = usePlayer((s) => s.autoRadio);
  const setAutoRadio = usePlayer((s) => s.setAutoRadio);
  const reorderUpcoming = usePlayer((s) => s.reorderUpcoming);

  const current = queue[index];
  const upcoming = useMemo(() => queue.slice(index + 1), [queue, index]);
  const byKey = useMemo(() => {
    const keys = keysFor(upcoming);
    return new Map(keys.map((k, i) => [k, upcoming[i]]));
  }, [upcoming]);
  // The order shown while dragging; given to the player when the row is dropped.
  const [order, setOrder] = useState<string[]>(() => [...byKey.keys()]);
  // A long queue (a whole playlist) shows its next tracks first: every row is a draggable item, heavy by the hundred.
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? order : order.slice(0, SHOWN);
  useEffect(() => setOrder([...byKey.keys()]), [byKey]);

  if (!current) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
        <span className="grid size-14 place-items-center rounded-[14px] bg-surface-3 text-fg-3">
          <QueueIcon size={26} />
        </span>
        <p className="font-medium">{t.queue.emptyTitle}</p>
        <p className="max-w-[28ch] text-sm text-fg-2">{t.queue.emptyBody}</p>
      </div>
    );
  }

  const row = (i: number, isCurrent: boolean) => {
    const track = queue[i];
    return (
      <li key={`${track.id}-${i}`} className="group relative flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-surface-3">
        <button type="button" onClick={() => jumpTo(i)} className="absolute inset-0 rounded-xl" aria-label={t.common.playX(track.title)} />
        <span className="pointer-events-none relative shrink-0">
          <Artwork src={track.thumb} className="size-10 rounded-[8px]" />
          {/* Paused: the pause sign on the cover, so it's plain the track has stopped. */}
          {isCurrent && !live && (
            <span className="absolute inset-0 grid place-items-center rounded-[8px] bg-black/50 text-white">
              <PauseIcon size={16} weight="fill" aria-hidden />
            </span>
          )}
        </span>
        <div className="pointer-events-none min-w-0 flex-1">
          <Marquee text={track.title} active={isCurrent} className={cn("text-sm font-medium", isCurrent ? "text-accent-text" : "text-fg")} />
          <p className="truncate text-xs text-fg-2">{track.artist}</p>
        </div>
        {isCurrent ? (
          <Equalizer live={live} className="mr-2" />
        ) : (
          <>
            <span className="pointer-events-none font-mono text-xs text-fg-3 tabular-nums group-hover:hidden">
              {track.duration ? formatTime(track.duration) : ""}
            </span>
            <button
              type="button"
              onClick={() => removeAt(i)}
              aria-label={t.queue.removeX(track.title)}
              title={t.queue.remove}
              className="relative z-10 hidden size-8 place-items-center rounded-full text-fg-2 hover:bg-surface-4 hover:text-fg group-hover:grid max-md:grid"
            >
              <XIcon size={16} />
            </button>
          </>
        )}
      </li>
    );
  };

  return (
    <div className={cn("flex flex-col gap-4", compact ? "" : "pb-4")}>
      <section>
        <h3 className="px-2 pb-1.5 text-xs font-medium text-fg-3">{t.queue.nowPlaying}</h3>
        <ul>{row(index, true)}</ul>
      </section>

      <section>
        <div className="flex items-center justify-between px-2 pb-1.5">
          <h3 className="text-xs font-medium text-fg-3">
            {t.queue.upNext} <span className="font-mono">{upcoming.length}</span>
          </h3>
          {upcoming.length > 0 && (
            <button type="button" onClick={clearUpcoming} className="text-xs font-medium text-fg-2 hover:text-fg">
              {t.queue.clear}
            </button>
          )}
        </div>
        {upcoming.length ? (
          <Reorder.Group axis="y" values={visible} onReorder={(v) => setOrder(showAll ? v : [...v, ...order.slice(SHOWN)])} as="ul">
            {visible.map((key) => {
              const track = byKey.get(key);
              if (!track) return null;
              const at = () => index + 1 + upcoming.indexOf(track);
              return (
                <UpcomingRow
                  key={key}
                  value={key}
                  track={track}
                  onPlay={() => jumpTo(at())}
                  onRemove={() => removeAt(at())}
                  onDrop={() => reorderUpcoming(order.map((k) => byKey.get(k)!).filter(Boolean))}
                />
              );
            })}
          </Reorder.Group>
        ) : null}
        {upcoming.length > 0 && !showAll && order.length > SHOWN && (
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="mx-2 mt-1 h-10 rounded-full bg-surface-3 px-4 text-sm font-medium text-fg-2 transition-colors hover:text-fg"
          >
            {t.queue.showAll(order.length)}
          </button>
        )}
        {upcoming.length ? null : (
          <p className="px-2 text-sm text-fg-2">
            {t.queue.nothingQueued} {autoRadio ? t.queue.radioContinues : ""}
          </p>
        )}
      </section>

      <label className="mx-2 flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-surface-1 px-3 py-2.5 ring-1 ring-line">
        <span>
          <span className="block text-sm font-medium">{t.queue.autoRadio}</span>
          <span className="block text-xs text-fg-2">{t.queue.autoRadioBody}</span>
        </span>
        <input
          type="checkbox"
          checked={autoRadio}
          onChange={(e) => setAutoRadio(e.target.checked)}
          className="peer sr-only"
        />
        <span
          aria-hidden="true"
          className={cn(
            "relative h-6 w-10 shrink-0 rounded-full transition-colors duration-200 peer-focus-visible:outline-2 peer-focus-visible:outline-accent",
            autoRadio ? "bg-accent" : "bg-surface-4",
          )}
        >
          <span
            className={cn(
              "absolute top-1 left-1 size-4 rounded-full transition-transform duration-200 ease-out-expo",
              autoRadio ? "translate-x-4 bg-accent-ink" : "bg-fg-2",
            )}
          />
        </span>
      </label>
    </div>
  );
}
