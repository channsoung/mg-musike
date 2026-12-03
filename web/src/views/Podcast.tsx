import { MicrophoneIcon, PauseIcon, PlayIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useLocation, useParams } from "react-router";
import { Artwork } from "../components/Artwork";
import { PlayDisc } from "../components/IconButton";
import { BackButton, EmptyState, PageHeader } from "../components/Page";
import { SelectableTrackList } from "../components/Selection";
import { TrackListSkeleton } from "../components/TrackList";
import { useRemote } from "../hooks/useRemote";
import { useT } from "../i18n";
import { api } from "../lib/api";
import { paths } from "../lib/routes";
import type { ImportedPlaylist, PodcastShow } from "../lib/types";
import { usePlayer } from "../player/player";

/**
 * A podcast show: its episodes (a YouTube playlist, read as videos so each remembers how far it was listened and
 * long ones resume). The show's name and cover come along from Home, so the header shows at once.
 */
export default function Podcast() {
  const { id = "" } = useParams();
  const show = (useLocation().state as { show?: PodcastShow } | null)?.show;
  const t = useT();
  const page = useRemote<ImportedPlaylist>(`podcast:${id}`, (signal) => api.youtubePlaylist(id, false, signal));
  const tap = usePlayer((s) => s.tap);
  const playing = usePlayer((s) => s.status === "playing" || s.status === "loading");
  const currentId = usePlayer((s) => s.queue[s.index]?.id);

  const list = page.status === "ok" ? page.data : null;
  const episodes = list?.tracks ?? [];
  const title = show?.title || list?.title || t.podcast.fallbackName;
  const author = show?.author || list?.author || "";
  const thumb = show?.thumb || episodes[0]?.art;
  const firstPlaying = playing && currentId === episodes[0]?.id;

  return (
    <div className="pb-8">
      <PageHeader title={title} actions={<BackButton fallback={paths.home} />} />

      <div className="relative">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 -top-20 h-72 bg-linear-to-b from-accent-soft to-transparent" />
        <div className="relative flex flex-col items-center gap-5 px-4 pt-2 pb-6 md:flex-row md:items-end md:gap-6 md:px-6 md:pt-6">
          {thumb ? (
            <Artwork src={thumb} iconSize={64} className="size-44 shrink-0 rounded-[18px] shadow-[0_24px_60px_rgb(0_0_0/0.4)] md:size-52" />
          ) : (
            <span className="skeleton size-44 shrink-0 rounded-[18px] md:size-52" />
          )}
          <div className="flex min-w-0 flex-col items-center gap-2 text-center md:items-start md:text-left">
            <span className="text-xs font-medium text-fg-2">{t.podcast.kind}</span>
            <h1 className="max-w-full text-[28px] leading-[1.1] font-bold tracking-tight break-words md:text-5xl">{title}</h1>
            {author && <span className="font-medium">{author}</span>}
            {list && <p className="font-mono text-[13px] text-fg-2">{t.podcast.episodes(list.total ?? episodes.length)}</p>}
          </div>
        </div>
      </div>

      {episodes.length > 0 && (
        <div className="flex items-center gap-3 px-4 pb-4 md:px-6">
          <PlayDisc label={firstPlaying ? t.common.pause : t.podcast.playLatest} px={56} onClick={() => tap(episodes, 0)}>
            {firstPlaying ? <PauseIcon size={24} weight="fill" /> : <PlayIcon size={24} weight="fill" />}
          </PlayDisc>
          <span className="text-sm font-medium text-fg-2">{t.podcast.playLatest}</span>
        </div>
      )}

      {page.status === "loading" && <TrackListSkeleton />}

      {page.status === "error" && (
        <EmptyState
          icon={<WarningCircleIcon size={28} />}
          title={t.podcast.openFailed}
          body={page.message}
          action={
            <button type="button" onClick={page.retry} className="mt-2 h-11 rounded-full bg-surface-3 px-6 text-sm font-medium hover:bg-surface-4">
              {t.common.retry}
            </button>
          }
        />
      )}

      {list &&
        (episodes.length ? (
          <SelectableTrackList key={id} tracks={episodes} />
        ) : (
          <EmptyState icon={<MicrophoneIcon size={28} />} title={t.podcast.noEpisodes} body="" />
        ))}
    </div>
  );
}
