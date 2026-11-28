import { create } from "zustand";

/** 360p, 480p or 720p: more lines, more data (720p is roughly ten times what the sound alone uses). */
export type PictureHeight = 360 | 480 | 720;

const KEY = "musike:picture";

interface PictureState {
  /** "Show video" in the Android app: the picture over the sound that's playing. Off by default (data, battery). */
  show: boolean;
  height: PictureHeight;
  setShow: (on: boolean) => void;
  cycleHeight: () => void;
}

function read(): { show: boolean; height: PictureHeight } {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as { show?: unknown; height?: unknown };
    const height = saved.height === 480 || saved.height === 720 ? saved.height : 360;
    return { show: saved.show === true, height };
  } catch {
    return { show: false, height: 360 };
  }
}

function save(state: { show: boolean; height: PictureHeight }) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable: kept for this session only */
  }
}

export const usePicture = create<PictureState>((set, get) => ({
  ...read(),
  setShow: (show) => {
    set({ show });
    save({ show, height: get().height });
  },
  cycleHeight: () => {
    const height: PictureHeight = get().height === 360 ? 480 : get().height === 480 ? 720 : 360;
    set({ height });
    save({ show: get().show, height });
  },
}));
