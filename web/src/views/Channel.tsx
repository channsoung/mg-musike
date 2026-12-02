import {
  ArrowsClockwiseIcon,
  ListBulletsIcon,
  PauseIcon,
  PlayIcon,
  SquaresFourIcon,
  UserCircleIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router";
import { Artwork } from "../components/Artwork";
import { IconButton } from "../components/IconButton";
import { EmptyState, PageHeader } from "../components/Page";
import { TrackList } from "../components/TrackList";
import { VideoCard } from "../components/VideoCard";
import { useT } from "../i18n";
import { cn } from "../lib/format";
import type { FeedVideo } from "../lib/types";
import { usePlayer } from "../player/player";
import { useChannels } from "../stores/channels";
import { useLibrary } from "../stores/library";

/** Follow / Following, as a pill. */
export function FollowButton({ channel, className }: { channel: { id: string; name: string; thumb: string }; className?: string }) {
  const t = useT();
  const following = useLibrary((s) => s.channels.some((c) => c.id === channel.id));
  const toggleFollow = useLibrary((s) => s.toggleFollow);
  return (
    <button
      type="button"
      aria-pressed={following}
      onClick={() => void toggleFollow(channel)}
      className={cn(
        "h-10 rounded-full px-5 text-sm font-semibold transition-colors active:scale-[0.97]",
        following ? "bg-surface-3 text-fg ring-1 ring-line-strong hover:bg-surface-4" : "bg-fg text-bg",
        className,
      )}
    >
      {following ? t.channels.following : t.channels.follow}
    </button>
  );
}

type Tab = "latest" | "videos" | "live";
type View = "cards" | "list";

const VIEW_KEY = "musike:channel-view";

/** Cards (like the YouTube app) or a compact list, remembered on this device. */
function useView(): [View, (v: View) => void] {
  const [view, setView] = useState<View>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "cards";
    } catch {
      return "cards";
    }
  });
  const set = (v: View) => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* storage unavailable: remembered for this visit only */
    }
  };
  return [view, set];
}

function Skeleton() {
  return (
    <div className="pb-8">
      <PageHeader />
      <div className="px-4 md:px-6">
        <span className="skeleton block aspect-[6/1] w-full rounded-[14px]" />
        <div className="flex items-center gap-4 py-5">
          <span className="skeleton size-20 shrink-0 rounded-full" />
          <span className="flex flex-1 flex-col gap-2">
            <span className="skeleton h-6 w-2/3 rounded-full" />
            <span className="skeleton h-4 w-1/2 rounded-full" />
          </span>
        </div>
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <span key={i} className="skeleton block aspect-video w-full rounded-[14px]" />
          ))}
        </div>
      </div>
    </div>
  );
}

/** A channel the way the YouTube app shows it: banner, avatar and stats, Follow, tabs, then its videos. */
export default function Channel() {
  const { id = "" } = useParams();
  const t = useT();
  const state = useChannels((s) => s.feeds[id]);
  const load = useChannels((s) => s.load);
  const markSeen = useChannels((s) => s.markSeen);
  const playList = usePlayer((s) => s.playList);
  const toggle = usePlayer((s) => s.toggle);
  const queue = usePlayer((s) => s.queue);
  const status = usePlayer((s) => s.status);
  const [tab, setTab] = useState<Tab>("latest");
  const [view, setView] = useView();
  const [aboutOpen, setAboutOpen] = useState(false);

  useEffect(() => {
    void load(id);
    setTab("latest");
  }, [id, load]);

  // Opening the channel counts as having seen what's in it.
  const newest = state?.status === "ok" ? state.feed.videos[0]?.id : undefined;
  useEffect(() => {
    if (newest) markSeen(id);
  }, [id, newest, markSeen]);

  const all = state?.status === "ok" ? state.feed.videos : [];
  const videos: FeedVideo[] = useMemo(() => (tab === "latest" ? all : all.filter((v) => v.tab === tab)), [all, tab]);

  if (!state || state.status === "loading") return <Skeleton />;

  if (state.status === "error") {
    return (
      <div className="pb-8">
        <PageHeader />
        <EmptyState
          icon={<WarningCircleIcon size={28} />}
          title={t.channels.failed}
          body={state.message}
          action={
            <button type="button" onClick={() => void load(id, true)} className="mt-2 h-11 rounded-full bg-surface-3 px-6 text-sm font-medium">
              {t.common.retry}
            </button>
          }
        />
      </div>
    );
  }

  const { channel, about } = state.feed;
  // Old cached feeds (before the header was read) have no "about".
  const info = about ?? { banner: "", handle: "", stats: [], description: "" };
  const hasLive = all.some((v) => v.tab === "live");
  const hasVideos = all.some((v) => v.tab === "videos");
  const isThisPlaying = videos.length > 0 && queue.length === videos.length && queue.every((q) => videos.some((v) => v.id === q.id));
  const playing = isThisPlaying && (status === "playing" || status === "loading");

  const tabs: [Tab, string][] = [["latest", t.channels.tabLatest]];
  if (hasVideos && hasLive) tabs.push(["videos", t.channels.tabVideos], ["live", t.channels.tabLive]);

  return (
    <div className="pb-8">
      <PageHeader title={channel.name} mobileOnly />

      <div className="px-4 md:px-6 md:pt-6">
        {info.banner && (
          <Artwork src={info.banner} className="aspect-[6/1] w-full rounded-[14px] object-cover md:aspect-[6.2/1]" iconSize={0} />
        )}

        <div className="flex items-center gap-4 pt-4 md:gap-6 md:pt-6">
          {channel.thumb ? (
            <Artwork src={channel.thumb} className="size-20 shrink-0 rounded-full md:size-32" />
          ) : (
            <span className="grid size-20 shrink-0 place-items-center rounded-full bg-surface-3 text-fg-2 md:size-32">
              <UserCircleIcon size={40} />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="text-[22px] leading-tight font-bold tracking-tight break-words md:text-4xl">{channel.name}</h1>
            {(info.handle || info.stats.length > 0) && (
              <p className="mt-1 text-[13px] leading-snug text-fg-2 md:text-sm">
                {info.handle && <span className="font-medium text-fg">{info.handle}</span>}
                {info.handle && info.stats.length > 0 && " · "}
                {info.stats.join(" · ")}
              </p>
            )}
            <FollowButton channel={channel} className="mt-3 hidden md:inline-flex md:items-center" />
          </div>
        </div>

        {info.description && (
          <button
            type="button"
            onClick={() => setAboutOpen(!aboutOpen)}
            aria-expanded={aboutOpen}
            className={cn("mt-3 block w-full text-left text-[13px] leading-relaxed text-fg-2 whitespace-pre-line", !aboutOpen && "line-clamp-2")}
          >
            {info.description}
          </button>
        )}

        <div className="mt-4 flex items-center gap-2 md:hidden">
          <FollowButton channel={channel} className="flex-1" />
        </div>
      </div>

      {/* Tabs, like YouTube's: an underline under the current one. */}
      <div className="sticky top-0 z-10 mt-4 flex items-center gap-1 border-b border-line bg-bg/90 px-2 backdrop-blur-md md:px-4">
        <div role="tablist" className="no-scrollbar flex flex-1 overflow-x-auto">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              role="tab"
              type="button"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn(
                "relative h-12 shrink-0 px-4 text-sm font-semibold transition-colors",
                tab === key ? "text-fg" : "text-fg-2 hover:text-fg",
              )}
            >
              {label}
              {tab === key && <span className="absolute inset-x-3 bottom-0 h-[3px] rounded-full bg-fg" />}
            </button>
          ))}
        </div>
        <IconButton
          label={view === "cards" ? t.channels.showList : t.channels.showCards}
          size="sm"
          onClick={() => setView(view === "cards" ? "list" : "cards")}
        >
          {view === "cards" ? <ListBulletsIcon size={18} /> : <SquaresFourIcon size={18} />}
        </IconButton>
        <IconButton label={t.channels.refresh} size="sm" onClick={() => void load(id, true)}>
          <ArrowsClockwiseIcon size={18} />
        </IconButton>
        <IconButton
          label={playing ? t.common.pause : t.channels.playAll(channel.name)}
          size="sm"
          disabled={!videos.length}
          onClick={() => (isThisPlaying ? toggle() : playList(videos, 0))}
          className="text-fg"
        >
          {playing ? <PauseIcon size={18} weight="fill" /> : <PlayIcon size={18} weight="fill" />}
        </IconButton>
      </div>

      <div className={cn("pt-4", view === "cards" ? "px-4 md:px-6" : "px-2 md:px-3")}>
        {!videos.length ? (
          <p className="px-2 py-10 text-sm text-fg-2">{t.channels.noVideos}</p>
        ) : view === "cards" ? (
          <div className="grid grid-cols-1 gap-x-4 gap-y-7 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {videos.map((v, i) => (
              <VideoCard key={v.id} video={v} onPlay={() => usePlayer.getState().tap(videos, i)} />
            ))}
          </div>
        ) : (
          <TrackList tracks={videos} showAlbum={false} />
        )}
      </div>
    </div>
  );
}
