import { ShareNetworkIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import { shareImage } from "../lib/api";
import { cn } from "../lib/format";
import { canvasBlob, drawLyricCard, type CardStyle } from "../lib/lyricCard";
import type { Track } from "../lib/types";
import { useAppearance } from "../stores/appearance";
import { toast } from "../stores/ui";
import { Modal } from "./Modal";

/** At most this many lines on one card: it's a quote, not the whole song. */
const MAX_LINES = 4;

/**
 * Pick the lines you love and share them as a picture: the lines over the song's cover, with its title and artist.
 * Opens with the line being sung (when there is one) already picked.
 */
export function LyricCardDialog({ open, onClose, track, lines, start }: { open: boolean; onClose: () => void; track: Track; lines: string[]; start: number }) {
  const t = useT();
  const accent = useAppearance((s) => s.accent);
  const [picked, setPicked] = useState<number[]>([]);
  const [style, setStyle] = useState<CardStyle>("cover");
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (open) setPicked(start >= 0 && lines[start] ? [start] : []);
  }, [open]);

  const chosen = [...picked].sort((a, b) => a - b).map((i) => lines[i]!).filter(Boolean);

  useEffect(() => {
    if (!open || !canvas.current || !chosen.length) return;
    void drawLyricCard(canvas.current, {
      lines: chosen,
      title: track.title,
      artist: track.artist,
      cover: track.art || track.thumb,
      accent,
      style,
      font: getComputedStyle(document.body).fontFamily,
    });
  }, [open, chosen.join("\n"), style, accent, track.id]);

  const toggle = (i: number) =>
    setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : p.length >= MAX_LINES ? p : [...p, i]));

  const share = async () => {
    if (!canvas.current || !chosen.length) return;
    setBusy(true);
    try {
      const blob = await canvasBlob(canvas.current);
      const name = `${track.title.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 40) || "lyrics"}.png`;
      await shareImage(name, blob, `${track.title} · ${track.artist}`);
    } catch (e) {
      toast((e as Error).message || t.lyricCard.failed, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={t.lyricCard.title}>
      <div className="flex flex-col gap-3">
        <div className="relative mx-auto aspect-[4/5] w-full max-w-[280px] overflow-hidden rounded-[14px] bg-surface-2 ring-1 ring-line">
          <canvas ref={canvas} className={cn("size-full", !chosen.length && "hidden")} />
          {!chosen.length && <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-fg-3">{t.lyricCard.pick(MAX_LINES)}</p>}
        </div>

        <div className="flex justify-center gap-2" role="radiogroup" aria-label={t.lyricCard.style}>
          {(["cover", "accent", "dark"] as const).map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={style === s}
              onClick={() => setStyle(s)}
              className={cn(
                "h-8 rounded-full px-3.5 text-[13px] font-medium transition-colors",
                style === s ? "bg-accent text-accent-ink" : "bg-surface-2 text-fg-2 hover:text-fg",
              )}
            >
              {t.lyricCard.styles[s]}
            </button>
          ))}
        </div>

        <ol className="scroll-area -mx-1 flex max-h-[32dvh] flex-col gap-0.5 overflow-y-auto px-1">
          {lines.map((line, i) =>
            line.trim() ? (
              <li key={i}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={picked.includes(i)}
                  onClick={() => toggle(i)}
                  className={cn(
                    "w-full rounded-[10px] px-3 py-2 text-left text-[15px] transition-colors",
                    picked.includes(i) ? "bg-accent-soft font-semibold text-accent-text" : "text-fg-2 hover:bg-surface-3",
                  )}
                >
                  {line}
                </button>
              </li>
            ) : null,
          )}
        </ol>

        <button
          type="button"
          disabled={!chosen.length || busy}
          onClick={() => void share()}
          className="flex h-12 items-center justify-center gap-2 rounded-full bg-accent font-semibold text-accent-ink disabled:opacity-50"
        >
          <ShareNetworkIcon size={20} weight="bold" /> {t.lyricCard.share}
        </button>
      </div>
    </Modal>
  );
}
