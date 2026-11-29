import { lengthOf } from "./channels.js";
import { msg, type Lang } from "./i18n.js";
import { text, toTrack, withClient } from "./search.js";
import { HttpError, VIDEO_ID, type ImportedPlaylist, type Track } from "./types.js";

/**
 * A YouTube or YouTube Music playlist, read from its link, to import as a Musike playlist.
 *
 * YouTube Music knows songs best (artists, albums, square covers), so music links and album playlists are read there;
 * everything else (a news channel's playlists, a talk series) through YouTube itself, which lists any public playlist.
 * When YouTube Music leaves videos out, YouTube is asked instead.
 */

export const PLAYLIST_ID = /^[A-Za-z0-9_-]{10,80}$/;
/** Musike playlists hold up to this many tracks. */
const LIMIT = 500;

/** A YouTube playlist item, in the newer LockupView shape or the older PlaylistVideo one. */
function videoTrack(item: any, fallbackArtist: string): Track | null {
  if (item?.type === "LockupView") {
    if (item.content_type && item.content_type !== "VIDEO") return null;
    const id: string | undefined = item.content_id;
    if (!id || !VIDEO_ID.test(id)) return null;
    const rows: string[][] = (item.metadata?.metadata?.metadata_rows ?? []).map((row: any) =>
      (row.metadata_parts ?? []).map((p: any) => text(p.text)),
    );
    const badges: string[] = (item.content_image?.overlays ?? []).flatMap((o: any) => (o.badges ?? []).map((b: any) => text(b.text)));
    let duration = 0;
    for (const b of badges) duration ||= lengthOf(b) ?? 0;
    return {
      id,
      title: text(item.metadata?.title) || "Untitled",
      artist: rows[0]?.[0] || fallbackArtist,
      duration,
      thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
      art: `https://i.ytimg.com/vi/${id}/hq720.jpg`,
      kind: "video",
    };
  }
  return toTrack(item, "video");
}

/** Through YouTube: any public playlist, page by page. */
async function fromYouTube(id: string, lang: Lang): Promise<ImportedPlaylist> {
  let page: any = await withClient((yt) => yt.getPlaylist(id), lang);
  const title = text(page.info?.title);
  const author = text(page.info?.author?.name);
  const total = Number(/\d[\d,.]*/.exec(text(page.info?.total_items))?.[0]?.replace(/[,.]/g, "")) || null;
  const tracks: Track[] = [];
  const seen = new Set<string>();
  for (let pages = 0; pages < 20; pages++) {
    for (const item of page.videos ?? page.items ?? []) {
      const track = videoTrack(item, author);
      if (track && !seen.has(track.id)) {
        seen.add(track.id);
        tracks.push(track);
      }
    }
    if (tracks.length >= LIMIT || !page.has_continuation) break;
    page = await page.getContinuation();
  }
  return { id, title, author, tracks: tracks.slice(0, LIMIT), total };
}

/** Through YouTube Music: songs with their artists and albums. Null when it leaves videos out (YouTube then). */
async function fromYouTubeMusic(id: string, lang: Lang): Promise<ImportedPlaylist | null> {
  let page: any = await withClient((yt) => yt.music.getPlaylist(id), lang);
  const header = page.header ?? {};
  const title = text(header.title);
  const author = [text(header.author?.name), text(header.strapline_text_one)].find((a) => a && a !== "N/A") ?? "";
  const items: any[] = [...(page.items ?? page.contents ?? [])];
  for (let pages = 0; pages < 20 && items.length < LIMIT && page.has_continuation; pages++) {
    page = await page.getContinuation();
    items.push(...(page.items ?? page.contents ?? []));
  }
  const tracks = items.map((item) => toTrack(item, "song"));
  if (!items.length || tracks.some((t) => !t)) return null;
  return { id, title, author, tracks: (tracks as Track[]).slice(0, LIMIT), total: items.length };
}

/** A playlist's title, author and tracks. `music`: the link was a YouTube Music one. */
export async function readPlaylist(id: string, lang: Lang, music = false): Promise<ImportedPlaylist> {
  if (!PLAYLIST_ID.test(id)) throw new HttpError(400, msg("invalidPlaylistLink"));
  // Albums ("OLAK5uy_…") and music links are YouTube Music's; the rest YouTube's.
  if (music || id.startsWith("OLAK5uy_")) {
    const found = await fromYouTubeMusic(id, lang).catch(() => null);
    if (found) return found;
  }
  try {
    const found = await fromYouTube(id, lang);
    if (found.tracks.length) return found;
  } catch {
    /* private, deleted, or a mix YouTube only plays: said below */
  }
  throw new HttpError(404, msg("playlistUnavailable"));
}
