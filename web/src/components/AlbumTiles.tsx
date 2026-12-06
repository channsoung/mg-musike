import { PlayIcon } from "@phosphor-icons/react";
import { Link } from "react-router";
import { formatTime } from "../lib/format";
import { cn } from "../lib/format";
import { paths } from "../lib/routes";
import type { AlbumCard, ArtistCard, ExplorePlaylist, Track } from "../lib/types";
import { Artwork } from "./Artwork";

/** An album cover with its title; opens the album. */
export function AlbumTile({ album, className }: { album: AlbumCard; className?: string }) {
  const sub = [album.artist, album.year].filter(Boolean).join(" · ");
  return (
    <Link to={paths.album(album.id)} state={{ name: album.title }} className={cn("group flex flex-col gap-2", className)}>
      <span className="block overflow-hidden rounded-[14px]">
        <Artwork
          src={album.art}
          fallback={album.thumb}
          className="aspect-square w-full transition-transform duration-300 ease-out-expo group-hover:scale-[1.04]"
        />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">{album.title}</span>
        {sub && <span className="block truncate text-xs text-fg-2">{sub}</span>}
      </span>
    </Link>
  );
}

/** A titled, horizontally scrolling row of albums (an artist's albums or singles). */
export function AlbumRow({ title, albums }: { title: string; albums: AlbumCard[] }) {
  return (
    <section className="flex flex-col gap-3 pt-6">
      <h2 className="px-4 text-xl font-semibold tracking-tight md:px-6">{title}</h2>
      <ul className="no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 md:scroll-px-6 md:px-6">
        {albums.map((a) => (
          <li key={a.id} className="w-36 shrink-0 snap-start md:w-44">
            <AlbumTile album={a} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A titled row that scrolls sideways, as every row on the artist page does. */
function Row({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 pt-6">
      <h2 className="px-4 text-xl font-semibold tracking-tight md:px-6">{title}</h2>
      <ul className="no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 md:scroll-px-6 md:px-6">{children}</ul>
    </section>
  );
}

/** YouTube Music playlists (featured on, an artist's own): each opens the list. */
export function ListRow({ title, lists }: { title: string; lists: ExplorePlaylist[] }) {
  return (
    <Row title={title}>
      {lists.map((l) => (
        <li key={l.id} className="w-36 shrink-0 snap-start md:w-44">
          <Link to={paths.list(l.id)} state={{ list: l }} className="group flex flex-col gap-2">
            <span className="block overflow-hidden rounded-[14px]">
              <Artwork src={l.art} fallback={l.thumb} className="aspect-square w-full transition-transform duration-300 ease-out-expo group-hover:scale-[1.04]" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{l.title}</span>
              {l.subtitle && <span className="block truncate text-xs text-fg-2">{l.subtitle}</span>}
            </span>
          </Link>
        </li>
      ))}
    </Row>
  );
}

/** Artists as round photos in a row ("Fans also like"); each opens the artist. */
export function ArtistRow({ title, artists }: { title: string; artists: ArtistCard[] }) {
  return (
    <Row title={title}>
      {artists.map((a) => (
        <li key={a.id} className="w-28 shrink-0 snap-start md:w-36">
          <Link to={paths.artist(a.id)} state={{ name: a.name }} className="group flex flex-col items-center gap-2 text-center">
            <span className="block w-full overflow-hidden rounded-full">
              <Artwork src={a.thumb} className="aspect-square w-full transition-transform duration-300 ease-out-expo group-hover:scale-[1.04]" />
            </span>
            <span className="w-full min-w-0">
              <span className="block truncate text-sm font-semibold">{a.name}</span>
              {a.info && <span className="block truncate text-[11px] text-fg-2">{a.info}</span>}
            </span>
          </Link>
        </li>
      ))}
    </Row>
  );
}

/** Music videos in a row, wide; a tap plays from that one on. */
export function VideoRow({ title, videos, onPlay }: { title: string; videos: Track[]; onPlay: (index: number) => void }) {
  return (
    <Row title={title}>
      {videos.map((v, i) => (
        <li key={v.id} className="w-56 shrink-0 snap-start md:w-64">
          <button type="button" onClick={() => onPlay(i)} className="group flex w-full flex-col gap-2 text-left">
            <span className="relative block overflow-hidden rounded-[14px]">
              <Artwork src={v.thumb} className="aspect-video w-full transition-transform duration-300 ease-out-expo group-hover:scale-[1.04]" />
              {v.duration > 0 && (
                <span className="absolute right-2 bottom-2 rounded-[6px] bg-black/80 px-1.5 py-0.5 font-mono text-[12px] font-medium text-white">
                  {formatTime(v.duration)}
                </span>
              )}
              <span className="absolute inset-0 grid place-items-center bg-black/0 opacity-0 transition group-hover:bg-black/25 group-hover:opacity-100">
                <PlayIcon size={30} weight="fill" className="text-white" />
              </span>
            </span>
            <span className="line-clamp-2 text-sm leading-snug font-semibold">{v.title}</span>
          </button>
        </li>
      ))}
    </Row>
  );
}

/** Albums as a responsive grid (search results). */
export function AlbumGrid({ albums }: { albums: AlbumCard[] }) {
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-5 px-2 sm:grid-cols-3 md:px-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
      {albums.map((a) => (
        <li key={a.id}>
          <AlbumTile album={a} />
        </li>
      ))}
    </ul>
  );
}

/** Artists as a responsive grid of round photos (search results); each opens the artist. */
export function ArtistGrid({ artists }: { artists: ArtistCard[] }) {
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-6 px-2 sm:grid-cols-3 md:px-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
      {artists.map((a) => (
        <li key={a.id}>
          <Link to={paths.artist(a.id)} state={{ name: a.name }} className="group flex flex-col items-center gap-2 text-center">
            <span className="block w-full overflow-hidden rounded-full">
              <Artwork src={a.thumb} className="aspect-square w-full transition-transform duration-300 ease-out-expo group-hover:scale-[1.04]" />
            </span>
            <span className="w-full min-w-0">
              <span className="block truncate text-sm font-semibold">{a.name}</span>
              {a.info && <span className="block truncate text-xs text-fg-2">{a.info}</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
