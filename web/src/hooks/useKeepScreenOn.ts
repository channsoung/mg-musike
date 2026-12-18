import { useEffect } from "react";
import { deviceExtras } from "../lib/api";

/** How many screens want the screen kept on right now (lyrics and full-screen video can overlap for a moment). */
let wanted = 0;
let lock: { release(): Promise<void> } | null = null;

type WakeLockApi = { request(type: "screen"): Promise<{ release(): Promise<void> }> };
const wakeLock = (): WakeLockApi | undefined => (navigator as Navigator & { wakeLock?: WakeLockApi }).wakeLock;

function apply() {
  const on = wanted > 0;
  // The Android app: the window's own "keep screen on" flag (its web view has no Wake Lock API).
  if (deviceExtras) {
    void deviceExtras.keepScreenOn(on);
    return;
  }
  // Browsers: the Screen Wake Lock API. The browser drops the lock when the tab is hidden; it's taken again on return.
  if (on && !lock && document.visibilityState === "visible") {
    wakeLock()
      ?.request("screen")
      .then((l) => {
        if (wanted > 0) lock = l;
        else void l.release();
      })
      .catch(() => {});
  } else if (!on && lock) {
    void lock.release().catch(() => {});
    lock = null;
  }
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      lock = null;
      apply();
    }
  });
}

/**
 * Keeps the screen from dimming and going off while `on`: the screen timeout would otherwise darken the phone in the
 * middle of a song's lyrics or a video. Back to the normal timeout once `on` is false or the screen goes away.
 */
export function useKeepScreenOn(on: boolean) {
  useEffect(() => {
    if (!on) return;
    wanted += 1;
    apply();
    return () => {
      wanted -= 1;
      apply();
    };
  }, [on]);
}
