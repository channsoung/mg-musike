/**
 * The playlist in a YouTube or YouTube Music link: youtube.com/playlist?list=…, a watch link inside a playlist
 * (…watch?v=…&list=…), music.youtube.com/playlist?list=…, youtu.be/…?list=…, or a bare playlist id.
 * `music` says it came from YouTube Music, whose details for songs are better.
 */
export function playlistFromLink(input: string): { id: string; music: boolean } | null {
  const value = input.trim();
  if (/^(PL|OLAK5uy_|UU|FL|LL|RDCLAK)[A-Za-z0-9_-]{8,78}$/.test(value)) return { id: value, music: value.startsWith("OLAK5uy_") };
  try {
    const url = new URL(value);
    if (!/(^|\.)youtube\.com$|^youtu\.be$/.test(url.hostname)) return null;
    const id = url.searchParams.get("list");
    // "WL" (Watch later) and "LL" (Liked) are private to the signed-in YouTube account.
    if (!id || !/^[A-Za-z0-9_-]{10,80}$/.test(id)) return null;
    return { id, music: url.hostname === "music.youtube.com" };
  } catch {
    return null;
  }
}

/** A Spotify playlist or album link (open.spotify.com/playlist/…, /album/…, also with /intl-xx/ or a spotify: URI). */
export function spotifyFromLink(input: string): { kind: "playlist" | "album"; id: string } | null {
  const value = input.trim();
  const uri = /^spotify:(playlist|album):([A-Za-z0-9]{22})$/.exec(value);
  if (uri) return { kind: uri[1] as "playlist" | "album", id: uri[2]! };
  try {
    const url = new URL(value);
    if (url.hostname !== "open.spotify.com") return null;
    const m = /^\/(?:intl-[a-z-]+\/)?(?:embed\/)?(playlist|album)\/([A-Za-z0-9]{22})/.exec(url.pathname);
    return m ? { kind: m[1] as "playlist" | "album", id: m[2]! } : null;
  } catch {
    return null;
  }
}

/** The first web address in shared text ("Listen to this: https://youtu.be/…"), or the text itself. */
export function linkInText(text: string): string {
  return /https?:\/\/\S+/.exec(text)?.[0]?.replace(/[)\].,!?]+$/, "") ?? text.trim();
}
