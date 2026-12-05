import { create } from "zustand";
import { getT } from "../i18n";
import { usePlayer } from "../player/player";
import { toast } from "./ui";

/**
 * SponsorBlock (sponsor.ajay.app): viewers mark the parts of YouTube videos that aren't the content (the chat before a
 * music video starts, a sponsor read, "subscribe" reminders), and the player skips them. Asked with only the first
 * characters of a hash of the video's id, so the service doesn't learn what's being watched.
 */

const API = "https://sponsor.ajay.app/api/skipSegments";
const KEY = "musike:sponsorblock";
/** What gets skipped: never the music itself, so not intros or outros (a song's intro is music). */
const CATEGORIES = ["music_offtopic", "sponsor", "selfpromo", "interaction"] as const;
type Category = (typeof CATEGORIES)[number];

export interface Segment {
  start: number;
  end: number;
  category: Category;
}

function readOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

interface SponsorState {
  on: boolean;
  /** The current video's segments, once known. */
  segments: Segment[];
  setOn(on: boolean): void;
}

export const useSponsor = create<SponsorState>((set) => ({
  on: readOn(),
  segments: [],
  setOn: (on) => {
    set({ on });
    try {
      localStorage.setItem(KEY, on ? "on" : "off");
    } catch {
      /* this session only */
    }
  },
}));

const known = new Map<string, Segment[]>();

async function sha256Prefix(id: string): Promise<string | null> {
  // crypto.subtle only exists on secure pages (https, localhost, the apps); a server opened by its LAN address has none.
  if (!globalThis.crypto?.subtle) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id));
  return [...new Uint8Array(digest)]
    .slice(0, 2)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function clean(list: unknown): Segment[] {
  return (Array.isArray(list) ? list : [])
    .map((s: { segment?: unknown; category?: unknown; actionType?: unknown }) => {
      const [start, end] = Array.isArray(s.segment) ? (s.segment as number[]) : [];
      return { start: Number(start), end: Number(end), category: s.category as Category, action: s.actionType };
    })
    .filter((s) => s.action === "skip" && CATEGORIES.includes(s.category) && Number.isFinite(s.start) && s.end - s.start >= 1)
    .map(({ start, end, category }) => ({ start, end, category }))
    .sort((a, b) => a.start - b.start);
}

export async function segmentsFor(id: string): Promise<Segment[]> {
  const hit = known.get(id);
  if (hit) return hit;
  const categories = encodeURIComponent(JSON.stringify(CATEGORIES));
  let segments: Segment[] = [];
  try {
    const prefix = await sha256Prefix(id);
    if (prefix) {
      const res = await fetch(`${API}/${prefix}?categories=${categories}`, { signal: AbortSignal.timeout(8000) });
      const all = res.ok ? ((await res.json()) as { videoID?: string; segments?: unknown }[]) : [];
      segments = clean(all.find((v) => v.videoID === id)?.segments);
    } else {
      const res = await fetch(`${API}?videoID=${id}&categories=${categories}`, { signal: AbortSignal.timeout(8000) });
      segments = res.ok ? clean(await res.json()) : [];
    }
  } catch {
    return []; // offline or the service is down: play everything, ask again next time
  }
  known.set(id, segments);
  return segments;
}

// Follow the player: fetch the segments of each video that starts, and jump over a segment when playback enters it.
let current: string | null = null;
/** Segments already skipped (or undone) in this play of the video: never skipped twice. */
let done = new Set<number>();

usePlayer.subscribe((s, prev) => {
  const track = s.queue[s.index];
  // YouTube videos only: songs from YouTube Music are audio, with nothing to skip.
  const id = track && track.kind === "video" && !track.station ? track.id : null;
  if (id !== current) {
    current = id;
    done = new Set();
    useSponsor.setState({ segments: [] });
    if (id && useSponsor.getState().on) {
      void segmentsFor(id).then((segments) => current === id && useSponsor.setState({ segments }));
    }
    return;
  }
  if (!id || !useSponsor.getState().on || s.status !== "playing" || s.position === prev.position) return;
  const { segments } = useSponsor.getState();
  const at = segments.findIndex((seg) => s.position >= seg.start && s.position < seg.end - 0.5);
  if (at < 0 || done.has(at)) return;
  // A jump into the middle of a segment (a seek) is the listener's choice: only skip when playback runs into it.
  const seg = segments[at]!;
  if (s.position - seg.start > 3 && Math.abs(s.position - prev.position) > 2) {
    done.add(at);
    return;
  }
  done.add(at);
  const back = seg.start;
  s.seek(seg.end);
  const t = getT();
  toast(t.sponsor.skipped(t.sponsor.categories[seg.category]), "info", { label: t.sponsor.undo, run: () => usePlayer.getState().seek(back) });
});
