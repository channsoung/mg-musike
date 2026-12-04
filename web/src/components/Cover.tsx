import { ArrowCircleDownIcon, BookmarkSimpleIcon, ChartBarIcon, ClockCounterClockwiseIcon, HeartIcon, MagicWandIcon } from "@phosphor-icons/react";
import { cn } from "../lib/format";
import type { Track } from "../lib/types";
import { Artwork } from "./Artwork";

export type CoverKind = "playlist" | "favorites" | "history" | "downloads" | "smart" | "stats" | "bookmarks";

/**
 * History: what you played last, as a mosaic of its covers (the newest one large), tinted and dimmed, with the history
 * sign on top. An icon tile until something has been played.
 */
function HistoryCover({ tracks, className, iconSize }: { tracks: Track[]; className?: string; iconSize: number }) {
  const arts = [...new Map(tracks.filter((t) => t.thumb).map((t) => [t.thumb, t])).values()].slice(0, 3);
  const sign = (
    <span
      className="relative grid aspect-square w-[44%] place-items-center rounded-full bg-black/55 text-white ring-1 ring-white/25 backdrop-blur-md"
    >
      <ClockCounterClockwiseIcon size="58%" weight="bold" />
    </span>
  );
  if (!arts.length) {
    return (
      <span className={cn("grid place-items-center bg-surface-4 text-fg", className)}>
        <ClockCounterClockwiseIcon size={iconSize} />
      </span>
    );
  }
  return (
    <span className={cn("relative grid overflow-hidden", className)}>
      {arts.length < 3 ? (
        <Artwork src={arts[0].thumb} className="size-full" />
      ) : (
        <span className="grid size-full grid-cols-[3fr_2fr] grid-rows-2 gap-[2px] bg-black">
          <Artwork src={arts[0].thumb} className="row-span-2 size-full" />
          <Artwork src={arts[1].thumb} className="size-full" />
          <Artwork src={arts[2].thumb} className="size-full" />
        </span>
      )}
      {/* Tinted toward the accent and darker at the bottom, so the sign reads on any covers. */}
      <span className="absolute inset-0 bg-gradient-to-br from-accent/25 via-black/20 to-black/60" />
      <span className="absolute inset-0 grid place-items-center">{sign}</span>
    </span>
  );
}

/** Playlist cover: a 2x2 mosaic from the first distinct covers, or a single cover / icon tile. */
export function Cover({ kind, tracks, className, iconSize = 40 }: { kind: CoverKind; tracks: Track[]; className?: string; iconSize?: number }) {
  if (kind === "favorites") {
    return (
      <span className={cn("grid place-items-center bg-accent text-accent-ink", className)}>
        <HeartIcon size={iconSize} weight="fill" />
      </span>
    );
  }
  if (kind === "downloads") {
    return (
      <span className={cn("grid place-items-center bg-accent-soft text-accent-text", className)}>
        <ArrowCircleDownIcon size={iconSize} weight="fill" />
      </span>
    );
  }
  if (kind === "smart" || kind === "stats" || kind === "bookmarks") {
    const Icon = kind === "smart" ? MagicWandIcon : kind === "stats" ? ChartBarIcon : BookmarkSimpleIcon;
    return (
      <span className={cn("grid place-items-center bg-surface-4 text-accent-text", className)}>
        <Icon size={iconSize} weight="fill" />
      </span>
    );
  }
  if (kind === "history") return <HistoryCover tracks={tracks} className={className} iconSize={iconSize} />;
  const arts = [...new Map(tracks.map((t) => [t.thumb, t])).values()].slice(0, 4);
  if (arts.length < 4) {
    return <Artwork src={arts[0]?.art} fallback={arts[0]?.thumb} className={className} iconSize={iconSize} />;
  }
  return (
    <span className={cn("grid grid-cols-2 grid-rows-2 overflow-hidden", className)}>
      {arts.map((t) => (
        <Artwork key={t.id} src={t.thumb} className="size-full" />
      ))}
    </span>
  );
}
