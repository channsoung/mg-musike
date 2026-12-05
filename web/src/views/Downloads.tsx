import { ArrowCircleDownIcon, PauseIcon, PlayIcon, ShuffleIcon, TrashIcon, WarningCircleIcon, XIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { useShallow } from "zustand/react/shallow";
import { Artwork } from "../components/Artwork";
import { Cover } from "../components/Cover";
import { ProgressRing } from "../components/DownloadControls";
import { IconButton, PlayDisc } from "../components/IconButton";
import { Marquee } from "../components/Marquee";
import { Modal } from "../components/Modal";
import { EmptyState, PageHeader } from "../components/Page";
import { TrackList } from "../components/TrackList";
import { useT } from "../i18n";
import { shuffled } from "../lib/format";
import { paths } from "../lib/routes";
import type { Track } from "../lib/types";
import { usePlayer } from "../player/player";
import { formatBytes, useDownloads, type Pending } from "../stores/downloads";

/** A download that's waiting, running or failed, with a way to cancel or retry it. */
function PendingRow({ item }: { item: Pending }) {
  const t = useT();
  const { cancel, pause, resume } = useDownloads.getState();
  const percent = item.progress === null ? null : Math.round(item.progress * 100);
  const paused = item.status === "paused";
  return (
    <li className="flex items-center gap-1 rounded-xl py-1.5 pr-1 pl-2">
      <Artwork src={item.track.thumb} className="mr-2 size-11 rounded-[10px]" />
      <div className="min-w-0 flex-1">
        <Marquee text={item.track.title} active={false} className="text-[15px] leading-tight font-medium" />
        <p className="mt-0.5 flex items-center gap-1.5 text-[13px] text-fg-2">
          {item.status === "error" ? (
            <>
              <WarningCircleIcon size={14} className="text-danger" /> {t.downloads.failed(item.track.title)}
            </>
          ) : (
            <>
              <ProgressRing progress={item.progress} size={13} paused={paused} />
              {paused ? t.downloads.pausedAt(percent) : item.status === "queued" ? t.downloads.queuedShort : t.downloads.downloading(percent)}
            </>
          )}
        </p>
      </div>
      {item.status === "error" ? (
        <IconButton label={t.downloads.download} onClick={() => resume(item.track.id)}>
          <ArrowCircleDownIcon size={20} />
        </IconButton>
      ) : paused ? (
        <IconButton label={t.downloads.resume} onClick={() => resume(item.track.id)} className="text-accent-text">
          <PlayIcon size={18} weight="fill" />
        </IconButton>
      ) : (
        <IconButton label={t.downloads.pause} onClick={() => pause(item.track.id)}>
          <PauseIcon size={18} weight="fill" />
        </IconButton>
      )}
      <IconButton label={t.downloads.cancel} onClick={() => cancel(item.track.id)}>
        <XIcon size={18} />
      </IconButton>
    </li>
  );
}

/** Everything saved on this phone: plays with no connection. */
export default function Downloads() {
  const t = useT();
  const { entries, pending, ready, removeAll } = useDownloads(
    useShallow((s) => ({ entries: s.entries, pending: s.pending, ready: s.ready, removeAll: s.removeAll })),
  );
  const playList = usePlayer((s) => s.playList);
  const toggle = usePlayer((s) => s.toggle);
  const queue = usePlayer((s) => s.queue);
  const status = usePlayer((s) => s.status);
  const [confirm, setConfirm] = useState(false);

  // Newest first, with the saved cover so the list looks right offline.
  const list = useMemo(() => Object.values(entries).sort((a, b) => b.at - a.at), [entries]);
  const tracks: Track[] = useMemo(
    () => list.map((e) => (e.artSrc ? { ...e.track, thumb: e.artSrc, art: e.artSrc } : e.track)),
    [list],
  );
  const size = list.reduce((sum, e) => sum + e.size, 0);
  const waiting = Object.values(pending);

  const isThisPlaying = tracks.length > 0 && queue.length === tracks.length && queue.every((q) => tracks.some((x) => x.id === q.id));
  const playing = isThisPlaying && (status === "playing" || status === "loading");

  return (
    <div className="pb-8">
      <PageHeader title={t.downloads.title} mobileOnly />

      <div className="relative">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 -top-20 h-72 bg-linear-to-b from-accent-soft to-transparent" />
        <div className="relative flex flex-col items-center gap-5 px-4 pt-2 pb-6 md:flex-row md:items-end md:gap-6 md:px-6 md:pt-10">
          <Cover kind="downloads" tracks={[]} iconSize={64} className="size-44 shrink-0 rounded-[18px] shadow-[0_24px_60px_rgb(0_0_0/0.4)] md:size-52" />
          <div className="flex min-w-0 flex-col items-center gap-2 text-center md:items-start md:text-left">
            <span className="hidden text-xs font-medium text-fg-2 md:block">{t.downloads.label}</span>
            <h1 className="text-[28px] leading-[1.1] font-bold tracking-tight md:text-5xl lg:text-6xl">{t.downloads.title}</h1>
            <p className="font-mono text-[13px] text-fg-2">{t.downloads.sub(list.length, formatBytes(size))}</p>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 px-4 pb-4 md:px-6">
        <PlayDisc
          label={playing ? t.common.pause : t.common.playX(t.downloads.title)}
          px={56}
          disabled={!tracks.length}
          onClick={() => (isThisPlaying ? toggle() : playList(tracks, 0))}
        >
          {playing ? <PauseIcon size={24} weight="fill" /> : <PlayIcon size={24} weight="fill" />}
        </PlayDisc>
        <IconButton label={t.collection.shuffle} size="lg" disabled={!tracks.length} onClick={() => playList(shuffled(tracks), 0)}>
          <ShuffleIcon size={24} />
        </IconButton>
        <span className="flex-1" />
        {list.length > 0 && (
          <IconButton label={t.downloads.removeAll} size="lg" onClick={() => setConfirm(true)}>
            <TrashIcon size={22} />
          </IconButton>
        )}
      </div>

      {waiting.length > 0 && (
        <ul className="flex flex-col px-2 pb-3 md:px-3">
          {waiting.map((item) => (
            <PendingRow key={item.track.id} item={item} />
          ))}
        </ul>
      )}

      <div className="px-2 md:px-3">
        {tracks.length > 0 ? (
          <TrackList tracks={tracks} showAlbum />
        ) : (
          ready &&
          !waiting.length && (
            <EmptyState
              icon={<ArrowCircleDownIcon size={28} />}
              title={t.downloads.empty}
              body={t.downloads.emptyBody}
              action={
                <Link to={paths.library} className="mt-2 h-11 rounded-full bg-surface-3 px-6 text-sm leading-[44px] font-medium">
                  {t.collection.goToLibrary}
                </Link>
              }
            />
          )
        )}
      </div>

      <Modal open={confirm} onClose={() => setConfirm(false)} title={t.downloads.removeAllTitle}>
        <p className="text-sm text-fg-2">{t.downloads.removeAllBody(list.length, formatBytes(size))}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => setConfirm(false)} className="h-11 rounded-full px-5 text-sm font-medium text-fg-2 hover:text-fg">
            {t.common.cancel}
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirm(false);
              void removeAll();
            }}
            className="h-11 rounded-full bg-danger px-6 text-sm font-semibold text-white"
          >
            {t.collection.delete}
          </button>
        </div>
      </Modal>
    </div>
  );
}
