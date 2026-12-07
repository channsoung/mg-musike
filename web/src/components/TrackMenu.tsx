import {
  ArrowSquareOutIcon,
  BellSimpleIcon,
  ClockCounterClockwiseIcon,
  DownloadSimpleIcon,
  ProhibitIcon,
  EyeIcon,
  EyeSlashIcon,
  HeartIcon,
  InfoIcon,
  ListPlusIcon,
  MicrophoneStageIcon,
  PlayIcon,
  PlaylistIcon,
  QueueIcon,
  RadioIcon,
  ShareNetworkIcon,
  TrashIcon,
  UserCircleIcon,
  VinylRecordIcon,
  XIcon,
} from "@phosphor-icons/react";
import { AnimatePresence, motion, useDragControls } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MD, useMediaQuery } from "../hooks/useMediaQuery";
import { useT } from "../i18n";
import { cn } from "../lib/format";
import { usePlayer } from "../player/player";
import { useNavigate } from "react-router";
import { paths } from "../lib/routes";
import { linksOf } from "../lib/links";
import type { FollowedChannel, Track, TrackLinks } from "../lib/types";
import { channelOf } from "../stores/channels";
import { useDownloads, useDownloadState } from "../stores/downloads";
import { useLibrary } from "../stores/library";
import { toast, useUi } from "../stores/ui";
import { Artwork } from "./Artwork";
import { ProgressRing } from "./DownloadControls";
import { Marquee } from "./Marquee";
import { useListenTime, useTrackStats } from "./TrackDetails";

/** Under the title in the phone menu: "4 plays · 12 min listened", once there's anything to say. */
function StatsLine({ id }: { id: string }) {
  const t = useT();
  const listenTime = useListenTime();
  const { plays, seconds } = useTrackStats(id);
  if (!plays && seconds < 60) return null;
  return (
    <p className="truncate text-xs text-fg-3 tabular-nums">
      {[plays ? t.trackMenu.playsShort(plays) : "", seconds >= 60 ? t.trackMenu.listenedShort(listenTime(seconds)) : ""].filter(Boolean).join(" · ")}
    </p>
  );
}

/** "Don't recommend": the song's artist, or the video's channel, out of radio, mixes and charts. */
function BlockItem({ track, done }: { track: Track; done: () => void }) {
  const t = useT();
  const block = useLibrary((s) => s.block);
  const kind = track.kind === "video" ? "channel" : "artist";
  if (!track.artist) return null;
  return (
    <Item
      icon={<ProhibitIcon size={18} />}
      onClick={() => {
        block(track, kind);
        done();
      }}
    >
      {kind === "channel" ? t.blocked.channel : t.blocked.artist}
    </Item>
  );
}

/** Videos: mark as watched (the full red bar) or unwatched (forgets how far it got), as on YouTube. */
function WatchedItem({ track, done }: { track: Track; done: () => void }) {
  const t = useT();
  const watched = useLibrary((s) => {
    const p = s.progress[track.id];
    return p ? p.position >= p.duration : false;
  });
  const started = useLibrary((s) => !!s.progress[track.id]);
  const save = useLibrary((s) => s.saveProgress);
  if (track.kind !== "video") return null;
  return (
    <>
      {!watched && (
        <Item
          icon={<EyeIcon size={18} />}
          onClick={() => {
            const d = useLibrary.getState().progress[track.id]?.duration || track.duration;
            if (d > 0) save(track, d, d);
            done();
          }}
        >
          {t.history.markWatched}
        </Item>
      )}
      {started && (
        <Item
          icon={<EyeSlashIcon size={18} />}
          onClick={() => {
            save(track, -1, 0);
            done();
          }}
        >
          {t.history.markUnwatched}
        </Item>
      )}
    </>
  );
}

function Item({ icon, children, onClick, danger }: { icon: ReactNode; children: ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[15px] transition-colors md:py-2 md:text-sm",
        "hover:bg-surface-3 focus-visible:bg-surface-3",
        danger ? "text-danger" : "text-fg",
      )}
    >
      <span className={cn("shrink-0", danger ? "text-danger" : "text-fg-2")}>{icon}</span>
      {children}
    </button>
  );
}

/** Go to the track's album and artist page (looked up for tracks saved without them). */
function MusicItems({ track, done }: { track: Track; done: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const go = (pick: (l: TrackLinks) => string | null, to: (id: string) => string, missing: string) => () => {
    done();
    void linksOf(track).then((l) => {
      const id = pick(l);
      if (id) navigate(to(id), { state: { name: pick === pickAlbum ? track.album : track.artist } });
      else toast(missing, "error");
    });
  };
  return (
    <>
      <Item icon={<VinylRecordIcon size={18} />} onClick={go(pickAlbum, paths.album, t.trackMenu.noAlbum)}>
        {t.trackMenu.goToAlbum}
      </Item>
      <Item icon={<MicrophoneStageIcon size={18} />} onClick={go(pickArtist, paths.artist, t.trackMenu.noArtist)}>
        {t.trackMenu.goToArtist}
      </Item>
    </>
  );
}

const pickAlbum = (l: TrackLinks) => l.albumId;
const pickArtist = (l: TrackLinks) => l.artistId;

/** Go to the track's channel, and follow or unfollow it. */
function ChannelItems({ track, done }: { track: Track; done: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const following = useLibrary((s) => !!track.channelId && s.channels.some((c) => c.id === track.channelId));
  const withChannel = (fn: (c: FollowedChannel) => void) => () => {
    done();
    void channelOf(track).then((c) => (c ? fn(c) : toast(t.channels.notFound, "error")));
  };
  return (
    <>
      <Item icon={<UserCircleIcon size={18} />} onClick={withChannel((c) => navigate(paths.channel(c.id)))}>
        {t.channels.goToChannel}
      </Item>
      <Item
        icon={<BellSimpleIcon size={18} weight={following ? "fill" : "regular"} className={following ? "text-accent-text" : ""} />}
        onClick={withChannel((c) => void useLibrary.getState().toggleFollow(c))}
      >
        {following ? t.channels.unfollowChannel : t.channels.followChannel}
      </Item>
    </>
  );
}

/** Download, its progress (tap to cancel), or Remove download, by the track's state. */
function DownloadItem({ track, done }: { track: Track; done: () => void }) {
  const t = useT();
  const state = useDownloadState(track.id);
  const { download, pause, resume, cancel, remove } = useDownloads.getState();
  if (state === "done") {
    return (
      <Item icon={<TrashIcon size={18} />} onClick={() => (void remove(track.id), done())}>
        {t.downloads.remove}
      </Item>
    );
  }
  if (state && state.status !== "error") {
    const percent = state.progress === null ? null : Math.round(state.progress * 100);
    const paused = state.status === "paused";
    return (
      <>
        <Item
          icon={<ProgressRing progress={state.progress} glyph={paused ? "play" : "pause"} paused={paused} />}
          onClick={() => ((paused ? resume : pause)(track.id), done())}
        >
          <span className="flex flex-col">
            {paused ? t.downloads.pausedAt(percent) : state.status === "queued" ? t.downloads.queuedShort : t.downloads.downloading(percent)}
            <span className="text-xs text-fg-3">{paused ? t.downloads.resume : t.downloads.pause}</span>
          </span>
        </Item>
        <Item icon={<XIcon size={18} />} onClick={() => (cancel(track.id), done())}>
          {t.downloads.cancel}
        </Item>
      </>
    );
  }
  return (
    <Item icon={<DownloadSimpleIcon size={18} />} onClick={() => (download([track]), done())}>
      {t.downloads.download}
    </Item>
  );
}

export function TrackMenu() {
  const menu = useUi((s) => s.menu);
  const close = useUi((s) => s.closeMenu);
  const openAddToPlaylist = useUi((s) => s.openAddToPlaylist);
  const openDetails = useUi((s) => s.openDetails);
  const isFavorite = useLibrary((s) => (menu ? s.favorites.some((t) => t.id === menu.track.id) : false));
  const isMd = useMediaQuery(MD);
  const canDownload = useDownloads((s) => s.available);
  const box = useRef<HTMLDivElement>(null);
  const t = useT();
  const [pos, setPos] = useState({ left: 0, top: 0 });
  // Phones: pull the sheet down by its top (handle, cover and title) to close it.
  const drag = useDragControls();

  useLayoutEffect(() => {
    if (!menu || !isMd || !box.current) return;
    const { width, height } = box.current.getBoundingClientRect();
    setPos({
      left: Math.min(menu.x, window.innerWidth - width - 12),
      top: menu.y + height > window.innerHeight - 12 ? Math.max(12, menu.y - height) : menu.y,
    });
  }, [menu, isMd]);

  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
    };
  }, [menu, close]);

  const run = (fn: () => void) => () => {
    fn();
    close();
  };

  const content = menu && (
    <div role="menu" aria-label={t.trackMenu.actionsFor(menu.track.title)} data-escape-closes className="flex flex-col">
      <Item icon={<PlayIcon size={18} />} onClick={run(() => usePlayer.getState().playTrack(menu.track))}>
        {t.trackMenu.playNow}
      </Item>
      <Item icon={<QueueIcon size={18} />} onClick={run(() => usePlayer.getState().playNext(menu.track))}>
        {t.trackMenu.playNext}
      </Item>
      <Item icon={<ListPlusIcon size={18} />} onClick={run(() => usePlayer.getState().addToQueue(menu.track))}>
        {t.trackMenu.addToQueue}
      </Item>
      <Item icon={<RadioIcon size={18} />} onClick={run(() => void usePlayer.getState().startRadio(menu.track))}>
        {t.trackMenu.startRadio}
      </Item>
      <div className="mx-3 my-1 h-px bg-line" />
      <Item
        icon={<HeartIcon size={18} weight={isFavorite ? "fill" : "regular"} className={isFavorite ? "text-accent-text" : ""} />}
        onClick={run(() => void useLibrary.getState().toggleFavorite(menu.track))}
      >
        {isFavorite ? t.common.removeFromFavorites : t.common.addToFavorites}
      </Item>
      <Item icon={<PlaylistIcon size={18} />} onClick={() => openAddToPlaylist([menu.track])}>
        {t.trackMenu.addToPlaylist}
      </Item>
      {canDownload && <DownloadItem track={menu.track} done={close} />}
      {menu.playlistId && (
        <Item
          danger
          icon={<TrashIcon size={18} />}
          onClick={run(() => void useLibrary.getState().removeFromPlaylist(menu.playlistId!, menu.track.id))}
        >
          {t.trackMenu.removeFromPlaylist}
        </Item>
      )}
      <WatchedItem track={menu.track} done={close} />
      <BlockItem track={menu.track} done={close} />
      {menu.inHistory && (
        <Item icon={<ClockCounterClockwiseIcon size={18} />} onClick={run(() => useLibrary.getState().removeFromHistory(menu.track.id))}>
          {t.history.remove}
        </Item>
      )}
      <div className="mx-3 my-1 h-px bg-line" />
      <Item icon={<InfoIcon size={18} />} onClick={() => openDetails(menu.track)}>
        {t.trackMenu.details}
      </Item>
      <Item icon={<ShareNetworkIcon size={18} />} onClick={() => useUi.getState().openShareCard({ kind: "song", track: menu.track })}>
        {t.shareCard.open}
      </Item>
      <MusicItems track={menu.track} done={close} />
      <ChannelItems track={menu.track} done={close} />
      <Item
        icon={<ArrowSquareOutIcon size={18} />}
        onClick={run(() => window.open(`https://www.youtube.com/watch?v=${menu.track.id}`, "_blank", "noopener"))}
      >
        {t.trackMenu.openYoutube}
      </Item>
    </div>
  );

  return createPortal(
    <AnimatePresence>
      {menu && (
        <div className="fixed inset-0 z-50" onContextMenu={(e) => e.preventDefault()}>
          <motion.div
            className={cn("absolute inset-0", isMd ? "bg-transparent" : "bg-scrim")}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={close}
          />
          {isMd ? (
            <motion.div
              ref={box}
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              style={pos}
              className="scroll-area absolute max-h-[calc(100dvh-24px)] w-64 origin-top-left overflow-y-auto rounded-2xl border border-line-strong bg-surface-2 p-1.5 shadow-[0_16px_48px_rgb(0_0_0/0.45)]"
            >
              {content}
            </motion.div>
          ) : (
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 420, damping: 40 }}
              drag="y"
              dragListener={false}
              dragControls={drag}
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 1 }}
              onDragEnd={(_, info) => {
                if (info.offset.y > 80 || info.velocity.y > 500) close();
              }}
              // Never taller than the screen under the status bar: on short phones the list scrolls instead of
              // running off the top.
              className="island safe-bottom absolute inset-x-0 bottom-0 flex max-h-[calc(100dvh-env(safe-area-inset-top)-16px)] flex-col rounded-b-none"
            >
              <div className="island-core flex min-h-0 flex-col p-2">
                <div className="touch-none" onPointerDown={(e) => drag.start(e)}>
                <div className="mx-auto mt-1 mb-2 h-1 w-9 rounded-full bg-surface-4" />
                <div className="flex items-center gap-3 px-3 pb-3">
                  <Artwork src={menu.track.thumb} className="size-12 rounded-[10px]" />
                  <div className="min-w-0">
                    <Marquee text={menu.track.title} className="font-medium" />
                    <p className="truncate text-sm text-fg-2">{menu.track.artist}</p>
                    <StatsLine id={menu.track.id} />
                  </div>
                </div>
                </div>
                <div className="mx-3 mb-1 h-px bg-line" />
                <div className="scroll-area min-h-0 overflow-y-auto overscroll-contain">{content}</div>
              </div>
            </motion.div>
          )}
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
