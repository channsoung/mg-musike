import { config } from "./config.js";
import { HttpError } from "./types.js";

/**
 * Song recognition: sends an audio signature (made on the device, see web/src/lib/identify/signature.ts) to the
 * recognition service the Shazam app uses, as the open-source SongRec and ShazamIO clients do. It's not a public API:
 * it can change or refuse requests without notice, so a failure here says so plainly instead of guessing.
 */

export interface IdentifiedSong {
  title: string;
  artist: string;
  album?: string;
  year?: string;
  genre?: string;
  /** Cover art (https), or "". */
  cover: string;
  /** The song's Shazam page. */
  url?: string;
}

const SIGNATURE_URI = /^data:audio\/vnd\.shazam\.sig;base64,[A-Za-z0-9+/=]+$/;
const USER_AGENT = "Dalvik/2.1.0 (Linux; U; Android 11; Pixel 5 Build/RQ3A.210805.001.A1)";

function uuid(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID().toUpperCase();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx"
    .replace(/[xy]/g, (ch) => {
      const r = Math.floor(Math.random() * 16);
      return (ch === "x" ? r : (r & 0x3) | 0x8).toString(16);
    })
    .toUpperCase();
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** The song in `uri` (a signature of `sampleMs` of audio), or null when nothing matched. */
export async function identify(uri: string, sampleMs: number): Promise<IdentifiedSong | null> {
  if (typeof uri !== "string" || uri.length > 200_000 || !SIGNATURE_URI.test(uri)) throw new HttpError(400, "Invalid signature.");
  const now = Date.now();
  const url =
    `https://amp.shazam.com/discovery/v5/en/US/android/-/tag/${uuid()}/${uuid()}` +
    "?sync=true&webv3=true&sampling=true&connected=&shazamapiversion=v3&sharehub=true&hubv5minorversion=v5.1&hidelb=true&video=v3";
  const body = JSON.stringify({
    geolocation: { altitude: 300, latitude: 45, longitude: 2 },
    signature: { samplems: Math.max(1, Math.round(sampleMs)), timestamp: now, uri },
    timestamp: now,
    timezone: "Asia/Phnom_Penh",
  });
  const res = await (config.fetch ?? fetch)(url, {
    method: "POST",
    headers: { "content-type": "application/json", "content-language": "en_US", "user-agent": USER_AGENT },
    body,
  });
  if (!res.ok) throw new HttpError(502, `Song recognition failed (HTTP ${res.status}).`);
  const data = (await res.json()) as { matches?: unknown[]; track?: any };
  const track = data.track;
  if (!data.matches?.length || !track) return null;

  const metadata: { title?: string; text?: string }[] = (track.sections ?? []).flatMap((s: any) => (Array.isArray(s?.metadata) ? s.metadata : []));
  const meta = (name: string) => str(metadata.find((m) => m?.title === name)?.text) || undefined;
  const cover = str(track.images?.coverarthq) || str(track.images?.coverart);
  return {
    title: str(track.title),
    artist: str(track.subtitle),
    album: meta("Album"),
    year: meta("Released"),
    genre: str(track.genres?.primary) || undefined,
    cover: cover.startsWith("https://") ? cover : "",
    url: str(track.url).startsWith("https://") ? str(track.url) : undefined,
  };
}
