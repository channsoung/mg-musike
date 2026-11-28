import { getLang } from "../i18n";
import type { Track } from "../lib/types";
import { config } from "./shims/config";

/**
 * "Show video" on the iPhone (ios/App/App/MusikeVideo.swift): the video plays full screen in Apple's own player, from
 * YouTube's HLS stream (picture and sound together). The caller pauses the audio first and, when the video is closed,
 * gets the position it reached (to carry on from there) or `failed` when it couldn't be shown.
 *
 * Nothing here imports the player: the API module (which loads this one) is itself loaded by the player.
 */
interface MessageBridge {
  postMessage(message: unknown): void;
}

export type VideoClosed = (position: number, failed: boolean) => void;

const bridge = (globalThis as { webkit?: { messageHandlers?: { musikeVideo?: MessageBridge } } }).webkit?.messageHandlers
  ?.musikeVideo;

let onClosed: VideoClosed | null = null;

(globalThis as { __musikeVideoClosed?: VideoClosed }).__musikeVideoClosed = (position, failed) => {
  const done = onClosed;
  onClosed = null;
  done?.(position, failed);
};

/** Opens `track`'s video at `at` seconds; null where there is no native video player. */
export const openNativeVideo = bridge
  ? (track: Track, at: number, closed: VideoClosed) => {
      onClosed = closed;
      bridge.postMessage({ cmd: "open", id: track.id, at, lang: getLang(), region: config.location });
    }
  : null;
