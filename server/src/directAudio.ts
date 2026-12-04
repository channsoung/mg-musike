import { msg, type Lang } from "./i18n.js";
import { freshSession, text, withClient } from "./search.js";
import { HttpError } from "./types.js";

/**
 * A track's audio asked straight from YouTube's API, without yt-dlp. The Android app plays it this way, and the
 * server falls back to it when yt-dlp fails (YouTube's bot check on some connections, an outdated yt-dlp).
 *
 * YouTube only serves the first megabyte of a stream to most clients unless the request carries a proof-of-origin
 * token. A few clients don't need one; VISIONOS (the Apple Vision Pro app) is the one yt-dlp itself relies on, and
 * its URLs need no deciphering either. When YouTube changes that, the list of clients can be updated remotely
 * (mobile/streaming.json in the repository) without shipping a new version.
 */

export const DEFAULT_CLIENTS = ["VISIONOS"];
const REMOTE_CONFIG = "https://raw.githubusercontent.com/Ernani1234/musike/main/mobile/streaming.json";

export interface DirectAudio {
  url: string;
  mime: string;
  title: string;
  duration: number;
  /** When the URL stops working (ms). */
  expiresAt: number;
  /**
   * What to play when it isn't `url` itself: on the iPhone, the HLS stream's audio-only track (AVPlayer won't play an
   * ordinary YouTube video's plain audio file). `url` stays the file to download.
   */
  play?: string;
  /** How much louder than YouTube's reference the stream is (dB), for volume levelling. */
  loudness?: number;
}

export const validClients = (v: unknown): string[] | null =>
  Array.isArray(v) && v.length > 0 && v.every((c) => typeof c === "string" && /^[A-Z_]{2,30}$/.test(c)) ? (v as string[]) : null;

/**
 * The client list published in the repository, or null when it can't be read. `clients` is the list for the server
 * and Android; a platform can have its own (`ios`).
 */
export async function fetchRemoteClients(key: "clients" | "ios" = "clients"): Promise<string[] | null> {
  try {
    const res = await fetch(REMOTE_CONFIG, { signal: AbortSignal.timeout(6000) });
    return validClients(((await res.json()) as Record<string, unknown>)[key]);
  } catch {
    return null; // offline or no config: keep what we have
  }
}

// Recognized in English: stream lookups always use the default (English) session, whatever the app's language, so
// YouTube's reasons come back in words this can match. People see the app's own translated message instead.
const BOT_CHECK = /not a bot|sign in to confirm/i;

/**
 * Tries each client in turn. Throws with YouTube's reason (or an empty message) when none of them has audio.
 *
 * "Sign in to confirm you're not a bot" is YouTube flagging this connection's anonymous session, often after a burst
 * of requests. A new session (new visitor data) frequently gets past it, so the clients are tried once more with one;
 * if YouTube still refuses, the error says so in the app's words (with the code the app uses to explain it).
 */
export async function directAudio(id: string, clients: string[], lang?: Lang, retried = false): Promise<DirectAudio> {
  let reason = "";
  let botCheck = false;
  for (const client of clients) {
    try {
      const info: any = await withClient((yt) => yt.getBasicInfo(id, { client: client as never }));
      const status = info.playability_status;
      if (status?.status && status.status !== "OK") {
        reason = text(status.reason) || reason;
        if (status.status === "LOGIN_REQUIRED" && BOT_CHECK.test(reason)) botCheck = true;
        continue;
      }
      const formats: any[] = [...(info.streaming_data?.adaptive_formats ?? []), ...(info.streaming_data?.formats ?? [])].filter(
        (f) => f.has_audio && !f.has_video && typeof f.url === "string",
      );
      // AAC (m4a) first: it plays everywhere. Highest bitrate within the same kind.
      const best = formats.sort(
        (a, b) => Number(b.mime_type?.startsWith("audio/mp4")) - Number(a.mime_type?.startsWith("audio/mp4")) || (b.bitrate ?? 0) - (a.bitrate ?? 0),
      )[0];
      if (!best) continue;
      const expire = Number(new URL(best.url).searchParams.get("expire")) * 1000;
      return {
        url: best.url,
        mime: best.mime_type?.startsWith("audio/webm") ? "audio/webm" : "audio/mp4",
        title: info.basic_info?.title ?? "",
        duration: info.basic_info?.duration ?? 0,
        expiresAt: expire || Date.now() + 3 * 3600_000,
        ...(typeof best.loudness_db === "number" && Number.isFinite(best.loudness_db) ? { loudness: best.loudness_db } : {}),
      };
    } catch (e) {
      reason = (e as Error).message || reason;
      if (BOT_CHECK.test(reason)) botCheck = true;
    }
  }
  if (botCheck) {
    if (!retried) {
      freshSession();
      return directAudio(id, clients, lang, true);
    }
    throw new HttpError(503, msg("botCheck"), "bot_check");
  }
  throw new Error(reason);
}

/** A video quality as YouTube names it: 144, 240, 360, 480, 720, 1080, 1440, 2160 (4K)… */
export type VideoHeight = number;

/** A picture stream, with the quality it is and every quality the video has. */
export interface DirectVideo extends DirectAudio {
  quality: number;
  qualities: number[];
}

/** "1080p60" → 1080. Without a label, the shorter side (a vertical 1080×1920 video is 1080p). */
const qualityOf = (f: any): number => parseInt(String(f.quality_label ?? ""), 10) || Math.min(f.height ?? 0, f.width ?? f.height ?? 0);
/** At the same quality: H.264 (decoded in hardware by every phone), then VP9, then AV1 (often decoded in software). */
const codecRank = (f: any) => (/avc1/.test(f.mime_type ?? "") ? 3 : /vp0?9/.test(f.mime_type ?? "") ? 2 : 1);

/**
 * A video's picture, without its sound, for the Android app's "Show video": YouTube only offers this app picture and
 * sound as separate streams, so the sound keeps playing as it does and a muted picture is laid over it, kept in time.
 * The best quality no higher than `maxQuality` (H.264 first at the same quality, which every phone decodes in hardware;
 * above 1080p YouTube only has VP9 and AV1). `canPlay` leaves out streams this device can't decode.
 */
export async function directVideo(
  id: string,
  clients: string[],
  maxQuality: VideoHeight = 480,
  lang?: Lang,
  canPlay: (mime: string) => boolean = () => true,
): Promise<DirectVideo> {
  let reason = "";
  for (const client of clients) {
    try {
      const info: any = await withClient((yt) => yt.getBasicInfo(id, { client: client as never }));
      const status = info.playability_status;
      if (status?.status && status.status !== "OK") {
        reason = text(status.reason) || reason;
        continue;
      }
      const streams: any[] = (info.streaming_data?.adaptive_formats ?? []).filter(
        (f: any) =>
          f.has_video && !f.has_audio && typeof f.url === "string" && typeof f.height === "number" && canPlay(String(f.mime_type ?? "")),
      );
      const fits = streams.filter((f) => qualityOf(f) <= maxQuality);
      const best = (fits.length ? fits : streams).sort(
        (a, b) =>
          // Highest that fits (or, when none fits, the lowest there is), the friendliest codec at the same quality.
          (fits.length ? qualityOf(b) - qualityOf(a) : qualityOf(a) - qualityOf(b)) ||
          codecRank(b) - codecRank(a) ||
          (b.bitrate ?? 0) - (a.bitrate ?? 0),
      )[0];
      if (!best) continue;
      const expire = Number(new URL(best.url).searchParams.get("expire")) * 1000;
      return {
        url: best.url,
        quality: qualityOf(best),
        qualities: [...new Set(streams.map(qualityOf))].filter((q) => q > 0).sort((a, b) => b - a),
        mime: String(best.mime_type ?? "video/mp4").split(";")[0],
        title: info.basic_info?.title ?? "",
        duration: info.basic_info?.duration ?? 0,
        expiresAt: expire || Date.now() + 3 * 3600_000,
      };
    } catch (e) {
      reason = (e as Error).message || reason;
    }
  }
  throw new Error(reason || "No video stream");
}
