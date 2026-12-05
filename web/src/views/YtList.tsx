import { BookmarkSimpleIcon, CheckIcon, PauseIcon, PlayIcon, PlaylistIcon, ShuffleIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useLocation, useParams } from "react-router";
import { Artwork } from "../components/Artwork";
import { PlayDisc } from "../components/IconButton";
import { BackButton, EmptyState, PageHeader } from "../components/Page";
import { SelectableTrackList } from "../components/Selection";
import { TrackListSkeleton } from "../components/TrackList";
import { useRemote } from "../hooks/useRemote";
import { useT } from "../i18n";
import { api } from "../lib/api";
import { withoutBlocked } from "../lib/blocked";
import { paths } from "../lib/routes";
import type { ExplorePlaylist, ImportedPlaylist } from "../lib/types";
import { usePlayer } from "../player/player";
import { useLibrary } from "../stores/library";

/**
 * A YouTube Music playlist read live (a chart, the week's releases): play it, shuffle it, or keep a copy in Library.
 * Its title and cover come along from Explore, so the header shows at once.
 */
export default function YtList() {
  const { id = "" } = useParams();
  const known = (useLocation().state as { list?: ExplorePlaylist } | null)?.list;
  const t = useT();
  const page = useRemote<ImportedPlaylist>(`ytlist:${id}`, (signal) => api.youtubePlaylist(id, true, signal));
  const tap = usePlayer((s) => s.tap);
  const playing = usePlayer((s) => s.status === "playing" || s.status === "loading");
  // The first few ids only: this runs on every player update (position included).
  const queueIds = usePlayer((s) => s.queue.slice(0, 3).map((q) => q.id).join(","));
  const blocked = useLibrary((s) => s.blocked);
  const createPlaylist = useLibrary((s) => s.createPlaylist);
  const [saved, setSaved] = useState(false);

  const list = page.status === "ok" ? page.data : null;
  const tracks = list ? withoutBlocked(list.tracks, blocked) : [];
  const title = known?.title || list?.title || t.ytList.fallbackName;
  const thumb = known?.art || tracks[0]?.art;
  const ours = playing && tracks.length > 0 && queueIds.startsWith(tracks.slice(0, 3).map((x) => x.id).join(","));

  return (
    <div className="pb-8">
      <PageHeader title={title} actions={<BackButton fallback={paths.explore} />} />

      <div className="relative">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 -top-20 h-72 bg-linear-to-b from-accent-soft to-transparent" />
        <div className="relative flex flex-col items-center gap-5 px-4 pt-2 pb-6 md:flex-row md:items-end md:gap-6 md:px-6 md:pt-6">
          {thumb ? (
            <Artwork src={thumb} iconSize={64} className="size-44 shrink-0 rounded-[18px] shadow-[0_24px_60px_rgb(0_0_0/0.4)] md:size-52" />
          ) : (
            <span className="skeleton size-44 shrink-0 rounded-[18px] md:size-52" />
          )}
          <div className="flex min-w-0 flex-col items-center gap-2 text-center md:items-start md:text-left">
            <span className="text-xs font-medium text-fg-2">{t.ytList.kind}</span>
            <h1 className="max-w-full text-[28px] leading-[1.1] font-bold tracking-tight break-words md:text-5xl">{title}</h1>
            {known?.subtitle && <span className="text-sm text-fg-2">{known.subtitle}</span>}
            {list && <p className="font-mono text-[13px] text-fg-2">{t.common.tracks(tracks.length)}</p>}
          </div>
        </div>
      </div>

      {tracks.length > 0 && (
        <div className="flex items-center gap-3 px-4 pb-4 md:px-6">
          <PlayDisc label={ours ? t.common.pause : t.common.play} px={56} onClick={() => tap(tracks, 0)}>
            {ours ? <PauseIcon size={24} weight="fill" /> : <PlayIcon size={24} weight="fill" />}
          </PlayDisc>
          <button
            type="button"
            onClick={() => tap([...tracks].sort(() => Math.random() - 0.5), 0)}
            aria-label={t.collection.shuffle}
            title={t.collection.shuffle}
            className="grid size-11 place-items-center rounded-full bg-surface-3 hover:bg-surface-4"
          >
            <ShuffleIcon size={20} />
          </button>
          <button
            type="button"
            disabled={saved}
            onClick={async () => {
              if (await createPlaylist(title, tracks)) setSaved(true);
            }}
            className="flex h-11 items-center gap-2 rounded-full bg-surface-3 px-4 text-sm font-medium hover:bg-surface-4 disabled:opacity-70"
          >
            {saved ? <CheckIcon size={18} weight="bold" /> : <BookmarkSimpleIcon size={18} />}
            {saved ? t.ytList.saved : t.ytList.save}
          </button>
        </div>
      )}

      {page.status === "loading" && <TrackListSkeleton />}

      {page.status === "error" && (
        <EmptyState
          icon={<WarningCircleIcon size={28} />}
          title={t.ytList.openFailed}
          body={page.message}
          action={
            <button type="button" onClick={page.retry} className="mt-2 h-11 rounded-full bg-surface-3 px-6 text-sm font-medium hover:bg-surface-4">
              {t.common.retry}
            </button>
          }
        />
      )}

      {list &&
        (tracks.length ? (
          <SelectableTrackList key={id} tracks={tracks} />
        ) : (
          <EmptyState icon={<PlaylistIcon size={28} />} title={t.ytList.empty} body="" />
        ))}
    </div>
  );
}
