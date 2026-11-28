import { msg, type Lang } from "./i18n.js";
import { sized, text, withClient } from "./search.js";
import { CHANNEL_ID, HttpError, VIDEO_ID, type FollowedChannel, type Track } from "./types.js";

/**
 * A YouTube channel's newest videos, for the channels you follow. A channel's uploads live in two tabs: Videos (clips)
 * and Live (finished streams, which is where a news channel's daily broadcasts end up), so both are read and merged,
 * newest first.
 */

export interface FeedVideo extends Track {
  /** As YouTube words it, in the app's language: "3 hours ago", "Streamed 1 day ago". */
  published: string;
  /** Roughly how long ago, in seconds, for sorting. */
  age: number;
}

export interface ChannelFeed {
  channel: FollowedChannel;
  videos: FeedVideo[];
}

// A number followed by its unit, in YouTube's English or Portuguese, long or short ("2 months", "2mo", "2 meses").
// Longer units first, so "mo" (month) is never read as "m" (minute).
const UNITS: [RegExp, number][] = [
  [/(\d+)\s*(years?|anos?|y)\b/i, 365 * 86400],
  [/(\d+)\s*(months?|m[eê]s(es)?|mo)\b/i, 30 * 86400],
  [/(\d+)\s*(weeks?|semanas?|w)\b/i, 7 * 86400],
  [/(\d+)\s*(days?|dias?|d)\b/i, 86400],
  [/(\d+)\s*(hours?|horas?|hr?)\b/i, 3600],
  [/(\d+)\s*(minutes?|minutos?|mins?|m)\b/i, 60],
  [/(\d+)\s*(seconds?|segundos?|secs?|s)\b/i, 1],
];

/** "3 min ago", "Streamed 21h ago", "há 2 dias" → seconds. Unknown wording sorts last. */
export function ageOf(published: string): number {
  for (const [pattern, seconds] of UNITS) {
    const m = pattern.exec(published);
    if (m) return Number(m[1]) * seconds;
  }
  return Number.MAX_SAFE_INTEGER;
}

/** "1:02:16" → 3736; null for badges that aren't a length ("LIVE", "UPCOMING", "SHORTS"). */
function lengthOf(badge: string): number | null {
  if (!/^\d+(:\d{2}){1,2}$/.test(badge.trim())) return null;
  return badge
    .trim()
    .split(":")
    .reduce((total, part) => total * 60 + Number(part), 0);
}

/** A video from a channel tab, in either of YouTube's shapes (the newer LockupView, or the older Video node). */
function toFeedVideo(item: any, channel: FollowedChannel): FeedVideo | null {
  let id: string | undefined;
  let title = "";
  let published = "";
  let duration: number | null = null;

  if (item?.type === "LockupView") {
    if (item.content_type && item.content_type !== "VIDEO") return null;
    id = item.content_id;
    title = text(item.metadata?.title);
    const parts: string[] = (item.metadata?.metadata?.metadata_rows ?? []).flatMap((row: any) =>
      (row.metadata_parts ?? []).map((p: any) => text(p.text)),
    );
    published = parts.find((p) => /\d/.test(p) && /(ago|há|atrás|stream|transmitid)/i.test(p)) ?? parts[parts.length - 1] ?? "";
    const badges: string[] = (item.content_image?.overlays ?? []).flatMap((o: any) => (o.badges ?? []).map((b: any) => text(b.text)));
    for (const b of badges) duration ??= lengthOf(b);
  } else {
    id = item?.id ?? item?.video_id;
    title = text(item?.title);
    published = text(item?.published);
    duration = item?.duration?.seconds ?? lengthOf(text(item?.length_text)) ?? null;
  }

  // Live right now, upcoming, or a Short: nothing to play as a finished video.
  if (!id || !VIDEO_ID.test(id) || duration === null || !title) return null;
  return {
    id,
    title,
    artist: channel.name,
    duration,
    thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
    art: `https://i.ytimg.com/vi/${id}/hq720.jpg`,
    kind: "video",
    channelId: channel.id,
    published,
    age: ageOf(published),
  };
}

/** The channel's name, avatar and newest videos (both tabs, merged, newest first). */
export async function channelFeed(id: string, lang?: Lang, limit = 30): Promise<ChannelFeed> {
  if (!CHANNEL_ID.test(id)) throw new HttpError(400, msg("invalidChannel"));
  const ch: any = await withClient((yt) => yt.getChannel(id), lang);
  const meta = ch.metadata ?? {};
  const avatar: string | undefined = meta.avatar?.[0]?.url ?? meta.thumbnail?.[0]?.url;
  const channel: FollowedChannel = { id, name: text(meta.title) || id, thumb: avatar ? sized(avatar, 176) : "" };

  const tabs = await Promise.all([
    ch.has_videos !== false ? ch.getVideos().catch(() => null) : null,
    ch.has_live_streams !== false ? ch.getLiveStreams().catch(() => null) : null,
  ]);
  const seen = new Set<string>();
  const videos: FeedVideo[] = [];
  for (const tab of tabs) {
    for (const item of tab?.videos ?? []) {
      const v = toFeedVideo(item, channel);
      if (v && !seen.has(v.id)) {
        seen.add(v.id);
        videos.push(v);
      }
    }
  }
  videos.sort((a, b) => a.age - b.age);
  return { channel, videos: videos.slice(0, limit) };
}
