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
