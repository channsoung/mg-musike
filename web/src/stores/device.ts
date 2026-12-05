import { deviceExtras } from "../lib/api";
import { selectCurrent, usePlayer } from "../player/player";
import { usePlayback } from "./playback";

/**
 * Android's headphone and volume events, acted on: "Resume when headphones connect" plays what was paused, and
 * "Pause at zero volume" pauses at zero and carries on when the volume comes back (only if it paused it).
 */

let pausedAtZero = false;

if (deviceExtras) {
  deviceExtras.onHeadphones(() => {
    const p = usePlayer.getState();
    if (usePlayback.getState().resumeOnHeadphones && selectCurrent(p) && p.status === "paused") p.toggle();
  });
  deviceExtras.onVolume((level) => {
    const p = usePlayer.getState();
    if (!usePlayback.getState().pauseAtZero) return;
    if (level === 0 && p.status === "playing") {
      pausedAtZero = true;
      p.toggle();
    } else if (level > 0 && pausedAtZero) {
      pausedAtZero = false;
      if (p.status === "paused") p.toggle();
    }
  });
}
