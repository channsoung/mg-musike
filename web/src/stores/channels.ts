import { create } from "zustand";
import { api } from "../lib/api";
import type { ChannelFeed, FollowedChannel, Track } from "../lib/types";
import { useLibrary } from "./library";

/** A feed is fetched again after this long (news channels post several times a day). */
const FRESH_MS = 10 * 60_000;
const SEEN_KEY = "musike:channel-seen";

type FeedState = { status: "loading" } | { status: "ok"; feed: ChannelFeed; at: number } | { status: "error"; message: string };

interface ChannelsState {
  feeds: Record<string, FeedState>;
  /** Per channel, the newest video already seen: anything above it in the feed counts as new. */
  seen: Record<string, string>;
  load: (id: string, force?: boolean) => Promise<void>;
  markSeen: (id: string) => void;
}

function readSeen(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

const inflight = new Map<string, Promise<void>>();

export const useChannels = create<ChannelsState>((set, get) => ({
  feeds: {},
  seen: readSeen(),

  load: (id, force = false) => {
    const current = get().feeds[id];
    if (!force && current?.status === "ok" && Date.now() - current.at < FRESH_MS) return Promise.resolve();
    const running = inflight.get(id);
    if (running) return running;
    if (current?.status !== "ok") set((s) => ({ feeds: { ...s.feeds, [id]: { status: "loading" } } }));
    const job = api
      .channelFeed(id)
      .then((feed) => {
        set((s) => ({ feeds: { ...s.feeds, [id]: { status: "ok", feed, at: Date.now() } } }));
        // Keep a followed channel's name and avatar current.
        const lib = useLibrary.getState();
        const followed = lib.channels.find((c) => c.id === id);
        if (followed && (followed.name !== feed.channel.name || followed.thumb !== feed.channel.thumb)) {
          void api.followChannel(feed.channel).then(({ channels }) => useLibrary.setState({ channels }), () => {});
        }
        // First time this channel is seen: nothing in it counts as new.
        if (!get().seen[id] && feed.videos[0]) get().markSeen(id);
      })
      .catch((e: Error) => {
        // A failed refresh keeps the videos already shown.
        if (get().feeds[id]?.status !== "ok") set((s) => ({ feeds: { ...s.feeds, [id]: { status: "error", message: e.message } } }));
      })
      .finally(() => inflight.delete(id));
    inflight.set(id, job);
    return job;
  },

  markSeen: (id) => {
    const state = get().feeds[id];
    const newest = state?.status === "ok" ? state.feed.videos[0]?.id : undefined;
    if (!newest || get().seen[id] === newest) return;
    const seen = { ...get().seen, [id]: newest };
    set({ seen });
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
    } catch {
      /* storage unavailable: new-video counts reset next time */
    }
  },
}));

/** How many videos are newer than the last one seen (capped at the feed's length). */
export function newCount(feed: ChannelFeed, seenId: string | undefined): number {
  if (!seenId) return 0;
  const at = feed.videos.findIndex((v) => v.id === seenId);
  return at < 0 ? feed.videos.length : at;
}

/** A track's channel: known on the track, else asked of YouTube (tracks saved before channels were kept). */
export async function channelOf(track: Track): Promise<FollowedChannel | null> {
  const known = track.channelId && useLibrary.getState().channels.find((c) => c.id === track.channelId);
  if (known) return known;
  const id = track.channelId || (await api.details(track.id).catch(() => null))?.channelId;
  if (!id) return null;
  await useChannels.getState().load(id);
  const state = useChannels.getState().feeds[id];
  return state?.status === "ok" ? state.feed.channel : { id, name: track.artist, thumb: "" };
}
