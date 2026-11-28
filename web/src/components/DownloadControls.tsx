import { ArrowCircleDownIcon, CheckCircleIcon, DownloadSimpleIcon } from "@phosphor-icons/react";
import { useT } from "../i18n";
import { cn } from "../lib/format";
import type { Track } from "../lib/types";
import { useDownloads, useDownloadState } from "../stores/downloads";
import { toast } from "../stores/ui";
import { IconButton } from "./IconButton";

/** A ring that fills as a download goes; spins while the size isn't known yet. */
export function ProgressRing({ progress, size = 18 }: { progress: number | null; size?: number }) {
  const r = 7;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 18 18" width={size} height={size} className={cn("shrink-0", progress === null && "animate-spin")} aria-hidden>
      <circle cx="9" cy="9" r={r} fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      <circle
        cx="9"
        cy="9"
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={progress === null ? c * 0.7 : c * (1 - progress)}
        transform="rotate(-90 9 9)"
        className="transition-[stroke-dashoffset] duration-300"
      />
    </svg>
  );
}

/** The small mark in a track row: downloaded, or how far its download is. Nothing otherwise. */
export function DownloadMark({ id }: { id: string }) {
  const t = useT();
  const state = useDownloadState(id);
  if (!state || state === "done") {
    return state === "done" ? (
      <ArrowCircleDownIcon size={14} weight="fill" className="shrink-0 text-accent-text" aria-label={t.downloads.downloaded} />
    ) : null;
  }
  if (state.status === "error") return null;
  return (
    <span className="shrink-0 text-accent-text" aria-label={t.downloads.downloading(state.progress === null ? null : Math.round(state.progress * 100))}>
      <ProgressRing progress={state.progress} size={13} />
    </span>
  );
}

/**
 * Download for one track, next to the ♥ in Now Playing: tap to download, tap again to cancel while it runs. Once
 * saved it shows a filled icon, and a tap offers to remove it (in a notice with an action, so it's never by accident).
 */
export function DownloadButton({ track, size = "md" }: { track: Track; size?: "sm" | "md" | "lg" }) {
  const t = useT();
  const available = useDownloads((s) => s.available);
  const state = useDownloadState(track.id);
  if (!available) return null;
  const icon = size === "lg" ? 24 : 19;
  const { download, cancel, remove } = useDownloads.getState();

  if (state === "done") {
    return (
      <IconButton
        label={t.downloads.downloaded}
        size={size}
        active
        onClick={() => toast(t.downloads.downloaded, "info", { label: t.downloads.remove, run: () => void remove(track.id) })}
      >
        <ArrowCircleDownIcon size={icon} weight="fill" />
      </IconButton>
    );
  }
  if (state && state.status !== "error") {
    const percent = state.progress === null ? null : Math.round(state.progress * 100);
    return (
      <IconButton label={`${t.downloads.downloading(percent)} · ${t.downloads.cancel}`} size={size} onClick={() => cancel(track.id)} className="text-accent-text">
        <ProgressRing progress={state.progress} size={icon} />
      </IconButton>
    );
  }
  return (
    <IconButton label={t.downloads.download} size={size} onClick={() => download([track])}>
      <DownloadSimpleIcon size={icon} />
    </IconButton>
  );
}

/** "Download all" for an album or playlist: downloads what's missing, shows progress, then a check when done. */
export function DownloadAllButton({ tracks }: { tracks: Track[] }) {
  const t = useT();
  const available = useDownloads((s) => s.available);
  const download = useDownloads((s) => s.download);
  const counts = useDownloads((s) => {
    let done = 0;
    let busy = 0;
    let progress = 0;
    for (const track of tracks) {
      if (s.entries[track.id]) done++;
      else {
        const p = s.pending[track.id];
        if (p && p.status !== "error") {
          busy++;
          progress += p.progress ?? 0;
        }
      }
    }
    return `${done}|${busy}|${progress.toFixed(2)}`;
  });
  if (!available || !tracks.length) return null;
  const [done, busy, progress] = counts.split("|").map(Number);
  const all = done === tracks.length;
  const label = all ? t.downloads.allDownloaded : busy ? t.downloads.downloading(Math.round(((done + progress) / tracks.length) * 100)) : t.downloads.downloadAll;
  return (
    <IconButton label={label} size="lg" disabled={all} onClick={() => download(tracks)} className={cn(all && "text-accent-text opacity-100")}>
      {all ? (
        <CheckCircleIcon size={26} weight="fill" />
      ) : busy ? (
        <ProgressRing progress={(done + progress) / tracks.length} size={24} />
      ) : (
        <DownloadSimpleIcon size={24} />
      )}
    </IconButton>
  );
}
