import { ArrowClockwiseIcon, ArrowCounterClockwiseIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useRef, useState, type MouseEvent, type ReactNode } from "react";
import { cn } from "../lib/format";
import { usePlayer } from "../player/player";

const DOUBLE_TAP_MS = 320;
/** After a double tap, each further tap on the same side jumps again (like YouTube's), for this long. */
const STREAK_MS = 700;

/**
 * Double-tap the left half to jump back, the right half to jump ahead (by the length set in Settings). A tap more right
 * after keeps jumping; the jumped total shows on that side.
 */
export function DoubleTapSeek({ children, className }: { children: ReactNode; className?: string }) {
  const skipBy = usePlayer((s) => s.skipBy);
  const seconds = usePlayer((s) => s.skipSeconds);
  const last = useRef({ at: 0, side: 0, streakUntil: 0 });
  const [flash, setFlash] = useState<{ side: 1 | -1; total: number; key: number } | null>(null);
  const hide = useRef<ReturnType<typeof setTimeout>>(undefined);

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const side: 1 | -1 = e.clientX - box.left < box.width / 2 ? -1 : 1;
    const now = performance.now();
    const l = last.current;
    const jump = (now < l.streakUntil && side === l.side) || (now - l.at < DOUBLE_TAP_MS && side === l.side);
    if (!jump) {
      last.current = { at: now, side, streakUntil: 0 };
      return;
    }
    skipBy(side);
    const continuing = now < l.streakUntil && flash?.side === side;
    setFlash({ side, total: continuing ? flash.total + seconds : seconds, key: now });
    last.current = { at: 0, side, streakUntil: now + STREAK_MS };
    clearTimeout(hide.current);
    hide.current = setTimeout(() => setFlash(null), STREAK_MS + 100);
  };

  return (
    <div className={cn("relative", className)} onClick={onClick}>
      {children}
      <AnimatePresence>
        {flash && (
          <motion.span
            key={flash.side}
            aria-hidden
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className={cn(
              "pointer-events-none absolute inset-y-0 flex w-1/2 flex-col items-center justify-center gap-1 bg-black/35 text-white",
              flash.side < 0 ? "left-0 rounded-l-[18px]" : "right-0 rounded-r-[18px]",
            )}
          >
            <motion.span key={flash.key} initial={{ scale: 0.8 }} animate={{ scale: 1 }} className="flex flex-col items-center gap-1">
              {flash.side < 0 ? <ArrowCounterClockwiseIcon size={34} weight="bold" /> : <ArrowClockwiseIcon size={34} weight="bold" />}
              <span className="font-mono text-sm font-semibold">{flash.side < 0 ? "−" : "+"}{flash.total}s</span>
            </motion.span>
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}
