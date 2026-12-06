import { ArrowClockwiseIcon, CaretRightIcon, ClockCounterClockwiseIcon, HeartIcon, MagnifyingGlassIcon, PauseIcon, PlayIcon, UserCircleIcon } from "@phosphor-icons/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Artwork } from "../components/Artwork";
import { LogoMark } from "../components/Brand";
import { EmptyState, PageHeader, Section } from "../components/Page";
import { TrackList, TrackListSkeleton } from "../components/TrackList";
import { WatchedBar } from "../components/WatchedBar";
import { useRemote } from "../hooks/useRemote";
import { useI18n, useT } from "../i18n";
import { api } from "../lib/api";
import { cn, formatTime } from "../lib/format";
import { paths } from "../lib/routes";
import type { Audiobooks, FollowedChannel, PodcastShow, Track } from "../lib/types";
import { END_MARGIN, resumable, selectCurrent, usePlayer } from "../player/player";
import { useAppearance } from "../stores/appearance";
import { newCount, useChannels } from "../stores/channels";
import { useLibrary } from "../stores/library";
import { COUNTRIES, usePopular } from "../stores/popular";
import { useDaylist, useMixes } from "../stores/mixes";
import { historyMixes, type DayMix, type DayPart } from "../lib/dayMixes";
import { withoutBlocked } from "../lib/blocked";
import { Cover } from "../components/Cover";
import { Equalizer } from "../components/Brand";
import { AlbumTile } from "../components/AlbumTiles";
import { useReleases } from "../stores/releases";
import { RadioShelf } from "../components/RadioShelf";

function Shortcut({ to, label, tracks, cover }: { to: string; label: string; tracks: Track[]; cover: ReactNode }) {
  const playList = usePlayer((s) => s.playList);
  const t = useT();
  return (
    <div className="group relative flex h-14 items-center gap-3 overflow-hidden rounded-[12px] bg-surface-2 pr-2 transition-colors hover:bg-surface-3 md:h-16">
      <Link to={to} className="absolute inset-0" aria-label={label} />
      <span className="pointer-events-none size-14 shrink-0 overflow-hidden md:size-16">{cover}</span>
      <span className="pointer-events-none min-w-0 flex-1 truncate text-[13px] font-semibold md:text-sm">{label}</span>
      {tracks.length > 0 && (
        <button
          type="button"
          onClick={() => playList(tracks, 0)}
          aria-label={t.common.playX(label)}
          className="relative z-10 hidden size-10 shrink-0 place-items-center rounded-full bg-accent text-accent-ink opacity-0 shadow-[0_6px_18px_rgb(0_0_0/0.35)] transition-[opacity,transform] duration-200 ease-out-expo group-hover:opacity-100 hover:scale-105 active:scale-95 md:grid"
        >
          <PlayIcon size={18} weight="fill" />
        </button>
      )}
    </div>
  );
}

function RecentCard({ track, onPlay }: { track: Track; onPlay: () => void }) {
  return (
    <button type="button" onClick={onPlay} className="group flex w-36 shrink-0 snap-start flex-col gap-2 text-left md:w-44">
      <span className="relative block">
        <Artwork src={track.art} fallback={track.thumb} className="aspect-square w-full rounded-[14px]" />
        <span className="absolute right-2 bottom-2 grid size-11 translate-y-1 place-items-center rounded-full bg-accent text-accent-ink opacity-0 shadow-[0_8px_20px_rgb(0_0_0/0.4)] transition-[opacity,transform] duration-200 ease-out-expo group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:opacity-100">
          <PlayIcon size={20} weight="fill" />
        </span>
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{track.title}</span>
        <span className="block truncate text-xs text-fg-2">{track.artist}</span>
      </span>
    </button>
  );
}

/** A chart entry: the music video's frame with its rank, like YouTube Music's charts; or, without a rank, a long
 *  video (an audiobook) with its length. */
function ChartCard({ track, rank, onPlay }: { track: Track; rank?: number; onPlay: () => void }) {
  const current = usePlayer((s) => selectCurrent(s)?.id === track.id);
  const playing = usePlayer((s) => s.status === "playing" || s.status === "loading");
  return (
    <button type="button" onClick={onPlay} className="group flex w-56 shrink-0 snap-start flex-col gap-2 text-left md:w-64">
      <span className="relative block">
        <span className={cn("relative block overflow-hidden rounded-[14px]", current && "ring-2 ring-accent")}>
          <Artwork src={track.thumb} fallback={track.art} className="aspect-video w-full" />
          <WatchedBar id={track.id} />
          {/* The current track: bars while it plays, the pause sign once it's paused. */}
          {current && (
            <span className="absolute inset-0 grid place-items-center bg-black/45">
              {playing ? <Equalizer live /> : <PauseIcon size={28} weight="fill" className="text-white" aria-hidden />}
            </span>
          )}
        </span>
        {rank ? (
          <span className="absolute top-2 left-2 grid h-7 min-w-7 place-items-center rounded-full bg-black/70 px-2 text-xs font-bold text-white tabular-nums">
            {rank}
          </span>
        ) : (
          track.duration > 0 && (
            <span className="absolute top-2 left-2 rounded-[6px] bg-black/80 px-1.5 py-0.5 font-mono text-[12px] font-medium text-white">
              {formatTime(track.duration)}
            </span>
          )
        )}
        <span className="absolute right-2 bottom-2 grid size-11 translate-y-1 place-items-center rounded-full bg-accent text-accent-ink opacity-0 shadow-[0_8px_20px_rgb(0_0_0/0.4)] transition-[opacity,transform] duration-200 ease-out-expo group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:opacity-100">
          <PlayIcon size={20} weight="fill" />
        </span>
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{track.title}</span>
        <span className="block truncate text-xs text-fg-2">{track.artist}</span>
      </span>
    </button>
  );
}

/** "Popular now": the most played music videos this day, in the world or a chosen country. */
function PopularShelf() {
  const t = useT();
  const lang = useI18n((s) => s.lang);
  const country = usePopular((s) => s.country);
  const state = usePopular((s) => s.charts[s.country]);
  const setCountry = usePopular((s) => s.setCountry);
  const load = usePopular((s) => s.load);
  const tap = usePlayer((s) => s.tap);

  useEffect(() => {
    void load(country);
  }, [country, load]);

  const names = useMemo(() => {
    try {
      return new Intl.DisplayNames([lang], { type: "region" });
    } catch {
      return null;
    }
  }, [lang]);
  const nameOf = (c: string) => (c === "ZZ" ? t.home.worldwide : (names?.of(c) ?? c));
  const blocked = useLibrary((s) => s.blocked);
  const chart = state?.status === "ok" ? state.chart : null;
  const tracks = useMemo(() => withoutBlocked(chart?.tracks ?? [], blocked), [chart, blocked]);

  return (
    <Section
      title={t.home.popular}
      action={
        tracks.length > 0 && (
          <button type="button" onClick={() => tap(tracks, 0)} className="flex items-center gap-1.5 text-sm font-medium text-fg-2 hover:text-fg">
            <PlayIcon size={14} weight="fill" /> {t.home.playAll}
          </button>
        )
      }
    >
      <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 md:px-6" role="radiogroup" aria-label={t.home.popularWhere}>
        {COUNTRIES.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={c === country}
            onClick={() => setCountry(c)}
            className={cn(
              "h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors",
              c === country ? "bg-fg text-bg" : "bg-surface-2 text-fg-2 hover:bg-surface-3 hover:text-fg",
            )}
          >
            {nameOf(c)}
          </button>
        ))}
      </div>
      {!state || state.status === "loading" ? (
        <div className="flex gap-4 overflow-hidden px-4 md:px-6">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="aspect-video w-56 shrink-0 animate-pulse rounded-[14px] bg-surface-2 md:w-64" />
          ))}
        </div>
      ) : state.status === "error" || !tracks.length ? (
        <button type="button" onClick={() => void load(country, true)} className="mx-4 flex items-center gap-2 text-sm text-fg-3 hover:text-fg md:mx-6">
          <ArrowClockwiseIcon size={16} /> {t.home.popularFailed}
        </button>
      ) : (
        <>
          {chart && chart.country !== country && <p className="px-4 text-xs text-fg-3 md:px-6">{t.home.noChart(nameOf(country))}</p>}
          {chart?.country === "KH" && <p className="px-4 text-xs text-fg-3 md:px-6">{t.home.cambodiaNote}</p>}
          {/* Keyed by country: another chart starts back at #1. */}
          <div key={country} className="no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 md:scroll-px-6 md:px-6">
            {tracks.slice(0, 30).map((track, i) => (
              <ChartCard key={track.id} track={track} rank={i + 1} onPlay={() => tap(tracks, i)} />
            ))}
          </div>
        </>
      )}
    </Section>
  );
}

/** One followed channel on Home: its avatar and name, how many videos are new, and the newest three. */
function ChannelBlock({ channel }: { channel: FollowedChannel }) {
  const t = useT();
  const state = useChannels((s) => s.feeds[channel.id]);
  const seen = useChannels((s) => s.seen[channel.id]);
  const load = useChannels((s) => s.load);

  useEffect(() => {
    void load(channel.id);
  }, [channel.id, load]);

  const feed = state?.status === "ok" ? state.feed : null;
  const fresh = feed ? newCount(feed, seen) : 0;
  return (
    <div className="flex flex-col gap-1">
      <Link to={paths.channel(channel.id)} className="flex items-center gap-3 rounded-[14px] px-4 py-1.5 hover:bg-surface-2 md:px-6">
        {channel.thumb ? (
          <Artwork src={channel.thumb} className="size-9 rounded-full" />
        ) : (
          <span className="grid size-9 place-items-center rounded-full bg-surface-3 text-fg-2">
            <UserCircleIcon size={20} />
          </span>
        )}
        <span className="min-w-0 flex-1 truncate font-medium">{channel.name}</span>
        {fresh > 0 && (
          <span className="shrink-0 rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-ink">{t.channels.newCount(fresh)}</span>
        )}
        <CaretRightIcon size={16} className="shrink-0 text-fg-3" />
      </Link>
      <div className="px-2 md:px-3">
        {!state || state.status === "loading" ? (
          <TrackListSkeleton rows={2} />
        ) : feed ? (
          <TrackList tracks={feed.videos.slice(0, 3)} context={feed.videos} header={false} showAlbum={false} />
        ) : (
          <p className="px-2 py-2 text-sm text-fg-3">{t.channels.failed}</p>
        )}
      </div>
    </div>
  );
}

/** A podcast show's square cover and name; opens its episodes. */
function PodcastCard({ show, wide }: { show: PodcastShow; wide?: boolean }) {
  return (
    <Link
      to={paths.podcast(show.id)}
      state={{ show }}
      className={cn("group flex flex-col gap-2 text-left", wide ? "min-w-0" : "w-36 shrink-0 snap-start md:w-44")}
    >
      <Artwork src={show.thumb} className="aspect-square w-full rounded-[14px] transition-transform duration-300 ease-out-expo group-hover:scale-[1.02]" />
      <span className="min-w-0">
        <span className="line-clamp-2 text-sm leading-snug font-medium">{show.title}</span>
        {show.author && <span className="block truncate text-xs text-fg-2">{show.author}</span>}
      </span>
    </Link>
  );
}

/** "Top podcasts": the week's most listened shows (YouTube Music only charts them for the United States). */
function PodcastShelf({ grid }: { grid?: boolean }) {
  const t = useT();
  const shows = useRemote<PodcastShow[]>("podcasts", () => api.podcasts());
  return (
    <Section title={t.home.topPodcasts}>
      <p className="-mt-2 px-4 text-xs text-fg-3 md:px-6">{t.home.topPodcastsNote}</p>
      {shows.status === "loading" ? (
        <div className="flex gap-4 overflow-hidden px-4 md:px-6">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="aspect-square w-36 shrink-0 animate-pulse rounded-[14px] bg-surface-2 md:w-44" />
          ))}
        </div>
      ) : shows.status === "error" || !shows.data.length ? (
        <button type="button" onClick={shows.retry} className="mx-4 flex items-center gap-2 text-sm text-fg-3 hover:text-fg md:mx-6">
          <ArrowClockwiseIcon size={16} /> {t.home.popularFailed}
        </button>
      ) : grid ? (
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 px-4 sm:grid-cols-3 md:px-6 lg:grid-cols-4 xl:grid-cols-5">
          {shows.data.map((s) => (
            <PodcastCard key={s.id} show={s} wide />
          ))}
        </div>
      ) : (
        <div className="no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 md:scroll-px-6 md:px-6">
          {shows.data.slice(0, 20).map((s) => (
            <PodcastCard key={s.id} show={s} />
          ))}
        </div>
      )}
    </Section>
  );
}

/** Audiobooks: whole books read aloud on YouTube, Khmer first. */
function AudiobookShelves() {
  const t = useT();
  const books = useRemote<Audiobooks>("audiobooks", () => api.audiobooks());
  const tap = usePlayer((s) => s.tap);
  const blocked = useLibrary((s) => s.blocked);
  if (books.status !== "ok") {
    return (
      <Section title={t.home.khmerBooks}>
        {books.status === "loading" ? (
          <div className="flex gap-4 overflow-hidden px-4 md:px-6">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="aspect-video w-56 shrink-0 animate-pulse rounded-[14px] bg-surface-2 md:w-64" />
            ))}
          </div>
        ) : (
          <button type="button" onClick={books.retry} className="mx-4 flex items-center gap-2 text-sm text-fg-3 hover:text-fg md:mx-6">
            <ArrowClockwiseIcon size={16} /> {t.home.popularFailed}
          </button>
        )}
      </Section>
    );
  }
  const rows: [string, Track[]][] = [
    [t.home.khmerBooks, withoutBlocked(books.data.khmer, blocked)],
    [t.home.englishBooks, withoutBlocked(books.data.english, blocked)],
  ];
  return (
    <>
      <p className="-mt-6 px-4 text-xs text-fg-3 md:px-6">{t.home.booksNote}</p>
      {rows.map(
        ([title, tracks]) =>
          tracks.length > 0 && (
            <Section key={title} title={title}>
              <div className="no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 md:scroll-px-6 md:px-6">
                {tracks.map((track, i) => (
                  <ChartCard key={track.id} track={track} onPlay={() => tap(tracks, i)} />
                ))}
              </div>
            </Section>
          ),
      )}
    </>
  );
}

/** "New releases": this year's albums and singles from the artists you follow (stores/releases.ts). */
function NewReleasesShelf() {
  const t = useT();
  const releases = useReleases((s) => s.releases);
  if (!releases.length) return null;
  return (
    <Section title={t.releases.title}>
      <ul className="no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 md:scroll-px-6 md:px-6">
        {releases.slice(0, 20).map((r) => (
          <li key={r.album.id} className="relative w-36 shrink-0 snap-start md:w-44">
            <AlbumTile album={{ ...r.album, artist: r.album.artist || r.artistName }} />
            {r.fresh && (
              <span className="pointer-events-none absolute top-2 left-2 rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold tracking-wide text-accent-ink uppercase">
                {t.releases.badge}
              </span>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

const MIX_TINT: Record<DayMix["key"], string> = {
  daylist: "bg-linear-to-br from-orange-400 to-pink-600",
  repeat: "bg-linear-to-br from-emerald-400 to-teal-700",
  old: "bg-linear-to-br from-amber-300 to-rose-700",
  discover: "bg-linear-to-br from-sky-400 to-indigo-700",
};

/** "Made for you": the Daylist, mixes from History, then mixes built around the artists you play most (stores/mixes.ts). */
function MadeForYouShelf() {
  const t = useT();
  const history = useLibrary((s) => s.history);
  const blocked = useLibrary((s) => s.blocked);
  const mixes = useMixes((s) => s.mixes);
  const status = useMixes((s) => s.status);
  const load = useMixes((s) => s.load);
  const tap = usePlayer((s) => s.tap);
  const lang = useI18n((s) => s.lang);
  const daylistMix = useDaylist((s) => s.mix);
  const daylistWhen = useDaylist((s) => s.when);
  const loadDaylist = useDaylist((s) => s.load);

  useEffect(() => {
    void load(history, blocked);
    void loadDaylist(history, blocked);
  }, [history, blocked, load, loadDaylist]);

  // On repeat, Old favorites and Discover: made here from History and the artist mixes (lib/dayMixes.ts).
  const own = useMemo(() => {
    const made = [...(daylistMix ? [daylistMix] : []), ...historyMixes(history, blocked, mixes.flatMap((m) => m.tracks))];
    return made;
  }, [daylistMix, history, blocked, mixes]);
  const titleOf = (m: DayMix) => {
    if (m.key === "daylist") {
      const part = (daylistWhen.split(" ")[1] ?? "morning") as DayPart;
      const weekday = new Intl.DateTimeFormat(lang, { weekday: "long" }).format(new Date());
      return t.home.daylist(weekday, t.home.dayParts[part]);
    }
    return m.key === "repeat" ? t.home.onRepeat : m.key === "old" ? t.home.oldFavorites : t.home.discover;
  };

  if (!mixes.length && !own.length && status !== "loading") return null;
  return (
    <Section title={t.home.madeForYou}>
      {!mixes.length && !own.length ? (
        <div className="flex gap-4 overflow-hidden px-4 md:px-6">
          {[0, 1, 2].map((i) => (
            <span key={i} className="aspect-square w-36 shrink-0 animate-pulse rounded-[14px] bg-surface-2 md:w-44" />
          ))}
        </div>
      ) : (
        <div className="no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 md:scroll-px-6 md:px-6">
          {own.map((mix) => (
            <button key={mix.key} type="button" onClick={() => tap(mix.tracks, 0)} className="group flex w-36 shrink-0 snap-start flex-col gap-2 text-left md:w-44">
              <span className={cn("relative block overflow-hidden rounded-[14px]", MIX_TINT[mix.key])}>
                <Cover kind="playlist" tracks={mix.tracks} className="aspect-square w-full rounded-[14px] opacity-80 mix-blend-luminosity" />
                {mix.key === "daylist" && (
                  <span className="absolute top-2.5 left-3 text-[11px] font-semibold tracking-wide text-white/90 uppercase">{t.home.daylistNote}</span>
                )}
                <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/80 to-transparent px-3 pt-8 pb-2.5 text-sm font-bold text-white first-letter:uppercase">
                  {titleOf(mix)}
                </span>
              </span>
              <span className="line-clamp-2 text-xs text-fg-2">{mix.artists.join(", ")}</span>
            </button>
          ))}
          {mixes.map((mix) => (
            <button key={mix.artist} type="button" onClick={() => tap(mix.tracks, 0)} className="group flex w-36 shrink-0 snap-start flex-col gap-2 text-left md:w-44">
              <span className="relative block">
                <Cover kind="playlist" tracks={mix.tracks} className="aspect-square w-full rounded-[14px]" />
                <span className="absolute inset-x-0 bottom-0 rounded-b-[14px] bg-linear-to-t from-black/80 to-transparent px-3 pt-8 pb-2.5 text-sm font-bold text-white">
                  {t.home.mixOf(mix.artist)}
                </span>
              </span>
              <span className="line-clamp-2 text-xs text-fg-2">{mix.artists.join(", ")}</span>
            </button>
          ))}
        </div>
      )}
    </Section>
  );
}

const CATEGORIES = ["all", "music", "videos", "radio", "podcasts", "audiobooks", "following"] as const;
type Category = (typeof CATEGORIES)[number];
const CATEGORY_KEY = "musike:home-category";

function readCategory(): Category {
  try {
    const saved = sessionStorage.getItem(CATEGORY_KEY);
    if ((CATEGORIES as readonly string[]).includes(saved ?? "")) return saved as Category;
  } catch {
    /* storage off */
  }
  return "all";
}

/** Spotify-style chips under the greeting: what Home shows. */
function CategoryChips({ value, onChange }: { value: Category; onChange: (c: Category) => void }) {
  const t = useT();
  return (
    <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pb-6 md:px-6" role="tablist" aria-label={t.home.categories.label}>
      {CATEGORIES.map((c) => (
        <button
          key={c}
          type="button"
          role="tab"
          aria-selected={c === value}
          onClick={() => onChange(c)}
          className={cn(
            "h-9 shrink-0 rounded-full px-4 text-sm font-medium transition-colors active:scale-[0.97]",
            c === value ? "bg-accent text-accent-ink" : "bg-surface-2 text-fg hover:bg-surface-3",
          )}
        >
          {t.home.categories[c]}
        </button>
      ))}
    </div>
  );
}

export default function Home() {
  const { favorites, playlists, history, channels, progress, status } = useLibrary();
  // Long videos started but not finished, most recent first: like YouTube's "Continue watching".
  const resuming = useMemo(
    () =>
      Object.values(progress)
        .filter((p) => resumable(p.track, p.duration) && p.position > 15 && p.position < p.duration - END_MARGIN)
        .sort((a, b) => b.at - a.at)
        .slice(0, 6)
        .map((p) => p.track),
    [progress],
  );
  const recentSongs = useMemo(() => history.filter((h) => h.kind !== "video"), [history]);
  const recentVideos = useMemo(() => history.filter((h) => h.kind === "video"), [history]);
  const tap = usePlayer((s) => s.tap);
  const navigate = useNavigate();
  const t = useT();
  const show = useAppearance();
  const [category, setCategoryState] = useState<Category>(readCategory);
  const setCategory = (c: Category) => {
    setCategoryState(c);
    try {
      sessionStorage.setItem(CATEGORY_KEY, c);
    } catch {
      /* this visit only */
    }
  };
  // "?category=radio" (from Library's shortcuts) picks a chip, then leaves the address.
  const [params, setParams] = useSearchParams();
  const asked = params.get("category");
  useEffect(() => {
    if (!asked) return;
    if ((CATEGORIES as readonly string[]).includes(asked)) setCategory(asked as Category);
    setParams((p) => {
      p.delete("category");
      return p;
    }, { replace: true });
  }, [asked]);
  const empty = status === "ready" && !favorites.length && !playlists.length && !history.length && !channels.length;
  const all = category === "all";
  // In "All", the recent row mixes songs and videos; "Music" keeps to songs.
  const recent = category === "music" ? recentSongs : history;

  return (
    <div className="pb-8">
      <PageHeader />

      <div className="px-4 pt-2 pb-4 md:px-6 md:pt-8">
        <h1 className="text-[28px] leading-tight font-semibold tracking-tight md:text-4xl">{t.time.greeting(new Date().getHours())}</h1>
      </div>

      <CategoryChips value={category} onChange={setCategory} />

      {status === "loading" && <TrackListSkeleton rows={6} />}

      {status === "ready" && (
        <div className="flex flex-col gap-10">
          {all && empty && (
            <div className="mx-4 flex flex-col items-start gap-5 rounded-[20px] bg-surface-2 p-6 ring-1 ring-line md:mx-6 md:flex-row md:items-center md:p-8">
              <span className="grid size-16 shrink-0 place-items-center rounded-[18px] bg-accent text-accent-ink">
                <LogoMark className="size-10" />
              </span>
              <div className="flex-1">
                <p className="text-xl font-semibold tracking-tight">{t.home.startTitle}</p>
                <p className="mt-1 max-w-[52ch] text-sm text-fg-2">{t.home.startBody}</p>
              </div>
              <button
                type="button"
                onClick={() => navigate(paths.search)}
                className="flex h-12 items-center gap-2 rounded-full bg-accent pr-6 pl-5 font-semibold text-accent-ink transition-transform active:scale-[0.97]"
              >
                <MagnifyingGlassIcon size={20} weight="bold" /> {t.common.searchMusic}
              </button>
            </div>
          )}

          {all && !empty && show.homeShortcuts && (
            <div className="grid grid-cols-2 gap-2 px-4 md:px-6 lg:grid-cols-3 2xl:grid-cols-4">
              <Shortcut
                to={paths.favorites}
                label={t.nav.favorites}
                tracks={favorites}
                cover={
                  <span className="grid size-full place-items-center bg-accent-soft text-accent-text">
                    <HeartIcon size={24} weight="fill" />
                  </span>
                }
              />
              <Shortcut
                to={paths.history}
                label={t.nav.recentlyPlayed}
                tracks={history}
                cover={
                  <span className="grid size-full place-items-center bg-surface-3 text-fg-2">
                    <ClockCounterClockwiseIcon size={24} />
                  </span>
                }
              />
              {playlists.slice(0, 6).map((p) => (
                <Shortcut
                  key={p.id}
                  to={paths.playlist(p.id)}
                  label={p.name}
                  tracks={p.tracks}
                  cover={<Artwork src={p.tracks[0]?.thumb} className="size-full" />}
                />
              ))}
            </div>
          )}

          {(all || category === "videos" || category === "podcasts") && resuming.length > 0 && (
            <Section title={t.home.continueListening}>
              <div className="px-2 md:px-3">
                <TrackList tracks={resuming} header={false} showAlbum={false} />
              </div>
            </Section>
          )}

          {(all || category === "music") && <NewReleasesShelf />}

          {(all || category === "music") && <MadeForYouShelf />}

          {(category === "music" || (all && show.homePopular)) && <PopularShelf />}

          {category === "podcasts" && <PodcastShelf grid />}

          {category === "audiobooks" && <AudiobookShelves />}

          {category === "radio" && <RadioShelf />}

          {(all || category === "following") && channels.length > 0 && (
            <Section title={t.channels.fromYourChannels}>
              <div className="flex flex-col gap-4">
                {channels.map((c) => (
                  <ChannelBlock key={c.id} channel={c} />
                ))}
              </div>
            </Section>
          )}

          {category === "following" && !channels.length && (
            <EmptyState icon={<UserCircleIcon size={28} />} title={t.home.noFollowing} body={t.home.noFollowingBody} />
          )}

          {(all ? show.homeRecent : category === "music") && recent.length > 0 && (
            <Section
              title={category === "music" ? t.home.recentSongs : t.nav.recentlyPlayed}
              action={
                <Link to={paths.history} className="text-sm font-medium text-fg-2 hover:text-fg">
                  {t.home.seeAll}
                </Link>
              }
            >
              <div className="no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 md:scroll-px-6 md:px-6">
                {recent.slice(0, 16).map((track, i) => (
                  <RecentCard key={track.id} track={track} onPlay={() => tap(recent, i)} />
                ))}
              </div>
            </Section>
          )}

          {category === "videos" && (
            <Section
              title={t.home.recentVideos}
              action={
                recentVideos.length > 0 && (
                  <Link to={paths.history} className="text-sm font-medium text-fg-2 hover:text-fg">
                    {t.home.seeAll}
                  </Link>
                )
              }
            >
              {recentVideos.length ? (
                <div className="px-2 md:px-3">
                  <TrackList tracks={recentVideos.slice(0, 20)} context={recentVideos} header={false} showAlbum={false} />
                </div>
              ) : (
                <p className="px-4 text-sm text-fg-3 md:px-6">{t.home.noVideos}</p>
              )}
            </Section>
          )}

          {(all ? show.homeFavorites : category === "music") && favorites.length > 0 && (
            <Section
              title={t.home.yourFavorites}
              action={
                <Link to={paths.favorites} className="text-sm font-medium text-fg-2 hover:text-fg">
                  {t.home.seeAll}
                </Link>
              }
            >
              <div className="px-2 md:px-3">
                <TrackList tracks={favorites.slice(0, 5)} context={favorites} header={false} showAlbum={false} />
              </div>
            </Section>
          )}

          {all && <PodcastShelf />}
        </div>
      )}
    </div>
  );
}
