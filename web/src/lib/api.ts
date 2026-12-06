import { getLang, getT } from "../i18n";
import {
  ApiError,
  type Channel,
  type Downloader,
  type ErrorCode,
  type ImportResult,
  type LastfmCall,
  type ListenbrainzCall,
  type MusikeApi,
  type Prepared,
  type SystemInfo,
  type SystemJob,
  type SystemMedia,
} from "./apiTypes";
import type { Blocked, Bookmark, AlbumCard, AlbumPage, ArtistCard, ArtistPage, IdentifiedSong, ImportedPlaylist, Audiobooks, PodcastShow, Popular, Station, TrackLinks, Explore, Genre, GenreArtist, GenrePage, ChannelFeed, FollowedChannel, Library, Lyrics, LyricsTranslation, LyricsSource, Playlist, Progress, SearchType, Track, VideoDetails } from "./types";

// The HTTP backend: the Musike server (web app, desktop app). The Android build swaps this module for native/api.ts.
export * from "./apiTypes";

/** The server answers errors (and YouTube Music answers names, like genres) in the app's language. */
const LANG_HEADER = "x-musike-lang";

async function request<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(path, {
    ...rest,
    headers: {
      [LANG_HEADER]: getLang(),
      ...(json !== undefined ? { "content-type": "application/json" } : {}),
      ...(rest.headers as Record<string, string> | undefined),
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body.error ?? getT().player.httpError(res.status), body.code);
  return body as T;
}

export const api: MusikeApi = {
  search: (q: string, type: SearchType, signal?: AbortSignal) =>
    request<{ tracks: Track[] }>(`/api/search?q=${encodeURIComponent(q)}&type=${type}`, { signal }).then((r) => r.tracks),
  suggest: (q: string, signal?: AbortSignal) =>
    request<{ suggestions: string[] }>(`/api/suggest?q=${encodeURIComponent(q)}`, { signal }).then((r) => r.suggestions),
  identify: (uri: string, sampleMs: number) =>
    request<{ song: IdentifiedSong | null }>("/api/identify", { method: "POST", json: { uri, sampleMs } }).then((r) => r.song),
  radio: (track: Track) =>
    request<{ tracks: Track[] }>(
      `/api/radio/${track.id}${track.kind === "video" ? `?video=1${track.channelId ? `&channel=${track.channelId}` : ""}` : ""}`,
    ).then((r) => r.tracks),
  genres: () => request<{ genres: Genre[] }>("/api/genres").then((r) => r.genres),
  chorus: (id: string) => request<{ start: number | null }>(`/api/chorus/${encodeURIComponent(id)}`).then((r) => r.start),
  explore: (country: string) => request<Explore>(`/api/explore?gl=${encodeURIComponent(country)}`),
  genreCover: (id: string) => request<{ cover: string }>(`/api/genres/${encodeURIComponent(id)}/cover`).then((r) => r.cover),
  genre: (id: string, signal?: AbortSignal) => request<GenrePage>(`/api/genres/${encodeURIComponent(id)}`, { signal }),
  genreArtists: (id: string, offset: number) =>
    request<{ artists: GenreArtist[]; hasMore: boolean }>(`/api/genres/${encodeURIComponent(id)}/artists?offset=${offset}`),
  artist: (id: string, signal?: AbortSignal) => request<ArtistPage>(`/api/artists/${encodeURIComponent(id)}`, { signal }),
  album: (id: string, signal?: AbortSignal) => request<AlbumPage>(`/api/albums/${encodeURIComponent(id)}`, { signal }),
  searchAlbums: (q: string, signal?: AbortSignal) =>
    request<{ albums: AlbumCard[] }>(`/api/search/albums?q=${encodeURIComponent(q)}`, { signal }).then((r) => r.albums),
  searchArtists: (q: string, signal?: AbortSignal) =>
    request<{ artists: ArtistCard[] }>(`/api/search/artists?q=${encodeURIComponent(q)}`, { signal }).then((r) => r.artists),
  trackLinks: (t: Track, signal?: AbortSignal) =>
    request<TrackLinks>(`/api/links/${t.id}?${new URLSearchParams({ title: t.title, artist: t.artist })}`, { signal }),
  youtubePlaylist: (id: string, music: boolean, signal?: AbortSignal) =>
    request<ImportedPlaylist>(`/api/youtube-playlist?${new URLSearchParams({ list: id, music: music ? "1" : "0" })}`, { signal }),
  spotifyPlaylist: (kind, id, signal) => request<ImportedPlaylist>(`/api/spotify?${new URLSearchParams({ kind, id })}`, { signal }),
  stations: (country) => request<{ stations: Station[] }>(`/api/stations?country=${encodeURIComponent(country)}`).then((r) => r.stations),
  searchStations: (q, signal) =>
    request<{ stations: Station[] }>(`/api/stations/search?q=${encodeURIComponent(q)}`, { signal }).then((r) => r.stations),
  lastfm: (call: LastfmCall) => request<unknown>("/api/scrobble/lastfm", { method: "POST", json: call }),
  listenbrainz: (call: ListenbrainzCall) => request<void>("/api/scrobble/listenbrainz", { method: "POST", json: call }),
  audiobooks: () => request<Audiobooks>("/api/audiobooks"),
  podcasts: () => request<{ shows: PodcastShow[] }>("/api/podcasts").then((r) => r.shows),
  popular: (country: string) => request<Popular>(`/api/popular?gl=${encodeURIComponent(country)}`),
  /** The music video matching a song, or null when YouTube has none. */
  videoFor: (t: Track) =>
    request<{ track: Track | null }>(
      `/api/video-for/${t.id}?${new URLSearchParams({ title: t.title, artist: t.artist, duration: String(t.duration || "") })}`,
    ).then((r) => r.track),
  lyrics: (t: Track, signal?: AbortSignal, ask: { only?: LyricsSource; sources?: LyricsSource[] } = {}) =>
    request<{ lyrics: Lyrics | null }>(
      `/api/lyrics/${t.id}?${new URLSearchParams({
        title: t.title,
        artist: t.artist,
        album: t.album ?? "",
        duration: String(t.duration || 0),
        ...(ask.only ? { only: ask.only } : {}),
        ...(ask.sources ? { sources: ask.sources.join(",") } : {}),
      })}`,
      { signal },
    ).then((r) => r.lyrics),
  lyricsShift: (video: string, lines: { time: number; text: string }[], song: number, length: number, signal?: AbortSignal) =>
    request<{ shift: number }>("/api/lyrics/shift", { method: "POST", json: { video, lines, song, length }, signal }).then((r) => r.shift),
  translateLyrics: (lines: string[], to: string, signal?: AbortSignal) =>
    request<LyricsTranslation>("/api/lyrics/translate", { method: "POST", json: { lines, to }, signal }),
  romanizeLyrics: (lines: string[], signal?: AbortSignal) =>
    request<LyricsTranslation>("/api/lyrics/translate", { method: "POST", json: { lines, romanize: true }, signal }),
  details: (id: string, signal?: AbortSignal) => request<VideoDetails>(`/api/details/${id}`, { signal }),
  channelFeed: (id: string, signal?: AbortSignal) => request<ChannelFeed>(`/api/channels/${id}/feed`, { signal }),
  followChannel: (c: FollowedChannel) => request<{ channels: FollowedChannel[] }>("/api/channels", { method: "POST", json: c }),
  unfollowChannel: (id: string) => request<{ channels: FollowedChannel[] }>(`/api/channels/${id}`, { method: "DELETE" }),
  prepare: (id: string, signal?: AbortSignal) =>
    request<Prepared>(`/api/prepare/${id}`, {
      method: "POST",
      signal,
    }),

  library: () => request<Library>("/api/library"),
  addFavorite: (t: Track) => request<{ favorites: Track[] }>(`/api/favorites/${t.id}`, { method: "PUT", json: t }),
  addFavorites: (tracks: Track[]) => request<{ favorites: Track[] }>("/api/favorites", { method: "POST", json: { tracks } }),
  removeFavorite: (id: string) => request<{ favorites: Track[] }>(`/api/favorites/${id}`, { method: "DELETE" }),
  pushHistory: (t: Track) => request<{ history: Track[] }>("/api/history", { method: "POST", json: t }),
  setBookmarks: (list: Bookmark[]) => request<{ bookmarks: Bookmark[] }>("/api/bookmarks", { method: "PUT", json: list }),
  setBlocked: (list: Blocked[]) => request<{ blocked: Blocked[] }>("/api/blocked", { method: "PUT", json: list }),
  removeFromHistory: (id: string) => request<{ history: Track[] }>(`/api/history/${id}`, { method: "DELETE" }),
  clearHistory: () => request<{ history: Track[] }>("/api/history", { method: "DELETE" }),
  saveProgress: (t: Track, position: number, duration: number) =>
    request<{ progress: Record<string, Progress> }>(`/api/progress/${t.id}`, { method: "PUT", json: { track: t, position, duration } }),
  createPlaylist: (name: string, tracks: Track[] = []) =>
    request<Playlist>("/api/playlists", { method: "POST", json: { name, tracks } }),
  renamePlaylist: (id: string, name: string) => request<Playlist>(`/api/playlists/${id}`, { method: "PATCH", json: { name } }),
  deletePlaylist: (id: string) => request<void>(`/api/playlists/${id}`, { method: "DELETE" }),
  addToPlaylist: (id: string, t: Track | Track[]) =>
    request<Playlist>(`/api/playlists/${id}/tracks`, { method: "POST", json: Array.isArray(t) ? { tracks: t } : t }),
  removeFromPlaylist: (id: string, trackId: string) =>
    request<Playlist>(`/api/playlists/${id}/tracks/${trackId}`, { method: "DELETE" }),

  importLibrary: (backup: unknown, mode: "merge" | "replace") =>
    request<ImportResult>("/api/library/import", { method: "POST", json: { backup, mode } }),

  system: () => request<SystemInfo>("/api/system"),
  updateYtdlp: (channel: Channel) => request<SystemJob>("/api/system/ytdlp", { method: "POST", json: { channel } }),
};

/** What a media element plays for a track: here, the server's stream proxy. The Android backend resolves it on the phone. */
export const streamSource = (id: string, kind: "audio" | "video", quality: "sd" | "hd"): string | Promise<string> =>
  kind === "audio" ? `/api/stream/${id}/audio` : `/api/stream/${id}/video?q=${quality}`;

/** A radio station's sound: through the server, so the equalizer can shape it and http-only stations play. */
export const stationSource = (station: Station): string => `/api/stations/${station.id}/stream`;

/** Shares a picture (a lyric card): the system share sheet where the browser has one, else a download. */
export async function shareImage(name: string, blob: Blob, title: string): Promise<void> {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return;
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Saves a text file the way this platform does it: a browser download (the desktop app shows "Save as"). */
export async function saveFile(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The browser and desktop app shape the sound with Web Audio (stores/equalizer.ts): no native equalizer. */
export const nativeEqualizer: import("./apiTypes").NativeEqualizer | null = null;
export const deviceExtras: import("./apiTypes").DeviceExtras | null = null;
/** Updating the app from inside it: the Android app only (native/api.ts). */
export const appUpdater: import("./apiTypes").AppUpdater | null = null;

/** Only the Android app needs its own bridge to the system's media controls. */
export const systemMedia: SystemMedia | null = null;

/** Offline downloads are an Android app feature: the server's own cache covers the desktop. */
export const downloader: Downloader | null = null;

/** What this build can do. The Android build has no video yet, no yt-dlp to manage, and retries expired streams. */
export const capabilities = { video: true, engineSettings: true, retryOnError: false };

/** Media elements hide the HTTP error body; fetch it to show the real reason. */
export async function explainStreamError(url: string): Promise<{ message: string; code?: ErrorCode }> {
  const t = getT();
  try {
    const res = await fetch(url, { headers: { Range: "bytes=0-0", [LANG_HEADER]: getLang() } });
    if (res.ok) return { message: t.player.browserCantPlay };
    const body = await res.json().catch(() => ({}));
    return { message: body.error ?? t.player.httpError(res.status), code: body.code };
  } catch {
    return { message: t.player.serverDown };
  }
}

/**
 * The Android app's "Show video": a video's picture without sound, laid over the sound that's playing. The web and
 * desktop apps have real video playback instead (capabilities.video), so they have none.
 */
export const pictureSource: ((id: string, quality: number) => Promise<{ url: string; quality: number; qualities: number[] }>) | null = null;

/** The iPhone app's full-screen video player (native/video.ts); none here. */
export const nativeVideo: ((track: Track, at: number, closed: (position: number, failed: boolean) => void) => void) | null = null;

/**
 * How much louder than YouTube's reference a track is (dB), for volume levelling; known on the phones, where the app
 * reads it with each stream. Not here: the server streams through yt-dlp.
 */
export const loudnessOf: ((id: string) => number | null) | null = null;
