import { create } from "zustand";
import { accentCss } from "../lib/accent";
import { coverColor } from "../lib/coverColor";
import { selectCurrent, usePlayer } from "../player/player";

/**
 * How the app looks (per device): the player's cover (as it is, a spinning record, or a breathing glow) and ripple bar;
 * the app tinted with the playing song's cover; pure black backgrounds; calmer motion; and how lyrics are shown.
 */

export const COVER_STYLES = ["classic", "vinyl", "glow"] as const;
export type CoverStyle = (typeof COVER_STYLES)[number];
export const LYRIC_SIZES = ["s", "m", "l"] as const;
export type LyricSize = (typeof LYRIC_SIZES)[number];
export const LYRIC_ALIGNS = ["left", "center"] as const;
export type LyricAlign = (typeof LYRIC_ALIGNS)[number];
/** Languages offered for lyric translations ("" is the app's language). Google Translate codes. */
export const TRANSLATE_TO = ["", "en", "km", "zh-CN", "ja", "ko", "th", "vi", "lo", "id", "hi", "fr", "es", "de", "pt", "ru"] as const;

const KEY = "musike:look";

export interface Look {
  cover: CoverStyle;
  wavy: boolean;
  /** The accent follows the playing song's cover. */
  tint: boolean;
  /** Black backgrounds in the dark theme (OLED). */
  black: boolean;
  /** Fewer animations and transitions. */
  calm: boolean;
  /** A short buzz on taps that change playback (phones). */
  haptics: boolean;
  lyricSize: LyricSize;
  lyricAlign: LyricAlign;
  /** A soft halo around the line being sung. */
  lyricGlow: boolean;
  /** Lines away from the sung one are blurred. */
  lyricBlur: boolean;
  /** Karaoke: each word lights up as it's sung, when the lyrics have word timings. */
  lyricWords: boolean;
  /** Phone lyrics: the player's controls hide so the words get the room, and come back while scrolling. */
  lyricHidePlayer: boolean;
  /** A translation under each line. */
  lyricTranslate: boolean;
  /** The lyrics written in Latin letters under each line (Korean, Japanese, Khmer…). */
  lyricRomanize: boolean;
  /** The language to translate into; "" for the app's language. */
  lyricTranslateTo: string;
  /** The line being sung shown under the player's cover. */
  lyricPreview: boolean;
}

const DEFAULTS: Look = {
  cover: "classic",
  wavy: false,
  tint: false,
  black: false,
  calm: false,
  haptics: true,
  lyricSize: "m",
  lyricAlign: "left",
  lyricGlow: false,
  lyricBlur: false,
  lyricWords: true,
  lyricHidePlayer: false,
  lyricTranslate: false,
  lyricRomanize: false,
  lyricTranslateTo: "",
  lyricPreview: true,
};

function pick<T extends string>(list: readonly T[], v: unknown, fallback: T): T {
  return list.includes(v as T) ? (v as T) : fallback;
}

function read(): Look {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    const out: Look = { ...DEFAULTS };
    for (const k of ["wavy", "tint", "black", "calm", "haptics", "lyricGlow", "lyricBlur", "lyricWords", "lyricHidePlayer", "lyricTranslate", "lyricRomanize", "lyricPreview"] as const) if (typeof v[k] === "boolean") out[k] = v[k];
    out.cover = pick(COVER_STYLES, v.cover, DEFAULTS.cover);
    out.lyricSize = pick(LYRIC_SIZES, v.lyricSize, DEFAULTS.lyricSize);
    out.lyricAlign = pick(LYRIC_ALIGNS, v.lyricAlign, DEFAULTS.lyricAlign);
    if (typeof v.lyricTranslateTo === "string" && /^[a-zA-Z-]{0,10}$/.test(v.lyricTranslateTo)) out.lyricTranslateTo = v.lyricTranslateTo;
    return out;
  } catch {
    return { ...DEFAULTS };
  }
}

/** What stylesheets read: pure black and calm motion are attributes on <html>. */
function apply(l: Look) {
  const root = document.documentElement;
  if (l.black) root.dataset.black = "on";
  else delete root.dataset.black;
  if (l.calm) root.dataset.motion = "calm";
  else delete root.dataset.motion;
}

export const useLook = create<Look & { set(patch: Partial<Look>): void }>((set, get) => ({
  ...read(),
  set: (patch) => {
    set(patch);
    const { set: _s, ...look } = get();
    apply(look);
    try {
      localStorage.setItem(KEY, JSON.stringify(look));
    } catch {
      /* this session only */
    }
  },
}));

apply(useLook.getState());

/** A short buzz, when the phone can and the setting is on. */
export function buzz(ms = 12) {
  if (useLook.getState().haptics && typeof navigator.vibrate === "function") navigator.vibrate(ms);
}

// Colour from the cover: a style sheet over the chosen accent while the setting is on and something is playing.
const TINT_ID = "musike-cover-accent";
let tintFor = "";
async function tint() {
  const on = useLook.getState().tint;
  const track = selectCurrent(usePlayer.getState());
  const url = on && track ? track.thumb : "";
  if (url === tintFor) return;
  tintFor = url;
  const color = url ? await coverColor(url) : null;
  if (tintFor !== url) return;
  let style = document.getElementById(TINT_ID);
  if (!color) return style?.remove();
  style ??= Object.assign(document.createElement("style"), { id: TINT_ID });
  // The chosen accent's selectors made stronger (an id-weight :not), so this sheet wins whatever their order.
  style.textContent = accentCss(color).replace(/html/g, "html:not(#musike-none)");
  document.head.appendChild(style);
  style.dataset.color = color;
}
usePlayer.subscribe(() => void tint());
useLook.subscribe(() => void tint());
