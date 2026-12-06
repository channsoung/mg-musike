import { ShareNetworkIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { useI18n, useT } from "../i18n";
import { shareImage } from "../lib/api";
import { artistsOf } from "../lib/blocked";
import { cn } from "../lib/format";
import { canvasBlob, type CardStyle } from "../lib/lyricCard";
import { drawShareCard, type ShareCardData } from "../lib/shareCard";
import { useAppearance } from "../stores/appearance";
import { toast, useUi, type ShareTarget } from "../stores/ui";
import { Modal } from "./Modal";

const nameOf = (s: string) => `${s.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 40) || "musike"}.png`;

/** A song, playlist or Replay as a picture to share (lib/shareCard.ts); opened from stores/ui `openShareCard`. */
export function ShareCardDialog() {
  const t = useT();
  const lang = useI18n((s) => s.lang);
  const target = useUi((s) => s.shareCard);
  const close = useUi((s) => s.openShareCard);
  const accent = useAppearance((s) => s.accent);
  const [style, setStyle] = useState<CardStyle>("cover");
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  // Kept while the dialog animates closed.
  const [shown, setShown] = useState<ShareTarget | null>(null);
  useEffect(() => {
    if (target) setShown(target);
  }, [target]);

  const data = (x: ShareTarget): Omit<ShareCardData, "accent" | "style" | "font"> => {
    if (x.kind === "song")
      return {
        layout: "song",
        label: x.track.kind === "video" ? t.shareCard.watching : t.shareCard.listening,
        title: x.track.title,
        subtitle: x.track.artist,
        covers: [x.track.art || x.track.thumb],
      };
    if (x.kind === "playlist") {
      const covers = [...new Set(x.tracks.map((tr) => tr.art || tr.thumb).filter(Boolean))];
      const artists = [...new Set(x.tracks.flatMap((tr) => artistsOf(tr).slice(0, 1)))].slice(0, 3);
      return {
        layout: "playlist",
        label: t.shareCard.playlist,
        title: x.name,
        subtitle: [t.shareCard.songs(x.tracks.length), artists.join(", ")].filter(Boolean).join(" · "),
        covers,
      };
    }
    return {
      layout: "replay",
      label: t.shareCard.replay,
      title: x.period,
      big: new Intl.NumberFormat(lang).format(Math.round(x.minutes)),
      subtitle: t.shareCard.minutes + (x.artists.length ? ` · ${x.artists.slice(0, 3).join(", ")}` : ""),
      rowsTitle: t.shareCard.topSongs,
      rows: x.tracks.slice(0, 5).map((tr) => ({ title: tr.title, artist: tr.artist, cover: tr.art || tr.thumb })),
      covers: x.tracks.slice(0, 1).map((tr) => tr.art || tr.thumb),
    };
  };

  useEffect(() => {
    if (!target || !canvas.current) return;
    void drawShareCard(canvas.current, { ...data(target), accent, style, font: getComputedStyle(document.body).fontFamily });
  }, [target, shown, style, accent, lang]);

  const share = async () => {
    if (!canvas.current || !target) return;
    setBusy(true);
    try {
      const d = data(target);
      await shareImage(nameOf(d.title), await canvasBlob(canvas.current), [d.title, d.layout === "song" ? d.subtitle : ""].filter(Boolean).join(" · "));
    } catch (e) {
      toast((e as Error).message || t.lyricCard.failed, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={!!target} onClose={() => close(null)} title={t.shareCard.title}>
      {shown && (
        <div className="flex flex-col gap-3">
          <div className="relative mx-auto aspect-[4/5] w-full max-w-[300px] overflow-hidden rounded-[14px] bg-surface-2 ring-1 ring-line">
            <canvas ref={canvas} className="size-full" />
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
          <button
            type="button"
            disabled={busy}
            onClick={() => void share()}
            className="flex h-12 items-center justify-center gap-2 rounded-full bg-accent font-semibold text-accent-ink disabled:opacity-50"
          >
            <ShareNetworkIcon size={20} weight="bold" /> {t.lyricCard.share}
          </button>
        </div>
      )}
    </Modal>
  );
}
