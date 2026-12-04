import { CheckIcon } from "@phosphor-icons/react";
import { useState, type ReactNode } from "react";
import { useT } from "../i18n";
import { cn } from "../lib/format";
import { autoQuality, COMMON_QUALITIES, usePicture, type PictureQuality } from "../stores/picture";
import { Modal } from "./Modal";

/** YouTube's marks: 4K from 2160p, HD from 720p. */
export function qualityBadge(q: number): string | null {
  if (q >= 4320) return "8K";
  if (q >= 2160) return "4K";
  if (q >= 720) return "HD";
  return null;
}

function Badge({ q }: { q: number }) {
  const badge = qualityBadge(q);
  if (!badge) return null;
  return <span className="rounded-[4px] bg-accent px-1 py-px text-[9px] leading-none font-bold text-accent-ink">{badge}</span>;
}

/**
 * "Show video"'s quality, as YouTube offers it: Auto, or any quality the video has (2160p/4K, 1440p, 1080p, 720p …
 * 144p). The button shows what's playing; the menu lists only the qualities this video comes in.
 */
export function VideoQualityButton() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const quality = usePicture((s) => s.quality);
  const playing = usePicture((s) => s.playing);
  const available = usePicture((s) => s.available);
  const setQuality = usePicture((s) => s.setQuality);
  const shown = playing ?? (quality === "auto" ? autoQuality() : quality);
  const list = available.length ? available : COMMON_QUALITIES;

  const choose = (q: PictureQuality) => {
    setQuality(q);
    setOpen(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={t.player.pictureQuality(shown)}
        aria-label={t.player.pictureQuality(shown)}
        className="flex h-9 items-center gap-1.5 rounded-full px-3 font-mono text-[12px] font-semibold text-fg-2 ring-1 ring-line transition-colors hover:text-fg"
      >
        {quality === "auto" && <span className="font-sans font-medium">{t.player.qualityAuto}</span>}
        {shown}p
        <Badge q={shown} />
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title={t.player.qualityTitle}>
        <div role="menu" className="flex flex-col">
          <Row selected={quality === "auto"} onClick={() => choose("auto")}>
            <span className="flex flex-col">
              <span>{t.player.qualityAuto}</span>
              <span className="text-xs text-fg-3">{t.player.qualityAutoBody(quality === "auto" && playing ? playing : autoQuality())}</span>
            </span>
          </Row>
          {list.map((q) => (
            <Row key={q} selected={quality === q} onClick={() => choose(q)}>
              <span className="flex items-center gap-2">
                <span className="tabular-nums">{q}p</span>
                <Badge q={q} />
                {q === 1080 && <span className="text-xs text-fg-3">{t.player.fullHd}</span>}
              </span>
            </Row>
          ))}
        </div>
        <p className="px-3 pt-2 text-xs text-fg-3">{t.player.qualityNote}</p>
      </Modal>
    </>
  );
}

function Row({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={selected}
      onClick={onClick}
      className={cn("flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-[15px] hover:bg-surface-3", selected && "text-accent-text")}
    >
      {children}
      {selected && <CheckIcon size={18} weight="bold" className="text-accent-text" />}
    </button>
  );
}
