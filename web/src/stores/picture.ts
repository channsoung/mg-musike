import { create } from "zustand";

/** "auto", or a quality as YouTube names it (144 … 1080, 1440, 2160): more lines, more data. */
export type PictureQuality = "auto" | number;

/** The qualities offered before a video says which it has. */
export const COMMON_QUALITIES = [1080, 720, 480, 360, 240, 144];

/** Auto: 1080p (Full HD) on Wi-Fi, 480p on mobile data or with Data Saver on. */
export function autoQuality(): number {
  const c = (navigator as Navigator & { connection?: { type?: string; saveData?: boolean; effectiveType?: string } }).connection;
  if (c?.saveData || c?.type === "cellular" || c?.effectiveType === "2g" || c?.effectiveType === "3g") return 480;
  return 1080;
}

const KEY = "musike:picture";

interface PictureState {
  /** "Show video" in the Android app: the picture over the sound that's playing. Off by default (data, battery). */
  show: boolean;
  /** What you chose. */
  quality: PictureQuality;
  /** What the current video is playing at, and the qualities it has (once its picture is resolved). */
  playing: number | null;
  available: number[];
  /** The picture over the whole screen (not saved: the app always opens normally). */
  full: boolean;
  setFull: (on: boolean) => void;
  setShow: (on: boolean) => void;
  setQuality: (q: PictureQuality) => void;
  setPlaying: (playing: number | null, available: number[]) => void;
}

function read(): { show: boolean; quality: PictureQuality } {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as { show?: unknown; quality?: unknown };
    // The old 360/480/720 setting (`height`) gives way to Auto, which picks Full HD on Wi-Fi.
    const q = saved.quality;
    const quality = typeof q === "number" && q >= 144 && q <= 4320 ? q : "auto";
    return { show: saved.show === true, quality };
  } catch {
    return { show: false, quality: "auto" };
  }
}

function save(state: { show: boolean; quality: PictureQuality }) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable: kept for this session only */
  }
}

export const usePicture = create<PictureState>((set, get) => ({
  ...read(),
  playing: null,
  available: [],
  full: false,
  setFull: (full) => set({ full }),
  setShow: (show) => {
    set(show ? { show } : { show, full: false });
    save({ show, quality: get().quality });
  },
  setQuality: (quality) => {
    set({ quality });
    save({ show: get().show, quality });
  },
  setPlaying: (playing, available) => set({ playing, available }),
}));
