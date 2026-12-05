import { PlusIcon, UserCircleIcon, YoutubeLogoIcon } from "@phosphor-icons/react";
import { Artwork } from "../components/Artwork";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Cover, type CoverKind } from "../components/Cover";
import { NamePlaylistDialog } from "../components/Dialogs";
import { ImportPlaylistDialog } from "../components/ImportPlaylistDialog";
import { PageHeader } from "../components/Page";
import { useT } from "../i18n";
import { paths } from "../lib/routes";
import type { Track } from "../lib/types";
import { useShallow } from "zustand/react/shallow";
import { formatBytes, useDownloads } from "../stores/downloads";
import { useLibrary } from "../stores/library";
import { SMART_IDS, smartTracks } from "../lib/smart";
import { useMemo } from "react";

function Entry({ to, name, kind, tracks, sub }: { to: string; name: string; kind: CoverKind; tracks: Track[]; sub: string }) {
  return (
    <li>
      <Link
        to={to}
        className="group flex items-center gap-3 rounded-[16px] p-2 transition-colors hover:bg-surface-2 md:flex-col md:items-stretch md:gap-3 md:p-3"
      >
        <Cover
          kind={kind}
          tracks={tracks}
          iconSize={26}
          className="size-16 shrink-0 rounded-[12px] md:aspect-square md:size-auto md:w-full md:rounded-[14px] md:shadow-[0_12px_32px_rgb(0_0_0/0.3)]"
        />
        <span className="min-w-0">
          <span className="block truncate font-medium">{name}</span>
          <span className="block truncate text-sm text-fg-2">{sub}</span>
        </span>
      </Link>
    </li>
  );
}

export default function Library() {
  const { favorites, playlists, history, channels, progress, bookmarks, createPlaylist } = useLibrary();
  const smart = useMemo(
    () => SMART_IDS.map((id) => ({ id, tracks: smartTracks(id, { history, favorites, progress }) })),
    [history, favorites, progress],
  );
  const downloads = useDownloads(useShallow((s) => ({ available: s.available, entries: s.entries })));
  const downloadList = Object.values(downloads.entries);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);

  const navigate = useNavigate();
  const t = useT();

  return (
    <div className="pb-8">
      <PageHeader
        title={t.nav.library}
        actions={
          <>
            <button
              type="button"
              onClick={() => setImporting(true)}
              title={t.importPlaylist.title}
              className="flex h-10 items-center gap-1.5 rounded-full bg-surface-3 pr-4 pl-3 text-sm font-medium transition-transform hover:bg-surface-4 active:scale-[0.97]"
            >
              <YoutubeLogoIcon size={18} /> {t.importPlaylist.button}
            </button>
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="flex h-10 items-center gap-1.5 rounded-full bg-accent pr-4 pl-3 text-sm font-semibold text-accent-ink transition-transform active:scale-[0.97]"
            >
              <PlusIcon size={18} weight="bold" /> <span className="hidden sm:inline">{t.nav.newPlaylist}</span>
              <span className="sm:hidden">{t.library.newShort}</span>
            </button>
          </>
        }
      />
      <ImportPlaylistDialog open={importing} onClose={() => setImporting(false)} />

      <ul className="grid grid-cols-1 gap-1 px-2 pt-2 md:grid-cols-3 md:gap-2 md:px-4 lg:grid-cols-4 2xl:grid-cols-6">
        <Entry to={paths.favorites} name={t.nav.favorites} kind="favorites" tracks={favorites} sub={t.common.tracks(favorites.length)} />
        <Entry to={paths.history} name={t.nav.recentlyPlayed} kind="history" tracks={history} sub={t.common.tracks(history.length)} />
        <Entry to={paths.stats} name={t.stats.title} kind="stats" tracks={[]} sub={t.stats.sub} />
        <Entry to={paths.replay} name={t.replay.title} kind="stats" tracks={[]} sub={t.replay.sub} />
        <Entry to={paths.bookmarks} name={t.bookmarks.title} kind="bookmarks" tracks={[]} sub={t.bookmarks.count(bookmarks.length)} />
        {downloads.available && (
          <Entry
            to={paths.downloads}
            name={t.downloads.title}
            kind="downloads"
            tracks={[]}
            sub={t.downloads.sub(downloadList.length, formatBytes(downloadList.reduce((sum, e) => sum + e.size, 0)))}
          />
        )}
        {playlists.map((p) => (
          <Entry
            key={p.id}
            to={paths.playlist(p.id)}
            name={p.name}
            kind="playlist"
            tracks={p.tracks}
            sub={t.library.playlistSub(p.tracks.length)}
          />
        ))}
      </ul>

      {playlists.length === 0 && (
        <p className="px-4 pt-6 text-sm text-fg-2 md:px-6">
          {t.library.noPlaylists}
        </p>
      )}

      <section className="pt-8">
        <h2 className="px-4 pb-2 text-lg font-semibold tracking-tight md:px-6">{t.smart.sectionTitle}</h2>
        <ul className="grid grid-cols-1 gap-1 px-2 md:grid-cols-3 md:gap-2 md:px-4 lg:grid-cols-4 2xl:grid-cols-6">
          {smart.map((s) => (
            <Entry
              key={s.id}
              to={paths.smart(s.id)}
              name={t.smart[s.id].title}
              kind={s.tracks.length >= 4 ? "playlist" : "smart"}
              tracks={s.tracks}
              sub={t.common.tracks(s.tracks.length)}
            />
          ))}
        </ul>
      </section>

      {channels.length > 0 && (
        <section className="pt-8">
          <h2 className="px-4 pb-2 text-lg font-semibold tracking-tight md:px-6">{t.channels.title}</h2>
          <ul className="no-scrollbar flex gap-4 overflow-x-auto px-4 md:px-6">
            {channels.map((c) => (
              <li key={c.id} className="w-24 shrink-0">
                <Link to={paths.channel(c.id)} className="flex flex-col items-center gap-2 text-center">
                  {c.thumb ? (
                    <Artwork src={c.thumb} className="size-20 rounded-full" />
                  ) : (
                    <span className="grid size-20 place-items-center rounded-full bg-surface-3 text-fg-2">
                      <UserCircleIcon size={36} />
                    </span>
                  )}
                  <span className="line-clamp-2 text-xs font-medium">{c.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <NamePlaylistDialog
        open={creating}
        title={t.nav.newPlaylist}
        action={t.library.create}
        onClose={() => setCreating(false)}
        onSubmit={async (name) => {
          const p = await createPlaylist(name);
          setCreating(false);
          if (p) navigate(paths.playlist(p.id));
        }}
      />
    </div>
  );
}
