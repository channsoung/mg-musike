import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { cn } from "../lib/format";

/** Scrolling speed, in pixels per second: slow enough to read Khmer, Thai or any long title. */
const SPEED = 32;
/** Space between the end of the text and its repeat. */
const GAP = 48;
/** How long the start of the title stays still before each pass, in milliseconds. */
const PAUSE = 2000;

/**
 * One line of text that, when it doesn't fit, scrolls to the left in a loop so the whole of it can be read. Each pass
 * starts still for a moment, the edges fade while it moves, and it stays a plain truncated line when it fits, when
 * `active` is false, or for people who asked for less motion.
 */
export const Marquee = memo(function Marquee({ text, active = true, className }: { text: string; active?: boolean; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const track = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");

  // Measure the text against the room it has, again whenever that room changes (rotation, panels opening).
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const content = inner.current;
      if (!content) return;
      const full = content.scrollWidth;
      setWidth(full > el.clientWidth + 1 ? full : null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text]);

  const moving = active && !reduced && width !== null;

  useEffect(() => {
    const el = track.current;
    if (!moving || !el || width === null) return;
    const distance = width + GAP;
    const duration = (distance / SPEED) * 1000 + PAUSE;
    const animation = el.animate(
      [
        { transform: "translateX(0)", offset: 0 },
        { transform: "translateX(0)", offset: PAUSE / duration },
        { transform: `translateX(-${distance}px)`, offset: 1 },
      ],
      { duration, iterations: Infinity, easing: "linear" },
    );
    return () => animation.cancel();
  }, [moving, width]);

  return (
    <span ref={box} title={text} className={cn("block overflow-hidden whitespace-nowrap", moving && "marquee-fade", className)}>
      {moving ? (
        <span ref={track} className="inline-flex align-top will-change-transform">
          <span ref={inner} className="inline-block align-top">
            {text}
          </span>
          <span aria-hidden className="inline-block align-top" style={{ paddingLeft: GAP }}>
            {text}
          </span>
        </span>
      ) : (
        <span ref={inner} className="block truncate">
          {text}
        </span>
      )}
    </span>
  );
});
