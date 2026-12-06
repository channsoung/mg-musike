import { YTMusic, type Innertube } from "youtubei.js";
import { isLang, msg, type Lang } from "./i18n.js";
import { cleanQuery } from "./lyrics.js";
import { isExplicit, sized, text, toTrack, withClient } from "./search.js";
import type { Track } from "./types.js";
import { ALBUM_ID, HttpError, VIDEO_ID } from "./types.js";

export interface Genre {
  /** YouTube Music's opaque "params" for the genre page. */
  id: string;
  name: string;
}

export interface GenreArtist {
  id: string;
  name: string;
  /** Cover of one of their releases in this genre (artist photos would cost a request each). */
  thumb: string;
  art: string;
  /** A few of their songs in this genre, to recognize them by. */
  hits: string[];
}

export interface GenrePage {
  id: string;
  name: string;
  /** The first page of artists; more come from `genreArtists`. */
  artists: GenreArtist[];
  hasMoreArtists: boolean;
  tracks: Track[];
}

/** An album or single as a cover in a list (artist page, search). */
export interface AlbumCard {
  id: string;
  title: string;
  /** Empty on an artist's own page, where it goes without saying. */
  artist: string;
  year: string;
  thumb: string;
  art: string;
}

export interface ArtistPage {
  id: string;
  name: string;
  description: string;
  banner: string;
  /** YouTube Music's own line, in the page's language: "153M monthly audience". Empty when it gives none. */
  audience: string;
  /** Subscribers, short: "13.7M". */
  subscribers: string;
  /** Views of all the artist's videos, or null. */
  views: number | null;
  tracks: Track[];
  albums: AlbumCard[];
  singles: AlbumCard[];
  /** Their music videos (and live performances), from the page's video rows. */
  videos: Track[];
  /** Rows of YouTube Music playlists, titled as the page titles them ("Featured on", "Playlists by …"). */
  lists: { title: string; items: { id: string; title: string; subtitle: string; thumb: string; art: string }[] }[];
  /** "Fans might also like". */
  related: { id: string; name: string; info: string; thumb: string }[];
}

export interface AlbumPage {
  id: string;
  title: string;
  artist: string;
  artistId: string | null;
  /** YouTube Music's own lines, in the request's language: "Album • 1991", "13 songs • 49 minutes". */
  kind: string;
  info: string;
  thumb: string;
  art: string;
  tracks: Track[];
}

export { ALBUM_ID };

export const GENRE_ID = /^[\w-]{8,120}={0,2}$/;
export const ARTIST_ID = /^UC[\w-]{22}$/;

const MINUTE = 60_000;
const ARTISTS_PAGE = 40;
/** Enough for anyone browsing; stops reading playlists after that. */
const MAX_ARTISTS = 600;
const PLAYLISTS_PER_ROUND = 4;
const MAX_GENRE_TRACKS = 150;
const MAX_HITS = 50;

/** Time-boxed memo: these pages change slowly, and going back and forth between them should be instant. */
export function cached<T>(ttl: number, load: (key: string) => Promise<T>): (key: string) => Promise<T> {
  const memo = new Map<string, { at: number; value: Promise<T> }>();
  return (key) => {
    const hit = memo.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.value;
    if (memo.size > 200) memo.delete(memo.keys().next().value!);
    const value = load(key);
    memo.set(key, { at: Date.now(), value });
    // Failures are not cached, so the next visit tries again.
    value.catch(() => memo.get(key)?.value === value && memo.delete(key));
    return value;
  };
}

// youtubei.js has no typed helper for the genre pages, so these responses are read defensively.
export const browse = (yt: Innertube, payload: Record<string, unknown>): Promise<any> =>
  yt.actions.execute("/browse", { ...payload, client: "YTMUSIC", parse: true });

export function shelvesOf(page: any): any[] {
  const root = typeof page?.contents?.item === "function" ? page.contents.item() : page?.contents;
  return root?.tabs?.[0]?.content?.contents ?? [];
}

export const itemsOf = (shelf: any): any[] => shelf?.contents ?? shelf?.items ?? [];

export function imagesOf(item: any): { thumb: string; art: string } {
  const thumbs = item?.thumbnail?.contents ?? item?.thumbnail ?? item?.thumbnails ?? [];
  const url: string | undefined = Array.isArray(thumbs) ? thumbs[0]?.url : undefined;
  return { thumb: sized(url, 240), art: sized(url, 544) };
}

/** Same song twice (another upload, a playlist repeat) only shows once. */
function uniqueTracks(tracks: (Track | null)[]): Track[] {
  const seen = new Set<string>();
  return tracks.filter((t): t is Track => {
    if (!t) return false;
    const key = `${t.title}|${t.artist}`.toLowerCase();
    if (seen.has(t.id) || seen.has(key)) return false;
    seen.add(t.id);
    seen.add(key);
    return true;
  });
}

/** [[a1, a2], [b1]] → [a1, b1, a2] */
function roundRobin<T>(lists: T[][]): T[] {
  const out: T[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i]!);
  return out;
}

/** "Céu Azul (Ao Vivo)" → "Céu Azul": enough to recognize the song in a short preview. */
const bareTitle = (title: string) => title.replace(/\s*[([].*?[)\]]/g, "").trim() || title;

// Pages are cached per language: YouTube Music words genre names and bios in the session's language.
export const keyOf = (lang: Lang, id = "") => `${lang}|${id}`;
export function parseKey(key: string): { lang: Lang; id: string } {
  const [lang = "", ...rest] = key.split("|");
  return { lang: isLang(lang) ? lang : "en", id: rest.join("|") };
}

/** YouTube Music's "Moods & moments" and "Genres" grids: each button opens a page of playlists. */
const catalog = cached(6 * 60 * MINUTE, async (key): Promise<{ moods: Genre[]; genres: Genre[] }> => {
  const { lang } = parseKey(key);
  const page = await withClient((yt) => browse(yt, { browseId: "FEmusic_moods_and_genres" }), lang).catch(() => {
    throw new HttpError(502, msg("genresUnavailable"));
  });
  const grids = shelvesOf(page);
  const buttons = (grid: any): Genre[] =>
    itemsOf(grid)
      .map((b) => ({ id: String(b.endpoint?.payload?.params ?? ""), name: text(b.button_text ?? b.title) }))
      .filter((g) => GENRE_ID.test(g.id) && g.name);
  // The page has "moods" then "genres"; match the title in any language, falling back to the last grid.
  const genreGrid = grids.find((g) => /g[eéê]ne?r/i.test(text(g.header?.title ?? g.title))) ?? grids.at(-1);
  const moodGrid = grids.find((g) => g !== genreGrid);
  return { moods: moodGrid ? buttons(moodGrid) : [], genres: buttons(genreGrid) };
});

export const genres = async (lang: Lang) => (await catalog(keyOf(lang))).genres;
export const moodsAndGenres = (lang: Lang) => catalog(keyOf(lang));

async function playlistItems(id: string, limit: number, lang: Lang): Promise<any[]> {
  try {
    const list = await withClient((yt) => yt.music.getPlaylist(id), lang);
    return ((list as any).items ?? (list as any).contents ?? []).slice(0, limit);
  } catch {
    return [];
  }
}

/**
 * Ranks the artists credited on `sources` by how often they show up (times the source's weight),
 * skipping the ones already `known`. Channels that are not artist pages (labels, uploaders) are left out.
 */
function rankArtists(sources: { items: any[]; weight: number; hits: boolean }[], known: Set<string>): GenreArtist[] {
  const ranked = new Map<string, GenreArtist & { score: number }>();
  for (const { items, weight, hits } of sources) {
    for (const item of items) {
      const hit = hits ? bareTitle(text(item.title)) : "";
      for (const a of item.artists ?? []) {
        const pageType = a?.endpoint?.payload?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType;
        if (!ARTIST_ID.test(a?.channel_id ?? "") || known.has(a.channel_id)) continue;
        if (pageType && pageType !== "MUSIC_PAGE_TYPE_ARTIST") continue;
        let entry = ranked.get(a.channel_id);
        if (!entry) {
          entry = { id: a.channel_id, name: text(a.name), ...imagesOf(item), hits: [], score: 0 };
          ranked.set(a.channel_id, entry);
        }
        entry.score += weight;
        if (hit && entry.hits.length < 3 && !entry.hits.includes(hit)) entry.hits.push(hit);
      }
    }
  }
  return [...ranked.values()]
    .filter((a) => a.name)
    .sort((a, b) => b.score - a.score)
    .map(({ score: _, ...a }) => a);
}

/** What a genre has turned up so far. "Load more" keeps reading its playlists for artists not seen yet. */
interface GenreState {
  page: GenrePage;
  /** Every artist found so far, in a fixed order: later pages append, never reshuffle earlier ones. */
  pool: GenreArtist[];
  /** Playlists not read yet. */
  queue: string[];
  lang: Lang;
  extending?: Promise<void>;
}

/**
 * A genre's songs and the artists behind them. The page lists ~50 songs, playlists and albums;
 * two editorial playlists widen the song list (and are all there is for pages like "Décadas").
 */
const genreState = cached(30 * MINUTE, async (key): Promise<GenreState> => {
  const { lang, id } = parseKey(key);
  const [all, page] = await Promise.all([
    moodsAndGenres(lang).then((c) => [...c.genres, ...c.moods]).catch(() => [] as Genre[]),
    withClient((yt) => browse(yt, { browseId: "FEmusic_moods_and_genres_category", params: id }), lang).catch(() => {
      throw new HttpError(502, msg("genreUnavailable"));
    }),
  ]);
  const shelves = shelvesOf(page);
  const items = shelves.flatMap(itemsOf);
  const songs = items.filter((i) => i.item_type === "song");
  const albums = items.filter((i) => i.item_type === "album");

  // One playlist from each shelf in turn (so "Décadas" mixes decades), editorial ("RDCLAK...") before
  // community ones, which are hit and miss.
  const perShelf = shelves.map((s) => itemsOf(s).filter((i) => i.item_type === "playlist" && typeof i.id === "string"));
  const editorial = (p: any) => /RDCLAK/.test(p.id);
  const playlists = [
    ...new Set(
      [...roundRobin(perShelf.map((list) => list.filter(editorial))), ...roundRobin(perShelf.map((list) => list.filter((p) => !editorial(p))))].map(
        (p): string => p.id,
      ),
    ),
  ];
  const first = songs.length >= 10 ? 2 : 4;
  const fromPlaylists = (await Promise.all(playlists.slice(0, first).map((p) => playlistItems(p, 60, lang)))).flat();

  const tracks = uniqueTracks([...songs, ...fromPlaylists].map((i) => toTrack(i, "song"))).slice(0, MAX_GENRE_TRACKS);
  if (!tracks.length && !albums.length) throw new HttpError(404, msg("genreEmpty"));

  // The genre's own song and album shelves weigh more than playlists.
  const pool = rankArtists(
    [
      { items: songs, weight: 2, hits: true },
      { items: albums, weight: 2, hits: false },
      { items: fromPlaylists, weight: 1, hits: true },
    ],
    new Set(),
  );
  // More artists come from the remaining editorial playlists; community ones only when there is nothing else.
  const rest = playlists.slice(first);
  const queue = rest.some((p) => /RDCLAK/.test(p)) ? rest.filter((p) => /RDCLAK/.test(p)) : rest;

  return {
    page: {
      id,
      name: all.find((g) => g.id === id)?.name ?? "",
      artists: pool.slice(0, ARTISTS_PAGE),
      hasMoreArtists: pool.length > ARTISTS_PAGE || queue.length > 0,
      tracks,
    },
    pool,
    queue,
    lang,
  };
});

export const genre = async (id: string, lang: Lang): Promise<GenrePage> => (await genreState(keyOf(lang, id))).page;

/** Reads the next few playlists of the genre and appends the artists they bring. */
async function extend(state: GenreState): Promise<void> {
  const batch = state.queue.splice(0, PLAYLISTS_PER_ROUND);
  const items = (await Promise.all(batch.map((p) => playlistItems(p, 100, state.lang)))).flat();
  state.pool.push(...rankArtists([{ items, weight: 1, hits: true }], new Set(state.pool.map((a) => a.id))));
  if (state.pool.length >= MAX_ARTISTS) state.queue.length = 0;
}

/** The next page of a genre's artists, reading more of its playlists when the ones found so far run out. */
export async function genreArtists(id: string, offset: number, lang: Lang): Promise<{ artists: GenreArtist[]; hasMore: boolean }> {
  const state = await genreState(keyOf(lang, id));
  // A few rounds at most per request, so a run of playlists with no new names can't stall it.
  for (let round = 0; round < 5 && state.pool.length < offset + ARTISTS_PAGE && state.queue.length; round++) {
    // Two "load more" taps at once share the same read instead of skipping playlists.
    state.extending ??= extend(state).finally(() => (state.extending = undefined));
    await state.extending;
  }
  return {
    artists: state.pool.slice(offset, offset + ARTISTS_PAGE),
    hasMore: state.pool.length > offset + ARTISTS_PAGE || state.queue.length > 0,
  };
}

/** An artist's most played songs (the "Top songs" shelf, expanded to its full list). */
export function albumCard(item: any): AlbumCard | null {
  const id = typeof item?.id === "string" ? item.id : "";
  if (!ALBUM_ID.test(id)) return null;
  const subtitle = text(item.subtitle);
  const artists: string[] = (item.artists ?? []).map((a: { name?: string }) => text(a?.name)).filter(Boolean);
  return {
    id,
    title: text(item.title),
    artist: artists.join(", ") || text(item.author?.name),
    year: String(item.year ?? subtitle.match(/\b(19|20)\d\d\b/)?.[0] ?? ""),
    ...imagesOf(item),
  };
}

const albumCards = (items: any[]) => items.map(albumCard).filter((a): a is AlbumCard => !!a && !!a.title);

/** Every album of an artist: the page shows ten, its "more" link opens the whole discography. */
async function allAlbums(shelf: any, lang: Lang): Promise<AlbumCard[]> {
  const shown = albumCards(itemsOf(shelf));
  const more = shelf?.header?.more_content?.endpoint?.payload;
  if (!more?.browseId) return shown;
  try {
    const page = await withClient((yt) => browse(yt, { browseId: more.browseId, params: more.params }), lang);
    const all = albumCards(page.contents_memo?.get("MusicTwoRowItem") ?? []);
    return all.length >= shown.length ? all : shown;
  } catch {
    return shown;
  }
}

/** Plain text of a raw text object ({ runs } or { simpleText }). */
const rawText = (t: any): string => (t?.runs ? t.runs.map((r: any) => r?.text ?? "").join("") : (t?.simpleText ?? "")).trim();

/**
 * An artist's numbers, from the raw page: the monthly audience under the name ("153M monthly audience"), the
 * subscriber count on the Subscribe button, and the views in the About shelf ("7,495,298,056 views").
 */
function artistStats(data: any): { audience: string; subscribers: string; views: number | null } {
  const header = data?.header?.musicImmersiveHeaderRenderer ?? data?.header?.musicVisualHeaderRenderer ?? {};
  // The newer header shape has a second button (subscriptionButton2); either may carry the count.
  const button = header.subscriptionButton?.subscribeButtonRenderer ?? header.subscriptionButton2?.subscribeButtonRenderer;
  const sections: any[] = data?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];
  const about = sections.find((s) => s?.musicDescriptionShelfRenderer)?.musicDescriptionShelfRenderer;
  // The digits alone, whatever the language groups them with.
  const digits = rawText(about?.subheader).replace(/\D/g, "");
  return {
    audience: rawText(header.monthlyListenerCount),
    subscribers:
      rawText(button?.shortSubscriberCountText) ||
      rawText(button?.subscriberCountText) ||
      rawText(header.subscriptionButton2?.subscribeButtonRenderer?.subscriberCountWithSubscribeText),
    views: digits.length >= 1 && digits.length <= 15 ? Number(digits) : null,
  };
}

const LIST_ID = /^(PL|OLAK|RDCLAK)[\w-]{10,}$/;

/**
 * The artist page's other rows, told apart by what they hold (their titles are in the page's language): videos
 * (music videos, live performances), playlists (featured on, their own) and artists (fans might also like).
 */
function artistRows(sections: any[]): Pick<ArtistPage, "videos" | "lists" | "related"> {
  const videos: Track[] = [];
  const lists: ArtistPage["lists"] = [];
  const related: ArtistPage["related"] = [];
  for (const section of sections) {
    if (section?.type !== "MusicCarouselShelf") continue;
    const items = itemsOf(section);
    const kind = items[0]?.item_type;
    if (kind === "video") {
      for (const i of items) {
        const t = toTrack(i, "video");
        if (t && !videos.some((v) => v.id === t.id)) videos.push(t);
      }
    } else if (kind === "playlist") {
      const found = items.flatMap((i: any) => {
        const id = String(i?.id ?? i?.endpoint?.payload?.browseId ?? "").replace(/^VL/, "");
        return LIST_ID.test(id) ? [{ id, title: text(i.title), subtitle: text(i.subtitle), ...imagesOf(i) }] : [];
      });
      if (found.length) lists.push({ title: text(section.header?.title), items: found });
    } else if (kind === "artist") {
      for (const i of items) {
        const id = i?.id ?? i?.endpoint?.payload?.browseId;
        if (typeof id !== "string" || !ARTIST_ID.test(id)) continue;
        related.push({ id, name: text(i.title) || text(i.name), info: text(i.subtitle), thumb: imagesOf(i).thumb });
      }
    }
  }
  return { videos: uniqueTracks(videos).slice(0, 20), lists, related };
}

const artistPage = cached(30 * MINUTE, async (key): Promise<ArtistPage> => {
  const { lang, id } = parseKey(key);
  // Asked for raw (as getArtist would) so the header's audience, which youtubei.js leaves out, can be read too.
  const { page, raw } = await withClient(async (yt) => {
    const raw: any = await yt.actions.execute("/browse", { browseId: id, client: "YTMUSIC" });
    return { page: new YTMusic.Artist(raw, yt.actions), raw: raw.data };
  }, lang).catch(() => {
    throw new HttpError(502, msg("artistUnavailable"));
  });
  const stats = artistStats(raw);
  const header: any = page.header;
  const shelf: any = page.sections.find((s) => s.type === "MusicShelf");
  // Album shelves are told apart by what they hold, not by their (translated) titles: albums come first, then singles.
  const releaseShelves: any[] = page.sections.filter((s: any) => itemsOf(s).some((i) => i.item_type === "album"));
  let items: any[] = itemsOf(shelf);
  // The shelf shows 5; its "show all" link is a playlist with the full ranking.
  const fullList = shelf?.endpoint?.payload?.browseId;
  const [more, albums] = await Promise.all([
    typeof fullList === "string" && fullList.startsWith("VL") ? playlistItems(fullList, MAX_HITS * 2, lang) : Promise.resolve([]),
    releaseShelves[0] ? allAlbums(releaseShelves[0], lang) : Promise.resolve([]),
  ]);
  if (more.length) items = more;
  const banner = (header?.thumbnail?.contents ?? header?.thumbnail ?? [])[0]?.url;
  const name = text(header?.title);
  const tracks = uniqueTracks(items.map((i) => toTrack(i, "song"))).slice(0, MAX_HITS);
  if (!name && !tracks.length) throw new HttpError(404, msg("artistNotFound"));
  return {
    id,
    name,
    description: text(header?.description),
    banner: typeof banner === "string" && banner.startsWith("https://") ? banner : "",
    ...stats,
    tracks,
    albums,
    singles: releaseShelves[1] ? albumCards(itemsOf(releaseShelves[1])) : [],
    ...artistRows(page.sections),
  };
});

export const artist = (id: string, lang: Lang) => artistPage(keyOf(lang, id));

/** The artist page of a track's first credited artist, when YouTube Music links one. */
const trackArtistId = (i: any): string | undefined =>
  (i?.artists ?? []).map((a: any) => a?.channel_id).find((c: unknown) => typeof c === "string" && ARTIST_ID.test(c));

/** An album's tracks in order. Its tracks carry no cover or artist of their own: they get the album's. */
const albumPage = cached(60 * MINUTE, async (key): Promise<AlbumPage> => {
  const { lang, id } = parseKey(key);
  const album: any = await withClient((yt) => yt.music.getAlbum(id), lang).catch(() => {
    throw new HttpError(502, msg("albumUnavailable"));
  });
  const header = album.header;
  const title = text(header?.title);
  const artistRuns: any[] = header?.strapline_text_one?.runs ?? [];
  const artist = text(header?.strapline_text_one) || text(header?.author?.name);
  const artistId: string | null = artistRuns.map((r) => r?.endpoint?.payload?.browseId).find((b) => ARTIST_ID.test(b ?? "")) ?? null;
  const cover = imagesOf(header);
  const tracks = (album.contents ?? [])
    .filter((i: any) => typeof i?.id === "string" && VIDEO_ID.test(i.id))
    .map(
      (i: any): Track => ({
        id: i.id,
        title: text(i.title) || "Untitled",
        artist: (i.artists ?? []).map((a: { name?: string }) => text(a?.name)).filter(Boolean).join(", ") || artist,
        album: title,
        duration: i.duration?.seconds ?? 0,
        thumb: sized(cover.art, 120),
        art: cover.art,
        kind: "song",
        albumId: id,
        ...(trackArtistId(i) ?? artistId ? { artistId: trackArtistId(i) ?? artistId! } : {}),
        ...(isExplicit(i) ? { explicit: true } : {}),
      }),
    );
  if (!title && !tracks.length) throw new HttpError(404, msg("albumNotFound"));
  return {
    id,
    title,
    artist,
    artistId,
    kind: text(header?.subtitle),
    info: text(header?.second_subtitle),
    thumb: cover.thumb,
    art: cover.art,
    tracks,
  };
});

export const album = (id: string, lang: Lang) => albumPage(keyOf(lang, id));

export async function searchAlbums(query: string, lang: Lang): Promise<AlbumCard[]> {
  const result: any = await withClient((yt) => yt.music.search(query, { type: "album" }), lang);
  return albumCards(itemsOf(result.contents?.[0]));
}

export interface ArtistCard {
  id: string;
  name: string;
  /** YouTube Music's own line, in the request's language: "Artist • 157M monthly audience". */
  info: string;
  thumb: string;
}

/** Artists for a search, with their photos. */
export async function searchArtists(query: string, lang: Lang): Promise<ArtistCard[]> {
  const result: any = await withClient((yt) => yt.music.search(query, { type: "artist" }), lang);
  return itemsOf(result.contents?.[0]).flatMap((i: any): ArtistCard[] => {
    const id = i?.id ?? i?.endpoint?.payload?.browseId;
    if (typeof id !== "string" || !ARTIST_ID.test(id)) return [];
    const name = text(i.name) || text(i.title) || text(i.author?.name);
    const photo = (i.thumbnail?.contents ?? i.thumbnails ?? [])[0]?.url;
    return name ? [{ id, name, info: text(i.subtitle), thumb: typeof photo === "string" ? sized(photo, 226) : "" }] : [];
  });
}

export interface TrackLinks {
  artistId: string | null;
  albumId: string | null;
}

/**
 * The artist page and album of a track saved without them (before Musike kept them, or a plain YouTube video): its
 * own entry in a YouTube Music song search, or a song with the same title and artist.
 */
export async function trackLinks(id: string, title: string, artist: string, lang: Lang): Promise<TrackLinks> {
  // A music video's title ("Queen – Bohemian Rhapsody (Official Video)") searched as the song it is.
  const clean = cleanQuery({ id, title, artist, duration: 0 });
  const result: any = await withClient((yt) => yt.music.search(`${clean.title} ${clean.artist}`.trim(), { type: "song" }), lang);
  const songs = (result.contents ?? []).flatMap((s: any) => itemsOf(s)).map((i: any) => toTrack(i, "song")).filter(Boolean) as Track[];
  const plain = (s: string) => s.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const firstWord = plain(clean.artist).split(" ")[0] ?? "";
  const match =
    songs.find((t) => t.id === id) ??
    songs.find((t) => plain(t.title) === plain(clean.title) && plain(t.artist).includes(firstWord)) ??
    null;
  return { artistId: match?.artistId ?? null, albumId: match?.albumId ?? null };
}
