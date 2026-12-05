import { config } from "./config.js";
import { msg, type Lang } from "./i18n.js";
import { search } from "./search.js";
import { HttpError, type ImportedPlaylist, type Track } from "./types.js";

/**
 * A Spotify playlist or album, read from its link, with each song found on YouTube Music: becomes a Musike playlist.
 *
 * No Spotify account or key: the songs are read from the player Spotify lets any site embed (open.spotify.com/embed),
 * which lists a public playlist's first hundred songs.
 */

export const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;
export type SpotifyKind = "playlist" | "album";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
/** Songs looked up at the same time on YouTube Music. */
const PARALLEL = 5;

interface SpotifySong {
  title: string;
  artist: string;
  /** Seconds. */
  duration: number;
  explicit: boolean;
}

async function readEmbed(kind: SpotifyKind, id: string): Promise<{ title: string; author: string; songs: SpotifySong[] }> {
  const res = await (config.fetch ?? fetch)(`https://open.spotify.com/embed/${kind}/${id}`, {
    headers: { "user-agent": UA, "accept-language": "en" },
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!res?.ok) throw new HttpError(502, msg("spotifyUnavailable"));
  const html = await res.text();
  const data = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html)?.[1];
  let entity: any;
  try {
    entity = JSON.parse(data ?? "null")?.props?.pageProps?.state?.data?.entity;
  } catch {
    entity = null;
  }
  const list: any[] = Array.isArray(entity?.trackList) ? entity.trackList : [];
  if (!entity || !list.length) throw new HttpError(404, msg("spotifyUnavailable"));
  const songs = list
    .filter((s) => s?.entityType !== "episode" && typeof s?.title === "string")
    .map(
      (s): SpotifySong => ({
        title: String(s.title).slice(0, 300),
        artist: String(s.subtitle ?? "").slice(0, 300),
        duration: typeof s.duration === "number" ? Math.round(s.duration / 1000) : 0,
        explicit: s.isExplicit === true,
      }),
    );
  return { title: String(entity.name ?? entity.title ?? ""), author: String(entity.subtitle ?? ""), songs };
}

const simplify = (s: string) =>
  s
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]|- .*remaster.*$/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** The YouTube Music song that is this Spotify song: same title, then the closest length. */
async function match(song: SpotifySong, lang: Lang): Promise<Track | null> {
  const firstArtist = song.artist.split(",")[0]?.trim() ?? "";
  const found = await search(`${song.title} ${firstArtist}`.slice(0, 200), "song", lang).catch(() => [] as Track[]);
  const options = found.slice(0, 6);
  if (!options.length) return null;
  const title = simplify(song.title);
  const score = (t: Track) => {
    let s = 0;
    const theirs = simplify(t.title);
    if (theirs === title) s += 4;
    else if (theirs.includes(title) || title.includes(theirs)) s += 2;
    if (firstArtist && t.artist.toLowerCase().includes(firstArtist.toLowerCase())) s += 3;
    if (song.duration && t.duration) s -= Math.min(4, Math.abs(song.duration - t.duration) / 10);
    if (t.kind !== "song") s -= 1;
    return s;
  };
  const best = options.reduce((a, b) => (score(b) > score(a) ? b : a));
  return song.explicit && !best.explicit ? { ...best, explicit: true } : best;
}

/** A Spotify playlist or album as a playlist to import: its songs found on YouTube Music, in order. */
export async function readSpotify(kind: SpotifyKind, id: string, lang: Lang): Promise<ImportedPlaylist> {
  if (!SPOTIFY_ID.test(id) || (kind !== "playlist" && kind !== "album")) throw new HttpError(400, msg("invalidPlaylistLink"));
  const { title, author, songs } = await readEmbed(kind, id);
  const found: (Track | null)[] = new Array(songs.length).fill(null);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, songs.length) }, async () => {
      while (next < songs.length) {
        const i = next++;
        found[i] = await match(songs[i]!, lang);
      }
    }),
  );
  const seen = new Set<string>();
  const tracks = found.filter((t): t is Track => !!t && !seen.has(t.id) && !!seen.add(t.id));
  return { id, title, author, tracks, total: songs.length };
}
