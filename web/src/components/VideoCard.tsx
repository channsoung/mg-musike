import { DotsThreeVerticalIcon, PauseIcon } from "@phosphor-icons/react";
import { memo, type MouseEvent } from "react";
import { useT } from "../i18n";
import { cn, formatTime } from "../lib/format";
import type { FeedVideo } from "../lib/types";
import { selectCurrent, usePlayer } from "../player/player";
import { useUi } from "../stores/ui";
import { Artwork } from "./Artwork";
import { Equalizer } from "./Brand";
import { DownloadMark } from "./DownloadControls";
import { WatchedBar, WatchedLabel } from "./WatchedBar";

/**
 * A video the way the YouTube app shows it: a big 16:9 thumbnail with its length in the corner, the full title on up
 * to two lines, and views and age underneath. Tap to play; ⋮ (or a long press) for the track menu.
 */
export const VideoCard = memo(function VideoCard({ video, onPlay }: { video: FeedVideo; onPlay: () => void }) {
  const t = useT();
  const isCurrent = usePlayer((s) => selectCurrent(s)?.id === video.id);
  const isPlaying = usePlayer((s) => s.status === "playing" || s.status === "loading");
  const openMenu = useUi((s) => s.openMenu);

  const menuAt = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const fromButton = e.type === "click";
    openMenu({ track: video, x: fromButton ? r.right - 256 : e.clientX, y: fromButton ? r.bottom + 6 : e.clientY });
  };

  const meta = [video.views && t.channels.views(video.views), video.published].filter(Boolean).join(" · ");

  return (
    <article className="group relative flex flex-col gap-2.5" onContextMenu={menuAt}>
      <button type="button" onClick={onPlay} aria-label={t.common.playX(video.title)} className="absolute inset-0 z-0 rounded-[14px]" />
      <div className="pointer-events-none relative overflow-hidden rounded-[14px] bg-surface-3">
        <Artwork
          src={video.art}
          fallback={video.thumb}
          className="aspect-video w-full transition-transform duration-300 ease-out-expo group-hover:scale-[1.03]"
        />
        <WatchedBar id={video.id} className="h-1" />
        {video.duration > 0 && (
          <span className="absolute right-2 bottom-2 rounded-[6px] bg-black/80 px-1.5 py-0.5 font-mono text-[12px] font-medium text-white">
            {formatTime(video.duration)}
          </span>
        )}
        {isCurrent && (
          <span className="absolute inset-0 grid place-items-center bg-black/45">
            {isPlaying ? <Equalizer live /> : <PauseIcon size={28} weight="fill" className="text-white" aria-hidden />}
          </span>
        )}
      </div>
      <div className="pointer-events-none flex items-start gap-2 pr-1 pl-0.5">
        <div className="min-w-0 flex-1">
          <h3 className={cn("line-clamp-2 text-[15px] leading-snug font-medium", isCurrent ? "text-accent-text" : "text-fg")}>
            {video.title}
          </h3>
          <p className="mt-1 flex items-center gap-1.5 text-[13px] text-fg-2">
            <DownloadMark id={video.id} />
            <span className="truncate">{meta}</span>
            <WatchedLabel id={video.id} className={meta ? "before:mr-1.5 before:text-fg-3 before:content-['·']" : undefined} />
          </p>
        </div>
        <button
          type="button"
          onClick={menuAt}
          aria-label={t.trackList.moreFor(video.title)}
          className="pointer-events-auto relative z-10 -mt-1 -mr-1 grid size-9 shrink-0 place-items-center rounded-full text-fg-2 hover:bg-surface-3 hover:text-fg"
        >
          <DotsThreeVerticalIcon size={20} weight="bold" />
        </button>
      </div>
    </article>
  );
});
