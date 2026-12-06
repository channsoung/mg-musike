import { MagicWandIcon, PencilSimpleIcon, PlayIcon, PlaylistIcon, ShuffleIcon, TrashIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { SmartEditor } from "../components/SmartEditor";
import { runRules } from "../lib/smartRules";
import { useDownloads } from "../stores/downloads";
import { useSmartLists } from "../stores/smartLists";
import { Cover } from "../components/Cover";
import { IconButton, PlayDisc } from "../components/IconButton";
import { BackButton, EmptyState, PageHeader } from "../components/Page";
import { TrackList } from "../components/TrackList";
import { useT } from "../i18n";
import { shuffled } from "../lib/format";
import { paths } from "../lib/routes";
import { SMART_IDS, smartTracks, type SmartId } from "../lib/smart";
import { usePlayer } from "../player/player";
import { useLibrary } from "../stores/library";

/** One smart playlist: Most played, On repeat, Forgotten favorites, Not finished. */
export default function Smart() {
  const { id = "" } = useParams();
  const t = useT();
  const history = useLibrary((s) => s.history);
  const favorites = useLibrary((s) => s.favorites);
  const progress = useLibrary((s) => s.progress);
  const ready = useLibrary((s) => s.status === "ready");
  const createPlaylist = useLibrary((s) => s.createPlaylist);
  const playList = usePlayer((s) => s.playList);
  const entries = useDownloads((s) => s.entries);
  const custom = useSmartLists((s) => s.lists.find((l) => l.id === id));
  const removeCustom = useSmartLists((s) => s.remove);
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const known = (SMART_IDS as readonly string[]).includes(id);
  const tracks = useMemo(
    () =>
      custom
        ? runRules(custom.rules, { history, favorites, downloads: Object.values(entries).map((e) => e.track) })
        : known
          ? smartTracks(id as SmartId, { history, favorites, progress })
          : [],
    [custom, known, id, history, favorites, progress, entries],
  );
  if (!known && !custom) return <Navigate to={paths.library} replace />;
  const info = custom
    ? { title: custom.name, body: t.smartEditor.body, empty: t.smartEditor.body }
    : t.smart[id as SmartId];

  return (
    <div className="pb-8">
      <PageHeader title={info.title} actions={<BackButton fallback={paths.library} />} />
      <div className="relative">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 -top-20 h-72 bg-linear-to-b from-accent-soft to-transparent" />
        <div className="relative flex flex-col items-center gap-5 px-4 pt-2 pb-6 md:flex-row md:items-end md:gap-6 md:px-6 md:pt-6">
          <Cover kind={tracks.length ? "playlist" : "smart"} tracks={tracks} iconSize={64} className="size-44 shrink-0 rounded-[18px] shadow-[0_24px_60px_rgb(0_0_0/0.4)] md:size-52" />
          <div className="flex min-w-0 flex-col items-center gap-2 text-center md:items-start md:text-left">
            <span className="flex items-center gap-1 text-xs font-medium text-fg-2">
              <MagicWandIcon size={14} /> {t.smart.label}
            </span>
            <h1 className="text-[28px] leading-[1.1] font-bold tracking-tight md:text-5xl">{info.title}</h1>
            <p className="max-w-[46ch] text-sm text-fg-2">{info.body}</p>
            <p className="font-mono text-[13px] text-fg-2">{t.common.tracks(tracks.length)}</p>
          </div>
        </div>
      </div>

      {tracks.length > 0 && (
        <div className="flex items-center gap-2 px-4 pb-4 md:px-6">
          <PlayDisc label={t.common.playX(info.title)} px={56} onClick={() => playList(tracks, 0)}>
            <PlayIcon size={24} weight="fill" />
          </PlayDisc>
          <IconButton label={t.album.shuffle} size="lg" onClick={() => playList(shuffled(tracks), 0)}>
            <ShuffleIcon size={24} />
          </IconButton>
          <button
            type="button"
            onClick={() => void createPlaylist(info.title, tracks)}
            className="ml-1 flex h-11 items-center gap-2 rounded-full bg-surface-3 px-4 text-sm font-medium transition-transform hover:bg-surface-4 active:scale-[0.97]"
          >
            <PlaylistIcon size={18} /> {t.album.saveAsPlaylist}
          </button>
        </div>
      )}
      {custom && (
        <div className="flex items-center gap-2 px-4 pb-4 md:px-6">
          <button type="button" onClick={() => setEditing(true)} className="flex h-9 items-center gap-2 rounded-full bg-surface-2 px-3.5 text-[13px] font-medium hover:bg-surface-3">
            <PencilSimpleIcon size={16} /> {t.smartEditor.edit}
          </button>
          <button
            type="button"
            onClick={() => {
              removeCustom(custom.id);
              navigate(paths.library, { replace: true });
            }}
            className="flex h-9 items-center gap-2 rounded-full bg-surface-2 px-3.5 text-[13px] font-medium text-danger hover:bg-surface-3"
          >
            <TrashIcon size={16} /> {t.smartEditor.delete}
          </button>
          <SmartEditor open={editing} onClose={() => setEditing(false)} editing={custom} />
        </div>
      )}

      {ready && !tracks.length ? (
        <EmptyState icon={<MagicWandIcon size={28} />} title={t.smart.emptyTitle} body={info.empty} />
      ) : (
        <div className="px-2 md:px-3">
          <TrackList tracks={tracks} showAlbum header={false} />
        </div>
      )}
    </div>
  );
}
