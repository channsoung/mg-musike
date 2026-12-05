import { ArrowClockwiseIcon, PlayIcon, UserIcon } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Artwork } from "../components/Artwork";
import { PageHeader } from "../components/Page";
import { useRemote } from "../hooks/useRemote";
import { useI18n, useT } from "../i18n";
import { api } from "../lib/api";
import { withoutBlocked } from "../lib/blocked";
import { cn } from "../lib/format";
import { paths } from "../lib/routes";
import type { AlbumCard, Explore as ExploreData, ExploreArtist, ExplorePlaylist, Genre, Track } from "../lib/types";
import { usePlayer } from "../player/player";
import { useLibrary } from "../stores/library";
import { usePopular } from "../stores/popular";
import { useReleases } from "../stores/releases";

/**
 * Explore as one board, Pinterest-style: artists to jump to, chips to narrow it, then moods, genres, new releases and
 * charts woven together in columns, so the board mixes them instead of showing every mood before the first chart.
 */

type Filter = "all" | "moods" | "genres" | "new" | "charts";
const FILTERS: Filter[] = ["all", "moods", "genres", "new", "charts"];
const FILTER_KEY = "musike:explore-filter";

type Tile =
  | { kind: "mood" | "genre"; key: string; genre: Genre }
  | { kind: "album"; key: string; album: AlbumCard }
  | { kind: "video"; key: string; track: Track; index: number }
  | { kind: "list"; key: string; list: ExplorePlaylist };

/** Takes from each list in turn: [[a1, a2], [b1]] → [a1, b1, a2]. */
function weave<T>(lists: T[][]): T[] {
  const out: T[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i]!);
  return out;
}

/** A steady number for a name, so a tile keeps its colour and height between visits. */
function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

// Mood and genre pictures: one request each, at most three at a time, remembered on this device for a week.
const COVERS_KEY = "musike:explore-covers";
const WEEK = 7 * 86_400_000;
const covers: Record<string, { url: string; at: number }> = (() => {
  try {
    return JSON.parse(localStorage.getItem(COVERS_KEY) ?? "{}");
  } catch {
    return {};
  }
})();
const waiting: (() => void)[] = [];
let running = 0;
function nextCover() {
  while (running < 3 && waiting.length) {
    running++;
    waiting.shift()!();
  }
}
function loadCover(id: string): Promise<string> {
  const hit = covers[id];
  if (hit && Date.now() - hit.at < WEEK) return Promise.resolve(hit.url);
  return new Promise((resolve) => {
    waiting.push(() =>
      api
        .genreCover(id)
        .catch(() => "")
        .then((url) => {
          covers[id] = { url, at: Date.now() };
          try {
            localStorage.setItem(COVERS_KEY, JSON.stringify(covers));
          } catch {
            /* full: the next visit asks again */
          }
          resolve(url);
        })
        .finally(() => {
          running--;
          nextCover();
        }),
    );
    nextCover();
  });
}

/** A mood or genre: the cover of its first playlist behind a wash of the mood's own colour, the name set low. */
function MoodTile({ genre, tall }: { genre: Genre; tall: boolean }) {
  const ref = useRef<HTMLAnchorElement>(null);
  const [cover, setCover] = useState(() => covers[genre.id]?.url ?? "");
  const hue = hash(genre.name) % 360;
  useEffect(() => {
    if (cover || !ref.current) return;
    let live = true;
    const seen = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        seen.disconnect();
        loadCover(genre.id).then((url) => live && setCover(url));
      },
      { rootMargin: "200px" },
    );
    seen.observe(ref.current);
    return () => {
      live = false;
      seen.disconnect();
    };
  }, [genre.id]);
  return (
    <Link
      ref={ref}
      to={paths.genre(genre.id)}
      state={{ name: genre.name }}
      className={cn("relative block overflow-hidden rounded-[20px] transition-transform active:scale-[0.98]", tall ? "h-56" : "h-40")}
      style={{ background: `linear-gradient(160deg, hsl(${hue} 70% 45%), hsl(${(hue + 40) % 360} 60% 22%))` }}
    >
      {cover && <img src={cover} alt="" loading="lazy" className="absolute inset-0 size-full object-cover opacity-80 mix-blend-luminosity" />}
      <span
        className="absolute inset-0"
        style={{ background: `linear-gradient(to top, hsl(${hue} 65% 25% / 0.95), hsl(${hue} 65% 35% / 0.35) 60%, transparent)` }}
      />
      <span className="absolute inset-x-4 bottom-3.5 text-[22px] leading-tight font-bold tracking-tight text-white drop-shadow">{genre.name}</span>
    </Link>
  );
}

function Caption({ title, sub }: { title: string; sub: string }) {
  return (
    <span className="block px-1 pt-2">
      <span className="line-clamp-2 text-sm leading-snug font-semibold">{title}</span>
      {sub && <span className="block truncate text-xs text-fg-2">{sub}</span>}
    </span>
  );
}

function BoardTile({ tile, videos, badge }: { tile: Tile; videos: Track[]; badge: string }) {
  const tap = usePlayer((s) => s.tap);
  if (tile.kind === "mood" || tile.kind === "genre") return <MoodTile genre={tile.genre} tall={hash(tile.genre.id) % 3 === 0} />;
  if (tile.kind === "album") {
    return (
      <Link to={paths.album(tile.album.id)} className="group relative block active:scale-[0.98]">
        <Artwork src={tile.album.art || tile.album.thumb} className="aspect-square w-full rounded-[20px]" />
        <span className="absolute top-2.5 left-2.5 rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold tracking-wide text-accent-ink uppercase">
          {badge}
        </span>
        <Caption title={tile.album.title} sub={tile.album.artist} />
      </Link>
    );
  }
  if (tile.kind === "video") {
    return (
      <button type="button" onClick={() => tap(videos, tile.index)} className="group block w-full text-left active:scale-[0.98]">
        <span className="relative block">
          <Artwork src={tile.track.thumb} className="aspect-[4/5] w-full rounded-[20px] object-cover" />
          <span className="absolute right-2.5 bottom-2.5 grid size-9 place-items-center rounded-full bg-black/55 text-white backdrop-blur-md">
            <PlayIcon size={16} weight="fill" />
          </span>
        </span>
        <Caption title={tile.track.title} sub={tile.track.artist} />
      </button>
    );
  }
  if (tile.kind !== "list") return null;
  return (
    <Link to={paths.list(tile.list.id)} state={{ list: tile.list }} className="group block active:scale-[0.98]">
      <Artwork src={tile.list.art || tile.list.thumb} className="aspect-square w-full rounded-[20px]" />
      <Caption title={tile.list.title} sub={tile.list.subtitle} />
    </Link>
  );
}

function ArtistPill({ artist }: { artist: ExploreArtist }) {
  return (
    <Link
      to={paths.artist(artist.id)}
      state={{ name: artist.name }}
      className="flex h-12 shrink-0 items-center gap-2.5 rounded-full bg-surface-2 pr-4 pl-1.5 transition-colors hover:bg-surface-3"
    >
      {artist.thumb ? (
        <Artwork src={artist.thumb} className="size-9 rounded-full" />
      ) : (
        <span className="grid size-9 place-items-center rounded-full bg-surface-4 text-fg-2">
          <UserIcon size={18} />
        </span>
      )}
      <span className="max-w-[10rem] truncate text-sm font-semibold">{artist.name}</span>
    </Link>
  );
}

/** Your own most played artists first (from History), then the country's top artists. */
function useArtists(top: ExploreArtist[]): ExploreArtist[] {
  const history = useLibrary((s) => s.history);
  return useMemo(() => {
    const mine = new Map<string, ExploreArtist & { plays: number }>();
    for (const h of history) {
      if (!h.artistId || h.station) continue;
      const a = mine.get(h.artistId) ?? { id: h.artistId, name: h.artist.split(/,| & /)[0]!.trim(), thumb: h.thumb, plays: 0 };
      a.plays += h.plays ?? 1;
      mine.set(h.artistId, a);
    }
    const ranked = [...mine.values()].sort((a, b) => b.plays - a.plays).slice(0, 8);
    const seen = new Set(ranked.map((a) => a.id));
    return [...ranked, ...top.filter((a) => !seen.has(a.id))].slice(0, 24);
  }, [history, top]);
}

function Skeleton() {
  return (
    <div className="columns-2 gap-3 px-4 md:columns-3 md:px-6 xl:columns-4">
      {[40, 56, 48, 40, 56, 44].map((h, i) => (
        <span key={i} className="skeleton mb-3 block rounded-[20px]" style={{ height: `${h * 4}px` }} />
      ))}
    </div>
  );
}

export default function Explore() {
  const t = useT();
  const lang = useI18n((s) => s.lang);
  const country = usePopular((s) => s.country);
  const blocked = useLibrary((s) => s.blocked);
  const followed = useReleases((s) => s.releases);
  const board = useRemote<ExploreData>(`explore:${lang}:${country}`, () => api.explore(country));
  const data = board.status === "ok" ? board.data : null;
  const artists = useArtists(data?.artists ?? []);
  const navigate = useNavigate();
  const [filter, setFilterState] = useState<Filter>(() => {
    const saved = sessionStorage.getItem(FILTER_KEY) as Filter | null;
    return saved && FILTERS.includes(saved) ? saved : "all";
  });
  const setFilter = (f: Filter) => {
    setFilterState(f);
    sessionStorage.setItem(FILTER_KEY, f);
  };

  const videos = useMemo(() => (data ? withoutBlocked(data.videos, blocked) : []), [data, blocked]);
  const tiles = useMemo((): Tile[] => {
    if (!data) return [];
    const moods: Tile[] = data.moods.map((g) => ({ kind: "mood", key: `m:${g.id}`, genre: g }));
    const genres: Tile[] = data.genres.map((g) => ({ kind: "genre", key: `g:${g.id}`, genre: g }));
    const fresh: Tile[] = [
      ...followed.slice(0, 12).map((r): Tile => ({ kind: "album", key: `a:${r.album.id}`, album: { ...r.album, artist: r.album.artist || r.artistName } })),
      ...(data.released ? [{ kind: "list", key: `l:${data.released.id}`, list: data.released } as Tile] : []),
      ...videos.map((track, index): Tile => ({ kind: "video", key: `v:${track.id}`, track, index })),
    ];
    const charts: Tile[] = data.charts.map((list) => ({ kind: "list", key: `l:${list.id}`, list }));
    if (filter === "moods") return moods;
    if (filter === "genres") return genres;
    if (filter === "new") return fresh;
    if (filter === "charts") return charts;
    return weave([weave([moods, genres]), fresh, charts]);
  }, [data, videos, followed, filter]);

  return (
    <div className="pb-8">
      <PageHeader title={t.nav.explore} />

      {artists.length > 0 && (
        <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pt-1 pb-4 md:px-6">
          {artists.map((a) => (
            <ArtistPill key={a.id} artist={a} />
          ))}
        </div>
      )}

      <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pb-4 md:px-6" role="tablist" aria-label={t.explore.filters}>
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            role="tab"
            aria-selected={f === filter}
            onClick={() => setFilter(f)}
            className={cn(
              "h-9 shrink-0 rounded-full px-4 text-sm font-medium transition-colors active:scale-[0.97]",
              f === filter ? "bg-fg text-bg" : "bg-surface-2 text-fg hover:bg-surface-3",
            )}
          >
            {t.explore.filter[f]}
          </button>
        ))}
      </div>

      {board.status === "loading" && <Skeleton />}
      {board.status === "error" && (
        <button type="button" onClick={board.retry} className="mx-4 flex items-center gap-2 text-sm text-fg-2 hover:text-fg md:mx-6">
          <ArrowClockwiseIcon size={16} /> {t.explore.failed}
        </button>
      )}
      {data && !tiles.length && (
        <p className="px-4 text-sm text-fg-2 md:px-6">
          {filter === "new" ? t.explore.noNew : t.explore.empty}{" "}
          {filter === "new" && (
            <button type="button" onClick={() => navigate(paths.search)} className="font-semibold text-accent-text">
              {t.explore.findArtists}
            </button>
          )}
        </p>
      )}

      <div className="columns-2 gap-3 px-4 md:columns-3 md:px-6 xl:columns-4">
        {tiles.map((tile) => (
          <div key={tile.key} className="mb-3 break-inside-avoid">
            <BoardTile tile={tile} videos={videos} badge={t.releases.badge} />
          </div>
        ))}
      </div>
    </div>
  );
}
