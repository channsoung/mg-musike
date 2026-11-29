import { YTNodes } from "youtubei.js";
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
  /** View count as YouTube shortens it ("14K"), or "" when not shown. */
  views: string;
  /** The channel tab it comes from: uploads, or finished live streams. */
  tab: "videos" | "live";
}

/** What a channel page's header shows, as YouTube words it. */
export interface ChannelAbout {
  /** Wide banner image, or "" when the channel has none. */
  banner: string;
  /** "@RFI_Km", or "". */
  handle: string;
  /** "737K subscribers", "20K videos". */
  stats: string[];
  description: string;
}

export interface ChannelFeed {
  channel: FollowedChannel;
  about: ChannelAbout;
  videos: FeedVideo[];
}

// A number followed by its unit, in YouTube's English (long or short: "2 months", "2mo") or Khmer ("2 ខែ​មុន").
// Longer units first, so "mo" (month) is never read as "m" (minute). Khmer has no word boundaries for \b to find,
// and its "second" (វិនាទី) contains "minute" (នាទី), which the number in front keeps apart.
const UNITS: [RegExp, number][] = [
  [/(\d+)\s*(?:(?:years?|y)\b|ឆ្នាំ)/i, 365 * 86400],
  [/(\d+)\s*(?:(?:months?|mo)\b|ខែ)/i, 30 * 86400],
  [/(\d+)\s*(?:(?:weeks?|w)\b|សប្ដាហ៍|សប្តាហ៍)/i, 7 * 86400],
  [/(\d+)\s*(?:(?:days?|d)\b|ថ្ងៃ)/i, 86400],
  [/(\d+)\s*(?:(?:hours?|hr?)\b|ម៉ោង)/i, 3600],
  [/(\d+)\s*(?:(?:minutes?|mins?|m)\b|នាទី)/i, 60],
  [/(\d+)\s*(?:(?:seconds?|secs?|s)\b|វិនាទី)/i, 1],
];

/** "3 min ago", "Streamed 21h ago", "បាន​ផ្សាយផ្ទាល់ 22 ម៉ោង​មុន" → seconds. Unknown wording sorts last. */
export function ageOf(published: string): number {
  for (const [pattern, seconds] of UNITS) {
    const m = pattern.exec(published);
    if (m) return Number(m[1]) * seconds;
  }
  return Number.MAX_SAFE_INTEGER;
}

/** "1:02:16" → 3736; null for badges that aren't a length ("LIVE", "UPCOMING", "SHORTS"). */
export function lengthOf(badge: string): number | null {
  if (!/^\d+(:\d{2}){1,2}$/.test(badge.trim())) return null;
  return badge
    .trim()
    .split(":")
    .reduce((total, part) => total * 60 + Number(part), 0);
}

/** A video from a channel tab, in either of YouTube's shapes (the newer LockupView, or the older Video node). */
function toFeedVideo(item: any, channel: FollowedChannel, tab: FeedVideo["tab"]): FeedVideo | null {
  let id: string | undefined;
  let title = "";
  let published = "";
  let views = "";
  let duration: number | null = null;

  if (item?.type === "LockupView") {
    if (item.content_type && item.content_type !== "VIDEO") return null;
    id = item.content_id;
    title = text(item.metadata?.title);
    const parts: string[] = (item.metadata?.metadata?.metadata_rows ?? []).flatMap((row: any) =>
      (row.metadata_parts ?? []).map((p: any) => text(p.text)),
    );
    published = parts.find((p) => /\d/.test(p) && /(ago|stream|មុន|ផ្សាយ)/i.test(p)) ?? parts[parts.length - 1] ?? "";
    // The other part is the view count ("14K", "1,2 mi de visualizações").
    views = parts.find((p) => p !== published && /\d/.test(p)) ?? "";
    const badges: string[] = (item.content_image?.overlays ?? []).flatMap((o: any) => (o.badges ?? []).map((b: any) => text(b.text)));
    for (const b of badges) duration ??= lengthOf(b);
  } else {
    id = item?.id ?? item?.video_id;
    title = text(item?.title);
    published = text(item?.published);
    views = text(item?.short_view_count) || text(item?.view_count);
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
    views,
    tab,
  };
}

/** Banner, handle and stats from the channel's header (YouTube's newer PageHeader, or the older C4 header). */
function aboutOf(ch: any): ChannelAbout {
  const header = ch.header?.content ?? ch.header ?? {};
  const banners: any[] = header.banner?.image ?? header.banner ?? [];
  const banner = Array.isArray(banners) ? banners[banners.length - 1]?.url : undefined;
  const rows: string[] = (header.metadata?.metadata_rows ?? []).flatMap((row: any) =>
    (row.metadata_parts ?? []).map((p: any) => text(p.text)).filter(Boolean),
  );
  const handle = rows.find((r) => r.startsWith("@")) ?? text(header.channel_handle);
  const stats = rows.filter((r) => r !== handle);
  if (!stats.length) stats.push(...[text(header.subscribers), text(header.videos_count)].filter(Boolean));
  return {
    banner: typeof banner === "string" && banner.startsWith("https://") ? banner : "",
    handle,
    stats,
    description: text(ch.metadata?.description).trim(),
  };
}

/** The channel's name, avatar, header and newest videos (both tabs, merged, newest first). */
export async function channelFeed(id: string, lang?: Lang, limit = 60): Promise<ChannelFeed> {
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
  for (const [index, tab] of tabs.entries()) {
    for (const item of tab?.videos ?? []) {
      const v = toFeedVideo(item, channel, index === 0 ? "videos" : "live");
      if (v && !seen.has(v.id)) {
        seen.add(v.id);
        videos.push(v);
      }
    }
  }
  videos.sort((a, b) => a.age - b.age);
  return { channel, about: aboutOf(ch), videos: videos.slice(0, limit) };
}

/** The channel a related-video card credits, from its avatar's link and first line. */
function creditOf(item: any): FollowedChannel {
  const tap = item?.metadata?.image?.renderer_context?.command_context?.on_tap;
  const browseId: unknown = tap?.payload?.browseId ?? tap?.endpoint?.payload?.browseId;
  const rows: any[] = item?.metadata?.metadata?.metadata_rows ?? [];
  const name = text(rows[0]?.metadata_parts?.[0]?.text);
  return { id: typeof browseId === "string" && CHANNEL_ID.test(browseId) ? browseId : "", name, thumb: "" };
}

/** What YouTube suggests next to a video (its "Up next" column), finished videos only. */
export async function relatedVideos(id: string, lang?: Lang): Promise<Track[]> {
  if (!VIDEO_ID.test(id)) throw new HttpError(400, msg("invalidTrack"));
  const res: any = await withClient((yt) => yt.actions.execute("/next", { videoId: id, parse: true }), lang);
  const cards: any[] = res.contents_memo?.getType(YTNodes.LockupView) ?? [];
  const out: Track[] = [];
  for (const card of cards) {
    const credit = creditOf(card);
    const v = toFeedVideo(card, credit, "videos");
    if (!v || v.id === id) continue;
    const { published: _p, age: _a, views: _v, tab: _t, ...track } = v;
    if (!credit.id) delete track.channelId;
    out.push(track);
  }
  return out;
}

/**
 * Radio for a video (news, talks, podcasts): YouTube Music's radio is made of songs, so a news video gets the same
 * channel's newest uploads first (the next RFI broadcast after an RFI broadcast), then what YouTube suggests next to it.
 */
export async function videoRadio(id: string, channelId: string | undefined, lang?: Lang): Promise<Track[]> {
  const [own, related] = await Promise.all([
    channelId && CHANNEL_ID.test(channelId)
      ? channelFeed(channelId, lang, 30).then((f) => f.videos.filter((v) => v.tab === "videos" || v.duration > 0), () => [])
      : Promise.resolve([] as FeedVideo[]),
    relatedVideos(id, lang).catch(() => [] as Track[]),
  ]);
  if (!own.length && !related.length) throw new HttpError(502, msg("radioFailed"));
  const seen = new Set([id]);
  const out: Track[] = [];
  const add = (t: Track) => {
    if (seen.has(t.id)) return;
    seen.add(t.id);
    out.push(t);
  };
  for (const v of own.slice(0, 15)) {
    const { published: _p, age: _a, views: _v, tab: _t, ...track } = v;
    add(track);
  }
  for (const t of related) add(t);
  return out.slice(0, 40);
}
