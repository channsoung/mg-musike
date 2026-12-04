import { BookmarkSimpleIcon, PlayIcon, TrashIcon } from "@phosphor-icons/react";
import { useMemo } from "react";
import { Artwork } from "../components/Artwork";
import { BackButton, EmptyState, PageHeader } from "../components/Page";
import { useT } from "../i18n";
import { formatTime } from "../lib/format";
import { paths } from "../lib/routes";
import type { Bookmark, Track } from "../lib/types";
import { usePlayer } from "../player/player";
import { useLibrary } from "../stores/library";

/** Every saved moment, grouped by track (most recently bookmarked first), each one tap away. */
export default function Bookmarks() {
  const t = useT();
  const bookmarks = useLibrary((s) => s.bookmarks);
  const ready = useLibrary((s) => s.status === "ready");
  const remove = useLibrary((s) => s.removeBookmark);
  const playAt = usePlayer((s) => s.playAt);

  const groups = useMemo(() => {
    const by = new Map<string, { track: Track; marks: Bookmark[] }>();
    for (const b of [...bookmarks].sort((a, c) => c.at - a.at)) {
      const g = by.get(b.track.id) ?? { track: b.track, marks: [] };
      g.marks.push(b);
      by.set(b.track.id, g);
    }
    // Within a track, in the order they come in it.
    for (const g of by.values()) g.marks.sort((a, c) => a.position - c.position);
    return [...by.values()];
  }, [bookmarks]);

  return (
    <div className="pb-8">
      <PageHeader title={t.bookmarks.title} actions={<BackButton fallback={paths.library} />} />
      <div className="px-4 pt-2 pb-6 md:px-6 md:pt-8">
        <h1 className="text-[28px] leading-tight font-bold tracking-tight md:text-5xl">{t.bookmarks.title}</h1>
        <p className="mt-1 max-w-[52ch] text-sm text-fg-2">{t.bookmarks.body}</p>
      </div>

      {ready && !groups.length && <EmptyState icon={<BookmarkSimpleIcon size={28} />} title={t.bookmarks.emptyTitle} body={t.bookmarks.emptyBody} />}

      <div className="flex flex-col gap-6 px-2 md:px-3">
        {groups.map(({ track, marks }) => (
          <section key={track.id}>
            <div className="flex items-center gap-3 px-2 pb-1 md:px-3">
              <Artwork src={track.thumb} className="size-11 shrink-0 rounded-[10px]" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{track.title}</p>
                <p className="truncate text-[13px] text-fg-2">{track.artist}</p>
              </div>
            </div>
            <ul>
              {marks.map((b) => (
                <li key={b.id} className="group flex items-center gap-2 rounded-xl hover:bg-surface-2">
                  <button type="button" onClick={() => playAt(b.track, b.position)} className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2 text-left md:px-3">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-text">
                      <PlayIcon size={14} weight="fill" />
                    </span>
                    <span className="font-mono text-sm tabular-nums">{formatTime(b.position)}</span>
                    {b.note && <span className="min-w-0 truncate text-sm text-fg-2">{b.note}</span>}
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(b.id)}
                    aria-label={t.bookmarks.remove}
                    title={t.bookmarks.remove}
                    className="mr-2 grid size-9 shrink-0 place-items-center rounded-full text-fg-3 hover:bg-surface-3 hover:text-fg"
                  >
                    <TrashIcon size={16} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
