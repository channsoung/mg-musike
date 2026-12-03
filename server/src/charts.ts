import { YTNodes } from "youtubei.js";
import type { Lang } from "./i18n.js";
import { readPlaylist } from "./playlists.js";
import { search, text, withClient } from "./search.js";
import type { Popular, Track } from "./types.js";

/**
 * What people are listening to: YouTube Music's charts. Each chart country has "Daily Top Music Videos" (played most
 * in the last day), "Top 100 Music Videos" (the week) and often "Trending 20"; countries without charts (Cambodia)
 * get the global ones, which `country` then says.
 */

export const COUNTRY = /^[A-Z]{2}$/;
/** Charts change daily; an hour spares YouTube a request per visit to Home. */
const KEEP_MS = 60 * 60_000;
const cache = new Map<string, { at: number; value: Promise<Popular> }>();

async function load(gl: string, lang: Lang): Promise<Popular> {
  const page: any = await withClient(
    (yt) =>
      yt.actions.execute("/browse", {
        client: "YTMUSIC",
        browseId: "FEmusic_charts",
        formData: { selectedValues: [gl] },
        parse: true,
      } as any),
    lang,
  );
  const shelves: any[] = page.contents_memo?.getType(YTNodes.MusicCarouselShelf) ?? [];
  const charts = shelves
    .flatMap((s) => s.contents ?? [])
    .map((item: any) => ({ id: String(item.endpoint?.payload?.browseId ?? "").replace(/^VL/, ""), title: text(item.title) }))
    .filter((c) => /^(PL|OLAK)/.test(c.id) && /music videos|trending/i.test(c.title) && !/live|genre|top 50/i.test(c.title));
  const chart = charts.find((c) => /daily/i.test(c.title)) ?? charts.find((c) => /top 100/i.test(c.title)) ?? charts[0];
  if (!chart) return { country: "ZZ", title: "", tracks: [] };
  const list = await readPlaylist(chart.id, lang, true);
  // "Daily Top Music Videos - Global" → the country it fell back to.
  const country = /global/i.test(chart.title) ? "ZZ" : gl;
  return { country, title: list.title || chart.title, tracks: list.tracks.slice(0, 100) };
}

/** The most played music videos in a country (ISO code; "ZZ" for the world), most played first. */
export function popular(gl: string, lang: Lang): Promise<Popular> {
  const code = COUNTRY.test(gl) ? gl : "ZZ";
  const key = `${code}:${lang}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.value;
  const value = load(code, lang);
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key));
  return value;
}

/** A podcast show from the charts: its YouTube playlist of episodes. */
export interface PodcastShow {
  id: string;
  title: string;
  author: string;
  thumb: string;
}

const PODCASTS_KEEP_MS = 6 * 60 * 60_000;
let podcastCache: { at: number; value: Promise<PodcastShow[]> } | null = null;

/** The week's most listened podcast shows. YouTube Music only charts them for the United States. */
async function loadPodcasts(lang: Lang): Promise<PodcastShow[]> {
  const page: any = await withClient(
    (yt) =>
      yt.actions.execute("/browse", {
        client: "YTMUSIC",
        browseId: "FEmusic_charts",
        formData: { selectedValues: ["US"] },
        parse: true,
      } as any),
    lang,
  );
  const shelves: any[] = page.contents_memo?.getType(YTNodes.MusicCarouselShelf) ?? [];
  const shelf = shelves.find((s) => /podcast/i.test(text(s.header?.title)));
  const shows: PodcastShow[] = [];
  for (const item of shelf?.contents ?? []) {
    const id = String(item.endpoint?.payload?.browseId ?? "").replace(/^MPSP/, "");
    if (!/^PL[\w-]{10,}$/.test(id)) continue;
    const columns: string[] = (item.flex_columns ?? []).map((c: any) => text(c.title));
    const thumbs: any[] = item.thumbnail?.contents ?? [];
    shows.push({
      id,
      title: columns[0] || text(item.title),
      author: columns[1] && columns[1] !== columns[0] ? columns[1] : "",
      thumb: thumbs.find((t) => t.width <= 300)?.url ?? thumbs[0]?.url ?? "",
    });
  }
  return shows;
}

export function topPodcasts(lang: Lang): Promise<PodcastShow[]> {
  if (podcastCache && Date.now() - podcastCache.at < PODCASTS_KEEP_MS) return podcastCache.value;
  const value = loadPodcasts(lang);
  podcastCache = { at: Date.now(), value };
  value.catch(() => (podcastCache = null));
  return value;
}

/** Full-length audiobooks on YouTube, in Khmer and in English. */
export interface Audiobooks {
  khmer: Track[];
  english: Track[];
}

/** Long enough to be a book or a chapter, not a trailer or a summary clip. */
const BOOK_MIN = 15 * 60;
let bookCache: { at: number; value: Promise<Audiobooks> } | null = null;

async function findBooks(queries: string[], lang: Lang): Promise<Track[]> {
  const lists = await Promise.all(queries.map((q) => search(q, "youtube", lang).catch(() => [] as Track[])));
  const seen = new Set<string>();
  const out: Track[] = [];
  // Interleave the searches so neither crowds the other out.
  for (let i = 0; i < Math.max(...lists.map((l) => l.length)); i++) {
    for (const list of lists) {
      const t = list[i];
      if (t && t.duration >= BOOK_MIN && !seen.has(t.id)) {
        seen.add(t.id);
        out.push(t);
      }
    }
  }
  return out;
}

/**
 * YouTube has no audiobook section, but readers post whole books there (Khmer ones especially: "សៀវភៅសំឡេង"). Found
 * by search and kept six hours; played as videos, so a long book starts again where it was left.
 */
export function audiobooks(lang: Lang): Promise<Audiobooks> {
  if (bookCache && Date.now() - bookCache.at < PODCASTS_KEEP_MS) return bookCache.value;
  const value = Promise.all([
    findBooks(["សៀវភៅសំឡេង", "សៀវភៅជាសំឡេង", "khmer audiobook"], lang),
    findBooks(["audiobook full length", "full audiobook"], lang),
  ]).then(([khmer, english]) => ({ khmer, english }));
  bookCache = { at: Date.now(), value };
  value.catch(() => (bookCache = null));
  return value;
}
