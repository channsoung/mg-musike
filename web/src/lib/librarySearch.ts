import type { Playlist, Track } from "./types";

/** Lower case, accents and punctuation gone: "Beyoncé – Halo" and "beyonce halo" match. */
export const fold = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Whether every word of the query is somewhere in the text (in any order). */
export function matches(text: string, query: string): boolean {
  const words = fold(query).split(" ").filter(Boolean);
  if (!words.length) return false;
  const hay = ` ${fold(text)} `;
  return words.every((w) => hay.includes(` ${w}`) || hay.includes(w));
}

export interface LibraryHits {
  /** Playlists whose name matches. */
  playlists: Playlist[];
  /** Songs and videos from favorites, playlists, downloads and history whose title, artist or album matches. */
  tracks: Track[];
}

/**
 * Searching what's already yours, on this device, instantly: favorites first, then playlists, downloads and history
 * (each track once). A title match ranks above one found only in the artist or album.
 */
export function searchLibrary(
  query: string,
  sources: { favorites: Track[]; playlists: Playlist[]; downloads: Track[]; history: Track[] },
): LibraryHits {
  if (!fold(query)) return { playlists: [], tracks: [] };
  const playlists = sources.playlists.filter((p) => matches(p.name, query));
  const seen = new Set<string>();
  const byTitle: Track[] = [];
  const byOther: Track[] = [];
  const all = [...sources.favorites, ...sources.playlists.flatMap((p) => p.tracks), ...sources.downloads, ...sources.history];
  for (const t of all) {
    if (seen.has(t.id)) continue;
    if (matches(t.title, query)) byTitle.push(t);
    else if (matches(`${t.title} ${t.artist} ${t.album ?? ""}`, query)) byOther.push(t);
    else continue;
    seen.add(t.id);
  }
  return { playlists, tracks: [...byTitle, ...byOther] };
}
