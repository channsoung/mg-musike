import { create } from "zustand";
import { getT } from "../i18n";
import { downloader, type DownloadEntry } from "../lib/api";
import type { Track } from "../lib/types";
import { usePlayer } from "../player/player";
import { toast } from "./ui";

/**
 * One at a time, with a short pause between tracks: a whole playlist asked for at once looks like a bot to YouTube,
 * which then makes the connection "sign in to confirm you're not a bot" for a while.
 */
const PARALLEL = 1;
const PAUSE_MS = 1500;

export interface Pending {
  /** Paused downloads keep what they got so far and carry on from there when resumed. */
  status: "queued" | "downloading" | "paused" | "error";
  /** 0 to 1, or null while the size is unknown. */
  progress: number | null;
  track: Track;
}

/** Paused downloads (with how far they got), kept across restarts so they can be resumed later. */
const PAUSED_KEY = "musike:downloads-paused";

function readPaused(): Pending[] {
  try {
    const list = JSON.parse(localStorage.getItem(PAUSED_KEY) ?? "[]") as Pending[];
    return Array.isArray(list) ? list.filter((p) => p?.track?.id).map((p) => ({ ...p, status: "paused" as const })) : [];
  } catch {
    return [];
  }
}

interface DownloadsState {
  /** False where the platform can't download (web, desktop, iPhone): the UI hides every download control. */
  available: boolean;
  ready: boolean;
  entries: Record<string, DownloadEntry>;
  pending: Record<string, Pending>;
  load: () => Promise<void>;
  /** Queues the tracks that aren't downloaded or downloading yet. */
  download: (tracks: Track[]) => void;
  /** Stops, keeping what was downloaded so far. */
  pause: (id: string) => void;
  /** Carries on a paused (or failed) download from where it stopped. */
  resume: (id: string) => void;
  /** Stops and throws away what was downloaded so far. */
  cancel: (id: string) => void;
  remove: (id: string) => Promise<void>;
  removeAll: () => Promise<void>;
}

const queue: Track[] = [];
let active = 0;

export const useDownloads = create<DownloadsState>((set, get) => {
  const setPending = (id: string, p: Pending | null) => {
    const was = get().pending[id]?.status;
    set((s) => {
      const pending = { ...s.pending };
      if (p) pending[id] = p;
      else delete pending[id];
      return { pending };
    });
    if (was === "paused" || p?.status === "paused") savePaused();
  };

  function savePaused() {
    const paused = Object.values(get().pending).filter((p) => p.status === "paused");
    try {
      localStorage.setItem(PAUSED_KEY, JSON.stringify(paused));
    } catch {
      /* storage unavailable: paused downloads are forgotten on restart (their partial files still resume) */
    }
  }

  async function run(track: Track) {
    active++;
    // A resumed download starts from where it was, so it shows that much at once.
    setPending(track.id, { status: "downloading", progress: get().pending[track.id]?.progress ?? null, track });
    try {
      const entry = await downloader!.download(track, ({ done, total }) => {
        if (get().pending[track.id]?.status === "downloading") {
          setPending(track.id, { status: "downloading", progress: total > 0 ? Math.min(1, done / total) : null, track });
        }
      });
      set((s) => ({ entries: { ...s.entries, [track.id]: entry } }));
      setPending(track.id, null);
    } catch (e) {
      const name = (e as Error).name;
      if (name === "PausedError") setPending(track.id, { status: "paused", progress: get().pending[track.id]?.progress ?? null, track });
      else if (name === "AbortError") setPending(track.id, null);
      else {
        setPending(track.id, { status: "error", progress: null, track });
        toast(getT().downloads.failed(track.title), "error");
      }
    } finally {
      if (queue.length) await new Promise((r) => setTimeout(r, PAUSE_MS));
      active--;
      pump();
    }
  }

  function pump() {
    while (active < PARALLEL && queue.length) void run(queue.shift()!);
  }

  return {
    available: !!downloader,
    ready: !downloader,
    entries: {},
    pending: {},

    load: async () => {
      if (!downloader) return;
      const list = await downloader.list().catch(() => [] as DownloadEntry[]);
      const entries = Object.fromEntries(list.map((e) => [e.track.id, e]));
      // Downloads paused before the app was closed, waiting to be resumed.
      const pending = Object.fromEntries(readPaused().filter((p) => !entries[p.track.id]).map((p) => [p.track.id, p]));
      set({ entries, pending: { ...pending, ...get().pending }, ready: true });
    },

    download: (tracks) => {
      if (!downloader) return;
      const { entries, pending } = get();
      const fresh = tracks.filter(
        (t, i) => !entries[t.id] && pending[t.id]?.status !== "queued" && pending[t.id]?.status !== "downloading" && tracks.findIndex((x) => x.id === t.id) === i,
      );
      if (!fresh.length) return;
      for (const t of fresh) {
        setPending(t.id, { status: "queued", progress: null, track: t });
        queue.push(t);
      }
      if (fresh.length > 1) toast(getT().downloads.queued(fresh.length));
      pump();
    },

    pause: (id) => {
      const p = get().pending[id];
      if (!p || p.status === "paused") return;
      const at = queue.findIndex((t) => t.id === id);
      if (at >= 0) {
        // Still waiting its turn: nothing to stop, just take it out of the line.
        queue.splice(at, 1);
        setPending(id, { ...p, status: "paused" });
      } else if (p.status === "downloading") {
        // The running download stops and reports itself paused (see run()).
        downloader?.pause(id);
      }
    },

    resume: (id) => {
      const p = get().pending[id];
      if (p) get().download([p.track]);
    },

    cancel: (id) => {
      const at = queue.findIndex((t) => t.id === id);
      if (at >= 0) queue.splice(at, 1);
      setPending(id, null);
      downloader?.cancel(id);
    },

    remove: async (id) => {
      if (!downloader) return;
      await downloader.remove(id);
      set((s) => {
        const entries = { ...s.entries };
        delete entries[id];
        return { entries };
      });
      // It was playing from that file: carry on from the same point, streamed.
      const player = usePlayer.getState();
      if (player.queue[player.index]?.id === id) player.restream();
    },

    removeAll: async () => {
      for (const id of Object.keys(get().entries)) await get().remove(id);
    },
  };
});

/** The download state of one track: "done", a pending state, or null. */
export function useDownloadState(id: string): "done" | Pending | null {
  return useDownloads((s) => (s.entries[id] ? "done" : (s.pending[id] ?? null)));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
