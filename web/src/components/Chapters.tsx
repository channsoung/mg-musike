import { CaretRightIcon, ListNumbersIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import { chapterAt, useChapters, type Chapter } from "../lib/chapters";
import { cn, formatTime } from "../lib/format";
import { selectCurrent, usePlayer } from "../player/player";
import { Modal } from "./Modal";

/** The chapter playing now, by index (re-renders when it changes, not with every position update). */
export function useChapterNow(chapters: Chapter[]): number {
  return usePlayer((s) => (chapters.length ? chapterAt(chapters, s.position) : -1));
}

/**
 * A video's chapters as a list: start time and title, the one playing marked and scrolled into view. Picking one
 * plays from its start.
 */
export function ChapterList({ chapters, onPicked, dark = false }: { chapters: Chapter[]; onPicked?: () => void; dark?: boolean }) {
  const seek = usePlayer((s) => s.seek);
  const now = useChapterNow(chapters);
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    (list.current?.children[Math.max(0, now)] as HTMLElement | undefined)?.scrollIntoView({ block: "center" });
    // Only when the list opens: afterwards it stays where the listener scrolled it.
  }, []);

  return (
    <ol ref={list} className="flex flex-col gap-0.5">
      {chapters.map((c, i) => (
        <li key={c.start}>
          <button
            type="button"
            onClick={() => {
              seek(c.start);
              onPicked?.();
            }}
            aria-current={i === now ? "true" : undefined}
            className={cn(
              "flex w-full items-baseline gap-3 rounded-xl px-3 py-2.5 text-left text-[15px] transition-colors",
              dark ? "hover:bg-white/10" : "hover:bg-surface-3",
              i === now ? (dark ? "bg-white/15 font-semibold text-white" : "bg-surface-3 font-semibold text-fg") : dark ? "text-white/80" : "text-fg-2",
            )}
          >
            <span className={cn("w-14 shrink-0 font-mono text-xs tabular-nums", i === now ? "text-accent-text" : dark ? "text-white/50" : "text-fg-3")}>
              {formatTime(c.start)}
            </span>
            <span className="min-w-0 flex-1">{c.title}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/**
 * The chapter playing, as a button under the seek bar: tap for the list of chapters and jump to any of them.
 * Nothing for tracks without chapters.
 */
export function ChapterButton({ className, compact = false }: { className?: string; compact?: boolean }) {
  const t = useT();
  const track = usePlayer(selectCurrent);
  const chapters = useChapters(track);
  const now = useChapterNow(chapters);
  const [open, setOpen] = useState(false);
  if (!chapters.length) return null;
  const chapter = chapters[Math.max(0, now)]!;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`${t.nowPlaying.chapters}: ${chapter.title}`}
        title={t.nowPlaying.chapters}
        className={cn(
          "flex min-w-0 items-center gap-1 rounded-full text-[12px] font-medium text-fg-2 transition-colors hover:text-fg",
          compact ? "size-8 justify-center" : "max-w-full px-2 py-0.5 hover:bg-surface-3",
          className,
        )}
      >
        <ListNumbersIcon size={compact ? 17 : 14} className="shrink-0" />
        {!compact && (
          <>
            <span className="min-w-0 truncate">{chapter.title}</span>
            <CaretRightIcon size={11} weight="bold" className="shrink-0" />
          </>
        )}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={t.nowPlaying.chapters}>
        <div className="-mx-2 max-h-[60dvh] overflow-y-auto">
          <ChapterList chapters={chapters} onPicked={() => setOpen(false)} />
        </div>
      </Modal>
    </>
  );
}
