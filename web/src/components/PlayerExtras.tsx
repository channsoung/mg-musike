import { ChorusButton } from "./ChorusButton";
import { BookmarkSimpleIcon, CheckIcon, GaugeIcon, WaveSineIcon, MoonIcon, PlayIcon, RadioIcon, TrashIcon } from "@phosphor-icons/react";
import { isOff, useRemix } from "../stores/remix";
import { RemixSheet } from "./RemixSheet";
import { useEffect, useState, type ReactNode } from "react";
import { useT } from "../i18n";
import { cn, formatTime } from "../lib/format";
import { SPEEDS, selectCurrent, speedKind, usePlayer } from "../player/player";
import { useLibrary } from "../stores/library";
import { Modal } from "./Modal";

const SLEEP_MINUTES = [15, 30, 45, 60, 90] as const;

function Pill({ active, onClick, label, children }: { active?: boolean; onClick: () => void; label: string; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-colors",
        active ? "bg-accent-soft text-accent-text" : "bg-fg/[0.07] text-fg-2 hover:bg-fg/[0.11] hover:text-fg",
      )}
    >
      {children}
    </button>
  );
}

function Option({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={selected}
      onClick={onClick}
      className="flex w-full items-center justify-between rounded-xl px-3 py-3 text-left text-[15px] hover:bg-surface-3"
    >
      {children}
      {selected && <CheckIcon size={18} weight="bold" className="text-accent-text" />}
    </button>
  );
}

/** The current track's bookmarks: add one at the current moment (with optional words), jump to one, remove one. */
function BookmarksMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const track = usePlayer(selectCurrent);
  // Whole seconds, and only while open: closed, this doesn't re-render with every position update.
  const position = usePlayer((s) => (open ? Math.floor(s.position) : 0));
  const seek = usePlayer((s) => s.seek);
  const all = useLibrary((s) => s.bookmarks);
  const add = useLibrary((s) => s.addBookmark);
  const remove = useLibrary((s) => s.removeBookmark);
  const [note, setNote] = useState("");
  if (!track) return null;
  const marks = all.filter((b) => b.track.id === track.id).sort((a, b) => a.position - b.position);
  return (
    <Modal open={open} onClose={onClose} title={t.bookmarks.title}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          add(track, position, note);
          setNote("");
        }}
        className="flex flex-col gap-2"
      >
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={200}
          placeholder={t.bookmarks.notePlaceholder}
          aria-label={t.bookmarks.notePlaceholder}
          className="h-11 rounded-xl border border-line-strong bg-surface-2 px-3 text-[16px] placeholder:text-fg-3 focus:border-accent focus:outline-none"
        />
        <button type="submit" className="flex h-11 items-center justify-center gap-2 rounded-full bg-accent text-sm font-semibold text-accent-ink">
          <BookmarkSimpleIcon size={18} weight="fill" /> {t.bookmarks.addAt(formatTime(position))}
        </button>
      </form>
      {marks.length > 0 && (
        <ul className="mt-4 flex flex-col">
          {marks.map((b) => (
            <li key={b.id} className="flex items-center gap-1 rounded-xl hover:bg-surface-3">
              <button
                type="button"
                onClick={() => {
                  seek(b.position);
                  onClose();
                }}
                className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left"
              >
                <PlayIcon size={14} weight="fill" className="shrink-0 text-accent-text" />
                <span className="font-mono text-sm tabular-nums">{formatTime(b.position)}</span>
                {b.note && <span className="min-w-0 truncate text-sm text-fg-2">{b.note}</span>}
              </button>
              <button
                type="button"
                onClick={() => remove(b.id)}
                aria-label={t.bookmarks.remove}
                className="mr-1 grid size-9 shrink-0 place-items-center rounded-full text-fg-3 hover:text-fg"
              >
                <TrashIcon size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

/** Time left on the sleep timer, ticking every second while it runs. */
function useSleepLeft(endsAt: number | null): number | null {
  const [, tick] = useState(0);
  useEffect(() => {
    if (endsAt === null) return;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [endsAt]);
  return endsAt === null ? null : Math.max(0, Math.round((endsAt - Date.now()) / 1000));
}

/**
 * Speed and sleep timer, under the player's controls. Speed is kept apart for songs and for videos, so news can run at
 * 1.25× while music plays as it is; the menu says which one it's setting.
 */
/** Speed and sleep timer pills; with `radio`, also one to start a radio from what's playing (the phone's full player). */
export function PlayerExtras({ className, radio = false }: { className?: string; radio?: boolean }) {
  const t = useT();
  const track = usePlayer(selectCurrent);
  const speeds = usePlayer((s) => s.speeds);
  const sleep = usePlayer((s) => s.sleep);
  const setSpeed = usePlayer((s) => s.setSpeed);
  const setSleep = usePlayer((s) => s.setSleep);
  const startRadio = usePlayer((s) => s.startRadio);
  const [menu, setMenu] = useState<"speed" | "sleep" | "bookmarks" | "remix" | null>(null);
  const remixed = useRemix((s) => !isOff(s));
  const duration = usePlayer((s) => s.duration);
  const allMarks = useLibrary((s) => s.bookmarks);
  const marks = track ? allMarks.filter((b) => b.track.id === track.id).sort((a, b) => a.position - b.position) : [];
  // Bookmarks are for long listening: books, news shows, talks, mixes (ten minutes or more).
  const long = (duration || track?.duration || 0) >= 600;
  const left = useSleepLeft(sleep.endsAt);

  const kind = speedKind(track);
  const rate = speeds[kind] || 1;
  const sleeping = sleep.endsAt !== null || sleep.atTrackEnd;
  const sleepLabel = sleep.atTrackEnd ? t.player.sleepEndShort : left !== null ? formatTime(left) : t.player.sleep;

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Pill active={rate !== 1} onClick={() => setMenu("speed")} label={t.player.speedFor(kind === "video")}>
        <GaugeIcon size={16} /> {rate === 1 ? "1×" : `${rate}×`}
      </Pill>
      <Pill active={remixed} onClick={() => setMenu("remix")} label={t.remix.title}>
        <WaveSineIcon size={16} /> {t.remix.short}
      </Pill>
      <Pill active={sleeping} onClick={() => setMenu("sleep")} label={t.player.sleepTimer}>
        <MoonIcon size={16} weight={sleeping ? "fill" : "regular"} /> {sleepLabel}
      </Pill>
      {track && (long || marks.length > 0) && (
        <Pill active={marks.length > 0} onClick={() => setMenu("bookmarks")} label={t.bookmarks.title}>
          <BookmarkSimpleIcon size={16} weight={marks.length ? "fill" : "regular"} /> {marks.length || t.bookmarks.short}
        </Pill>
      )}
      {radio && track && (
        <Pill onClick={() => void startRadio(track)} label={t.nowPlaying.startRadio}>
          <RadioIcon size={16} /> {t.player.radio}
        </Pill>
      )}
      <ChorusButton className="h-9" />

      <Modal open={menu === "speed"} onClose={() => setMenu(null)} title={t.player.speedFor(kind === "video")}>
        <div role="menu" className="flex flex-col">
          {SPEEDS.map((value) => (
            <Option
              key={value}
              selected={value === rate}
              onClick={() => {
                setSpeed(value);
                setMenu(null);
              }}
            >
              {value === 1 ? t.player.speedNormal : `${value}×`}
            </Option>
          ))}
        </div>
        <p className="px-3 pt-2 text-xs text-fg-3">{t.player.speedNote}</p>
      </Modal>

      <RemixSheet open={menu === "remix"} onClose={() => setMenu(null)} />
      {track && <BookmarksMenu open={menu === "bookmarks"} onClose={() => setMenu(null)} />}

      <Modal open={menu === "sleep"} onClose={() => setMenu(null)} title={t.player.sleepTimer}>
        <div role="menu" className="flex flex-col">
          {SLEEP_MINUTES.map((minutes) => (
            <Option
              key={minutes}
              selected={false}
              onClick={() => {
                setSleep(minutes);
                setMenu(null);
              }}
            >
              {t.player.sleepIn(minutes)}
            </Option>
          ))}
          <Option
            selected={sleep.atTrackEnd}
            onClick={() => {
              setSleep("track");
              setMenu(null);
            }}
          >
            {t.player.sleepEnd}
          </Option>
          {sleeping && (
            <button
              type="button"
              onClick={() => {
                setSleep(null);
                setMenu(null);
              }}
              className="mt-1 rounded-xl px-3 py-3 text-left text-[15px] text-danger hover:bg-surface-3"
            >
              {t.player.sleepOff}
            </button>
          )}
        </div>
      </Modal>
    </div>
  );
}
