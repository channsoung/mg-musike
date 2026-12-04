import { ClockCounterClockwiseIcon, MagnifyingGlassIcon, PauseCircleIcon, PlayCircleIcon, PlayIcon, TrashIcon, XIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { Cover } from "../components/Cover";
import { IconButton, PlayDisc } from "../components/IconButton";
import { Modal } from "../components/Modal";
import { EmptyState, PageHeader } from "../components/Page";
import { TrackList } from "../components/TrackList";
import { useI18n, useT } from "../i18n";
import { cn } from "../lib/format";
import { paths } from "../lib/routes";
import type { Track } from "../lib/types";
import { END_MARGIN, usePlayer } from "../player/player";
import { useLibrary } from "../stores/library";

const DAY = 86_400_000;

/** Midnight at the start of the day `ms` falls in, on this phone's clock. */
function dayOf(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

const FILTERS = ["all", "songs", "videos", "unfinished"] as const;
type Filter = (typeof FILTERS)[number];

interface Section {
  key: string;
  label: string;
  tracks: Track[];
  /** Where the section starts in the whole (filtered) list, so playing a row carries on into older days. */
  offset: number;
}

/** Everything played, newest first, by day, with a search and a way to remove entries. */
export default function History() {
  const t = useT();
  const lang = useI18n((s) => s.lang);
  const history = useLibrary((s) => s.history);
  const ready = useLibrary((s) => s.status === "ready");
  const clearHistory = useLibrary((s) => s.clearHistory);
  const removeMany = useLibrary((s) => s.removeManyFromHistory);
  const progress = useLibrary((s) => s.progress);
  const paused = useLibrary((s) => s.historyPaused);
  const setPaused = useLibrary((s) => s.setHistoryPaused);
  const [filter, setFilter] = useState<Filter>("all");
  const playList = usePlayer((s) => s.playList);
  const [query, setQuery] = useState("");
  const [confirm, setConfirm] = useState(false);

  // Newest play first (entries kept before play times were recorded stay in their order, at the end).
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const found = history.filter((x) => {
      if (q && !`${x.title} ${x.artist} ${x.album ?? ""}`.toLowerCase().includes(q)) return false;
      if (filter === "songs") return x.kind !== "video";
      if (filter === "videos") return x.kind === "video";
      if (filter === "unfinished") {
        const p = progress[x.id];
        return !!p && p.position > 0 && p.position < p.duration - Math.min(END_MARGIN, p.duration / 10);
      }
      return true;
    });
    return [...found].sort((a, b) => (b.playedAt ?? 0) - (a.playedAt ?? 0));
  }, [history, query, filter, progress]);
  // What a row plays: without the play time, which belongs to the history entry, not the track.
  const queue = useMemo(() => list.map(({ playedAt: _, plays: __, ...track }) => track), [list]);

  const sections = useMemo(() => {
    const today = dayOf(Date.now());
    const date = new Intl.DateTimeFormat(lang === "km" ? "km-KH" : "en", { weekday: "long", day: "numeric", month: "long" });
    const out: Section[] = [];
    list.forEach((track, i) => {
      const day = track.playedAt ? dayOf(track.playedAt) : 0;
      const key = String(day);
      const last = out[out.length - 1];
      if (last?.key === key) return void last.tracks.push(queue[i]);
      const label = !day
        ? t.history.earlier
        : day === today
          ? t.history.today
          : Math.round((today - day) / DAY) === 1
            ? t.history.yesterday
            : date.format(day);
      out.push({ key, label, tracks: [queue[i]], offset: i });
    });
    return out;
  }, [list, queue, lang, t]);

  return (
    <div className="pb-8">
      <PageHeader title={t.history.title} mobileOnly />

      <div className="relative">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 -top-20 h-72 bg-linear-to-b from-accent-soft to-transparent" />
        <div className="relative flex flex-col items-center gap-5 px-4 pt-2 pb-6 md:flex-row md:items-end md:gap-6 md:px-6 md:pt-10">
          <Cover kind="history" tracks={history} iconSize={64} className="size-44 shrink-0 rounded-[18px] shadow-[0_24px_60px_rgb(0_0_0/0.4)] md:size-52" />
          <div className="flex min-w-0 flex-col items-center gap-2 text-center md:items-start md:text-left">
            <span className="hidden text-xs font-medium text-fg-2 md:block">{t.collection.labelHistory}</span>
            <h1 className="text-[28px] leading-[1.1] font-bold tracking-tight md:text-5xl lg:text-6xl">{t.history.title}</h1>
            <p className="font-mono text-[13px] text-fg-2">{t.common.tracks(history.length)}</p>
          </div>
        </div>
      </div>

      {history.length > 0 && (
        <div className="flex items-center gap-2 px-4 pb-4 md:px-6">
          <PlayDisc label={t.common.playX(t.history.title)} px={56} disabled={!queue.length} onClick={() => playList(queue, 0)}>
            <PlayIcon size={24} weight="fill" />
          </PlayDisc>
          <div className="relative min-w-0 flex-1">
            <MagnifyingGlassIcon size={18} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-fg-2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.history.search}
              aria-label={t.history.search}
              className="h-11 w-full rounded-full border border-line-strong bg-surface-2 pr-10 pl-10 text-[16px] placeholder:text-fg-3 focus:border-accent focus:bg-surface-1 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label={t.history.clearSearch}
                className="absolute top-1/2 right-1.5 grid size-8 -translate-y-1/2 place-items-center rounded-full text-fg-2 hover:text-fg"
              >
                <XIcon size={16} />
              </button>
            )}
          </div>
          <IconButton label={paused ? t.history.resume : t.history.pause} size="lg" onClick={() => setPaused(!paused)}>
            {paused ? <PlayCircleIcon size={24} /> : <PauseCircleIcon size={24} />}
          </IconButton>
          <IconButton label={t.history.clear} size="lg" onClick={() => setConfirm(true)}>
            <TrashIcon size={22} />
          </IconButton>
        </div>
      )}

      {history.length > 0 && (
        <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pb-4 md:px-6" role="tablist">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={f === filter}
              onClick={() => setFilter(f)}
              className={cn(
                "h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors",
                f === filter ? "bg-fg text-bg" : "bg-surface-2 text-fg-2 hover:bg-surface-3 hover:text-fg",
              )}
            >
              {t.history.filters[f]}
            </button>
          ))}
        </div>
      )}

      {paused && (
        <div className="mx-4 mb-4 flex items-start gap-3 rounded-[16px] bg-surface-2 p-4 ring-1 ring-line md:mx-6">
          <PauseCircleIcon size={22} className="mt-0.5 shrink-0 text-accent-text" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{t.history.pausedTitle}</p>
            <p className="mt-0.5 text-[13px] text-fg-2">{t.history.pausedBody}</p>
          </div>
          <button type="button" onClick={() => setPaused(false)} className="h-9 shrink-0 rounded-full bg-accent px-4 text-[13px] font-semibold text-accent-ink">
            {t.history.resume}
          </button>
        </div>
      )}

      <div className="px-2 md:px-3">
        {sections.map((s) => (
          <section key={s.key} className="pb-4">
            <div className="flex items-center gap-2 px-2 pb-1 md:px-3">
              <h2 className="text-sm font-semibold text-fg-2">{s.label}</h2>
              <span className="text-xs text-fg-3">· {t.history.plays(s.tracks.length)}</span>
              <button
                type="button"
                onClick={() => removeMany(s.tracks.map((x) => x.id))}
                aria-label={t.history.removeDay(s.label)}
                title={t.history.removeDay(s.label)}
                className="ml-auto grid size-8 place-items-center rounded-full text-fg-3 hover:bg-surface-3 hover:text-fg"
              >
                <XIcon size={15} />
              </button>
            </div>
            <TrackList tracks={s.tracks} context={queue} offset={s.offset} inHistory showAlbum header={false} />
          </section>
        ))}
        {history.length > 0 && !list.length && <p className="px-4 py-12 text-center text-sm text-fg-2">{t.history.noMatch(query.trim())}</p>}
        {ready && !history.length && (
          <EmptyState
            icon={<ClockCounterClockwiseIcon size={28} />}
            title={t.collection.emptyHistory}
            body={t.collection.emptyHistoryBody}
            action={
              <Link to={paths.search} className="mt-2 h-11 rounded-full bg-accent px-6 text-sm leading-[44px] font-semibold text-accent-ink">
                {t.common.searchMusic}
              </Link>
            }
          />
        )}
      </div>

      <Modal open={confirm} onClose={() => setConfirm(false)} title={t.history.clearTitle}>
        <p className="text-sm text-fg-2">{t.history.clearBody}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => setConfirm(false)} className="h-11 rounded-full px-5 text-sm font-medium text-fg-2 hover:text-fg">
            {t.common.cancel}
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirm(false);
              clearHistory();
            }}
            className="h-11 rounded-full bg-danger px-6 text-sm font-semibold text-white"
          >
            {t.history.clearNow}
          </button>
        </div>
      </Modal>
    </div>
  );
}
