import { create } from "zustand";
import { getT, useT } from "../i18n";
import {
  api,
  capabilities,
  explainStreamError,
  loudnessOf,
  stationSource,
  streamSource,
  systemMedia,
  type ApiError,
  type ErrorCode,
} from "../lib/api";
import { createAudio, nativeSleep } from "../lib/audio";
import { withoutBlocked } from "../lib/blocked";
import { formatTime } from "../lib/format";
import { heardThisSession, shuffle as mixTracks, usePlayback } from "../stores/playback";
import type { Track } from "../lib/types";
import { useLibrary } from "../stores/library";
import { openSettings } from "../stores/system";
import { toast } from "../stores/ui";

export type Repeat = "off" | "all" | "one";
/** A code translated where it is shown (so switching languages updates it), or a server error already in the right language. */
export type StatusNote = "findingClip" | "preparingHd" | "loadingVideo" | "fetchingRadio" | { error: string };
export type Status = "idle" | "loading" | "playing" | "paused" | "error";
type Kind = "audio" | "video";
type Quality = "sd" | "hd";

interface PlayerState {
  queue: Track[];
  /** Queue order before shuffle was turned on, restored when it is turned off. */
  original: Track[] | null;
  index: number;
  status: Status;
  /** What playback is busy with (or why it failed), shown instead of the artist. See `useStatusText`. */
  statusText: StatusNote | null;
  /** Which media element is driving playback right now. */
  mediaKind: Kind;
  /** The YouTube id being streamed: the track's own, or in Video mode its music video's ("" for radio). */
  mediaId: string;
  /** Set when Video mode is on but the current song has no music video on YouTube. */
  videoNote: "noClip" | null;
  /** Intrinsic width/height of the current video, so vertical videos get a vertical stage. */
  videoAspect: number;
  position: number;
  duration: number;
  buffered: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: Repeat;
  preferVideo: boolean;
  quality: Quality;
  autoRadio: boolean;
  /** Playback speed, kept apart for songs and for videos (news at 1.25×, music as it is). */
  speeds: Speeds;
  /** Turn loud tracks down to the level of quiet ones, from the loudness YouTube measures (phone apps). */
  levelling: boolean;
  /** Sleep timer: pause at a time, or when the current track ends. */
  sleep: { endsAt: number | null; atTrackEnd: boolean };
  /** How far the ⟲ / ⟳ buttons jump (seconds). */
  skipSeconds: number;
  /** Seconds songs fade out at their end and the next fades in (0: off). Not for videos and talks. */
  crossfade: number;
  /** Gets the next track ready before this one ends and moves on without waiting for the very end. */
  gapless: boolean;

  setCrossfade: (seconds: number) => void;
  setGapless: (on: boolean) => void;
  /** Plays a track from a moment (a bookmark). */
  playAt: (track: Track, position: number) => void;

  setSkipSeconds: (seconds: number) => void;
  /** Jumps back (-1) or ahead (+1) by skipSeconds. */
  skipBy: (direction: 1 | -1) => void;
  /**
   * A tap on a track in a list: plays it from that list, or pauses / resumes it when it's the one already playing
   * (rather than starting it over).
   */
  tap: (tracks: Track[], start: number) => void;

  playList: (tracks: Track[], start?: number) => void;
  playTrack: (track: Track) => void;
  playNext: (track: Track) => void;
  addToQueue: (track: Track) => void;
  removeAt: (i: number) => void;
  /** Puts the tracks after the current one in this new order (dragging in Up Next). */
  reorderUpcoming: (tracks: Track[]) => void;
  jumpTo: (i: number) => void;
  /** Loads the current track again from where it is (its source changed, e.g. its download was removed). */
  restream: () => void;
  clearUpcoming: () => void;
  startRadio: (track: Track) => Promise<void>;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setPreferVideo: (on: boolean) => void;
  setQuality: (q: Quality) => void;
  setAutoRadio: (on: boolean) => void;
  /** The speed for tracks of the current one's kind (song or video). */
  setSpeed: (rate: number) => void;
  setLevelling: (on: boolean) => void;
  /** Minutes from now, "track" for the end of this one, or null to cancel. */
  setSleep: (choice: number | "track" | null) => void;
}

export interface Speeds {
  song: number;
  video: number;
}

/** The speeds offered in the player. */
export const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;

/** Which speed applies to a track. */
export const speedKind = (track: Track | null | undefined): keyof Speeds => (track?.kind === "video" ? "video" : "song");

/** Videos at least this long (seconds) remember where they were left: news, talks, long mixes, not songs. */
const RESUME_MIN = 300;
/** Stopped within this many seconds of the end, a video counts as finished. */
export const END_MARGIN = 30;
const PROGRESS_EVERY = 15_000;

/** Whether `track` resumes where it was left (YouTube videos of five minutes or more). */
export const resumable = (track: Track, duration = track.duration) => track.kind === "video" && duration >= RESUME_MIN;

/**
 * A video's length, from what its media element says and what YouTube listed. A video being made on the server (HD,
 * or one without a ready combined stream) plays while it's still being written, and the element then reports only
 * the part written so far: a few minutes for an hour-long video, so "12 min left" read wrong and the end came early.
 * Clearly shorter than the listed length (by more than 5%), the listed length is the true one.
 */
export function videoLength(track: Track | undefined, media: number): number {
  const listed = track?.duration ?? 0;
  if (!(media > 0)) return listed;
  return track?.kind === "video" && listed > 0 && media < listed * 0.95 ? listed : media;
}

/** Seconds from the end that count as watched to the end: END_MARGIN, or a tenth of a short clip. */
export const endMargin = (duration: number) => Math.min(END_MARGIN, duration / 10);

// Media elements live outside React so playback survives any re-render or route change.
// On iOS this is the native player behind the same API (see lib/audio.ts).
const audio = createAudio();

/** The element whose clock the Android app's picture-only video follows (components/SyncedVideo.tsx). */
export const audioClock: HTMLMediaElement = audio;

export const videoEl = document.createElement("video");
videoEl.playsInline = true;
videoEl.preload = "auto";
videoEl.setAttribute("playsinline", "");
videoEl.className = "block h-full w-full object-contain bg-black";

const mediaFor = (k: Kind): HTMLMediaElement => (k === "video" ? videoEl : audio);

let loaded: { id: string; kind: Kind; quality: Quality } | null = null;
let pendingSeek = 0;
let token = 0;
let recordedToken = -1;

const STORAGE_KEY = "musike:player";
/** The queue, kept apart from the rest so the small state can be saved often without writing the whole queue. */
const QUEUE_KEY = "musike:player-queue";
/** The jump lengths offered for ⟲ / ⟳ (seconds). */
export const SKIPS = [5, 10, 15, 30];
/** The crossfade lengths offered (seconds; 0 is off). */
export const CROSSFADES = [0, 3, 6, 10];
/** From this length (seconds) the lock screen shows ⟲ / ⟳ instead of previous / next. */
const LONG_FOR_SKIP = 10 * 60;
/** How long (ms) the track being left fades out, and the next one fades in, when the track changes. */
const FADE_OUT_MS = 250;
const FADE_IN_MS = 400;

interface Saved {
  queue: Track[];
  original: Track[] | null;
  index: number;
  position: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: Repeat;
  preferVideo: boolean;
  quality: Quality;
  autoRadio: boolean;
  speeds: Speeds;
  levelling: boolean;
  skipSeconds: number;
  crossfade: number;
  gapless: boolean;
}

function readSaved(): Partial<Saved> {
  try {
    const state = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<Saved>;
    // Saved by an older version, the queue is still in the state itself.
    const queue = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "null") as Pick<Saved, "queue" | "original"> | null;
    return queue ? { ...state, ...queue } : state;
  } catch {
    return {};
  }
}

const saved = readSaved();

/**
 * Songs from YouTube Music are "art tracks": audio with a still cover. In Video mode we play the
 * song's music video instead. Song id → video id, or null when YouTube has no clip for it.
 */
const clipFor = new Map<string, string | null>();
const clipLookups = new Map<string, Promise<string | null>>();

function lookupClip(track: Track): Promise<string | null> {
  if (track.kind === "video") return Promise.resolve(track.id);
  if (clipFor.has(track.id)) return Promise.resolve(clipFor.get(track.id)!);
  let lookup = clipLookups.get(track.id);
  if (!lookup) {
    lookup = api
      .videoFor(track)
      .then(
        (v) => {
          const id = v?.id ?? null;
          clipFor.set(track.id, id);
          return id;
        },
        () => null, // network hiccup: don't remember it, try again next time
      )
      .finally(() => clipLookups.delete(track.id));
    clipLookups.set(track.id, lookup);
  }
  return lookup;
}

const needsClipLookup = (track: Track, preferVideo: boolean) =>
  preferVideo && track.kind === "song" && !track.station && !clipFor.has(track.id);

/**
 * The remix sheet's speed (stores/remix.ts): a factor on top of the chosen speed, and whether the pitch follows it
 * (slowed and nightcore) or stays put.
 */
const remixRate = { factor: 1, keepPitch: true };
let applyRateNow: () => void = () => {};
export function setRemixRate(factor: number, keepPitch: boolean) {
  remixRate.factor = factor;
  remixRate.keepPitch = keepPitch;
  applyRateNow();
}

export const usePlayer = create<PlayerState>((set, get) => {
  const kindFor = (track: Track): Kind =>
    capabilities.video && get().preferVideo && !track.station && (track.kind === "video" || !!clipFor.get(track.id)) ? "video" : "audio";
  /** The YouTube id to stream: the song itself, or its music video in Video mode. */
  const mediaIdFor = (track: Track, kind: Kind) =>
    kind === "video" && track.kind !== "video" ? clipFor.get(track.id)! : track.id;
  const noteFor = (track: Track) =>
    get().preferVideo && track.kind === "song" && !track.station && clipFor.get(track.id) === null ? ("noClip" as const) : null;
  const activeMedia = (): HTMLMediaElement | null => (loaded ? mediaFor(loaded.kind) : null);

  // Listening comfort: speed, volume levelling, sleep timer.

  /** The current track's speed on both media elements (the default too, which survives a new source). */
  function applyRate() {
    const s = get();
    const rate = Math.min(4, Math.max(0.25, (s.speeds[speedKind(s.queue[s.index])] || 1) * remixRate.factor));
    for (const media of [audio, videoEl]) {
      media.defaultPlaybackRate = rate;
      media.playbackRate = rate;
      (media as HTMLMediaElement & { preservesPitch?: boolean }).preservesPitch = remixRate.keepPitch;
    }
  }
  applyRateNow = applyRate;

  /**
   * The volume the elements play at: the chosen volume, turned down for tracks YouTube measured as louder than its
   * reference (as YouTube's own players do). Media players can't go above full volume, so quiet tracks such as news
   * stay as they are and loud songs come down toward them.
   */
  function applyVolume() {
    const s = get();
    const track = s.queue[s.index];
    const loudness = s.levelling && track && loudnessOf ? loudnessOf(track.id) : null;
    const gain = loudness !== null && loudness > 0 ? Math.pow(10, -loudness / 20) : 1;
    audio.volume = videoEl.volume = Math.max(0, Math.min(1, s.volume * gain * fadeGain * switchGain));
  }

  // Changing tracks: the song being left fades out briefly instead of stopping dead, and the next fades in once it
  // plays. Timed by the clock rather than by the position, so it also works while the new stream is still loading.
  let switchGain = 1;
  /** The load whose element is still fading out the track before (-1: none). */
  let leaving = -1;
  let ramp: { timer: ReturnType<typeof setInterval>; done: () => void } | null = null;

  /** Moves the switch volume to `to` over `ms`; resolves when it's there (or when another ramp takes over). */
  function rampSwitch(to: number, ms: number): Promise<void> {
    if (ramp) {
      clearInterval(ramp.timer);
      ramp.done();
      ramp = null;
    }
    const from = switchGain;
    if (ms <= 0 || from === to) {
      switchGain = to;
      applyVolume();
      return Promise.resolve();
    }
    const startedAt = performance.now();
    return new Promise((resolve) => {
      const step = () => {
        const k = Math.min(1, (performance.now() - startedAt) / ms);
        switchGain = from + (to - from) * k;
        applyVolume();
        if (k < 1) return;
        if (ramp) clearInterval(ramp.timer);
        ramp = null;
        resolve();
      };
      ramp = { timer: setInterval(step, 16), done: resolve };
      step();
    });
  }

  /**
   * The next song's sound, loaded ahead in a silent element of its own. The web view keeps what a media element
   * downloads by URL, so when the song starts with the same URL its first seconds are already there: no stall.
   * (Not on iPhone, whose player is native.)
   */
  const preloader = audio instanceof HTMLAudioElement ? Object.assign(new Audio(), { preload: "auto", muted: true }) : null;
  let preloadedToken = -1;

  /** Starts loading the next track; false when there's nothing to load yet (it's asked again on the next update). */
  function preloadNext(): boolean {
    const s = get();
    const upcoming = s.queue[s.index + 1];
    if (!preloader || !upcoming) return false;
    if (upcoming.station || kindFor(upcoming) !== "audio") return true;
    void Promise.resolve(streamSource(upcoming.id, "audio", s.quality))
      .then((src) => {
        const now = get();
        if (now.queue[now.index + 1]?.id !== upcoming.id || preloader.getAttribute("src") === src) return;
        preloader.src = src;
        preloader.load();
      })
      .catch(() => {});
    return true;
  }

  // Crossfade: a song fades out over its last seconds, and the next one, started automatically, fades in. (One player
  // plays at a time, on iPhone the native one, so the two fades follow each other rather than overlap.)
  let fadeGain = 1;
  let fadingIn = false;
  let endedToken = -1;
  let endedAt = 0;
  let warmedToken = -1;

  const hasNext = () => {
    const s = get();
    return s.repeat !== "one" && (s.index < s.queue.length - 1 || s.repeat === "all" || s.autoRadio);
  };

  /** On every position update: the fade's volume, and gapless's early move to the next track. */
  function transitionTick(media: HTMLMediaElement) {
    const s = get();
    const track = s.queue[s.index];
    const d = s.duration;
    const pos = media.currentTime;
    if (!track || !d || s.status !== "playing") return;
    const left = d - pos;

    let gain = 1;
    if (s.crossfade > 0 && track.kind !== "video" && s.mediaKind === "audio") {
      if (hasNext() && d > s.crossfade * 3 && left <= s.crossfade) gain = Math.max(0, left / s.crossfade);
      if (fadingIn) {
        if (pos < s.crossfade) gain = Math.min(gain, pos / s.crossfade);
        else fadingIn = false;
      }
    } else fadingIn = false;
    if (Math.abs(gain - fadeGain) > 0.02 || (gain === 1 && fadeGain !== 1)) {
      fadeGain = gain;
      applyVolume();
    }

    // Ten seconds in, once this song has a head start of its own, the next one starts loading.
    // (A queue filled later, by a radio say, is picked up on a later update.)
    if (pos >= 10 && preloadedToken !== token && preloadNext()) preloadedToken = token;

    if (!s.gapless || !hasNext()) return;
    // Twenty seconds before the end the next track is resolved again, so its stream is fresh when it's needed.
    const upcoming = s.queue[s.index + 1];
    if (upcoming && !upcoming.station && left <= 20 && warmedToken !== token) {
      warmedToken = token;
      api.prepare(upcoming.id).catch(() => {});
    }
    if (left <= 0.3) onEnded();
  }


  let sleepTimer: ReturnType<typeof setInterval> | undefined;
  let fading = false;

  /** Time's up: the sound fades out over a few seconds, then playback pauses. */
  function sleepNow() {
    if (fading) return;
    fading = true;
    clearInterval(sleepTimer);
    set({ sleep: { endsAt: null, atTrackEnd: false } });
    const media = activeMedia();
    const start = media?.volume ?? 0;
    let step = 0;
    const steps = 30;
    const fade = setInterval(() => {
      step++;
      if (media) media.volume = Math.max(0, start * (1 - step / steps));
      if (step < steps) return;
      clearInterval(fade);
      fading = false;
      if (get().status === "playing" || get().status === "loading") get().toggle();
      applyVolume();
      toast(getT().player.sleepDone);
    }, 250);
  }

  function checkSleep() {
    const { endsAt } = get().sleep;
    if (endsAt !== null && Date.now() >= endsAt) sleepNow();
  }

  // Like YouTube's watch history: how far each video was watched is kept in the library (and its backups), saved
  // every few seconds while it plays, on pause, when another track starts and at the end. Every video gets the red
  // "watched" bar in lists; only long ones (resumable) also start again where they were left.
  let lastProgressSave = 0;

  function saveProgress(finished = false) {
    const s = get();
    const track = s.queue[s.index];
    const duration = videoLength(track, s.duration);
    if (!track || track.kind !== "video" || duration <= 0) return;
    if (!finished && s.position < 5) return;
    lastProgressSave = Date.now();
    // The last moments count as watched to the end, so it starts over next time.
    const position = finished || s.position >= duration - endMargin(duration) ? duration : s.position;
    useLibrary.getState().saveProgress(track, position, duration);
  }

  function play(media: HTMLMediaElement) {
    media.play().catch((err: DOMException) => {
      if (err.name === "AbortError") return; // src changed mid-start
      if (err.name === "NotAllowedError") set({ status: "paused" }); // autoplay blocked
    });
  }

  function load(index: number, opts: { autoplay?: boolean; startAt?: number; fadeIn?: boolean } = {}) {
    const s = get();
    const track = s.queue[index];
    if (!track) return;
    fadingIn = !!opts.fadeIn && s.crossfade > 0 && track.kind !== "video";
    fadeGain = fadingIn ? 0 : 1;
    // Where the track being left was, before it's replaced.
    if (s.status !== "idle") saveProgress();

    // A long video played before carries on where it was left, like YouTube's watch history.
    if (opts.startAt === undefined) {
      const saved = useLibrary.getState().progress[track.id];
      if (saved && resumable(track, saved.duration) && saved.position > 15 && saved.position < saved.duration - END_MARGIN) {
        opts = { ...opts, startAt: saved.position };
        const t = getT();
        toast(t.player.resumed(formatTime(saved.position)), "info", { label: t.player.startOver, run: () => get().seek(0) });
      }
    }

    // Video mode on a song: find its music video first, then load whichever fits.
    if (needsClipLookup(track, s.preferVideo)) {
      const mine = ++token;
      set({
        index,
        status: "loading",
        statusText: "findingClip",
        videoNote: null,
        mediaId: "",
        position: opts.startAt ?? 0,
        duration: track.duration,
        buffered: 0,
      });
      activeMedia()?.pause();
      setMetadata(track);
      void lookupClip(track).then(() => mine === token && load(index, opts));
      return;
    }

    const kind = kindFor(track);
    const media = mediaFor(kind);
    const other = mediaFor(kind === "video" ? "audio" : "video");
    other.pause();
    if (other.getAttribute("src")) {
      other.removeAttribute("src");
      other.load();
    }
    const mine = ++token;
    // The song still playing on this element fades out while the next one's stream resolves, then stops.
    const audible = !media.paused && !media.ended && !!media.getAttribute("src") && media.volume > 0;
    // Meanwhile its last moments mustn't count as the new track's: no position, no "ended".
    leaving = audible ? mine : -1;
    const leftQuietly = audible
      ? rampSwitch(0, FADE_OUT_MS).then(() => {
          if (mine === token) media.pause();
        })
      : rampSwitch(0, 0);

    loaded = { id: track.id, kind, quality: s.quality };
    pendingSeek = opts.startAt ?? 0;
    const autoplay = opts.autoplay !== false;
    set({
      index,
      mediaKind: kind,
      mediaId: track.station ? "" : mediaIdFor(track, kind),
      status: autoplay ? "loading" : "paused",
      // Video may need a server-side download first (HD, or videos without a combined SD stream).
      statusText: kind === "video" ? (s.quality === "hd" ? "preparingHd" : "loadingVideo") : null,
      videoNote: noteFor(track),
      position: pendingSeek,
      duration: track.duration,
      buffered: 0,
    });
    applyVolume();
    media.muted = s.muted;
    const start = (src: string) =>
      void leftQuietly.then(() => {
        if (mine !== token) return;
        leaving = -1;
        media.src = src;
        // The source is resolved: the speed for its kind, and the loudness now known.
        applyRate();
        applyVolume();
        // It fades in once it plays (see "playing"); not started, it waits at full volume.
        if (autoplay) play(media);
        else void rampSwitch(1, 0);
      });
    // The server's proxy URL is known right away; on Android the stream is first resolved on the phone. A radio
    // station plays its own live stream.
    const source = track.station ? stationSource(track.station) : streamSource(mediaIdFor(track, kind), kind, s.quality);
    if (typeof source === "string") start(source);
    else {
      source.then(
        (src) => mine === token && start(src),
        (err: ApiError) => {
          if (mine !== token) return;
          leaving = -1;
          report(err.message, err.code);
        },
      );
    }
    setMetadata(track);
  }

  /** Favorites, for smart shuffle's head start. */
  const favoriteIds = () => new Set(useLibrary.getState().favorites.map((f) => f.id));

  async function continueWithRadio() {
    const s = get();
    const last = s.queue[s.index];
    if (!last) return;
    if (last.station) return set({ status: "paused", statusText: null });
    set({ status: "loading", statusText: "fetchingRadio" });
    try {
      const known = new Set(get().queue.map((t) => t.id));
      const more = withoutBlocked(await api.radio(last), useLibrary.getState().blocked)
        .filter((t) => !known.has(t.id) && !(usePlayback.getState().noRepeats && heardThisSession.has(t.id)))
        .slice(0, 25);
      if (!more.length) throw new Error("empty");
      set((st) => ({
        queue: [...st.queue, ...more],
        original: st.original ? [...st.original, ...more] : null,
      }));
      toast(getT().player.radioContinuing(last.title));
      load(get().index + 1, { fadeIn: true });
    } catch {
      set({ status: "paused", statusText: null, position: 0 });
    }
  }

  function onStarted() {
    const s = get();
    const track = s.queue[s.index];
    if (!track || recordedToken === token) return;
    recordedToken = token;
    // Radio stations aren't tracks of the library: no history, nothing to warm up after them.
    if (track.station) return;
    heardThisSession.add(track.id);
    useLibrary.getState().recordPlay(track);
    // Warm up the next track (and, in Video mode, find and resolve its clip) so it starts quickly.
    const upcoming = s.queue[s.index + 1];
    if (!upcoming || upcoming.station) return;
    if (s.preferVideo) void lookupClip(upcoming).then((id) => api.prepare(id ?? upcoming.id).catch(() => {}));
    else api.prepare(upcoming.id).catch(() => {});
  }

  function onEnded() {
    // Gapless moves on a moment early; the element's own "ended" then mustn't move on again.
    if (endedToken === token && Date.now() - endedAt < 3000) return;
    endedToken = token;
    endedAt = Date.now();
    saveProgress(true);
    const s = get();
    // Sleep timer set to "end of this track": stop here instead of going on.
    if (s.sleep.atTrackEnd) {
      set({ sleep: { endsAt: null, atTrackEnd: false }, status: "paused" });
      syncPlaybackState();
      toast(getT().player.sleepDone);
      return;
    }
    if (s.repeat === "one") {
      const media = activeMedia();
      if (media) {
        media.currentTime = 0;
        play(media);
      }
      return;
    }
    if (s.index < s.queue.length - 1) return load(s.index + 1, { fadeIn: true });
    if (s.repeat === "all" && s.queue.length) return load(0, { fadeIn: true });
    if (s.autoRadio) return void continueWithRadio();
    set({ status: "paused", position: 0 });
  }

  /** Shows why a track can't play, then moves on (unless every track would fail the same way). */
  function report(message: string, code?: ErrorCode) {
    const mine = token;
    set({ status: "error", statusText: { error: message } });
    const track = get().queue[get().index];
    // Tool problems hit every track: offer the fix instead of skipping through the whole queue.
    const toolProblem = code === "tool_missing" || code === "maybe_outdated";
    const t = getT();
    toast(
      t.player.cantPlay(track?.title ?? t.player.aTrack, message),
      "error",
      toolProblem ? { label: code === "tool_missing" ? t.common.install : t.common.update, run: openSettings } : undefined,
    );
    if (code !== "tool_missing" && get().index < get().queue.length - 1) {
      setTimeout(() => mine === token && get().next(), 2500);
    }
  }

  // A stream URL that expired mid-song gets one fresh try from the same spot before giving up.
  let retriedToken = -1;

  function onError(media: HTMLMediaElement) {
    const mine = token;
    const url = media.currentSrc || media.src;
    if (capabilities.retryOnError && retriedToken !== mine) {
      const at = media.currentTime || get().position;
      load(get().index, { startAt: at, autoplay: true });
      retriedToken = token;
      return;
    }
    set({ status: "error" });
    explainStreamError(url).then(({ message, code }) => {
      if (mine === token) report(message, code);
    });
  }

  function wire(media: HTMLMediaElement) {
    const isActive = () => activeMedia() === media;
    media.addEventListener("loadedmetadata", () => {
      if (!isActive()) return;
      if (pendingSeek > 0) {
        media.currentTime = pendingSeek;
        pendingSeek = 0;
      }
      if (Number.isFinite(media.duration)) set({ duration: videoLength(get().queue[get().index], media.duration) });
      if (media === videoEl && videoEl.videoWidth && videoEl.videoHeight) {
        set({ videoAspect: videoEl.videoWidth / videoEl.videoHeight });
      }
      syncPositionState();
    });
    media.addEventListener("durationchange", () => {
      if (isActive() && Number.isFinite(media.duration)) set({ duration: videoLength(get().queue[get().index], media.duration) });
    });
    media.addEventListener("playing", () => {
      if (!isActive()) return;
      if (switchGain < 1 && !ramp) void rampSwitch(1, FADE_IN_MS);
      set({ status: "playing", statusText: null });
      onStarted();
      syncPlaybackState();
    });
    media.addEventListener("pause", () => {
      if (!isActive() || media.ended || get().status === "loading" || get().status === "error") return;
      set({ status: "paused" });
      syncPlaybackState();
      saveProgress();
    });
    media.addEventListener("waiting", () => {
      if (isActive() && !media.paused) set({ status: "loading" });
    });
    media.addEventListener("timeupdate", () => {
      if (!isActive() || pendingSeek > 0 || leaving === token) return;
      if (Math.abs(media.currentTime - get().position) >= 0.2) set({ position: media.currentTime });
      syncSystemMedia(); // throttled on the other side
      if (get().status === "playing" && Date.now() - lastProgressSave > PROGRESS_EVERY) saveProgress();
      checkSleep();
      transitionTick(media);
    });
    media.addEventListener("progress", () => {
      if (!isActive() || !media.buffered.length) return;
      set({ buffered: media.buffered.end(media.buffered.length - 1) });
    });
    media.addEventListener("seeked", () => isActive() && syncPositionState());
    media.addEventListener("ended", () => isActive() && leaving !== token && onEnded());
    media.addEventListener("error", () => isActive() && media.getAttribute("src") && onError(media));
  }
  wire(audio);
  wire(videoEl);

  const reloadIfKindChanged = () => {
    const s = get();
    const track = s.queue[s.index];
    if (!track) return;
    set({ videoNote: noteFor(track) });
    if (!loaded || loaded.id !== track.id) return;
    const wasPlaying = s.status === "playing" || s.status === "loading";
    if (needsClipLookup(track, s.preferVideo)) return load(s.index, { startAt: s.position, autoplay: wasPlaying });
    const kind = kindFor(track);
    if (loaded.kind === kind && (kind === "audio" || loaded.quality === s.quality)) return;
    load(s.index, { startAt: s.position, autoplay: wasPlaying });
  };

  return {
    queue: saved.queue ?? [],
    original: saved.original ?? null,
    index: saved.index ?? 0,
    status: saved.queue?.length ? "paused" : "idle",
    statusText: null,
    mediaKind: "audio",
    mediaId: "",
    videoNote: null,
    videoAspect: 16 / 9,
    position: saved.position ?? 0,
    duration: saved.queue?.[saved.index ?? 0]?.duration ?? 0,
    buffered: 0,
    volume: saved.volume ?? 0.9,
    muted: saved.muted ?? false,
    shuffle: saved.shuffle ?? false,
    repeat: saved.repeat ?? "off",
    // Builds without video (Android) always play audio, whatever a backup or an old session says.
    preferVideo: capabilities.video && (saved.preferVideo ?? false),
    quality: saved.quality ?? "sd",
    autoRadio: saved.autoRadio ?? true,
    speeds: { song: saved.speeds?.song ?? 1, video: saved.speeds?.video ?? 1 },
    levelling: saved.levelling ?? true,
    sleep: { endsAt: null, atTrackEnd: false },
    skipSeconds: SKIPS.includes(saved.skipSeconds as number) ? (saved.skipSeconds as number) : 10,
    crossfade: CROSSFADES.includes(saved.crossfade as number) ? (saved.crossfade as number) : 0,
    gapless: saved.gapless ?? true,

    setCrossfade: (seconds) => {
      if (!CROSSFADES.includes(seconds)) return;
      set({ crossfade: seconds });
      if (!seconds) {
        fadingIn = false;
        fadeGain = 1;
        applyVolume();
      }
    },

    setGapless: (gapless) => set({ gapless }),

    playAt: (track, position) => {
      const s = get();
      const at = s.queue.findIndex((t) => t.id === track.id);
      if (at >= 0 && at === s.index && s.status !== "idle" && s.status !== "error") {
        get().seek(position);
        if (s.status === "paused") get().toggle();
        return;
      }
      if (at >= 0) return load(at, { startAt: position });
      if (!s.queue.length) {
        set({ queue: [track], original: null });
        return load(0, { startAt: position });
      }
      const insert = s.index + 1;
      set({
        queue: [...s.queue.slice(0, insert), track, ...s.queue.slice(insert)],
        original: s.original ? [...s.original, track] : null,
      });
      load(insert, { startAt: position });
    },

    setSkipSeconds: (seconds) => {
      if (SKIPS.includes(seconds)) set({ skipSeconds: seconds });
    },

    skipBy: (direction) => {
      const s = get();
      if (!s.queue[s.index]) return;
      get().seek(Math.max(0, s.position + direction * s.skipSeconds));
    },

    tap: (tracks, start) => {
      const s = get();
      const current = s.queue[s.index];
      if (current && tracks[start]?.id === current.id && s.status !== "error" && s.status !== "idle") return get().toggle();
      get().playList(tracks, start);
    },

    playList: (tracks, start = 0) => {
      if (!tracks.length) return;
      const first = tracks[start] ?? tracks[0];
      const s = get();
      // Already the track playing (or paused): it carries on from where it is, in its new list, instead of restarting.
      const same = s.queue[s.index]?.id === first.id && s.status !== "error" && s.status !== "idle";
      if (s.shuffle) {
        const rest = tracks.filter((_, i) => i !== start);
        set({ queue: [first, ...mixTracks(rest, favoriteIds())], original: tracks.slice(), ...(same ? { index: 0 } : {}) });
        if (!same) load(0);
      } else {
        set({ queue: tracks.slice(), original: null, ...(same ? { index: tracks.indexOf(first) } : {}) });
        if (!same) load(tracks.indexOf(first));
      }
      if (same && get().status === "paused") get().toggle();
    },

    playTrack: (track) => {
      const s = get();
      const at = s.queue.findIndex((t) => t.id === track.id);
      if (at >= 0 && at === s.index && s.status !== "error" && s.status !== "idle") {
        if (s.status === "paused") get().toggle();
        return;
      }
      if (at >= 0) return load(at);
      if (!s.queue.length) return get().playList([track]);
      const insert = s.index + 1;
      set({
        queue: [...s.queue.slice(0, insert), track, ...s.queue.slice(insert)],
        original: s.original ? [...s.original, track] : null,
      });
      load(insert);
    },

    playNext: (track) => {
      const s = get();
      if (!s.queue.length) return get().playList([track]);
      const insert = s.index + 1;
      set({
        queue: [...s.queue.slice(0, insert), track, ...s.queue.slice(insert)],
        original: s.original ? [...s.original, track] : null,
      });
      toast(getT().player.playsNext(track.title));
    },

    addToQueue: (track) => {
      const s = get();
      if (!s.queue.length) return get().playList([track]);
      set({ queue: [...s.queue, track], original: s.original ? [...s.original, track] : null });
      toast(getT().player.addedToQueue(track.title));
    },

    removeAt: (i) => {
      const s = get();
      if (i < 0 || i >= s.queue.length) return;
      const removed = s.queue[i];
      const queue = s.queue.filter((_, j) => j !== i);
      const original = s.original?.filter((t) => t !== removed) ?? null;
      if (i < s.index) return set({ queue, original, index: s.index - 1 });
      if (i > s.index) return set({ queue, original });
      // Removing the current track: move on to whatever takes its place.
      set({ queue, original });
      if (queue[i]) load(i, { autoplay: s.status === "playing" });
      else {
        activeMedia()?.pause();
        loaded = null;
        set({ index: Math.max(0, queue.length - 1), status: queue.length ? "paused" : "idle", position: 0 });
      }
    },

    reorderUpcoming: (tracks) => {
      const s = get();
      const upcoming = s.queue.slice(s.index + 1);
      // Only a new order of the same tracks (the queue may have changed while dragging).
      if (tracks.length !== upcoming.length || !tracks.every((t) => upcoming.includes(t))) return;
      set({ queue: [...s.queue.slice(0, s.index + 1), ...tracks] });
    },

    jumpTo: (i) => {
      const s = get();
      if (i === s.index && s.status !== "error" && s.status !== "idle") return get().toggle();
      load(i);
    },

    restream: () => {
      const s = get();
      if (!s.queue[s.index]) return;
      load(s.index, { startAt: s.position, autoplay: s.status === "playing" || s.status === "loading" });
    },

    clearUpcoming: () => {
      const s = get();
      const keep = s.queue.slice(0, s.index + 1);
      set({ queue: keep, original: s.original ? keep.slice() : null });
    },

    startRadio: async (track) => {
      toast(getT().player.startingRadio(track.title));
      try {
        const related = withoutBlocked(await api.radio(track), useLibrary.getState().blocked).filter(
          (t) => t.id !== track.id && !(usePlayback.getState().noRepeats && heardThisSession.has(t.id)),
        );
        const s = get();
        const current = s.queue[s.index];
        if (current?.id === track.id) {
          // Radio from what's playing: it carries on, and the radio replaces everything around it.
          set({ queue: [current, ...related], index: 0, original: null });
          toast(getT().player.radioReady(track.title));
        } else {
          get().playList([track, ...related], 0);
        }
      } catch (e) {
        toast((e as Error).message, "error");
      }
    },

    toggle: () => {
      const s = get();
      const track = s.queue[s.index];
      if (!track) return;
      const kind = kindFor(track);
      const stale =
        !loaded ||
        loaded.id !== track.id ||
        loaded.kind !== kind ||
        (kind === "video" && loaded.quality !== s.quality) ||
        needsClipLookup(track, s.preferVideo);
      if (stale || s.status === "error") return load(s.index, { startAt: s.position });
      const media = mediaFor(kind);
      if (media.paused) play(media);
      else media.pause();
    },

    next: () => {
      const s = get();
      if (s.index < s.queue.length - 1) return load(s.index + 1);
      if (s.repeat === "all" && s.queue.length) return load(0);
      if (s.autoRadio) void continueWithRadio();
    },

    prev: () => {
      const s = get();
      if (s.position > 3 || s.index === 0) return get().seek(0);
      load(s.index - 1);
    },

    seek: (seconds) => {
      const t = Math.max(0, Math.min(seconds, get().duration || seconds));
      set({ position: t });
      const media = activeMedia();
      const track = get().queue[get().index];
      if (!media || !track || loaded?.id !== track.id || media.readyState === 0) {
        pendingSeek = t;
        return;
      }
      media.currentTime = t;
    },

    setVolume: (v) => {
      const volume = Math.max(0, Math.min(1, v));
      set({ volume });
      applyVolume();
      const muted = volume === 0 ? true : false;
      audio.muted = videoEl.muted = muted;
      set({ volume, muted });
    },

    toggleMute: () => {
      const muted = !get().muted;
      audio.muted = videoEl.muted = muted;
      if (!muted && get().volume === 0) get().setVolume(0.6);
      else set({ muted });
    },

    toggleShuffle: () => {
      const s = get();
      const current = s.queue[s.index];
      if (!s.shuffle) {
        const rest = s.queue.filter((_, i) => i !== s.index);
        set({ shuffle: true, original: s.queue, queue: current ? [current, ...mixTracks(rest, favoriteIds())] : mixTracks(rest, favoriteIds()), index: 0 });
        return;
      }
      const present = new Set(s.queue);
      const base = (s.original ?? s.queue).filter((t) => present.has(t));
      const extra = s.queue.filter((t) => !base.includes(t));
      const queue = [...base, ...extra];
      set({ shuffle: false, original: null, queue, index: Math.max(0, current ? queue.indexOf(current) : 0) });
    },

    cycleRepeat: () => {
      const order: Repeat[] = ["off", "all", "one"];
      set({ repeat: order[(order.indexOf(get().repeat) + 1) % order.length] });
    },

    setPreferVideo: (on) => {
      if (on && !capabilities.video) return;
      set({ preferVideo: on });
      reloadIfKindChanged();
    },

    setQuality: (quality) => {
      set({ quality });
      reloadIfKindChanged();
    },

    setAutoRadio: (autoRadio) => set({ autoRadio }),

    setSpeed: (rate) => {
      const s = get();
      const kind = speedKind(s.queue[s.index]);
      set({ speeds: { ...s.speeds, [kind]: Math.min(3, Math.max(0.5, rate)) } });
      applyRate();
      syncPositionState();
    },

    setLevelling: (levelling) => {
      set({ levelling });
      applyVolume();
      applyRate();
    },

    setSleep: (choice) => {
      clearInterval(sleepTimer);
      if (choice === null) set({ sleep: { endsAt: null, atTrackEnd: false } });
      else if (choice === "track") set({ sleep: { endsAt: null, atTrackEnd: true } });
      else {
        set({ sleep: { endsAt: Date.now() + choice * 60_000, atTrackEnd: false } });
        // Checked on a clock and on every position update (timers slow down in the background; playback doesn't).
        sleepTimer = setInterval(checkSleep, 1000);
      }
      nativeSleep?.(get().sleep.endsAt);
    },
  };
});

// Speed and volume levelling from the start (the store exists now).
usePlayer.getState().setLevelling(usePlayer.getState().levelling);
audio.muted = videoEl.muted = usePlayer.getState().muted;

export const selectCurrent = (s: PlayerState): Track | null => s.queue[s.index] ?? null;

/** Whether the track can be shown as video (art tracks are audio with a still image). */

// Persistence: resume the same queue and position after a reload.

// What was last written, so a save only happens when something changed (nothing does while paused), and the
// queue (up to a thousand tracks) is written only when it changes, not every few seconds while playing.
// Starts as the queue just read from storage: rewriting it unchanged on the first save cost a phone 150 ms
// (JSON of up to a thousand tracks) a few seconds after opening the app.
let savedQueue: { queue: Track[]; original: Track[] | null } | null = {
  queue: usePlayer.getState().queue,
  original: usePlayer.getState().original,
};
let savedState = "";

function persist() {
  const s = usePlayer.getState();
  if (!savedQueue || savedQueue.queue !== s.queue || savedQueue.original !== s.original) {
    savedQueue = { queue: s.queue, original: s.original };
    try {
      localStorage.setItem(QUEUE_KEY, JSON.stringify({ queue: s.queue.slice(0, 500), original: s.original?.slice(0, 500) ?? null }));
    } catch {
      /* storage full or blocked */
    }
  }
  const data: Omit<Saved, "queue" | "original"> = {
    index: s.index,
    position: s.position,
    volume: s.volume,
    muted: s.muted,
    shuffle: s.shuffle,
    repeat: s.repeat,
    preferVideo: s.preferVideo,
    quality: s.quality,
    autoRadio: s.autoRadio,
    speeds: s.speeds,
    levelling: s.levelling,
    skipSeconds: s.skipSeconds,
    crossfade: s.crossfade,
    gapless: s.gapless,
  };
  const text = JSON.stringify(data);
  if (text === savedState) return;
  savedState = text;
  try {
    localStorage.setItem(STORAGE_KEY, text);
  } catch {
    /* storage full or blocked */
  }
}
setInterval(persist, 4000);
addEventListener("pagehide", persist);
document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && persist());

// Media Session: lock-screen, headset and notification controls.

function setMetadata(track: Track) {
  systemMedia?.setTrack({ id: track.id, title: track.title, artist: track.artist, album: track.album ?? "", artwork: track.art || track.thumb });
  if (!("mediaSession" in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title,
    artist: track.artist,
    album: track.album ?? "",
    artwork:
      track.kind === "video"
        ? [
            { src: track.art, sizes: "1280x720", type: "image/jpeg" },
            { src: track.thumb, sizes: "320x180", type: "image/jpeg" },
          ]
        : [{ src: track.art, sizes: "544x544", type: "image/jpeg" }],
  });
}

/** The phone's notification and lock screen. A track that is loading is about to play, so it counts as playing:
 *  reporting a pause between tracks would let Android stop the app in the background. */
function syncSystemMedia() {
  if (!systemMedia) return;
  const { status, position, duration, speeds, queue, index, skipSeconds } = usePlayer.getState();
  const rate = speeds[speedKind(queue[index])] || 1;
  // Long tracks (news, talks) get ⟲ / ⟳ on the lock screen; songs keep previous / next.
  const skip = duration >= LONG_FOR_SKIP ? skipSeconds : 0;
  systemMedia.setState({ playing: status === "playing" || status === "loading", position, duration, rate, skip });
}

function syncPlaybackState() {
  syncSystemMedia();
  if (!("mediaSession" in navigator)) return;
  navigator.mediaSession.playbackState = usePlayer.getState().status === "playing" ? "playing" : "paused";
  syncPositionState();
}

function syncPositionState() {
  syncSystemMedia();
  const { duration, position } = usePlayer.getState();
  if (!("mediaSession" in navigator) || !navigator.mediaSession.setPositionState) return;
  if (!Number.isFinite(duration) || duration <= 0) return;
  try {
    const s = usePlayer.getState();
    const playbackRate = s.speeds[speedKind(s.queue[s.index])] || 1;
    navigator.mediaSession.setPositionState({ duration, position: Math.min(position, duration), playbackRate });
  } catch {
    /* some browsers reject transient states */
  }
}

if (systemMedia) {
  const p = () => usePlayer.getState();
  systemMedia.onAction((action, position) => {
    if (action === "play" && p().status !== "playing") p().toggle();
    else if (action === "pause" && p().status === "playing") p().toggle();
    else if (action === "next") p().next();
    else if (action === "previous") p().prev();
    else if (action === "seek" && position != null) p().seek(position);
    else if (action === "toggle") p().toggle();
    else if (action === "rewind") p().skipBy(-1);
    else if (action === "forward") p().skipBy(1);
  });
}

if ("mediaSession" in navigator) {
  const ms = navigator.mediaSession;
  const p = () => usePlayer.getState();
  const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
    ["play", () => p().status !== "playing" && p().toggle()],
    ["pause", () => p().status === "playing" && p().toggle()],
    ["previoustrack", () => p().prev()],
    ["nexttrack", () => p().next()],
    ["seekto", (d) => d.seekTime != null && p().seek(d.seekTime)],
    ["seekbackward", (d) => p().seek(p().position - (d.seekOffset ?? p().skipSeconds))],
    ["seekforward", (d) => p().seek(p().position + (d.seekOffset ?? p().skipSeconds))],
  ];
  for (const [action, handler] of handlers) {
    try {
      ms.setActionHandler(action, handler);
    } catch {
      /* action not supported */
    }
  }
  const restored = selectCurrent(usePlayer.getState());
  if (restored) setMetadata(restored);
}

/** The player's status line in the current language, or null when there is nothing to say. */
export function useStatusText(): string | null {
  const note = usePlayer((s) => s.statusText);
  const t = useT();
  if (note === null) return null;
  return typeof note === "string" ? t.player.status[note] : note.error;
}
