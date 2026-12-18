import { Capacitor, registerPlugin } from "@capacitor/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import {
  album as albumPage,
  ALBUM_ID,
  artist as artistPage,
  ARTIST_ID,
  GENRE_ID,
  genre as genrePage,
  genreArtists,
  genres,
  searchAlbums,
  searchArtists,
  trackLinks,
} from "../../../server/src/browse";
import { msg, tr, type MsgKey } from "../../../server/src/i18n";
import { channelFeed, videoRadio } from "../../../server/src/channels";
import { readPlaylist } from "../../../server/src/playlists";
import { audiobooks, popular, topPodcasts } from "../../../server/src/charts";
import { chorusStart } from "../../../server/src/chorus";
import { romanizeLines, translateLines } from "../../../server/src/translate";
import { videoLyricsShift } from "../../../server/src/lyricSync";
import { explore, genreCover } from "../../../server/src/explore";
import * as library from "../../../server/src/library";
import { lyricsFor } from "../../../server/src/lyrics";
import { identify } from "../../../server/src/identify";
import { lastfm, listenbrainz } from "../../../server/src/scrobble";
import { readSpotify } from "../../../server/src/spotify";
import { countClick, searchStations, topStations } from "../../../server/src/stations";
import { details, findVideoFor, radio, search, suggestions } from "../../../server/src/search";
import { HttpError, VIDEO_ID } from "../../../server/src/types";
import { getLang, getT } from "../i18n";
import { ApiError, type AppUpdater, type MusikeApi, type DeviceExtras, type NativeEqualizer, type SystemInfo } from "../lib/apiTypes";
import type { Station } from "../lib/types";
import { Device, Updater } from "./android";
import { keepExtra, localLyrics, localSource, nativeDownloader, savedExtra, savedLoudness } from "./downloads";
import { media } from "./media";
import { openNativeVideo } from "./video";
import { nativeStorage } from "./storage";
import { forgetUrl, resolveAudio, resolveVideo, streamLoudness, type Picture } from "./streams";

// The Android backend: the Musike server's own code (search, genres, artists, albums, library), running on the
// phone instead of behind HTTP. The build swaps lib/api.ts for this module (see vite.config.ts).
export * from "../lib/apiTypes";

library.useLibraryStorage(nativeStorage);

const fail = (status: number, key: MsgKey) => new ApiError(status, tr(getLang(), msg(key)));

/** Runs a server function and turns its errors into what the app expects, in the app's language. */
/**
 * A copy of what the server code returned, as the web app gets over HTTP. The server code here keeps the library in
 * memory and hands out its own arrays: shared with a store, a change made on one side showed up on the other too (a
 * new playlist, added to the library's list and then again by the store, appeared twice). Anything that can't be
 * copied (it holds functions) is passed as it is.
 */
function detached<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  try {
    return structuredClone(value);
  } catch {
    return value;
  }
}

async function call<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  try {
    const result = await fn();
    // The work can't be cancelled midway, but a caller that gave up must not get the result.
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    return detached(result);
  } catch (e) {
    if (e instanceof HttpError) throw new ApiError(e.status, tr(getLang(), e.text), e.code);
    if (e instanceof ApiError || (e as Error).name === "AbortError") throw e;
    throw new ApiError(500, (e as Error).message || getT().player.serverDown);
  }
}

const tracks = (list: unknown[]) => list.slice(0, 500).map(library.sanitizeTrack);

const SYSTEM: SystemInfo = {
  ytdlp: { path: "built-in", version: null, channel: "stable", latest: { stable: null, nightly: null }, updateAvailable: false },
  deno: "built-in",
  ffmpeg: null,
  canInstall: false,
  job: null,
};

export const api: MusikeApi = {
  search: (q, type, signal) =>
    call(async () => {
      if (!q.trim()) throw fail(400, "emptyQuery");
      return search(q.trim().slice(0, 200), type, getLang());
    }, signal),
  suggest: (q, signal) => call(() => suggestions(q.trim().slice(0, 100), getLang()).catch(() => []), signal),
  identify: (uri, sampleMs) => call(() => identify(uri, sampleMs)),
  radio: (track) => call(() => (track.kind === "video" ? videoRadio(track.id, track.channelId, getLang()) : radio(track.id))),
  genres: () => call(() => genres(getLang())),
  chorus: (id) => call(() => chorusStart(id)),
  explore: (country) => call(() => explore(country, getLang())),
  genreCover: (id) => call(() => genreCover(id, getLang())),
  genre: (id, signal) =>
    call(async () => {
      if (!GENRE_ID.test(id)) throw fail(400, "invalidGenre");
      return genrePage(id, getLang());
    }, signal),
  genreArtists: (id, offset) => call(() => genreArtists(id, offset, getLang())),
  artist: (id, signal) =>
    call(async () => {
      if (!ARTIST_ID.test(id)) throw fail(400, "invalidArtist");
      return artistPage(id, getLang());
    }, signal),
  album: (id, signal) =>
    call(async () => {
      if (!ALBUM_ID.test(id)) throw fail(400, "invalidAlbum");
      return albumPage(id, getLang());
    }, signal),
  searchAlbums: (q, signal) => call(() => searchAlbums(q.trim().slice(0, 200), getLang()), signal),
  searchArtists: (q, signal) => call(() => searchArtists(q.trim().slice(0, 200), getLang()), signal),
  trackLinks: (t, signal) => call(() => trackLinks(t.id, t.title, t.artist, getLang()), signal),
  youtubePlaylist: (id, music, signal) => call(() => readPlaylist(id, getLang(), music), signal),
  popular: (country) => call(() => popular(country, getLang())),
  spotifyPlaylist: (kind, id, signal) => call(() => readSpotify(kind, id, getLang()), signal),
  // The web view only plays secure streams (and plays them directly: there's no server in between here).
  stations: (country) => call(async () => (await topStations(country)).filter(secure)),
  searchStations: (q, signal) => call(async () => (await searchStations(q)).filter(secure), signal),
  lastfm: (c) => call(() => lastfm(c)),
  listenbrainz: (c) => call(() => listenbrainz(c)),
  podcasts: () => call(() => topPodcasts(getLang())),
  audiobooks: () => call(() => audiobooks(getLang())),
  videoFor: (t) => call(() => findVideoFor(t.id, t.title, t.artist, t.duration)),
  lyrics: (t, signal, ask = {}) =>
    call(async () => {
      // A downloaded track keeps the lyrics it was saved with, so they show offline too (unless a source is picked).
      const saved = ask.only ? null : await localLyrics(t.id);
      if (saved || (saved === null && !navigator.onLine)) return saved;
      return lyricsFor({ id: t.id, title: t.title, artist: t.artist, album: t.album, duration: t.duration }, getLang(), signal, { order: ask.sources, only: ask.only });
    }, signal),
  lyricsShift: (video, lines, song, length, signal) => call(() => videoLyricsShift(video, lines, { song, video: length }), signal),
  // A downloaded track's translation comes from its download (offline too); one made online is kept with it.
  translateLyrics: (lines, to, signal) =>
    call(async () => {
      const saved = await savedExtra("translate", to, lines);
      if (saved) return saved;
      const made = await translateLines(lines, to, signal);
      void keepExtra("translate", to, lines, made).catch(() => {});
      return made;
    }, signal),
  romanizeLyrics: (lines, signal) =>
    call(async () => {
      const saved = await savedExtra("romanize", "", lines);
      if (saved) return saved;
      const made = await romanizeLines(lines, signal);
      void keepExtra("romanize", "", lines, made).catch(() => {});
      return made;
    }, signal),
  details: (id, signal) =>
    call(async () => {
      if (!VIDEO_ID.test(id)) throw fail(400, "invalidVideoId");
      return details(id, getLang());
    }, signal),
  channelFeed: (id, signal) => call(() => channelFeed(id, getLang()), signal),
  setBookmarks: (list) => call(async () => ({ bookmarks: await library.setBookmarks(list) })),
  setBlocked: (list) => call(async () => ({ blocked: await library.setBlocked(list) })),
  followChannel: (c) => call(async () => ({ channels: await library.followChannel(c) })),
  unfollowChannel: (id) => call(async () => ({ channels: await library.unfollowChannel(id) })),
  prepare: (id, signal) =>
    call(async () => {
      if (!VIDEO_ID.test(id)) throw fail(400, "invalidVideoId");
      const r = await resolveAudio(id);
      return { id, title: r.title, duration: r.duration, hasSdVideo: false };
    }, signal),

  library: () => call(() => library.getLibrary()),
  addFavorite: (t) => call(async () => ({ favorites: await library.addFavorite(library.sanitizeTrack(t)) })),
  addFavorites: (list) => call(async () => ({ favorites: await library.addFavorites(tracks(list)) })),
  removeFavorite: (id) => call(async () => ({ favorites: await library.removeFavorite(id) })),
  pushHistory: (t) => call(async () => ({ history: await library.pushHistory(library.sanitizeTrack(t)) })),
  removeFromHistory: (id) => call(async () => ({ history: await library.removeFromHistory(id) })),
  clearHistory: () => call(async () => ({ history: await library.clearHistory() })),
  saveProgress: (t, position, duration) => call(async () => ({ progress: await library.saveProgress(library.sanitizeTrack(t), position, duration) })),
  createPlaylist: (name, list = []) => call(() => library.createPlaylist(name, tracks(list))),
  renamePlaylist: (id, name) => call(() => library.renamePlaylist(id, name)),
  deletePlaylist: (id) => call(() => library.deletePlaylist(id)),
  addToPlaylist: (id, t) => call(() => library.addToPlaylist(id, Array.isArray(t) ? tracks(t) : library.sanitizeTrack(t))),
  removeFromPlaylist: (id, trackId) => call(() => library.removeFromPlaylist(id, trackId)),
  importLibrary: (backup, mode) =>
    call(async () => {
      const b = (backup ?? {}) as { format?: unknown; version?: unknown; library?: unknown };
      if (b.format !== "musike-backup") throw fail(400, "notBackup");
      if (typeof b.version !== "number" || b.version > 1) throw fail(400, "newerBackup");
      return library.importLibrary(b.library, mode);
    }),

  system: async () => SYSTEM,
  updateYtdlp: async () => {
    throw new ApiError(400, "yt-dlp isn't used on this device.");
  },
};

/**
 * On the phone, the media element plays YouTube's stream directly: resolved here, no proxy needed. A downloaded track
 * plays from its file instead, with or without a connection.
 */
export const streamSource = async (id: string): Promise<string> => {
  const local = await localSource(id);
  if (local) return local;
  const stream = await resolveAudio(id);
  return stream.play ?? stream.url;
};

function secure(s: Station) {
  return s.url.startsWith("https://");
}

/** A radio station plays straight from its own stream on the phone. */
export const stationSource = (station: Station): string => {
  countClick(station.id);
  return station.url;
};

/** Shares a picture (a lyric card) through the system's share sheet. */
export async function shareImage(name: string, blob: Blob, title: string): Promise<void> {
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  const { uri } = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache });
  await Share.share({ title, files: [uri] });
}

/** Tracks saved for offline playback (native/downloads.ts), by MusikeDownloadPlugin on Android and on the iPhone. */
export const downloader = nativeDownloader;

export async function explainStreamError(url: string): Promise<{ message: string }> {
  forgetUrl(url);
  return { message: navigator.onLine ? getT().player.streamFailed : getT().player.offline };
}

/** Backups are shared through Android's share sheet (save to Files, Drive, send to the computer…). */
export async function saveFile(name: string, text: string) {
  const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
  await Share.share({ title: name, files: [uri] });
}

export const systemMedia = media;

/** Android: the system equalizer (MusikeEqualizerPlugin.java). The iPhone's native player has none the app can reach. */
const AndroidEqualizer = registerPlugin<NativeEqualizer>("MusikeEqualizer");
export const nativeEqualizer: NativeEqualizer | null = Capacitor.getPlatform() === "android" ? AndroidEqualizer : null;

export const deviceExtras: DeviceExtras | null =
  Capacitor.getPlatform() === "android"
    ? {
        cacheSize: () => Device.cacheSize().then((r) => r.bytes),
        clearCache: () => Device.clearCache().then((r) => r.freed),
        onHeadphones: (handler) => void Device.addListener("headphones", () => handler()).catch(() => {}),
        onVolume: (handler) => void Device.addListener("volume", (d) => handler(d.level, d.max)).catch(() => {}),
        immersive: (on, landscape) => Device.immersive({ on, landscape }).catch(() => {}),
        keepScreenOn: (on) => Device.keepScreenOn({ on }).catch(() => {}),
      }
    : null;

export const appUpdater: AppUpdater | null =
  Capacitor.getPlatform() === "android"
    ? {
        version: () => Updater.version().then((v) => v.name),
        download: async (url, progress) => {
          const listening = await Updater.addListener("progress", ({ received, total }) => total > 0 && progress(received / total));
          try {
            await Updater.download({ url });
            progress(1);
          } finally {
            void listening.remove();
          }
        },
        canInstall: () => Updater.canInstall().then((r) => r.allowed),
        allowInstalls: () => Updater.allowInstalls(),
        install: () => Updater.install(),
      }
    : null;

export const capabilities = { video: false, engineSettings: false, retryOnError: true };

/** "Show video": the picture-only stream, laid over the sound by components/SyncedVideo.tsx. */
// Only Android: the iPhone's web view can't play YouTube's streams (see native/video.ts for what it does instead).
export const pictureSource =
  Capacitor.getPlatform() === "android" ? (id: string, quality: number): Promise<Picture> => resolveVideo(id, quality) : null;

/** "Show video" on the iPhone: full screen in Apple's own player (native/video.ts). Android uses pictureSource. */
export const nativeVideo = Capacitor.getPlatform() === "ios" ? openNativeVideo : null;

/** Volume levelling: the loudness of the stream just resolved, or the one saved with a download. */
export const loudnessOf = (id: string): number | null => streamLoudness(id) ?? savedLoudness(id);
