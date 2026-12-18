import type { Blocked, Bookmark, AlbumCard, AlbumPage, ArtistCard, ArtistPage, IdentifiedSong, ImportedPlaylist, Audiobooks, PodcastShow, Popular, Station, TrackLinks, Explore, Genre, GenreArtist, GenrePage, ChannelFeed, FollowedChannel, Library, Lyrics, LyricsTranslation, LyricsSource, Playlist, Progress, SearchType, Track, VideoDetails } from "./types";

/**
 * What the app needs from a backend. The web app and the desktop app talk to the Musike server over HTTP
 * (lib/api.ts); the Android app does the same work on the phone (native/api.ts). The build picks one.
 */

export type ErrorCode = "tool_missing" | "maybe_outdated" | "bot_check";

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: ErrorCode) {
    super(message);
  }
}

export type Channel = "stable" | "nightly";

export interface ImportResult {
  playlistsAdded: number;
  playlistsMerged: number;
  tracksAdded: number;
  favoritesAdded: number;
}

export interface SystemJob {
  kind: "update" | "install";
  channel: Channel;
  status: "running" | "done" | "error";
  startedAt: number;
  finishedAt?: number;
  from: string | null;
  to: string | null;
  message: string;
  log: string[];
}

export interface SystemInfo {
  ytdlp: {
    path: string | null;
    version: string | null;
    channel: Channel;
    latest: Record<Channel, string | null>;
    updateAvailable: boolean;
  };
  deno: string | null;
  ffmpeg: string | null;
  canInstall: boolean;
  job: SystemJob | null;
}

export interface Prepared {
  id: string;
  title: string;
  duration: number;
  hasSdVideo: boolean;
}

/**
 * The operating system's media controls (notification, lock screen, headphone buttons) when the browser's
 * Media Session can't reach them: the Android app. Absent elsewhere.
 */
export interface SystemMedia {
  /** `id` lets the platform use a downloaded track's saved cover instead of fetching it. */
  setTrack(track: { id?: string; title: string; artist: string; album: string; artwork: string }): void;
  /** `skip`: seconds the lock screen's ⟲ / ⟳ jump, or 0 to show previous / next instead. */
  setState(state: { playing: boolean; position: number; duration: number; rate?: number; skip?: number }): void;
  onAction(handler: (action: "play" | "pause" | "next" | "previous" | "seek" | "rewind" | "forward" | "toggle", position?: number) => void): void;
}

/** A Last.fm API call (server/src/scrobble.ts signs it with the listener's secret). */
export interface LastfmCall {
  key: string;
  secret: string;
  method: "auth.getToken" | "auth.getSession" | "track.updateNowPlaying" | "track.scrobble";
  params?: Record<string, string>;
  sk?: string;
}

/** A listen for ListenBrainz: what's playing now, or one that finished. */
export interface ListenbrainzCall {
  token: string;
  type: "playing_now" | "single";
  artist: string;
  title: string;
  album?: string;
  duration?: number;
  at?: number;
}

/** The phone's own equalizer (the Android app); the page's Web Audio filters are used elsewhere. */
/** Android's extras (null elsewhere): the app's cache, and headphones and volume as they change. */
export interface DeviceExtras {
  cacheSize(): Promise<number>;
  clearCache(): Promise<number>;
  onHeadphones(handler: () => void): void;
  onVolume(handler: (level: number, max: number) => void): void;
  /** Full-screen video: system bars hidden and, for a `landscape` video, the screen turned sideways. */
  immersive(on: boolean, landscape: boolean): Promise<void>;
  /** Stops the screen dimming and turning off by itself (lyrics and full-screen video while playing). */
  keepScreenOn(on: boolean): Promise<void>;
}

/** Updating the Android app from inside it (MusikeUpdatePlugin.java). */
export interface AppUpdater {
  /** The installed version, "2.0.4". */
  version(): Promise<string>;
  /** Downloads and checks the APK at `url`; `progress` gets 0–1 along the way. */
  download(url: string, progress: (fraction: number) => void): Promise<void>;
  /** Whether Android lets Musike install updates yet (it asks for that once). */
  canInstall(): Promise<boolean>;
  /** Opens Android's "Install unknown apps" setting for Musike. */
  allowInstalls(): Promise<void>;
  /** Hands the downloaded update to Android's installer, which asks to confirm. */
  install(): Promise<void>;
}

export interface NativeEqualizer {
  /** `gains`: dB for each of `bands` (Hz); the phone maps them onto its own bands. */
  apply(settings: { enabled: boolean; bands: number[]; gains: number[] }): Promise<void>;
}

export interface MusikeApi {
  search(q: string, type: SearchType, signal?: AbortSignal): Promise<Track[]>;
  suggest(q: string, signal?: AbortSignal): Promise<string[]>;
  /** The song a microphone signature matches (see lib/identify), or null. */
  identify(uri: string, sampleMs: number): Promise<IdentifiedSong | null>;
  /** Tracks to play after this one: YouTube Music radio for songs; for videos, the channel's newest and related videos. */
  radio(track: Track): Promise<Track[]>;
  genres(): Promise<Genre[]>;
  explore(country: string): Promise<Explore>;
  /** Seconds into a song where its chorus starts, or null. */
  chorus(id: string): Promise<number | null>;
  /** A mood's or genre's picture ("" when it has none). */
  genreCover(id: string): Promise<string>;
  genre(id: string, signal?: AbortSignal): Promise<GenrePage>;
  genreArtists(id: string, offset: number): Promise<{ artists: GenreArtist[]; hasMore: boolean }>;
  artist(id: string, signal?: AbortSignal): Promise<ArtistPage>;
  album(id: string, signal?: AbortSignal): Promise<AlbumPage>;
  searchAlbums(q: string, signal?: AbortSignal): Promise<AlbumCard[]>;
  searchArtists(q: string, signal?: AbortSignal): Promise<ArtistCard[]>;
  /** The artist page and album of a track saved without them. */
  trackLinks(t: Track, signal?: AbortSignal): Promise<TrackLinks>;
  /** A YouTube playlist from its id, to import. `music`: it came from a YouTube Music link. */
  youtubePlaylist(id: string, music: boolean, signal?: AbortSignal): Promise<ImportedPlaylist>;
  /** A public Spotify playlist or album, each song found on YouTube Music, to import. */
  spotifyPlaylist(kind: "playlist" | "album", id: string, signal?: AbortSignal): Promise<ImportedPlaylist>;
  /** The most listened live radio stations in a country ("ZZ": the world). */
  stations(country: string): Promise<Station[]>;
  /** Radio stations by name or genre. */
  searchStations(q: string, signal?: AbortSignal): Promise<Station[]>;
  /** A signed Last.fm call; its JSON answer. */
  lastfm(call: LastfmCall): Promise<unknown>;
  /** Sends a listen to ListenBrainz. */
  listenbrainz(call: ListenbrainzCall): Promise<void>;
  /** What people are listening to: a country's chart of most played music videos ("ZZ": the world). */
  popular(country: string): Promise<Popular>;
  /** The week's most listened podcast shows (YouTube Music's US chart; no other country has one). */
  podcasts(): Promise<PodcastShow[]>;
  /** Whole audiobooks posted on YouTube, Khmer and English (found by search: YouTube has no audiobook section). */
  audiobooks(): Promise<Audiobooks>;
  /** The music video matching a song, or null when YouTube has none. */
  videoFor(t: Track): Promise<Track | null>;
  /** The track's lyrics, synced where a source has them; null when none has any. */
  lyrics(t: Track, signal?: AbortSignal, ask?: { only?: LyricsSource; sources?: LyricsSource[] }): Promise<Lyrics | null>;
  /** Seconds to add to a song's lyric times so they follow the music video `video` (0 when they already do). */
  lyricsShift(video: string, lines: { time: number; text: string }[], song: number, length: number, signal?: AbortSignal): Promise<number>;
  /** Lyric lines in the language `to`, one per line ("" where nothing changes). */
  translateLyrics(lines: string[], to: string, signal?: AbortSignal): Promise<LyricsTranslation>;
  /** Lyric lines written in Latin letters as they're said. */
  romanizeLyrics(lines: string[], signal?: AbortSignal): Promise<LyricsTranslation>;
  /** The video's description, channel and view count. */
  details(id: string, signal?: AbortSignal): Promise<VideoDetails>;
  /** A channel's name, avatar and newest videos. */
  channelFeed(id: string, signal?: AbortSignal): Promise<ChannelFeed>;
  followChannel(c: FollowedChannel): Promise<{ channels: FollowedChannel[] }>;
  unfollowChannel(id: string): Promise<{ channels: FollowedChannel[] }>;
  prepare(id: string, signal?: AbortSignal): Promise<Prepared>;

  library(): Promise<Library>;
  addFavorite(t: Track): Promise<{ favorites: Track[] }>;
  addFavorites(tracks: Track[]): Promise<{ favorites: Track[] }>;
  removeFavorite(id: string): Promise<{ favorites: Track[] }>;
  pushHistory(t: Track): Promise<{ history: Track[] }>;
  removeFromHistory(id: string): Promise<{ history: Track[] }>;
  clearHistory(): Promise<{ history: Track[] }>;
  /** Replaces the saved moments in long tracks. */
  setBookmarks(list: Bookmark[]): Promise<{ bookmarks: Bookmark[] }>;
  /** Replaces the artists and channels not to recommend. */
  setBlocked(list: Blocked[]): Promise<{ blocked: Blocked[] }>;
  /** Saves how far a long video was played (seconds); a negative position forgets it. */
  saveProgress(t: Track, position: number, duration: number): Promise<{ progress: Record<string, Progress> }>;
  createPlaylist(name: string, tracks?: Track[]): Promise<Playlist>;
  renamePlaylist(id: string, name: string): Promise<Playlist>;
  deletePlaylist(id: string): Promise<void>;
  addToPlaylist(id: string, t: Track | Track[]): Promise<Playlist>;
  removeFromPlaylist(id: string, trackId: string): Promise<Playlist>;
  importLibrary(backup: unknown, mode: "merge" | "replace"): Promise<ImportResult>;

  system(): Promise<SystemInfo>;
  updateYtdlp(channel: Channel): Promise<SystemJob>;
}

/** A track saved on the device for offline playback. */
export interface DownloadEntry {
  track: Track;
  /** Bytes on disk (audio and artwork). */
  size: number;
  /** When it finished downloading (ms since 1970). */
  at: number;
  /** The saved cover, playable/showable by the web view; absent when it couldn't be saved. */
  artSrc?: string;
}

export interface DownloadProgress {
  /** Bytes so far and in all; total is -1 while unknown. */
  done: number;
  total: number;
}

/** Offline downloads, where the platform has them (the Android app). */
export interface Downloader {
  list(): Promise<DownloadEntry[]>;
  download(track: Track, onProgress: (p: DownloadProgress) => void): Promise<DownloadEntry>;
  /** Stops and throws away what was downloaded so far. */
  cancel(id: string): void;
  /** Stops, keeping what was downloaded so far: downloading it again carries on from there. */
  pause(id: string): void;
  remove(id: string): Promise<void>;
}
