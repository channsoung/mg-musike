import {
  ArrowCircleDownIcon,
  BookmarkSimpleIcon,
  CaretDownIcon,
  ChartBarIcon,
  ClockCounterClockwiseIcon,
  HeartIcon,
  PlusIcon,
  RadioIcon,
  UserCircleIcon,
  WaveformIcon,
  YoutubeLogoIcon,
  type Icon,
} from "@phosphor-icons/react";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { useShallow } from "zustand/react/shallow";
import { Artwork } from "../components/Artwork";
import { Cover } from "../components/Cover";
import { NamePlaylistDialog } from "../components/Dialogs";
import { ImportPlaylistDialog } from "../components/ImportPlaylistDialog";
import { PageHeader } from "../components/Page";
import { useI18n, useT } from "../i18n";
import { artistsOf } from "../lib/blocked";
import { cn } from "../lib/format";
import { paths } from "../lib/routes";
import { SMART_IDS, smartTracks } from "../lib/smart";
import { runRules } from "../lib/smartRules";
import { useSmartLists } from "../stores/smartLists";
import { SmartEditor } from "../components/SmartEditor";
import { formatBytes, useDownloads } from "../stores/downloads";
import { useLibrary } from "../stores/library";
import { useListening } from "../stores/listening";

/** Playlists shown before "Show more". */
const FOLD = 5;

interface Face {
  value: string;
  label: string;
  sub: string;
}

/** This year's listening, for the card at the top: minutes, plays, and the top song, artist and album. */
function useYear() {
  const days = useListening((s) => s.days);
  const history = useLibrary((s) => s.history);
  return useMemo(() => {
    const year = new Date().getFullYear();
    const since = new Date(year, 0, 1).getTime();
    let seconds = 0;
    const byArtist = new Map<string, number>();
    for (const [key, d] of Object.entries(days)) {
      if (!key.startsWith(`${year}-`)) continue;
      seconds += d.s;
      for (const [name, s] of Object.entries(d.a)) if (name !== "?") byArtist.set(name, (byArtist.get(name) ?? 0) + s);
    }
    const played = history.filter((h) => (h.playedAt ?? 0) >= since && !h.station);
    const plays = played.reduce((n, h) => n + (h.plays ?? 1), 0);
    const topSong = [...played].sort((a, b) => (b.plays ?? 1) - (a.plays ?? 1))[0];
    const topArtist = [...byArtist.entries()].sort((a, b) => b[1] - a[1])[0];
    const byAlbum = new Map<string, { plays: number; artist: string }>();
    for (const h of played) {
      if (!h.album || h.kind === "video") continue;
      const a = byAlbum.get(h.album) ?? { plays: 0, artist: artistsOf(h)[0] ?? h.artist };
      a.plays += h.plays ?? 1;
      byAlbum.set(h.album, a);
    }
    const topAlbum = [...byAlbum.entries()].sort((a, b) => b[1].plays - a[1].plays)[0];
    // The first day this device heard anything: the oldest listening day or play, whichever is older.
    const firstDay = Object.keys(days).sort()[0];
    const firstPlay = Math.min(...history.map((h) => h.playedAt ?? Infinity));
    const first = Math.min(firstDay ? new Date(`${firstDay}T00:00`).getTime() : Infinity, firstPlay);
    return { year, minutes: Math.round(seconds / 60), plays, topSong, topArtist, topAlbum, since: Number.isFinite(first) ? first : Date.now() };
  }, [days, history]);
}

/** "Your listening experience": a card a face at a time (swipe), each a number or a name over a small label. */
function ListeningCard() {
  const t = useT();
  const lang = useI18n((s) => s.lang);
  const y = useYear();
  const navigate = useNavigate();
  const strip = useRef<HTMLDivElement>(null);
  const [front, setFront] = useState(0);

  const faces: Face[] = [{ value: y.minutes.toLocaleString(lang), label: t.libraryCard.minutes, sub: t.libraryCard.plays(y.plays, y.year) }];
  if (y.topSong) faces.push({ value: y.topSong.title, label: t.libraryCard.topSong, sub: `${y.topSong.artist} · ${t.libraryCard.playCount(y.topSong.plays ?? 1)}` });
  if (y.topArtist) faces.push({ value: y.topArtist[0], label: t.libraryCard.topArtist, sub: t.stats.minutes(Math.max(1, Math.round(y.topArtist[1] / 60))) });
  if (y.topAlbum) faces.push({ value: y.topAlbum[0], label: t.libraryCard.topAlbum, sub: `${y.topAlbum[1].artist} · ${t.libraryCard.playCount(y.topAlbum[1].plays)}` });

  const since = new Intl.DateTimeFormat(lang, { month: "2-digit", year: "2-digit" }).format(y.since);

  return (
    <section className="px-4 pt-2 md:px-6" aria-label={t.libraryCard.title}>
      <div className="relative overflow-hidden rounded-[24px] bg-gradient-to-br from-accent/45 via-accent/15 to-surface-2 ring-1 ring-white/5">
        <div
          ref={strip}
          onScroll={(e) => {
            const el = e.currentTarget;
            setFront(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
          }}
          className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto"
        >
          {faces.map((f, i) => (
            <button
              key={i}
              type="button"
              onClick={() => navigate(paths.replay)}
              className="flex w-full shrink-0 snap-center flex-col gap-1 p-5 text-left md:p-6"
            >
              <span className="flex items-center justify-between text-[11px] font-semibold tracking-[0.16em] text-fg-2 uppercase">
                {t.libraryCard.title}
                <WaveformIcon size={22} weight="bold" className="text-fg" />
              </span>
              <span className={cn("mt-4 line-clamp-1 font-bold tracking-tight", i === 0 ? "text-[44px] leading-none" : "text-[28px] leading-tight")}>
                {f.value}
              </span>
              <span className="text-[11px] font-semibold tracking-[0.16em] text-fg-2 uppercase">{f.label}</span>
              <span className="mt-5 flex items-end justify-between gap-3">
                <span className="min-w-0">
                  <span className="block text-sm font-semibold tracking-wide uppercase">{t.libraryCard.you}</span>
                  <span className="block truncate text-xs text-fg-2">{f.sub}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-[10px] font-semibold tracking-[0.14em] text-fg-2 uppercase">{t.libraryCard.memberSince}</span>
                  <span className="block font-mono text-base font-semibold tracking-widest">{since}</span>
                </span>
              </span>
            </button>
          ))}
        </div>
        {faces.length > 1 && (
          <span className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center gap-1.5">
            {faces.map((_, i) => (
              <span key={i} className={cn("h-1.5 rounded-full transition-all", i === front ? "w-4 bg-fg" : "w-1.5 bg-fg/35")} />
            ))}
          </span>
        )}
      </div>
    </section>
  );
}

/** One of Library's shortcuts: an accent badge, a name and a line under it. */
function Shortcut({ to, icon: IconOf, name, sub }: { to: string; icon: Icon; name: string; sub: string }) {
  return (
    <li>
      <Link to={to} className="flex h-full items-center gap-3 rounded-[18px] bg-surface-2 p-3 transition-colors hover:bg-surface-3 active:scale-[0.98]">
        <span className="grid size-11 shrink-0 place-items-center rounded-[12px] bg-accent-soft text-accent-text">
          <IconOf size={22} weight="fill" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-semibold">{name}</span>
          <span className="block truncate text-xs text-fg-2">{sub}</span>
        </span>
      </Link>
    </li>
  );
}

/** A line of the playlist list: a small cover (or an icon), a name and a line under it. */
function Line({ to, onClick, picture, name, sub }: { to?: string; onClick?: () => void; picture: ReactNode; name: string; sub: string }) {
  const body = (
    <>
      {picture}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{name}</span>
        <span className="block truncate text-sm text-fg-2">{sub}</span>
      </span>
    </>
  );
  const cls = "flex w-full items-center gap-3 rounded-[14px] px-2 py-1.5 text-left transition-colors hover:bg-surface-2";
  return (
    <li>
      {to ? (
        <Link to={to} className={cls}>
          {body}
        </Link>
      ) : (
        <button type="button" onClick={onClick} className={cls}>
          {body}
        </button>
      )}
    </li>
  );
}

const iconBox = (icon: ReactNode) => (
  <span className="grid size-12 shrink-0 place-items-center rounded-[10px] bg-surface-3 text-fg">{icon}</span>
);

function Heading({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between px-4 pb-2 md:px-6">
      <h2 className="text-lg font-semibold tracking-tight">{children}</h2>
      {action}
    </div>
  );
}

export default function Library() {
  const { favorites, playlists, history, channels, progress, bookmarks, createPlaylist } = useLibrary();
  const smart = useMemo(
    () => SMART_IDS.map((id) => ({ id, tracks: smartTracks(id, { history, favorites, progress }) })),
    [history, favorites, progress],
  );
  const downloads = useDownloads(useShallow((s) => ({ available: s.available, entries: s.entries })));
  const downloadList = Object.values(downloads.entries);
  const smartLists = useSmartLists((s) => s.lists);
  const mySmart = useMemo(
    () =>
      smartLists.map((l) => ({
        id: l.id,
        name: l.name,
        tracks: runRules(l.rules, { history, favorites, downloads: Object.values(downloads.entries).map((e) => e.track) }),
      })),
    [smartLists, history, favorites, downloads.entries],
  );
  const [makingSmart, setMakingSmart] = useState(false);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const t = useT();

  const shown = open ? playlists : playlists.slice(0, FOLD);

  return (
    <div className="pb-8">
      <PageHeader
        title={t.nav.library}
        actions={
          <Link
            to={paths.history}
            aria-label={t.nav.recentlyPlayed}
            title={t.nav.recentlyPlayed}
            className="grid size-10 place-items-center rounded-full bg-surface-3 hover:bg-surface-4"
          >
            <ClockCounterClockwiseIcon size={20} />
          </Link>
        }
      />
      <ImportPlaylistDialog open={importing} onClose={() => setImporting(false)} />

      <ListeningCard />

      <ul className="grid grid-cols-2 gap-2.5 px-4 pt-4 max-md:[&>li:last-child:nth-child(odd)]:col-span-2 md:grid-cols-3 md:px-6 xl:grid-cols-6">
        <Shortcut to={paths.favorites} icon={HeartIcon} name={t.nav.favorites} sub={t.common.tracks(favorites.length)} />
        {downloads.available && (
          <Shortcut
            to={paths.downloads}
            icon={ArrowCircleDownIcon}
            name={t.downloads.title}
            sub={downloadList.length ? formatBytes(downloadList.reduce((sum, e) => sum + e.size, 0)) : t.libraryCard.offline}
          />
        )}
        <Shortcut to={paths.history} icon={ClockCounterClockwiseIcon} name={t.nav.recentlyPlayed} sub={t.common.tracks(history.length)} />
        <Shortcut to={paths.bookmarks} icon={BookmarkSimpleIcon} name={t.bookmarks.title} sub={t.bookmarks.count(bookmarks.length)} />
        <Shortcut to={`${paths.home}?category=radio`} icon={RadioIcon} name={t.home.categories.radio} sub={t.libraryCard.liveStations} />
        <Shortcut to={paths.stats} icon={ChartBarIcon} name={t.stats.title} sub={t.libraryCard.statsSub} />
      </ul>

      <section className="pt-8">
        <Heading>{t.libraryCard.playlists}</Heading>
        <ul className="grid gap-0.5 px-2 md:grid-cols-2 md:px-4 xl:grid-cols-3">
          <Line onClick={() => setCreating(true)} picture={iconBox(<PlusIcon size={22} weight="bold" />)} name={t.nav.newPlaylist} sub={t.libraryCard.newSub} />
          <Line
            onClick={() => setImporting(true)}
            picture={iconBox(<YoutubeLogoIcon size={22} />)}
            name={t.importPlaylist.title}
            sub={t.libraryCard.importSub}
          />
          {shown.map((p) => (
            <Line
              key={p.id}
              to={paths.playlist(p.id)}
              picture={<Cover kind="playlist" tracks={p.tracks} iconSize={20} className="size-12 shrink-0 rounded-[10px]" />}
              name={p.name}
              sub={t.library.playlistSub(p.tracks.length)}
            />
          ))}
        </ul>
        {playlists.length > FOLD && (
          <button
            type="button"
            onClick={() => setOpen(!open)}
            className="mx-4 mt-1 flex h-9 items-center gap-1 rounded-full px-2 text-sm font-semibold text-fg-2 hover:text-fg md:mx-6"
          >
            {open ? t.libraryCard.showLess : t.libraryCard.showMore(playlists.length - FOLD)}
            <CaretDownIcon size={14} className={cn("transition-transform", open && "rotate-180")} />
          </button>
        )}
        {playlists.length === 0 && <p className="px-4 pt-2 text-sm text-fg-2 md:px-6">{t.library.noPlaylists}</p>}
      </section>

      <section className="pt-8">
        <Heading>{t.smart.sectionTitle}</Heading>
        <ul className="no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 md:scroll-px-6 md:px-6">
          {mySmart.map((s) => (
            <li key={s.id} className="w-32 shrink-0 snap-start md:w-40">
              <Link to={paths.smart(s.id)} className="group block">
                <Cover
                  kind={s.tracks.length >= 4 ? "playlist" : "smart"}
                  tracks={s.tracks}
                  iconSize={30}
                  className="aspect-square w-full rounded-[14px] transition-transform group-active:scale-[0.97]"
                />
                <span className="mt-2 block truncate text-sm font-medium">{s.name}</span>
                <span className="block truncate text-xs text-fg-2">{t.common.tracks(s.tracks.length)}</span>
              </Link>
            </li>
          ))}
          {smart.map((s) => (
            <li key={s.id} className="w-32 shrink-0 snap-start md:w-40">
              <Link to={paths.smart(s.id)} className="group block">
                <Cover
                  kind={s.tracks.length >= 4 ? "playlist" : "smart"}
                  tracks={s.tracks}
                  iconSize={30}
                  className="aspect-square w-full rounded-[14px] transition-transform group-active:scale-[0.97]"
                />
                <span className="mt-2 block truncate text-sm font-medium">{t.smart[s.id].title}</span>
                <span className="block truncate text-xs text-fg-2">{t.common.tracks(s.tracks.length)}</span>
              </Link>
            </li>
          ))}
          <li className="w-32 shrink-0 snap-start md:w-40">
            <button type="button" onClick={() => setMakingSmart(true)} className="group block w-full text-left">
              <span className="grid aspect-square w-full place-items-center rounded-[14px] border-2 border-dashed border-line-strong text-fg-2 transition-transform group-active:scale-[0.97]">
                <PlusIcon size={30} />
              </span>
              <span className="mt-2 block truncate text-sm font-medium">{t.smartEditor.create}</span>
            </button>
          </li>
        </ul>
        <SmartEditor open={makingSmart} onClose={() => setMakingSmart(false)} onSaved={(id) => navigate(paths.smart(id))} />
      </section>

      {channels.length > 0 && (
        <section className="pt-8">
          <Heading>{t.channels.title}</Heading>
          <ul className="no-scrollbar flex gap-4 overflow-x-auto px-4 md:px-6">
            {channels.map((c) => (
              <li key={c.id} className="w-24 shrink-0">
                <Link to={paths.channel(c.id)} className="flex flex-col items-center gap-2 text-center">
                  {c.thumb ? (
                    <Artwork src={c.thumb} className="size-20 rounded-full" />
                  ) : (
                    <span className="grid size-20 place-items-center rounded-full bg-surface-3 text-fg-2">
                      <UserCircleIcon size={36} />
                    </span>
                  )}
                  <span className="line-clamp-2 text-xs font-medium">{c.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <NamePlaylistDialog
        open={creating}
        title={t.nav.newPlaylist}
        action={t.library.create}
        onClose={() => setCreating(false)}
        onSubmit={async (name) => {
          const p = await createPlaylist(name);
          setCreating(false);
          if (p) navigate(paths.playlist(p.id));
        }}
      />
    </div>
  );
}

