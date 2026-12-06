import { existsSync } from "node:fs";
import { createServer } from "node:net";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { ALBUM_ID, album, ARTIST_ID, artist, GENRE_ID, genre, genreArtists, genres, searchAlbums, searchArtists, trackLinks } from "./browse.js";
import { channelFeed, videoRadio } from "./channels.js";
import { readPlaylist } from "./playlists.js";
import { audiobooks, popular, topPodcasts } from "./charts.js";
import { config } from "./config.js";
import * as library from "./library.js";
import { fileStorage } from "./libraryFile.js";
import { LYRICS_SOURCES, lyricsFor, type LyricsSource } from "./lyrics.js";
import { romanizeLines, translateLines } from "./translate.js";
import { videoLyricsShift } from "./lyricSync.js";
import { details, findVideoFor, radio, search, suggestions } from "./search.js";
import { proxyStation, proxyStream, serveFile } from "./stream.js";
import { chorusStart } from "./chorus.js";
import { explore, genreCover } from "./explore.js";
import { langOf, msg, tr } from "./i18n.js";
import { presentJob, startJob, systemInfo, type Channel } from "./system.js";
import { refreshTools, type Tools } from "./tools.js";
import { HttpError, VIDEO_ID } from "./types.js";
import { identify } from "./identify.js";
import { lastfm, listenbrainz, type LastfmCall, type ListenbrainzCall } from "./scrobble.js";
import { readSpotify, type SpotifyKind } from "./spotify.js";
import { countClick, searchStations, stationById, topStations } from "./stations.js";
import { downloadHd, pruneCache, resolveStreams } from "./ytdlp.js";

function videoId(params: unknown): string {
  const id = (params as { id?: string }).id ?? "";
  if (!VIDEO_ID.test(id)) throw new HttpError(400, msg("invalidVideoId"));
  return id;
}

function query(q: unknown): string {
  const s = typeof q === "string" ? q.trim() : "";
  if (!s) throw new HttpError(400, msg("emptyQuery"));
  return s.slice(0, 200);
}

export interface StartOptions {
  port?: number;
  host?: string;
  /** Try the next ports when the preferred one is taken (the desktop app does this). */
  portFallback?: boolean;
}

export interface RunningServer {
  port: number;
  tools: Tools;
  close: () => Promise<void>;
}

/** Builds the Musike HTTP server (API + web app) and starts listening. */
export async function startServer(opts: StartOptions = {}): Promise<RunningServer> {
  library.useLibraryStorage(fileStorage());
  const found = await refreshTools();
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "warn" } });

  app.setErrorHandler((err, req, reply) => {
    const e = err as Error & { statusCode?: number };
    const status = e instanceof HttpError ? e.status : e.statusCode ?? 500;
    if (status >= 500) app.log.error(e);
    // Musike's own errors are translated into the language the app asked for.
    const error = e instanceof HttpError ? tr(langOf(req), e.text) : e.message;
    if (!reply.sent) reply.code(status).send({ error, code: e instanceof HttpError ? e.code : undefined });
  });

  app.get("/api/health", async () => ({ ok: true }));

  // System: yt-dlp status and one-click update

  app.get("/api/system", (req) => systemInfo(langOf(req)));

  app.post("/api/system/ytdlp", async (req) => {
    const { channel } = (req.body ?? {}) as { channel?: string };
    return presentJob(startJob((channel === "nightly" ? "nightly" : "stable") satisfies Channel), langOf(req));
  });

  // Discovery

  app.get("/api/search", async (req) => {
    const { q, type } = req.query as { q?: string; type?: string };
    return { tracks: await search(query(q), type === "video" || type === "youtube" ? type : "song", langOf(req)) };
  });

  app.get("/api/details/:id", async (req) => details(videoId(req.params), langOf(req)));

  app.get("/api/channels/:id/feed", async (req) => channelFeed((req.params as { id: string }).id, langOf(req)));

  app.get("/api/youtube-playlist", async (req) => {
    const { list, music } = req.query as { list?: string; music?: string };
    return readPlaylist(String(list ?? ""), langOf(req), music === "1");
  });

  app.get("/api/audiobooks", async (req) => audiobooks(langOf(req)));

  app.get("/api/podcasts", async (req) => ({ shows: await topPodcasts(langOf(req)) }));

  app.get("/api/popular", async (req) => popular(String((req.query as { gl?: string }).gl ?? "ZZ"), langOf(req)));

  app.get("/api/spotify", async (req) => {
    const { kind, id } = req.query as { kind?: string; id?: string };
    return readSpotify((kind === "album" ? "album" : "playlist") satisfies SpotifyKind, String(id ?? ""), langOf(req));
  });

  // Live radio (radio-browser.info)

  app.get("/api/stations", async (req) => ({
    stations: await topStations(String((req.query as { country?: string }).country ?? "ZZ").toUpperCase()),
  }));

  app.get("/api/stations/search", async (req) => ({ stations: await searchStations(query((req.query as { q?: string }).q)) }));

  /** A station's sound through this server: the page can then shape it (equalizer) and play http-only stations. */
  app.get("/api/stations/:sid/stream", async (req, reply) => {
    const station = await stationById((req.params as { sid: string }).sid);
    countClick(station.id);
    return proxyStation(req, reply, station.url);
  });

  // Scrobbling (Last.fm, ListenBrainz): sent from here so neither service has to accept requests from a page.

  app.post("/api/scrobble/lastfm", async (req) => lastfm((req.body ?? {}) as LastfmCall));

  app.post("/api/scrobble/listenbrainz", async (req, reply) => {
    await listenbrainz((req.body ?? {}) as ListenbrainzCall);
    return reply.code(204).send();
  });

  app.post("/api/channels", async (req) => ({ channels: await library.followChannel(req.body) }));

  app.delete("/api/channels/:id", async (req) => ({ channels: await library.unfollowChannel((req.params as { id: string }).id) }));

  app.get("/api/lyrics/:id", async (req) => {
    const id = videoId(req.params);
    const { title, artist, album, duration, sources, only } = req.query as Record<string, string | undefined>;
    const known = (x: string): x is LyricsSource => (LYRICS_SOURCES as string[]).includes(x);
    const order = sources !== undefined ? sources.split(",").filter(known) : undefined;
    const lyrics = await lyricsFor(
      {
        id,
        title: (title ?? "").slice(0, 300),
        artist: (artist ?? "").slice(0, 200),
        album: album?.slice(0, 200) || undefined,
        duration: Number(duration) || 0,
      },
      langOf(req),
      undefined,
      { order, only: only && known(only) ? only : undefined },
    );
    return { lyrics };
  });

  /** Seconds to add to a song's lyric times so they follow the music video `video` (its intro), from its captions. */
  app.post("/api/lyrics/shift", async (req, reply) => {
    const { video, lines, song, length } = (req.body ?? {}) as { video?: unknown; lines?: unknown; song?: unknown; length?: unknown };
    if (typeof video !== "string" || !Array.isArray(lines)) return reply.code(400).send({ error: "video" });
    const timed = lines
      .filter((l): l is { time: number; text: string } => !!l && typeof l.time === "number" && typeof l.text === "string")
      .map((l) => ({ time: l.time, text: l.text.slice(0, 300) }));
    return { shift: await videoLyricsShift(video, timed, { song: Number(song) || 0, video: Number(length) || 0 }) };
  });

  /** Lyric lines translated into `to`, or (romanize) written in Latin letters. */
  app.post("/api/lyrics/translate", async (req, reply) => {
    const { lines, to, romanize } = (req.body ?? {}) as { lines?: unknown; to?: unknown; romanize?: unknown };
    if (!Array.isArray(lines)) return reply.code(400).send({ error: "lines" });
    const clean = lines.map((l) => String(l ?? ""));
    if (romanize) return romanizeLines(clean);
    const lang = String(to ?? "en");
    if (!/^[a-zA-Z-]{2,10}$/.test(lang)) return reply.code(400).send({ error: "to" });
    return translateLines(clean, lang);
  });

  app.get("/api/suggest", async (req) => {
    const { q } = req.query as { q?: string };
    if (!q?.trim()) return { suggestions: [] };
    return { suggestions: await suggestions(q.trim().slice(0, 100), langOf(req)).catch(() => []) };
  });

  app.post("/api/identify", async (req) => {
    const { uri, sampleMs } = (req.body ?? {}) as { uri?: unknown; sampleMs?: unknown };
    return { song: await identify(String(uri ?? ""), Number(sampleMs) || 0) };
  });

  app.get("/api/radio/:id", async (req) => {
    const { video, channel } = (req.query ?? {}) as { video?: string; channel?: string };
    const id = videoId(req.params);
    return { tracks: video ? await videoRadio(id, channel, langOf(req)) : await radio(id) };
  });

  // Browse by genre: genre → its artists or all its songs → an artist's top songs

  app.get("/api/genres", async (req) => ({ genres: await genres(langOf(req)) }));

  /** Where a song's chorus starts, from YouTube's "Most replayed" graph (null when it has none). */
  app.get("/api/chorus/:id", async (req) => ({ start: await chorusStart(videoId(req.params)) }));

  app.get("/api/explore", async (req) => explore(String((req.query as { gl?: string }).gl ?? "ZZ"), langOf(req)));

  /** A mood's or genre's picture for its Explore tile. */
  app.get("/api/genres/:gid/cover", async (req) => {
    const { gid } = req.params as { gid: string };
    if (!GENRE_ID.test(gid)) throw new HttpError(400, msg("invalidGenre"));
    return { cover: await genreCover(gid, langOf(req)) };
  });

  app.get("/api/genres/:gid", async (req) => {
    const { gid } = req.params as { gid: string };
    if (!GENRE_ID.test(gid)) throw new HttpError(400, msg("invalidGenre"));
    return genre(gid, langOf(req));
  });

  /** "Load more" for a genre's artists: `offset` is how many the app already shows. */
  app.get("/api/genres/:gid/artists", async (req) => {
    const { gid } = req.params as { gid: string };
    const offset = Number((req.query as { offset?: string }).offset ?? 0);
    if (!GENRE_ID.test(gid)) throw new HttpError(400, msg("invalidGenre"));
    if (!Number.isInteger(offset) || offset < 0 || offset > 1000) throw new HttpError(400, msg("invalidOffset"));
    return genreArtists(gid, offset, langOf(req));
  });

  app.get("/api/artists/:aid", async (req) => {
    const { aid } = req.params as { aid: string };
    if (!ARTIST_ID.test(aid)) throw new HttpError(400, msg("invalidArtist"));
    return artist(aid, langOf(req));
  });

  app.get("/api/albums/:alid", async (req) => {
    const { alid } = req.params as { alid: string };
    if (!ALBUM_ID.test(alid)) throw new HttpError(400, msg("invalidAlbum"));
    return album(alid, langOf(req));
  });

  app.get("/api/search/albums", async (req) => {
    const { q } = req.query as { q?: string };
    return { albums: await searchAlbums(query(q), langOf(req)) };
  });

  app.get("/api/search/artists", async (req) => {
    const { q } = req.query as { q?: string };
    return { artists: await searchArtists(query(q), langOf(req)) };
  });

  app.get("/api/links/:id", async (req) => {
    const { title, artist: by } = req.query as { title?: string; artist?: string };
    return trackLinks(videoId(req.params), (title ?? "").slice(0, 300), (by ?? "").slice(0, 200), langOf(req));
  });

  /** The music video for a song, so "Vídeo" mode can show the clip instead of a still cover. */
  app.get("/api/video-for/:id", async (req) => {
    const { title, artist, duration } = req.query as { title?: string; artist?: string; duration?: string };
    if (!title?.trim()) throw new HttpError(400, msg("missingTitle"));
    const track = await findVideoFor(videoId(req.params), title.slice(0, 200), (artist ?? "").slice(0, 200), Number(duration) || 0);
    return { track };
  });

  // Playback

  /** Resolves stream URLs ahead of time so the next track starts instantly. */
  app.post("/api/prepare/:id", async (req) => {
    const r = await resolveStreams(videoId(req.params));
    return { id: r.id, title: r.title, duration: r.duration, hasSdVideo: !!r.video };
  });

  app.get("/api/stream/:id/audio", (req, reply) => proxyStream(req, reply, videoId(req.params), "audio"));

  app.get("/api/stream/:id/video", async (req, reply) => {
    const id = videoId(req.params);
    const { q } = req.query as { q?: string };
    if (q === "hd") return serveFile(req, reply, await downloadHd(id), "video/mp4");
    const resolved = await resolveStreams(id);
    if (!resolved.video) return serveFile(req, reply, await downloadHd(id), "video/mp4");
    return proxyStream(req, reply, id, "video");
  });

  // Library

  app.get("/api/library", () => library.getLibrary());

  /** Restores a backup file exported by any Musike instance. Big libraries need more than the 1 MB default body. */
  app.post("/api/library/import", { bodyLimit: 25 * 1024 * 1024 }, async (req) => {
    const body = (req.body ?? {}) as { backup?: { format?: unknown; version?: unknown; library?: unknown }; mode?: unknown };
    const backup = body.backup;
    if (backup?.format !== "musike-backup") throw new HttpError(400, msg("notBackup"));
    if (typeof backup.version !== "number" || backup.version > 1) {
      throw new HttpError(400, msg("newerBackup"));
    }
    return library.importLibrary(backup.library, body.mode === "replace" ? "replace" : "merge");
  });

  app.put("/api/favorites/:id", async (req) => {
    const track = library.sanitizeTrack(req.body);
    if (track.id !== videoId(req.params)) throw new HttpError(400, msg("idMismatch"));
    return { favorites: await library.addFavorite(track) };
  });

  /** Bulk add, e.g. from the list search. */
  app.post("/api/favorites", async (req) => {
    const { tracks } = (req.body ?? {}) as { tracks?: unknown };
    if (!Array.isArray(tracks)) throw new HttpError(400, msg("tracksRequired"));
    return { favorites: await library.addFavorites(tracks.slice(0, 500).map(library.sanitizeTrack)) };
  });

  app.delete("/api/favorites/:id", async (req) => ({ favorites: await library.removeFavorite(videoId(req.params)) }));

  app.post("/api/history", async (req) => ({ history: await library.pushHistory(library.sanitizeTrack(req.body)) }));
  app.delete("/api/history/:id", async (req) => ({ history: await library.removeFromHistory(videoId(req.params)) }));
  app.delete("/api/history", async () => ({ history: await library.clearHistory() }));
  app.put("/api/bookmarks", async (req) => ({ bookmarks: await library.setBookmarks(req.body) }));
  app.put("/api/blocked", async (req) => ({ blocked: await library.setBlocked(req.body) }));

  app.put("/api/progress/:id", async (req) => {
    const { track, position, duration } = (req.body ?? {}) as { track?: unknown; position?: unknown; duration?: unknown };
    const clean = library.sanitizeTrack(track);
    if (clean.id !== videoId(req.params)) throw new HttpError(400, msg("invalidTrack"));
    return { progress: await library.saveProgress(clean, Number(position) || 0, Number(duration) || 0) };
  });

  app.post("/api/playlists", async (req) => {
    const body = (req.body ?? {}) as { name?: unknown; tracks?: unknown };
    const tracks = Array.isArray(body.tracks) ? body.tracks.slice(0, 500).map(library.sanitizeTrack) : [];
    return library.createPlaylist(typeof body.name === "string" ? body.name : "", tracks);
  });

  app.patch("/api/playlists/:pid", async (req) => {
    const { pid } = req.params as { pid: string };
    const { name } = (req.body ?? {}) as { name?: unknown };
    return library.renamePlaylist(pid, typeof name === "string" ? name : "");
  });

  app.delete("/api/playlists/:pid", async (req, reply) => {
    await library.deletePlaylist((req.params as { pid: string }).pid);
    return reply.code(204).send();
  });

  /** One track, or `{ tracks: [...] }` to add many at once. */
  app.post("/api/playlists/:pid/tracks", async (req) => {
    const body = (req.body ?? {}) as { tracks?: unknown };
    const tracks = Array.isArray(body.tracks) ? body.tracks.slice(0, 500).map(library.sanitizeTrack) : library.sanitizeTrack(req.body);
    return library.addToPlaylist((req.params as { pid: string }).pid, tracks);
  });

  app.delete("/api/playlists/:pid/tracks/:id", async (req) =>
    library.removeFromPlaylist((req.params as { pid: string }).pid, videoId(req.params)),
  );

  // Web app (production build)

  if (existsSync(config.webDist)) {
    // Wildcard mode resolves files per request, so rebuilding the web app never needs a server restart.
    await app.register(fastifyStatic, { root: config.webDist });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === "GET" && !req.url.startsWith("/api/")) return reply.sendFile("index.html");
      reply.code(404).send({ error: tr(langOf(req), msg("routeNotFound")) });
    });
  }

  const host = opts.host ?? config.host;
  const preferred = opts.port ?? config.port;
  const port = opts.portFallback ? await freePort(preferred, host) : preferred;
  await app.listen({ port, host });

  pruneCache().catch(() => {});
  return { port, tools: found, close: () => app.close() };
}

/** First free port from `start` (up to 10 tries), so a second copy or a dev server doesn't block launch. */
async function freePort(start: number, host: string): Promise<number> {
  for (let port = start; port < start + 10; port++) {
    const free = await new Promise<boolean>((resolve) => {
      const probe = createServer()
        .once("error", () => resolve(false))
        .once("listening", () => probe.close(() => resolve(true)))
        .listen(port, host);
    });
    if (free) return port;
  }
  throw new HttpError(500, msg("noFreePort", { from: start, to: start + 9 }));
}
