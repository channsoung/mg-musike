import { BellRingingIcon, BellSimpleIcon, MusicNotesIcon, PlayIcon, RadioIcon, ShuffleIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { Link } from "react-router";
import { useMemo, useState } from "react";
import { useLocation, useParams } from "react-router";
import { AlbumRow, ArtistRow, ListRow, VideoRow } from "../components/AlbumTiles";
import { usePlayer } from "../player/player";
import { Artwork } from "../components/Artwork";
import { BackButton, EmptyState, PageHeader } from "../components/Page";
import { SelectableTrackList } from "../components/Selection";
import { TrackListSkeleton } from "../components/TrackList";
import { useRemote } from "../hooks/useRemote";
import { useI18n, useT } from "../i18n";
import { api } from "../lib/api";
import { paths } from "../lib/routes";
import { cn } from "../lib/format";
import { useReleases } from "../stores/releases";
import { useLibrary } from "../stores/library";
import { useListening } from "../stores/listening";
import { artistsOf } from "../lib/blocked";
import { useListenTime } from "../components/TrackDetails";
import type { AlbumCard, ArtistPage } from "../lib/types";

/** The newest of an artist's releases: the first album or the first single, whichever came out later. */
function latestOf(page: ArtistPage): { release: AlbumCard; single: boolean } | null {
  const album = page.albums[0];
  const single = page.singles[0];
  if (!album && !single) return null;
  if (!album) return { release: single!, single: true };
  if (!single) return { release: album, single: false };
  return Number(single.year) >= Number(album.year) ? { release: single, single: true } : { release: album, single: false };
}

/** One number about the artist: what it is, small, above it, big. */
function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-[16px] bg-surface-1 px-3.5 py-3">
      <p className="truncate text-[11px] font-medium text-fg-3">{label}</p>
      <p className="mt-0.5 truncate text-lg font-semibold tracking-tight tabular-nums">{value}</p>
    </div>
  );
}

/** How much you've listened to an artist: plays in History (synced) and time in this device's listening log. */
function useYourListening(id: string, name: string) {
  const days = useListening((s) => s.days);
  const history = useLibrary((s) => s.history);
  return useMemo(() => {
    let seconds = 0;
    for (const day of Object.values(days)) seconds += day.a[name] ?? 0;
    const plays = history.filter((h) => h.artistId === id || artistsOf(h).includes(name)).reduce((n, h) => n + (h.plays ?? 1), 0);
    return { seconds, plays };
  }, [days, history, id, name]);
}

/** An artist's greatest hits, ready to pick from. */
export default function Artist() {
  const { id = "" } = useParams();
  const location = useLocation();
  const lang = useI18n((s) => s.lang);
  const t = useT();
  // The bio comes from YouTube Music in the app language.
  const page = useRemote<ArtistPage>(`artist:${lang}:${id}`, (signal) => api.artist(id, signal));
  const [fullBio, setFullBio] = useState(false);
  const name = (page.status === "ok" && page.data.name) || (location.state as { name?: string } | null)?.name || t.artist.fallbackName;
  const following = useReleases((s) => s.artists.some((a) => a.id === id));
  const follow = useReleases((s) => s.follow);
  const unfollow = useReleases((s) => s.unfollow);
  const yours = useYourListening(id, name);
  const playList = usePlayer((s) => s.playList);
  const tap = usePlayer((s) => s.tap);
  const startRadio = usePlayer((s) => s.startRadio);
  const listenTime = useListenTime();
  const compact = useMemo(() => new Intl.NumberFormat(lang === "km" ? "km-KH" : "en", { notation: "compact", maximumFractionDigits: 1 }), [lang]);
  const data = page.status === "ok" ? page.data : null;
  const stats = data
    ? [
        data.subscribers && { label: t.artist.subscribers, value: data.subscribers },
        data.views !== null && data.views !== undefined && { label: t.artist.views, value: compact.format(data.views) },
        yours.plays > 0 && { label: t.artist.yourPlays, value: yours.plays.toLocaleString(lang === "km" ? "km-KH" : "en") },
        yours.seconds >= 60 && { label: t.artist.yourTime, value: listenTime(yours.seconds) },
      ].filter((s): s is { label: string; value: string } => !!s)
    : [];
  const latest = data ? latestOf(data) : null;
  const thumb = page.status === "ok" ? (page.data.albums[0]?.thumb ?? page.data.singles[0]?.thumb ?? page.data.tracks[0]?.thumb ?? "") : "";

  return (
    <div className="pb-8">
      <PageHeader title={name} actions={<BackButton fallback={paths.search} />} />

      <div className="relative mx-4 overflow-hidden rounded-[20px] bg-surface-2 ring-1 ring-line md:mx-6">
        {page.status === "ok" && page.data.banner && (
          <div className="absolute inset-0">
            <Artwork src={page.data.banner} className="size-full" />
          </div>
        )}
        {page.status === "loading" && <div className="skeleton absolute inset-0" />}
        <div aria-hidden="true" className="absolute inset-0 bg-linear-to-t from-black/80 via-black/25 to-transparent" />
        <div className="relative flex min-h-44 flex-col justify-end gap-1 p-5 md:min-h-60 md:p-8">
          <span className="text-xs font-medium text-white/75">{t.artist.label}</span>
          <h1 className="text-[28px] leading-[1.1] font-bold tracking-tight break-words text-white md:text-5xl">{name}</h1>
          {/* As YouTube Music words it, in the app's language: "153M monthly audience". */}
          {data?.audience && <p className="text-sm font-medium text-white/80 tabular-nums">{data.audience}</p>}
          {page.status === "ok" && (
            <button
              type="button"
              onClick={() => (following ? unfollow(id) : follow({ id, name, thumb }))}
              aria-pressed={following}
              title={following ? t.releases.unfollow : t.releases.followBody}
              className={cn(
                "mt-3 flex h-9 items-center gap-1.5 self-start rounded-full px-4 text-[13px] font-semibold backdrop-blur-md transition-colors",
                following ? "bg-white/90 text-black" : "bg-white/15 text-white ring-1 ring-white/40 hover:bg-white/25",
              )}
            >
              {following ? <BellRingingIcon size={16} weight="fill" /> : <BellSimpleIcon size={16} />}
              {following ? t.releases.followingButton : t.releases.follow}
            </button>
          )}
        </div>
      </div>

      {data && data.tracks.length > 0 && (
        <div className="mx-4 mt-3 flex items-center gap-2 md:mx-6">
          <button
            type="button"
            onClick={() => playList(data.tracks)}
            className="flex h-11 items-center gap-2 rounded-full bg-accent pr-5 pl-4 text-sm font-semibold text-accent-ink active:scale-[0.97]"
          >
            <PlayIcon size={18} weight="fill" /> {t.artist.play}
          </button>
          <button
            type="button"
            onClick={() => playList([...data.tracks].sort(() => Math.random() - 0.5))}
            className="flex h-11 items-center gap-2 rounded-full bg-surface-2 pr-5 pl-4 text-sm font-semibold hover:bg-surface-3 active:scale-[0.97]"
          >
            <ShuffleIcon size={18} weight="bold" /> {t.artist.shuffle}
          </button>
          <button
            type="button"
            onClick={() => void startRadio(data.tracks[0]!)}
            aria-label={t.artist.radio}
            title={t.artist.radio}
            className="grid size-11 place-items-center rounded-full bg-surface-2 hover:bg-surface-3 active:scale-[0.97]"
          >
            <RadioIcon size={20} />
          </button>
        </div>
      )}

      {stats.length > 0 && (
        <section aria-label={t.artist.statsTitle} className="mx-4 mt-3 grid grid-cols-2 gap-2 md:mx-6 md:grid-cols-4">
          {stats.map((s) => (
            <Stat key={s.label} label={s.label} value={s.value} />
          ))}
        </section>
      )}

      {page.status === "ok" && page.data.description && (
        <button
          type="button"
          onClick={() => setFullBio((v) => !v)}
          aria-expanded={fullBio}
          className={cn("mx-4 mt-4 max-w-[75ch] text-left text-sm text-fg-2 hover:text-fg md:mx-6", !fullBio && "line-clamp-3")}
        >
          {page.data.description}
        </button>
      )}

      {latest && (
        <Link
          to={paths.album(latest.release.id)}
          state={{ name: latest.release.title }}
          className="mx-4 mt-4 flex items-center gap-3 rounded-[18px] bg-surface-1 p-3 transition-colors hover:bg-surface-2 md:mx-6"
        >
          <Artwork src={latest.release.art} fallback={latest.release.thumb} className="size-16 shrink-0 rounded-[12px]" />
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] font-semibold tracking-wide text-accent-text uppercase">{t.artist.latest}</span>
            <span className="block truncate text-[15px] font-semibold">{latest.release.title}</span>
            <span className="block truncate text-xs text-fg-2">
              {[latest.single ? t.artist.singleKind : t.artist.albumKind, latest.release.year].filter(Boolean).join(" • ")}
            </span>
          </span>
        </Link>
      )}

      {page.status === "ok" && page.data.albums.length > 0 && <AlbumRow title={t.artist.albums} albums={page.data.albums} />}
      {page.status === "ok" && page.data.singles.length > 0 && <AlbumRow title={t.artist.singles} albums={page.data.singles} />}
      {data && data.videos?.length > 0 && <VideoRow title={t.artist.videos} videos={data.videos} onPlay={(i) => tap(data.videos, i)} />}

      <h2 className="px-4 pt-6 pb-1 text-xl font-semibold tracking-tight md:px-6">{t.artist.hits}</h2>

      {page.status === "loading" && <TrackListSkeleton />}

      {page.status === "error" && (
        <EmptyState
          icon={<WarningCircleIcon size={28} />}
          title={t.artist.openFailed}
          body={page.message}
          action={
            <button
              type="button"
              onClick={page.retry}
              className="mt-2 h-11 rounded-full bg-surface-3 px-6 text-sm font-medium hover:bg-surface-4"
            >
              {t.common.retry}
            </button>
          }
        />
      )}

      {page.status === "ok" &&
        (page.data.tracks.length ? (
          <SelectableTrackList key={id} tracks={page.data.tracks} numbered />
        ) : (
          <EmptyState icon={<MusicNotesIcon size={28} />} title={t.artist.noHits} body={t.artist.noHitsBody} />
        ))}

      {data?.lists?.map((l) => <ListRow key={l.title} title={l.title} lists={l.items} />)}
      {data && data.related?.length > 0 && <ArtistRow title={t.artist.related} artists={data.related} />}
    </div>
  );
}
