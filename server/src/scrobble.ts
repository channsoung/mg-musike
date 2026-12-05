import { config } from "./config.js";
import { msg } from "./i18n.js";
import { HttpError } from "./types.js";

/**
 * Scrobbling: telling Last.fm and ListenBrainz what was played, so it shows on the listener's profile there. The app
 * decides when a play counts (stores/scrobble.ts); this sends it. It runs on the server (web, desktop) and in the
 * phone apps alike, so neither service has to accept requests from a web page.
 *
 * Last.fm needs the listener's own free API account (key and secret) and a session they approve on last.fm; ListenBrainz
 * only a user token from their settings page.
 */

const LASTFM = "https://ws.audioscrobbler.com/2.0/";
const LISTENBRAINZ = "https://api.listenbrainz.org/1/submit-listens";

/** The Last.fm calls the app makes; anything else is refused. */
const LASTFM_METHODS = new Set(["auth.getToken", "auth.getSession", "track.updateNowPlaying", "track.scrobble"]);
const WRITE_METHODS = new Set(["track.updateNowPlaying", "track.scrobble"]);

export interface LastfmCall {
  key: string;
  secret: string;
  method: string;
  params?: Record<string, string>;
  /** The session key, for calls made on the listener's behalf. */
  sk?: string;
}

export interface ListenbrainzCall {
  token: string;
  type: "playing_now" | "single";
  artist: string;
  title: string;
  album?: string;
  /** Seconds. */
  duration?: number;
  /** When it started (seconds since 1970), for "single". */
  at?: number;
}

// MD5 (RFC 1321), which Last.fm signs its requests with. Written out here because the phone apps run this file in a
// web view, which has no MD5 of its own.
function md5(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const n = (((bytes.length + 8) >> 6) + 1) * 16;
  const words = new Array<number>(n).fill(0);
  for (let i = 0; i < bytes.length; i++) words[i >> 2]! |= bytes[i]! << ((i % 4) * 8);
  words[bytes.length >> 2]! |= 0x80 << ((bytes.length % 4) * 8);
  words[n - 2] = bytes.length * 8;
  const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0);
  let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
  for (let chunk = 0; chunk < n; chunk += 16) {
    let [a, b, c, d] = [a0, b0, c0, d0];
    for (let i = 0; i < 64; i++) {
      let f: number;
      let g: number;
      if (i < 16) [f, g] = [(b & c) | (~b & d), i];
      else if (i < 32) [f, g] = [(d & b) | (~d & c), (5 * i + 1) % 16];
      else if (i < 48) [f, g] = [b ^ c ^ d, (3 * i + 5) % 16];
      else [f, g] = [c ^ (b | ~d), (7 * i) % 16];
      const s = S[(i >> 4) * 4 + (i % 4)]!;
      const sum = (a + f + K[i]! + words[chunk + g]!) | 0;
      [a, d, c] = [d, c, b];
      b = (b + ((sum << s) | (sum >>> (32 - s)))) | 0;
    }
    [a0, b0, c0, d0] = [(a0 + a) | 0, (b0 + b) | 0, (c0 + c) | 0, (d0 + d) | 0];
  }
  return [a0, b0, c0, d0]
    .map((w) => Array.from({ length: 4 }, (_, i) => ((w >>> (i * 8)) & 0xff).toString(16).padStart(2, "0")).join(""))
    .join("");
}

const clean = (v: unknown, max = 500) => (typeof v === "string" ? v.slice(0, max) : "");

/** A call to the Last.fm API, signed with the listener's secret. Returns its JSON answer. */
export async function lastfm(call: LastfmCall): Promise<unknown> {
  const key = clean(call.key, 64);
  const secret = clean(call.secret, 64);
  if (!/^[0-9a-f]{32}$/i.test(key) || !/^[0-9a-f]{32}$/i.test(secret) || !LASTFM_METHODS.has(call.method)) {
    throw new HttpError(400, msg("scrobbleSetup"));
  }
  const params: Record<string, string> = { method: call.method, api_key: key };
  for (const [k, v] of Object.entries(call.params ?? {})) {
    if (/^[a-z_[\]0-9]{1,30}$/i.test(k)) params[k] = clean(v);
  }
  if (call.sk) params.sk = clean(call.sk, 64);
  // The signature: every parameter (but format) sorted by name, names and values run together, then the secret.
  const signature = md5(
    Object.keys(params)
      .sort()
      .map((k) => k + params[k])
      .join("") + secret,
  );
  const body = new URLSearchParams({ ...params, api_sig: signature, format: "json" });
  const write = WRITE_METHODS.has(call.method);
  const res = await (config.fetch ?? fetch)(write ? LASTFM : `${LASTFM}?${body}`, {
    method: write ? "POST" : "GET",
    headers: { "user-agent": "Musike", ...(write ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
    body: write ? body.toString() : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: number; message?: string };
  if (!res.ok || json.error) throw new HttpError(res.status >= 400 ? res.status : 502, msg("scrobbleFailed", { detail: json.message ?? `HTTP ${res.status}` }));
  return json;
}

/** Sends a listen (or what's playing now) to ListenBrainz. */
export async function listenbrainz(call: ListenbrainzCall): Promise<void> {
  const token = clean(call.token, 100).trim();
  if (!/^[\w-]{8,100}$/.test(token)) throw new HttpError(400, msg("scrobbleSetup"));
  const meta: Record<string, unknown> = {
    artist_name: clean(call.artist, 300) || "Unknown",
    track_name: clean(call.title, 300) || "Unknown",
    ...(call.album ? { release_name: clean(call.album, 300) } : {}),
    additional_info: {
      media_player: "Musike",
      submission_client: "Musike",
      ...(call.duration ? { duration: Math.round(call.duration) } : {}),
    },
  };
  const listen = call.type === "single" ? { listened_at: Math.round(call.at ?? Date.now() / 1000), track_metadata: meta } : { track_metadata: meta };
  const res = await (config.fetch ?? fetch)(LISTENBRAINZ, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Token ${token}`, "user-agent": "Musike" },
    body: JSON.stringify({ listen_type: call.type, payload: [listen] }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    throw new HttpError(res.status, msg("scrobbleFailed", { detail: json.error ?? `HTTP ${res.status}` }));
  }
}
