import { MusicNotesIcon } from "@phosphor-icons/react";
import { useCallback, useState } from "react";
import { cn } from "../lib/format";

interface Props {
  src?: string;
  /** Used when `src` fails, e.g. hq720 thumbnails that do not exist for older videos. */
  fallback?: string;
  alt?: string;
  className?: string;
  iconSize?: number;
  /** Load at once rather than when scrolled near (the big cover in the player, seen as soon as it opens). */
  eager?: boolean;
}

export function Artwork(props: Props) {
  // Keyed by source so a new image starts from a clean loading state, without a reset effect
  // (an effect could run after a cached image already fired onLoad and leave it stuck invisible).
  return <ArtworkImage key={`${props.src ?? ""}|${props.fallback ?? ""}`} {...props} />;
}

/** Whether the browser already holds `src` loaded (an image object for it is complete straight away). */
function isCached(src: string): boolean {
  const probe = new Image();
  probe.src = src;
  return probe.complete && probe.naturalWidth > 0;
}

function ArtworkImage({ src, fallback, alt = "", className, iconSize = 20, eager = false }: Props) {
  const [current, setCurrent] = useState(src || fallback);
  // A big cover fetched ahead (the mini player decodes the player's) shows at once, without fading in mid-animation.
  const [state, setState] = useState<"loading" | "ok" | "error">(() =>
    !(src || fallback) ? "error" : eager && src && isCached(src) ? "ok" : "loading",
  );

  // Images served from cache can be complete before React attaches onLoad.
  const imgRef = useCallback((img: HTMLImageElement | null) => {
    if (img?.complete && img.naturalWidth > 0) setState("ok");
  }, []);

  return (
    <div className={cn("relative shrink-0 overflow-hidden bg-surface-3", className)}>
      {state !== "error" && current && (
        <img
          ref={imgRef}
          src={current}
          alt={alt}
          loading={eager ? "eager" : "lazy"}
          fetchPriority={eager ? "high" : undefined}
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          onLoad={() => setState("ok")}
          onError={() => {
            if (fallback && current !== fallback) setCurrent(fallback);
            else setState("error");
          }}
          className={cn(
            "h-full w-full object-cover transition-opacity duration-300 ease-out-expo",
            state === "ok" ? "opacity-100" : "opacity-0",
          )}
        />
      )}
      {/* While loading, the box's own plain colour stands in: no animated placeholder. Covers further down the page (or
          along a sideways row) only load once scrolled near, so dozens of animated placeholders would run forever,
          and on a phone that kept the page busy redrawing even standing still (73% of the time on the Home page). */}
      {state === "error" && (
        <div className="absolute inset-0 grid place-items-center text-fg-3">
          <MusicNotesIcon size={iconSize} />
        </div>
      )}
    </div>
  );
}
