import { config } from "./config.js";
import { msg } from "./i18n.js";
import { HttpError, type Station } from "./types.js";

/**
 * Live internet radio from Radio Browser (radio-browser.info): a free, open directory of 50,000+ stations. No key, no
 * account. Its servers are mirrors of each other, so the next one is tried when one doesn't answer.
 */

const MIRRORS = ["https://de1.api.radio-browser.info", "https://nl1.api.radio-browser.info", "https://at1.api.radio-browser.info"];
/** A station's id in Radio Browser (a UUID). */
export const STATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const COUNTRY_CODE = /^[A-Z]{2}$/;
const KEEP_MS = 30 * 60_000;
const LIMIT = 60;

const cache = new Map<string, { at: number; value: Promise<Station[]> }>();
let mirror = 0;

async function get(path: string): Promise<unknown> {
  let last: unknown;
  for (let i = 0; i < MIRRORS.length; i++) {
    const base = MIRRORS[(mirror + i) % MIRRORS.length]!;
    try {
      const res = await (config.fetch ?? fetch)(`${base}${path}`, {
        headers: { "user-agent": "Musike", accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      mirror = (mirror + i) % MIRRORS.length;
      return await res.json();
    } catch (e) {
      last = e;
    }
  }
  throw new HttpError(502, msg("stationsFailed", { detail: (last as Error)?.message ?? "?" }));
}

const str = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function toStation(raw: unknown): Station | null {
  const s = (raw ?? {}) as Record<string, unknown>;
  const id = str(s.stationuuid, 36);
  const url = str(s.url_resolved, 1000) || str(s.url, 1000);
  if (!STATION_ID.test(id) || !/^https?:\/\//.test(url) || s.lastcheckok === 0) return null;
  const favicon = str(s.favicon, 500);
  return {
    id,
    name: str(s.name, 200) || "Radio",
    url,
    favicon: /^https:\/\//.test(favicon) ? favicon : "",
    country: str(s.country, 80),
    countryCode: str(s.countrycode, 2).toUpperCase(),
    tags: str(s.tags, 300)
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 4),
    codec: str(s.codec, 20),
    bitrate: typeof s.bitrate === "number" && s.bitrate > 0 ? s.bitrate : 0,
  };
}

function stationsFrom(list: unknown): Station[] {
  const seen = new Set<string>();
  const out: Station[] = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const station = toStation(raw);
    // The directory lists some stations twice (same name, another stream): keep the first, the most played.
    const key = station?.name.toLowerCase();
    if (!station || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(station);
  }
  return out;
}

function cached(key: string, load: () => Promise<Station[]>): Promise<Station[]> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.value;
  const value = load();
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key));
  return value;
}

/** The most listened stations in a country ("ZZ": the whole world), most played first. */
export function topStations(country: string): Promise<Station[]> {
  const cc = COUNTRY_CODE.test(country) ? country : "ZZ";
  return cached(`top:${cc}`, async () => {
    const params = new URLSearchParams({ order: "clickcount", reverse: "true", hidebroken: "true", limit: String(LIMIT) });
    if (cc !== "ZZ") params.set("countrycode", cc);
    return stationsFrom(await get(`/json/stations/search?${params}`));
  });
}

/** Stations whose name (or genre tag) matches the words. */
export function searchStations(query: string): Promise<Station[]> {
  const q = query.trim().slice(0, 100);
  if (!q) return Promise.resolve([]);
  return cached(`q:${q.toLowerCase()}`, async () => {
    const common = { order: "clickcount", reverse: "true", hidebroken: "true", limit: String(LIMIT) };
    const [byName, byTag] = await Promise.all([
      get(`/json/stations/search?${new URLSearchParams({ ...common, name: q })}`),
      get(`/json/stations/search?${new URLSearchParams({ ...common, tag: q.toLowerCase() })}`).catch(() => []),
    ]);
    return stationsFrom([...(Array.isArray(byName) ? byName : []), ...(Array.isArray(byTag) ? byTag : [])]).slice(0, LIMIT);
  });
}

/** One station, from its id (for the server's stream proxy: it only plays stations the directory lists). */
export async function stationById(id: string): Promise<Station> {
  if (!STATION_ID.test(id)) throw new HttpError(400, msg("invalidStation"));
  const [station] = stationsFrom(await get(`/json/stations/byuuid/${id}`));
  if (!station) throw new HttpError(404, msg("invalidStation"));
  return station;
}

/** Tells the directory the station was played (its own popularity ranking depends on it). Never fails. */
export function countClick(id: string): void {
  if (STATION_ID.test(id)) void get(`/json/url/${id}`).catch(() => {});
}
