import { browse, cached, GENRE_ID, imagesOf, itemsOf, keyOf, moodsAndGenres, parseKey, shelvesOf, type Genre } from "./browse.js";
import { COUNTRY } from "./charts.js";
import type { Lang } from "./i18n.js";
import { sized, text, toTrack, withClient } from "./search.js";
import type { Track } from "./types.js";

/**
 * Explore: one board of things to open, read from YouTube Music's own browse pages: the moods and genres, this week's
 * new music videos, and the chart playlists and top artists of a country.
 */

export interface ExploreArtist {
  id: string;
  name: string;
  thumb: string;
}

/** A YouTube Music playlist to open: a chart or the week's releases. */
export interface ExplorePlaylist {
  id: string;
  title: string;
  subtitle: string;
  thumb: string;
  art: string;
}

export interface Explore {
  moods: Genre[];
  genres: Genre[];
  /** This week's new music videos. */
  videos: Track[];
  charts: ExplorePlaylist[];
  artists: ExploreArtist[];
  /** YouTube Music's weekly "Released" playlist, when the page has it. */
  released: ExplorePlaylist | null;
}

const HOUR = 60 * 60_000;
const ARTIST_ID = /^UC[\w-]{22}$/;
const PLAYLIST_ID = /^(PL|OLAK|RDCLAK)[\w-]{10,}$/;

const playlistOf = (item: any): ExplorePlaylist | null => {
  const id = String(item?.endpoint?.payload?.browseId ?? item?.id ?? "").replace(/^VL/, "");
  if (!PLAYLIST_ID.test(id)) return null;
  return { id, title: text(item.title), subtitle: text(item.subtitle), ...imagesOf(item) };
};

/** This week's new music videos, and YouTube Music's "Released" playlist when the page has it. */
async function releases(lang: Lang): Promise<{ released: ExplorePlaylist | null; videos: Track[] }> {
  const page = await withClient((yt) => browse(yt, { browseId: "FEmusic_new_releases" }), lang);
  const items = shelvesOf(page).flatMap(itemsOf);
  const released = items.map(playlistOf).find((p): p is ExplorePlaylist => !!p && /^RDCLAK/.test(p.id)) ?? null;
  const videos = items
    .filter((i) => i?.item_type === "video" || i?.item_type === "song")
    .map((i) => toTrack(i, i.item_type === "song" ? "song" : "video"))
    .filter((t): t is Track => !!t);
  return { released: released && { ...released, title: /^released$/i.test(released.title) ? "Released" : released.title }, videos };
}

/** A country's chart playlists (videos, genres) and top artists; countries without charts get the global ones. */
async function charts(gl: string, lang: Lang): Promise<{ charts: ExplorePlaylist[]; artists: ExploreArtist[] }> {
  const page = await withClient(
    (yt) => browse(yt, { browseId: "FEmusic_charts", ...(gl !== "ZZ" ? { formData: { selectedValues: [gl] } } : {}) }),
    lang,
  );
  const items = shelvesOf(page).flatMap(itemsOf);
  const lists = items.map(playlistOf).filter((p): p is ExplorePlaylist => !!p && !!p.title);
  const artists = items
    .filter((i) => i?.item_type === "artist" && ARTIST_ID.test(String(i.id ?? "")))
    .map((i) => {
      const thumbs = i.thumbnail?.contents ?? i.thumbnails ?? [];
      return { id: String(i.id), name: text(i.name ?? i.title), thumb: sized(thumbs[0]?.url, 240) };
    })
    .filter((a) => a.name);
  return { charts: lists, artists };
}

const board = cached(HOUR, async (key): Promise<Explore> => {
  const { lang, id: gl } = parseKey(key);
  const [catalog, fresh, top] = await Promise.all([
    moodsAndGenres(lang).catch(() => ({ moods: [], genres: [] })),
    releases(lang).catch(() => ({ released: null, videos: [] })),
    charts(gl, lang).catch(() => ({ charts: [], artists: [] })),
  ]);
  return { ...catalog, ...fresh, ...top };
});

export const explore = (gl: string, lang: Lang) => board(keyOf(lang, COUNTRY.test(gl) ? gl : "ZZ"));

/** A mood's or genre's picture: the cover of the first playlist on its page. Kept half a day. */
const cover = cached(12 * HOUR, async (key): Promise<string> => {
  const { lang, id } = parseKey(key);
  const page = await withClient((yt) => browse(yt, { browseId: "FEmusic_moods_and_genres_category", params: id }), lang);
  const first = shelvesOf(page).flatMap(itemsOf).find((i) => i?.item_type === "playlist" || i?.item_type === "album");
  return imagesOf(first).art;
});

export const genreCover = (id: string, lang: Lang) => (GENRE_ID.test(id) ? cover(keyOf(lang, id)) : Promise.resolve(""));
