import { ArrowCircleDownIcon, CheckCircleIcon, DownloadSimpleIcon } from "@phosphor-icons/react";
import { useT } from "../i18n";
import { cn } from "../lib/format";
import type { Track } from "../lib/types";
import { useDownloads, useDownloadState } from "../stores/downloads";
import { toast } from "../stores/ui";
import { IconButton } from "./IconButton";

/**
 * A ring that fills as a download goes; spins while the size isn't known yet (not when paused). `glyph` draws what a
 * tap does in the middle: ⏸ pause while it runs, ▶ resume when paused.
 */
export function ProgressRing({
  progress,
  size = 18,
  glyph,
  paused = false,
}: {
  progress: number | null;
  size?: number;
  glyph?: "pause" | "play";
  paused?: boolean;
}) {
  const r = 7;
  const c = 2 * Math.PI * r;
  const spinning = progress === null && !paused;
  return (
    <svg viewBox="0 0 18 18" width={size} height={size} className="shrink-0" aria-hidden>
      <g className={cn(spinning && "origin-center animate-spin [transform-box:fill-box]")}>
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
          strokeDashoffset={progress === null ? (paused ? c : c * 0.7) : c * (1 - progress)}
          transform="rotate(-90 9 9)"
          className="transition-[stroke-dashoffset] duration-300"
        />
      </g>
      {glyph === "pause" && (
        <g fill="currentColor">
          <rect x="6.6" y="6" width="1.7" height="6" rx="0.5" />
          <rect x="9.7" y="6" width="1.7" height="6" rx="0.5" />
        </g>
      )}
      {glyph === "play" && <path d="M7.3 5.9v6.2l5-3.1z" fill="currentColor" />}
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
  const paused = state.status === "paused";
  const percent = state.progress === null ? null : Math.round(state.progress * 100);
  return (
    <span
      className={cn("shrink-0", paused ? "text-fg-3" : "text-accent-text")}
      aria-label={paused ? t.downloads.pausedAt(percent) : t.downloads.downloading(percent)}
    >
      <ProgressRing progress={state.progress} size={13} paused={paused} />
    </span>
  );
}

/**
 * Download for one track, next to the ♥ in Now Playing: tap to download, tap to pause while it runs and again to
 * resume (from where it stopped). Once saved it shows a filled icon, and a tap offers to remove it (in a notice with
 * an action, so it's never by accident). Cancelling is in the track's menu and on the Downloads page.
 */
export function DownloadButton({ track, size = "md" }: { track: Track; size?: "sm" | "md" | "lg" }) {
  const t = useT();
  const available = useDownloads((s) => s.available);
  const state = useDownloadState(track.id);
  if (!available) return null;
  const icon = size === "lg" ? 24 : 19;
  const { download, pause, resume, remove } = useDownloads.getState();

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
  if (state && state.status === "paused") {
    const percent = state.progress === null ? null : Math.round(state.progress * 100);
    return (
      <IconButton label={`${t.downloads.pausedAt(percent)} · ${t.downloads.resume}`} size={size} onClick={() => resume(track.id)} className="text-fg-2">
        <ProgressRing progress={state.progress} size={icon} glyph="play" paused />
      </IconButton>
    );
  }
  if (state && state.status !== "error") {
    const percent = state.progress === null ? null : Math.round(state.progress * 100);
    return (
      <IconButton label={`${t.downloads.downloading(percent)} · ${t.downloads.pause}`} size={size} onClick={() => pause(track.id)} className="text-accent-text">
        <ProgressRing progress={state.progress} size={icon} glyph="pause" />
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
        if (p && p.status !== "error" && p.status !== "paused") {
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
