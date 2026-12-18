import {
  CaretDownIcon,
  InfoIcon,
  MagnifyingGlassIcon,
  MicrophoneStageIcon,
  PlayIcon,
  QueueIcon,
  RadioIcon,
  VideoCameraSlashIcon,
  XIcon,
} from "@phosphor-icons/react";
import { animate, AnimatePresence, motion, useDragControls, useMotionValue, usePresence, useReducedMotion, useTransform } from "motion/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";
import { useT } from "../i18n";
import { cn } from "../lib/format";
import { nativeVideo, pictureSource } from "../lib/api";
import { linksOf } from "../lib/links";
import { useLook } from "../stores/look";
import { usePicture } from "../stores/picture";
import { SyncedVideo } from "./SyncedVideo";
import { paths } from "../lib/routes";
import { toast } from "../stores/ui";
import type { Track } from "../lib/types";
import { selectCurrent, usePlayer, useStatusText } from "../player/player";
import { useUi, type PanelTab } from "../stores/ui";
import { Artwork } from "./Artwork";
import { Marquee } from "./Marquee";
import { FavoriteButton, ModeSwitch, Scrubber, Transport } from "./Controls";
import { Description, DescriptionPage } from "./Description";
import { DoubleTapSeek } from "./DoubleTapSeek";
import { useKeepScreenOn } from "../hooks/useKeepScreenOn";
import { DownloadButton } from "./DownloadControls";
import { IconButton } from "./IconButton";
import { LyricPreview, LyricsView } from "./Lyrics";
import { PlayerExtras } from "./PlayerExtras";
import { QueueList } from "./Queue";
import { SLOT, VideoSlot } from "./Video";

/**
 * "Show video" on the iPhone: the video's thumbnail with a Watch button. The audio pauses while the video plays full
 * screen and carries on from wherever it was closed.
 */
function WatchVideo({ track }: { track: Track }) {
  const t = useT();
  const watch = () => {
    if (!nativeVideo) return;
    const player = usePlayer.getState();
    const wasPlaying = player.status === "playing" || player.status === "loading";
    if (wasPlaying) player.toggle();
    nativeVideo(track, player.position, (position, failed) => {
      const now = usePlayer.getState();
      if (failed) toast(t.player.pictureFailed, "error");
      else if (position > 0) now.seek(position);
      if (wasPlaying && usePlayer.getState().status !== "playing") usePlayer.getState().toggle();
    });
  };
  return (
    <button
      type="button"
      onClick={watch}
      aria-label={t.player.watchVideo}
      className="group relative block aspect-video w-full overflow-hidden rounded-[16px] bg-black"
    >
      <Artwork src={track.art} fallback={track.thumb} className="size-full opacity-80 transition-opacity group-hover:opacity-100" iconSize={40} />
      <span className="absolute inset-0 grid place-items-center">
        <span className="flex items-center gap-2 rounded-full bg-black/65 py-2.5 pr-5 pl-4 text-sm font-semibold text-white backdrop-blur-md">
          <PlayIcon size={20} weight="fill" /> {t.player.watchVideo}
        </span>
      </span>
    </button>
  );
}

/**
 * Artwork or the live video, with a soft ambient glow from the cover behind it. `fit`: sized to the room its
 * `.stage-fit` parent has left (the phone player, where the controls under it come first).
 */
function Stage({ track, slot, className, fit = false }: { track: Track; slot: number; className?: string; fit?: boolean }) {
  const t = useT();
  const showsVideo = usePlayer((s) => s.mediaKind === "video");
  const aspect = usePlayer((s) => s.videoAspect);
  // In Video mode on a song: say we're looking for its clip, or that it has none.
  const note = usePlayer((s) =>
    s.preferVideo ? (s.videoNote ?? (s.statusText === "findingClip" ? s.statusText : null)) : null,
  );
  const showPicture = usePicture((s) => s.show);
  const look = useLook((s) => s.cover);
  const playing = usePlayer((s) => s.status === "playing");
  // Android: "Show video" lays a YouTube video's picture over its sound. Songs keep their cover (their video, when
  // they have one, is a different recording that wouldn't line up with the song).
  if (pictureSource && showPicture && track.kind === "video") {
    return (
      <DoubleTapSeek className={cn(fit && "fit-wide mx-auto w-full")}>
        <SyncedVideo track={track} />
      </DoubleTapSeek>
    );
  }
  // iPhone: the video opens full screen in Apple's own player.
  if (nativeVideo && showPicture && track.kind === "video") return <WatchVideo track={track} />;
  if (showsVideo) {
    const portrait = aspect < 1;
    return (
      <div className="flex w-full justify-center">
        <VideoSlot
          priority={slot}
          expandable
          className={cn("rounded-[16px]", portrait ? (fit ? "fit-tall" : "h-[min(52dvh,560px)]") : cn("w-full", fit && "fit-wide"))}
          style={{ aspectRatio: Math.min(16 / 9, Math.max(9 / 16, aspect)) }}
        />
      </div>
    );
  }
  return (
    <DoubleTapSeek className={cn("mx-auto aspect-square w-full", fit && "fit-square", className)}>
      <img
        src={track.thumb || undefined}
        alt=""
        aria-hidden="true"
        className={cn(
          "absolute inset-[8%] h-[84%] w-[84%] scale-110 rounded-full object-cover blur-3xl",
          look === "glow" ? cn("opacity-80", playing && "cover-glow-live") : "opacity-50",
        )}
      />
      {look === "vinyl" ? (
        <div className={cn("vinyl relative size-full rounded-full shadow-[0_24px_60px_rgb(0_0_0/0.5)]", playing && "vinyl-live")}>
          {/* The label: placed by this wrapper, since Artwork's own box is `relative` and would win over `absolute`. */}
          <span className="absolute inset-[30%] overflow-hidden rounded-full ring-4 ring-black/60">
            <Artwork src={track.art} fallback={track.thumb} alt={t.nowPlaying.coverOf(track.title)} iconSize={40} eager className="size-full rounded-full" />
          </span>
          <span aria-hidden="true" className="absolute top-1/2 left-1/2 size-[4%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-bg ring-1 ring-black/50" />
        </div>
      ) : (
        <Artwork
          src={track.art}
          fallback={track.thumb}
          alt={t.nowPlaying.coverOf(track.title)}
          iconSize={48}
          eager
          className="relative size-full rounded-[18px] shadow-[0_24px_60px_rgb(0_0_0/0.45)]"
        />
      )}
      {note && (
        <span className="absolute inset-x-3 bottom-3 flex items-center justify-center gap-2 rounded-full bg-black/65 px-3 py-2 text-center text-[13px] font-medium text-white backdrop-blur-md">
          {note === "findingClip" ? (
            <MagnifyingGlassIcon size={16} className="shrink-0" />
          ) : (
            <VideoCameraSlashIcon size={16} className="shrink-0" />
          )}{" "}
          {note === "findingClip" ? t.player.status.findingClip : t.player.noClip}
        </span>
      )}
    </DoubleTapSeek>
  );
}

/** The artist or album name under the title: opens that page (leaving the full-screen player on phones). */
function NameLink({ track, to, children }: { track: Track; to: "artist" | "album"; children: ReactNode }) {
  const navigate = useNavigate();
  const t = useT();
  return (
    <button
      type="button"
      onClick={() =>
        void linksOf(track).then((l) => {
          const id = to === "artist" ? l.artistId : l.albumId;
          if (id) navigate(to === "artist" ? paths.artist(id) : paths.album(id), { state: { name: children } });
          else toast(to === "artist" ? t.trackMenu.noArtist : t.trackMenu.noAlbum, "error");
        })
      }
      className="hover:text-fg hover:underline"
    >
      {children}
    </button>
  );
}

function TrackHeading({ track, large = false }: { track: Track; large?: boolean }) {
  const statusText = useStatusText();
  const status = usePlayer((s) => s.status);
  const openMenu = useUi((s) => s.openMenu);
  return (
    <div className="flex items-center gap-3">
      {/* Right click, or hold on phones: the song's menu. */}
      <div
        className="min-w-0 flex-1"
        onContextMenu={(e) => {
          e.preventDefault();
          openMenu({ track, x: e.clientX, y: e.clientY });
        }}
      >
        <h2 className={cn("font-semibold tracking-tight", large ? "text-[22px] leading-tight" : "text-lg")}>
          <Marquee text={track.title} />
        </h2>
        <p className={cn("truncate", large ? "text-base" : "text-sm", status === "error" ? "text-danger" : "text-fg-2")}>
          {statusText ?? (
            <>
              <NameLink track={track} to="artist">
                {track.artist}
              </NameLink>
              {track.album && (
                <>
                  {" · "}
                  <NameLink track={track} to="album">
                    {track.album}
                  </NameLink>
                </>
              )}
            </>
          )}
        </p>
      </div>
      <div className="-mr-1 flex shrink-0 items-center">
        <DownloadButton track={track} size={large ? "lg" : "md"} />
        <FavoriteButton track={track} size={large ? "lg" : "md"} />
      </div>
    </div>
  );
}

function PanelBody({ tab, slot, onTab }: { tab: PanelTab; slot: number; onTab?: (t: PanelTab) => void }) {
  const track = usePlayer(selectCurrent);
  const startRadio = usePlayer((s) => s.startRadio);
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const t = useT();

  if (tab === "queue") return <QueueList />;
  if (!track) {
    return <p className="px-2 py-16 text-center text-sm text-fg-2">{t.nowPlaying.playSomething}</p>;
  }
  if (tab === "lyrics") return <LyricsView track={track} />;
  const nextUp = queue[index + 1];
  return (
    <div className="flex flex-col gap-5 px-1 pb-4">
      <Stage track={track} slot={slot} />
      {onTab && <LyricPreview track={track} onOpen={() => onTab("lyrics")} className="-my-2 px-1" />}
      <TrackHeading track={track} />
      <ModeSwitch />
      <PlayerExtras />
      <Description track={track} />
      <button
        type="button"
        onClick={() => void startRadio(track)}
        className="flex h-11 items-center justify-center gap-2 rounded-full bg-surface-1 text-sm font-medium ring-1 ring-line transition-colors hover:bg-surface-3 active:scale-[0.98]"
      >
        <RadioIcon size={18} /> {t.nowPlaying.startRadio}
      </button>
      {nextUp && (
        <div className="rounded-[14px] bg-surface-1 p-3 ring-1 ring-line">
          <p className="pb-2 text-xs font-medium text-fg-3">{t.nowPlaying.upNext}</p>
          <div className="flex items-center gap-3">
            <Artwork src={nextUp.thumb} className="size-10 rounded-[8px]" />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{nextUp.title}</p>
              <p className="truncate text-xs text-fg-2">{nextUp.artist}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PanelTabs({ tab, onTab }: { tab: PanelTab; onTab: (t: PanelTab) => void }) {
  const t = useT();
  return (
    <div role="tablist" className="flex gap-1">
      {(
        [
          ["playing", t.nowPlaying.tabPlaying],
          ["lyrics", t.nowPlaying.tabLyrics],
          ["queue", t.nowPlaying.tabQueue],
        ] as const
      ).map(([id, label]) => (
        <button
          key={id}
          role="tab"
          type="button"
          aria-selected={tab === id}
          onClick={() => onTab(id)}
          className={cn(
            "h-9 rounded-full px-4 text-sm font-medium transition-colors",
            tab === id ? "bg-surface-4 text-fg" : "text-fg-2 hover:text-fg",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Docked right column (≥1280px). */
export function SidePanel() {
  const tab = useUi((s) => s.panelTab);
  const openPanel = useUi((s) => s.openPanel);
  const togglePanel = useUi((s) => s.togglePanel);
  const t = useT();
  return (
    <aside className="island hidden w-[360px] shrink-0 xl:flex" aria-label={t.nowPlaying.panel}>
      <div className="island-core flex w-full flex-col overflow-hidden">
        <div className="flex h-16 items-center justify-between px-3">
          <PanelTabs tab={tab} onTab={openPanel} />
          <IconButton label={t.nowPlaying.closePanel} size="sm" onClick={() => togglePanel(tab)}>
            <XIcon size={18} />
          </IconButton>
        </div>
        <div className="scroll-area flex-1 overflow-y-auto px-2">
          <PanelBody tab={tab} slot={SLOT.panel} onTab={openPanel} />
        </div>
      </div>
    </aside>
  );
}

/** Same content as an overlay drawer for tablets and small laptops (768-1279px). */
export function PanelDrawer() {
  const open = useUi((s) => s.drawerOpen);
  const tab = useUi((s) => s.panelTab);
  const openPanel = useUi((s) => s.openPanel);
  const close = useUi((s) => s.closePanel);
  const reduce = useReducedMotion();
  const t = useT();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-40 hidden md:block xl:hidden">
          <motion.div className="absolute inset-0 bg-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close} />
          <motion.aside
            aria-label={t.nowPlaying.panel}
            data-escape-closes
            initial={reduce ? { opacity: 0 } : { x: "105%" }}
            animate={{ x: 0, opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { x: "105%" }}
            transition={{ type: "spring", stiffness: 380, damping: 38 }}
            className="island drawer-top absolute right-2 bottom-2 flex w-[380px] max-w-[calc(100vw-16px)]"
          >
            <div className="island-core flex w-full flex-col overflow-hidden">
              <div className="flex h-16 items-center justify-between px-3">
                <PanelTabs tab={tab} onTab={openPanel} />
                <IconButton label={t.common.close} size="sm" onClick={close}>
                  <XIcon size={18} />
                </IconButton>
              </div>
              <div className="scroll-area flex-1 overflow-y-auto px-2">
                <PanelBody tab={tab} slot={SLOT.panel} onTab={openPanel} />
              </div>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** The cover growing out of the mini player's: a spring, so it settles like something thrown rather than slid. */
const GROW = { type: "spring", stiffness: 260, damping: 30, mass: 0.9 } as const;
/** Closing: the cover shrinks back into the mini player's, a little quicker than it grew. */
const SHRINK = { type: "spring", stiffness: 340, damping: 34, mass: 0.8 } as const;
/** Everything else fades and rises into place a moment behind it. */
const RISE = { duration: 0.34, delay: 0.07, ease: [0.16, 1, 0.3, 1] } as const;

/**
 * The transform that puts the cover (`to`, where it's laid out) over the mini player's (`at`). One `transform` string
 * rather than separate x / y / scale, so the animation runs on the compositor: it stays smooth while the player's
 * content is still being put together on the main thread.
 */
function towards(at: DOMRect, to: DOMRect): string {
  const x = at.left + at.width / 2 - (to.left + to.width / 2);
  const y = at.top + at.height / 2 - (to.top + to.height / 2);
  return `translate3d(${x}px, ${y}px, 0) scale(${at.width / to.width})`;
}

/**
 * The phone player's cover, which on opening starts where the mini player's small cover is (`from`) and grows into
 * place. Measured once it's laid out, then animated with transforms only (no re-layout per frame).
 */
function CoverMorph({
  from,
  onGrown,
  children,
  onPointerDown,
  shrinks,
}: {
  from: DOMRect | null;
  onGrown: () => void;
  children: ReactNode;
  onPointerDown: (e: PointerEvent) => void;
  /** Asked as the player closes: whether the cover flies back into the mini player (else the sheet slides away). */
  shrinks: () => boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  // Closing (the player leaving): the cover flies back into the mini player's cover, as it grew out of it, while the
  // rest of the player fades. The player waits for it (usePresence) before it's removed.
  const [isPresent, safeToRemove] = usePresence();
  useEffect(() => {
    if (isPresent) return;
    const el = box.current;
    const mini = document.querySelector("[data-mini-cover]")?.getBoundingClientRect();
    const cover = (el?.querySelector(".fit-square, .fit-wide, .fit-tall") as HTMLElement | null) ?? el;
    const to = cover?.getBoundingClientRect();
    if (reduce || !shrinks() || !el || !mini?.width || !to?.width) return safeToRemove();
    const frame = el.getBoundingClientRect();
    el.style.transformOrigin = `${to.left - frame.left + to.width / 2}px ${to.top - frame.top + to.height / 2}px`;
    el.style.willChange = "transform";
    const controls = animate(
      el,
      { transform: ["none", towards(mini, to)] },
      SHRINK,
    );
    void controls.then(safeToRemove, safeToRemove);
    return () => controls.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPresent]);
  // A full-screen video must cover the screen, not this box: a size container (and a transform) would hold the
  // video's fixed position inside it, so both go while it's full screen.
  const full = usePicture((s) => s.full);
  useLayoutEffect(() => {
    const el = box.current;
    if (!from || !el) return;
    onGrown();
    // The cover itself (square, or a video's frame) inside the box that gives it room.
    const cover = (el.querySelector(".fit-square, .fit-wide, .fit-tall") as HTMLElement | null) ?? el;
    const to = cover.getBoundingClientRect();
    const frame = el.getBoundingClientRect();
    if (!to.width) return;
    el.style.transformOrigin = `${to.left - frame.left + to.width / 2}px ${to.top - frame.top + to.height / 2}px`;
    el.style.willChange = "transform";
    const controls = animate(el, { transform: [towards(from, to), "none"] }, GROW);
    // Settled: its own layer is no longer needed (a layer kept for nothing costs memory and blurs text on some phones).
    void controls.then(() => (el.style.willChange = ""), () => {});
    return () => controls.stop();
    // Only on opening: the rect is where the mini player's cover was at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div
      ref={box}
      className={cn("relative z-10 flex min-h-[120px] flex-1 touch-none items-center justify-center", !full && "stage-fit")}
      style={full ? { transform: "none" } : undefined}
      // Full screen, a drag on the video mustn't pull the player down with it.
      onPointerDown={full ? undefined : onPointerDown}
    >
      {children}
    </div>
  );
}

/** Full-screen Now Playing for phones. Drag down (or Back) to close. */
export function NowPlayingSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const track = usePlayer(selectCurrent);
  const reduce = useReducedMotion();
  const drag = useDragControls();
  const [view, setView] = useState<"player" | "lyrics" | "about" | "queue">("player");
  const t = useT();
  const hidePlayer = useLook((s) => s.lyricHidePlayer);
  const [browsing, setBrowsing] = useState(false);
  const tucked = hidePlayer && view === "lyrics" && !browsing;
  // Reading along with the lyrics: the screen stays on while the song plays, instead of dimming at the screen timeout.
  const playing = usePlayer((s) => s.status === "playing");
  useKeepScreenOn(open && view === "lyrics" && playing);
  // Opening from the mini player: where its cover is, for the big one to grow out of. Without one (it was swiped
  // away, or motion is reduced) the player slides up as before.
  const from = useMemo(
    () => (open && !reduce ? (document.querySelector("[data-mini-cover]")?.getBoundingClientRect() ?? null) : null),
    [open, reduce],
  );
  // The cover grows only on opening, not each time you come back to it from the lyrics or the queue.
  const grown = useRef<DOMRect | null>(null);
  // Closing from the player view with the mini player there to land in: the cover shrinks into it (CoverMorph) and
  // everything else fades, instead of the whole sheet sliding down.
  // Decided on every render, the closing one included (AnimatePresence hands it to the leaving sheet as `custom`).
  const morphOut = !reduce && view === "player" && !!document.querySelector("[data-mini-cover]");
  const morphRef = useRef(morphOut);
  morphRef.current = morphOut;
  // Whole `transform` strings and opacity, which run on the compositor (separate x / y would run on the main thread).
  const fadeOut = {
    exit: "out",
    variants: { out: (m: boolean) => (m ? { opacity: 0, transform: "translate3d(0, 12px, 0)", transition: { duration: 0.16 } } : {}) },
  };
  const rise = from
    ? {
        initial: { opacity: 0, transform: "translate3d(0, 18px, 0)" },
        animate: { opacity: 1, transform: "translate3d(0, 0px, 0)" },
        transition: RISE,
        ...fadeOut,
      }
    : fadeOut;
  // Pulling the player down: the background thins and the corners round, so it reads as going back into the mini
  // player rather than a page sliding away.
  const pull = useMotionValue(0);
  const backdrop = useTransform(pull, [0, 420], [1, 0.25]);
  const corners = useTransform(pull, [0, 160], [0, 32]);

  return createPortal(
    <AnimatePresence custom={morphOut} onExitComplete={() => setView("player")}>
      {open && track && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={t.nowPlaying.title}
          initial={reduce ? { opacity: 0 } : from ? { y: 0 } : { y: "100%" }}
          animate={{ y: 0, opacity: 1 }}
          custom={morphOut}
          variants={{ out: (m: boolean) => (m ? { opacity: 1, transition: { duration: 0.3 } } : reduce ? { opacity: 0 } : { y: "100%" }) }}
          exit="out"
          transition={{ type: "spring", stiffness: 380, damping: 36 }}
          style={{ y: pull, borderRadius: corners }}
          drag="y"
          dragListener={false}
          dragControls={drag}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 0.9 }}
          onDragEnd={(_, info) => {
            if (info.offset.y > 120 || info.velocity.y > 700) onClose();
          }}
          className="fixed inset-0 z-40 flex flex-col overflow-clip md:hidden"
        >
          {/* The background fades in behind the growing cover (or comes up with the sheet), and out as it shrinks. */}
          <motion.div className="pointer-events-none absolute inset-0" style={{ opacity: backdrop }}>
            <motion.div
              className="absolute inset-0 bg-bg"
              initial={from ? { opacity: 0 } : false}
              animate={{ opacity: 1 }}
              variants={{ out: (m: boolean) => (m ? { opacity: 0, transition: { duration: 0.26, ease: "easeIn" } } : {}) }}
              exit="out"
              transition={{ duration: 0.28, ease: "easeOut" }}
            >
              {/* Blurred once on a layer of its own, so fading it doesn't blur it again on every frame. */}
              <img
                src={track.thumb || undefined}
                alt=""
                aria-hidden="true"
                decoding="async"
                className="absolute inset-0 h-1/2 w-full scale-125 object-cover opacity-25 blur-3xl will-change-transform"
              />
              <div className="absolute inset-0 bg-linear-to-b from-transparent via-bg/70 to-bg" />
            </motion.div>
          </motion.div>

          <div className="overlay-top relative flex min-h-0 flex-1 flex-col px-5">
            <motion.div {...rise} className="flex h-14 touch-none items-center justify-between" onPointerDown={(e) => drag.start(e)}>
              <IconButton label={t.common.close} onClick={onClose} className="-ml-2 text-fg">
                <CaretDownIcon size={24} />
              </IconButton>
              <div className="mx-auto mt-0 h-1 w-10 rounded-full bg-fg-3/50" />
              <div className="-mr-2 flex items-center">
                <IconButton
                  label={view === "about" ? t.nowPlaying.backToPlayer : t.nowPlaying.showDescription}
                  active={view === "about"}
                  onClick={() => setView(view === "about" ? "player" : "about")}
                >
                  <InfoIcon size={22} />
                </IconButton>
                <IconButton
                  label={view === "lyrics" ? t.nowPlaying.backToPlayer : t.nowPlaying.showLyrics}
                  active={view === "lyrics"}
                  onClick={() => setView(view === "lyrics" ? "player" : "lyrics")}
                >
                  <MicrophoneStageIcon size={22} />
                </IconButton>
                <IconButton
                  label={view === "queue" ? t.nowPlaying.backToPlayer : t.nowPlaying.showQueue}
                  active={view === "queue"}
                  onClick={() => setView(view === "queue" ? "player" : "queue")}
                >
                  <QueueIcon size={22} />
                </IconButton>
              </div>
            </motion.div>

            {view === "queue" ? (
              <div className="scroll-area -mx-3 flex-1 overflow-y-auto pb-6">
                <QueueList />
              </div>
            ) : view === "lyrics" || view === "about" ? (
              <div className="flex min-h-0 flex-1 flex-col pb-[calc(16px+env(safe-area-inset-bottom))]">
                {/* What's playing, small, above the words: the cover, title and artist. */}
                <motion.div {...rise} className="flex items-center gap-3 pt-1 pb-2">
                  <Artwork src={track.thumb} className="size-12 shrink-0 rounded-[10px] shadow-[0_6px_18px_rgb(0_0_0/0.35)]" />
                  <div className="min-w-0 flex-1">
                    <Marquee text={track.title} className="text-[15px] font-semibold" />
                    <p className="truncate text-[13px] text-fg-2">{track.artist}</p>
                  </div>
                  <FavoriteButton track={track} size="md" />
                </motion.div>
                <div className="scroll-area lyrics-mask -mx-3 min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-1">
                  {view === "lyrics" ? <LyricsView track={track} large onBrowse={setBrowsing} /> : <DescriptionPage track={track} />}
                </div>
                {/* Hidden in lyrics when that's chosen (Hide player), back while the lyrics are scrolled by hand. */}
                <motion.div
                  initial={false}
                  animate={tucked ? { height: 0, opacity: 0 } : { height: "auto", opacity: 1 }}
                  transition={{ type: "spring", stiffness: 380, damping: 38 }}
                  className="overflow-hidden"
                  aria-hidden={tucked || undefined}
                  inert={tucked || undefined}
                >
                  <div className="flex flex-col gap-3 pt-3">
                    <Scrubber touch />
                    <Transport big />
                  </div>
                </motion.div>
              </div>
            ) : (
              // The controls keep their full size and the cover (or video) takes whatever height is left, so on short
              // phones the cover gets smaller instead of the buttons at the bottom being cut off. Scrolls only as a
              // last resort, on screens too short even for that.
              // Edge to edge (the page's side padding moved inside), so the cover's glow and the row of chips are only
              // cut off by the screen itself, not by a box 20px in from it.
              <div className="scroll-area -mx-5 flex min-h-0 flex-1 flex-col gap-4 overflow-x-hidden overflow-y-auto px-5 pb-[calc(16px+env(safe-area-inset-bottom))] [@media(max-height:720px)]:gap-3">
                <CoverMorph
                  from={grown.current === from ? null : from}
                  onGrown={() => (grown.current = from)}
                  onPointerDown={(e) => drag.start(e)}
                  shrinks={() => morphRef.current}
                >
                  <Stage track={track} slot={SLOT.sheet} fit />
                </CoverMorph>
                <motion.div {...rise} className="flex shrink-0 flex-col gap-4 [@media(max-height:720px)]:gap-3">
                  <LyricPreview track={track} onOpen={() => setView("lyrics")} className="-mb-2" />
                  <TrackHeading track={track} large />
                  <Scrubber touch />
                  <Transport big />
                  <ModeSwitch className="justify-center" />
                  {/* Centred when they fit; wider than the screen, they slide sideways from edge to edge. */}
                  <div className="no-scrollbar -mx-5 overflow-x-auto px-5">
                    <PlayerExtras className="mx-auto w-max" radio />
                  </div>
                </motion.div>
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
