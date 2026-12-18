import { animate, useMotionValue, type MotionValue } from "motion/react";
import { useEffect, useRef } from "react";

/** How far (px) or how fast (px/ms) a pull has to go before letting go closes the sheet. */
const CLOSE_DISTANCE = 80;
const CLOSE_SPEED = 0.5;
/** Movement (px) before deciding whether the finger is pulling the sheet or scrolling the list. */
const SLOP = 6;

/**
 * Pull a bottom sheet down from anywhere inside it to close it.
 *
 * Put the returned `ref` on the sheet and `y` in its style. A downward pull moves the sheet when the
 * list under the finger is already scrolled to the top (or there is no list there); otherwise the list
 * scrolls as usual. Letting go past CLOSE_DISTANCE, or with a quick flick, calls `onClose`; anything less
 * springs back.
 *
 * Touch uses touch events, so the pull can cancel the browser's own scrolling; a mouse uses pointer events.
 */
export function usePullToClose<T extends HTMLElement>(onClose: () => void, enabled = true): { ref: React.RefObject<T | null>; y: MotionValue<number> } {
  const ref = useRef<T>(null);
  const y = useMotionValue(0);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const sheet = ref.current;
    if (!sheet || !enabled) return;
    y.set(0);

    let startX = 0;
    let startY = 0;
    let mode: "idle" | "pull" | "scroll" = "idle";
    let scroller: HTMLElement | null = null;
    let lastY = 0;
    let lastT = 0;
    let speed = 0;

    /** The nearest scrollable box between the target and the sheet. */
    const scrollerOf = (target: EventTarget | null) => {
      for (let el = target as HTMLElement | null; el && el !== sheet; el = el.parentElement) {
        if (el.scrollHeight > el.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) return el;
      }
      return null;
    };

    const begin = (x: number, py: number, target: EventTarget | null) => {
      startX = x;
      startY = py;
      lastY = py;
      lastT = performance.now();
      speed = 0;
      mode = "idle";
      scroller = scrollerOf(target);
    };

    /** Returns true while the sheet itself is being pulled. */
    const move = (x: number, py: number) => {
      const dx = x - startX;
      const dy = py - startY;
      if (mode === "idle") {
        if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return false;
        const atTop = !scroller || scroller.scrollTop <= 0;
        mode = dy > 0 && Math.abs(dy) > Math.abs(dx) && atTop ? "pull" : "scroll";
        // Start the sheet from where the finger is now, so it doesn't jump by the slop.
        if (mode === "pull") startY = py;
      }
      if (mode !== "pull") return false;
      const now = performance.now();
      if (now > lastT) speed = (py - lastY) / (now - lastT);
      lastY = py;
      lastT = now;
      y.set(Math.max(0, py - startY));
      return true;
    };

    const end = () => {
      if (mode !== "pull") return;
      mode = "idle";
      if (y.get() > CLOSE_DISTANCE || speed > CLOSE_SPEED) closeRef.current();
      else animate(y, 0, { type: "spring", stiffness: 420, damping: 40 });
    };

    const onTouchStart = (e: TouchEvent) => e.touches.length === 1 && begin(e.touches[0].clientX, e.touches[0].clientY, e.target);
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      if (move(e.touches[0].clientX, e.touches[0].clientY) && e.cancelable) e.preventDefault();
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      begin(e.clientX, e.clientY, e.target);
      const onMove = (m: PointerEvent) => move(m.clientX, m.clientY);
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        end();
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    };

    sheet.addEventListener("touchstart", onTouchStart, { passive: true });
    sheet.addEventListener("touchmove", onTouchMove, { passive: false });
    sheet.addEventListener("touchend", end);
    sheet.addEventListener("touchcancel", end);
    sheet.addEventListener("pointerdown", onPointerDown);
    return () => {
      sheet.removeEventListener("touchstart", onTouchStart);
      sheet.removeEventListener("touchmove", onTouchMove);
      sheet.removeEventListener("touchend", end);
      sheet.removeEventListener("touchcancel", end);
      sheet.removeEventListener("pointerdown", onPointerDown);
    };
  }, [enabled, y]);

  return { ref, y };
}
