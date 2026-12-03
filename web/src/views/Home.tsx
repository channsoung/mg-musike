import { ArrowClockwiseIcon, CaretRightIcon, ClockCounterClockwiseIcon, HeartIcon, MagnifyingGlassIcon, PlayIcon, UserCircleIcon } from "@phosphor-icons/react";
import { useEffect, useMemo, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { Artwork } from "../components/Artwork";
import { LogoMark } from "../components/Brand";
import { PageHeader, Section } from "../components/Page";
import { TrackList, TrackListSkeleton } from "../components/TrackList";
import { WatchedBar } from "../components/WatchedBar";
import { useI18n, useT } from "../i18n";
import { cn } from "../lib/format";
import { paths } from "../lib/routes";
import type { FollowedChannel, Track } from "../lib/types";
import { END_MARGIN, resumable, selectCurrent, usePlayer } from "../player/player";
import { useAppearance } from "../stores/appearance";
import { newCount, useChannels } from "../stores/channels";
import { useLibrary } from "../stores/library";
import { COUNTRIES, usePopular } from "../stores/popular";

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

/** A chart entry: the music video's frame with its rank, like YouTube Music's charts. */
function ChartCard({ track, rank, onPlay }: { track: Track; rank: number; onPlay: () => void }) {
  const current = usePlayer((s) => selectCurrent(s)?.id === track.id);
  return (
    <button type="button" onClick={onPlay} className="group flex w-56 shrink-0 snap-start flex-col gap-2 text-left md:w-64">
      <span className="relative block">
        <span className={cn("relative block overflow-hidden rounded-[14px]", current && "ring-2 ring-accent")}>
          <Artwork src={track.thumb} fallback={track.art} className="aspect-video w-full" />
          <WatchedBar id={track.id} />
        </span>
        <span className="absolute top-2 left-2 grid h-7 min-w-7 place-items-center rounded-full bg-black/70 px-2 text-xs font-bold text-white tabular-nums">
          {rank}
        </span>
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
  const chart = state?.status === "ok" ? state.chart : null;
  const tracks = chart?.tracks ?? [];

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
  const tap = usePlayer((s) => s.tap);
  const navigate = useNavigate();
  const t = useT();
  const show = useAppearance();
  const empty = status === "ready" && !favorites.length && !playlists.length && !history.length && !channels.length;

  return (
    <div className="pb-8">
      <PageHeader />

      <div className="px-4 pt-2 pb-6 md:px-6 md:pt-8">
        <h1 className="text-[28px] leading-tight font-semibold tracking-tight md:text-4xl">{t.time.greeting(new Date().getHours())}</h1>
      </div>

      {status === "loading" && <TrackListSkeleton rows={6} />}

      {empty && (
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

      {empty && show.homePopular && (
        <div className="mt-10">
          <PopularShelf />
        </div>
      )}

      {!empty && status === "ready" && (
        <div className="flex flex-col gap-10">
          {show.homeShortcuts && <div className="grid grid-cols-2 gap-2 px-4 md:px-6 lg:grid-cols-3 2xl:grid-cols-4">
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
          </div>}

          {resuming.length > 0 && (
            <Section title={t.home.continueListening}>
              <div className="px-2 md:px-3">
                <TrackList tracks={resuming} header={false} showAlbum={false} />
              </div>
            </Section>
          )}

          {show.homePopular && <PopularShelf />}

          {channels.length > 0 && (
            <Section title={t.channels.fromYourChannels}>
              <div className="flex flex-col gap-4">
                {channels.map((c) => (
                  <ChannelBlock key={c.id} channel={c} />
                ))}
              </div>
            </Section>
          )}

          {show.homeRecent && history.length > 0 && (
            <Section
              title={t.nav.recentlyPlayed}
              action={
                <Link to={paths.history} className="text-sm font-medium text-fg-2 hover:text-fg">
                  {t.home.seeAll}
                </Link>
              }
            >
              <div className="no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 md:scroll-px-6 md:px-6">
                {history.slice(0, 16).map((t, i) => (
                  <RecentCard key={t.id} track={t} onPlay={() => tap(history, i)} />
                ))}
              </div>
            </Section>
          )}

          {show.homeFavorites && favorites.length > 0 && (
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
        </div>
      )}
    </div>
  );
}
