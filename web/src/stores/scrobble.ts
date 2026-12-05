import { create } from "zustand";
import { getT } from "../i18n";
import { api } from "../lib/api";
import { artistsOf } from "../lib/blocked";
import type { Track } from "../lib/types";
import { usePlayer } from "../player/player";
import { toast } from "./ui";

/**
 * Scrobbling: what you listen to, sent to Last.fm and/or ListenBrainz so it shows on your profile there.
 *
 * A play counts the way both services ask: a song longer than 30 seconds, listened to for half its length or four
 * minutes, whichever comes first. Songs only, unless videos are switched on too (news and talks aren't music). Plays
 * that couldn't be sent (offline) wait and go with the next one.
 */

const KEY = "musike:scrobble";
const QUEUE_MAX = 200;

interface Lastfm {
  key: string;
  secret: string;
  /** The session the listener approved on last.fm, and their name there. */
  sk?: string;
  user?: string;
  /** Waiting for the listener to approve this token on last.fm. */
  token?: string;
}

interface Listen {
  artist: string;
  title: string;
  album?: string;
  duration: number;
  /** Seconds since 1970, when it started. */
  at: number;
}

interface Saved {
  lastfm: Lastfm | null;
  listenbrainz: { token: string; user?: string } | null;
  videos: boolean;
  /** Listens not sent yet, per service. */
  queue: { lastfm: Listen[]; listenbrainz: Listen[] };
}

function read(): Saved {
  const empty: Saved = { lastfm: null, listenbrainz: null, videos: false, queue: { lastfm: [], listenbrainz: [] } };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Saved>;
    return {
      lastfm: v.lastfm && typeof v.lastfm.key === "string" ? v.lastfm : null,
      listenbrainz: v.listenbrainz && typeof v.listenbrainz.token === "string" ? v.listenbrainz : null,
      videos: v.videos === true,
      queue: {
        lastfm: Array.isArray(v.queue?.lastfm) ? v.queue.lastfm.slice(-QUEUE_MAX) : [],
        listenbrainz: Array.isArray(v.queue?.listenbrainz) ? v.queue.listenbrainz.slice(-QUEUE_MAX) : [],
      },
    };
  } catch {
    return empty;
  }
}

interface ScrobbleState extends Saved {
  /** Step 1: asks Last.fm for a token and opens its page to approve Musike. */
  connectLastfm(key: string, secret: string): Promise<void>;
  /** Step 2, after approving on last.fm. */
  finishLastfm(): Promise<void>;
  disconnectLastfm(): void;
  connectListenbrainz(token: string): Promise<void>;
  disconnectListenbrainz(): void;
  setVideos(on: boolean): void;
}

function persist(s: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ lastfm: s.lastfm, listenbrainz: s.listenbrainz, videos: s.videos, queue: s.queue }));
  } catch {
    /* this session only */
  }
}

export const useScrobble = create<ScrobbleState>((set, get) => {
  const update = (patch: Partial<Saved>) => {
    set(patch);
    persist(get());
  };
  return {
    ...read(),

    async connectLastfm(key, secret) {
      key = key.trim();
      secret = secret.trim();
      const answer = (await api.lastfm({ key, secret, method: "auth.getToken" })) as { token?: string };
      if (!answer.token) throw new Error(getT().scrobble.failed);
      update({ lastfm: { key, secret, token: answer.token } });
      window.open(`https://www.last.fm/api/auth/?api_key=${key}&token=${answer.token}`, "_blank", "noopener");
    },

    async finishLastfm() {
      const lf = get().lastfm;
      if (!lf?.token) return;
      const answer = (await api.lastfm({ key: lf.key, secret: lf.secret, method: "auth.getSession", params: { token: lf.token } })) as {
        session?: { name?: string; key?: string };
      };
      if (!answer.session?.key) throw new Error(getT().scrobble.notApproved);
      update({ lastfm: { key: lf.key, secret: lf.secret, sk: answer.session.key, user: answer.session.name } });
    },

    disconnectLastfm: () => update({ lastfm: null, queue: { ...get().queue, lastfm: [] } }),

    async connectListenbrainz(token) {
      token = token.trim();
      // A "playing now" proves the token works without adding a listen.
      await api.listenbrainz({ token, type: "playing_now", artist: "Musike", title: "Connected" });
      update({ listenbrainz: { token } });
    },

    disconnectListenbrainz: () => update({ listenbrainz: null, queue: { ...get().queue, listenbrainz: [] } }),

    setVideos: (videos) => update({ videos }),
  };
});

function listenOf(track: Track, startedAt: number): Listen {
  return {
    artist: artistsOf(track)[0] || track.artist || "Unknown",
    title: track.title,
    album: track.album,
    duration: Math.round(track.duration),
    at: Math.round(startedAt / 1000),
  };
}

async function sendLastfm(lf: Lastfm, listens: Listen[]) {
  // Up to fifty in one call, as track.scrobble's artist[i], track[i], timestamp[i]…
  for (let i = 0; i < listens.length; i += 50) {
    const params: Record<string, string> = {};
    listens.slice(i, i + 50).forEach((l, j) => {
      params[`artist[${j}]`] = l.artist;
      params[`track[${j}]`] = l.title;
      params[`timestamp[${j}]`] = String(l.at);
      if (l.album) params[`album[${j}]`] = l.album;
      if (l.duration) params[`duration[${j}]`] = String(l.duration);
    });
    await api.lastfm({ key: lf.key, secret: lf.secret, sk: lf.sk, method: "track.scrobble", params });
  }
}

let flushing = false;
let warned = false;

/** Sends what's waiting, one service at a time; keeps what fails for next time. */
async function flush() {
  if (flushing) return;
  flushing = true;
  try {
    const s = useScrobble.getState();
    const queue = { ...s.queue };
    if (s.lastfm?.sk && queue.lastfm.length) {
      try {
        await sendLastfm(s.lastfm, queue.lastfm);
        queue.lastfm = [];
      } catch (e) {
        report(e);
      }
    }
    if (s.listenbrainz && queue.listenbrainz.length) {
      const left: Listen[] = [];
      for (const l of queue.listenbrainz) {
        try {
          await api.listenbrainz({ token: s.listenbrainz.token, type: "single", ...l });
        } catch (e) {
          left.push(l);
          report(e);
        }
      }
      queue.listenbrainz = left;
    }
    useScrobble.setState({ queue });
    persist(useScrobble.getState());
  } finally {
    flushing = false;
  }
}

/** Says once per session when sending fails for a reason other than being offline. */
function report(e: unknown) {
  if (warned || !navigator.onLine) return;
  warned = true;
  toast((e as Error).message || getT().scrobble.failed, "error");
}

function nowPlaying(track: Track) {
  const s = useScrobble.getState();
  const l = listenOf(track, Date.now());
  if (s.lastfm?.sk) {
    const params: Record<string, string> = { artist: l.artist, track: l.title };
    if (l.album) params.album = l.album;
    if (l.duration) params.duration = String(l.duration);
    void api.lastfm({ key: s.lastfm.key, secret: s.lastfm.secret, sk: s.lastfm.sk, method: "track.updateNowPlaying", params }).catch(() => {});
  }
  if (s.listenbrainz) void api.listenbrainz({ token: s.listenbrainz.token, type: "playing_now", ...l }).catch(() => {});
}

function counts(track: Track, s: Saved) {
  if (track.station || (!s.lastfm?.sk && !s.listenbrainz)) return false;
  return track.kind === "song" || s.videos;
}

// Follow the player: how long the current track has really been listened to (not where it was seeked to).
let current: { token: Track; startedAt: number; listened: number; sent: boolean } | null = null;
let lastTick = 0;

usePlayer.subscribe((p, prev) => {
  const track = p.queue[p.index] ?? null;
  const s = useScrobble.getState();
  if (!track || !counts(track, s)) {
    current = null;
    return;
  }
  if (current?.token !== track) {
    current = { token: track, startedAt: Date.now(), listened: 0, sent: false };
    lastTick = Date.now();
    if (p.status === "playing") nowPlaying(track);
    return;
  }
  const now = Date.now();
  if (p.status === "playing" && prev.status === "playing") current.listened += Math.min(5, (now - lastTick) / 1000);
  else if (p.status === "playing" && prev.status !== "playing" && current.listened === 0) nowPlaying(track);
  lastTick = now;
  const duration = p.duration || track.duration;
  if (current.sent || duration <= 30 || current.listened < Math.min(duration / 2, 240)) return;
  current.sent = true;
  const listen = listenOf({ ...track, duration }, current.startedAt);
  useScrobble.setState((st) => ({
    queue: {
      lastfm: st.lastfm?.sk ? [...st.queue.lastfm, listen].slice(-QUEUE_MAX) : st.queue.lastfm,
      listenbrainz: st.listenbrainz ? [...st.queue.listenbrainz, listen].slice(-QUEUE_MAX) : st.queue.listenbrainz,
    },
  }));
  persist(useScrobble.getState());
  void flush();
});

// Plays saved while offline go out when the connection comes back (and at start).
addEventListener("online", () => void flush());
setTimeout(() => void flush(), 10_000);
