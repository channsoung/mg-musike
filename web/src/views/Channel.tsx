import { ArrowsClockwiseIcon, PauseIcon, PlayIcon, UserCircleIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useEffect } from "react";
import { useParams } from "react-router";
import { Artwork } from "../components/Artwork";
import { IconButton, PlayDisc } from "../components/IconButton";
import { EmptyState, PageHeader } from "../components/Page";
import { TrackList, TrackListSkeleton } from "../components/TrackList";
import { useT } from "../i18n";
import { cn } from "../lib/format";
import { usePlayer } from "../player/player";
import { useChannels } from "../stores/channels";
import { useLibrary } from "../stores/library";

/** Follow / Following, as a pill. */
export function FollowButton({ channel }: { channel: { id: string; name: string; thumb: string } }) {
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
        following ? "bg-surface-3 text-fg ring-1 ring-line-strong hover:bg-surface-4" : "bg-accent text-accent-ink",
      )}
    >
      {following ? t.channels.following : t.channels.follow}
    </button>
  );
}

/** A channel's newest videos (clips and finished streams), with Follow. */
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

  useEffect(() => {
    void load(id);
  }, [id, load]);

  // Opening the channel counts as having seen what's in it.
  const newest = state?.status === "ok" ? state.feed.videos[0]?.id : undefined;
  useEffect(() => {
    if (newest) markSeen(id);
  }, [id, newest, markSeen]);

  if (!state || state.status === "loading") {
    return (
      <div className="pb-8">
        <PageHeader />
        <div className="flex items-center gap-4 px-4 pt-4 pb-6 md:px-6">
          <span className="skeleton size-20 rounded-full" />
          <span className="skeleton h-7 w-48 rounded-full" />
        </div>
        <TrackListSkeleton />
      </div>
    );
  }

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

  const { channel, videos } = state.feed;
  const isThisPlaying = videos.length > 0 && queue.length === videos.length && queue.every((q) => videos.some((v) => v.id === q.id));
  const playing = isThisPlaying && (status === "playing" || status === "loading");

  return (
    <div className="pb-8">
      <PageHeader title={channel.name} mobileOnly />

      <div className="relative">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 -top-20 h-72 bg-linear-to-b from-accent-soft to-transparent" />
        <div className="relative flex flex-col items-center gap-4 px-4 pt-2 pb-6 md:flex-row md:items-end md:gap-6 md:px-6 md:pt-10">
          {channel.thumb ? (
            <Artwork src={channel.thumb} className="size-32 shrink-0 rounded-full shadow-[0_20px_50px_rgb(0_0_0/0.4)] md:size-40" />
          ) : (
            <span className="grid size-32 shrink-0 place-items-center rounded-full bg-surface-3 text-fg-2 md:size-40">
              <UserCircleIcon size={56} />
            </span>
          )}
          <div className="flex min-w-0 flex-col items-center gap-3 text-center md:items-start md:text-left">
            <span className="hidden text-xs font-medium text-fg-2 md:block">{t.channels.label}</span>
            <h1 className="max-w-full text-[26px] leading-[1.15] font-bold tracking-tight break-words md:text-4xl lg:text-5xl">{channel.name}</h1>
            <FollowButton channel={channel} />
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 px-4 pb-4 md:px-6">
        <PlayDisc
          label={playing ? t.common.pause : t.channels.playAll(channel.name)}
          px={56}
          disabled={!videos.length}
          onClick={() => (isThisPlaying ? toggle() : playList(videos, 0))}
        >
          {playing ? <PauseIcon size={24} weight="fill" /> : <PlayIcon size={24} weight="fill" />}
        </PlayDisc>
        <IconButton label={t.common.retry} size="lg" onClick={() => void load(id, true)}>
          <ArrowsClockwiseIcon size={22} />
        </IconButton>
      </div>

      <div className="px-2 md:px-3">
        {videos.length ? (
          <TrackList tracks={videos} showAlbum={false} />
        ) : (
          <p className="px-4 py-10 text-sm text-fg-2">{t.channels.noVideos}</p>
        )}
      </div>
    </div>
  );
}
