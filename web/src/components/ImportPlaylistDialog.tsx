import { LinkIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useT } from "../i18n";
import { api } from "../lib/api";
import { playlistFromLink, spotifyFromLink } from "../lib/playlistLink";
import { paths } from "../lib/routes";
import type { ImportedPlaylist } from "../lib/types";
import { useLibrary } from "../stores/library";
import { Artwork } from "./Artwork";
import { Modal } from "./Modal";

type State = { status: "idle" } | { status: "loading" } | { status: "ok"; playlist: ImportedPlaylist } | { status: "error"; message: string };

/**
 * Import a YouTube or YouTube Music playlist from its link: paste it, see what's in it, and it becomes a Musike
 * playlist (a copy: later changes on YouTube don't follow).
 */
export function ImportPlaylistDialog({ open, link: initial = "", onClose }: { open: boolean; link?: string; onClose: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const createPlaylist = useLibrary((s) => s.createPlaylist);
  const [link, setLink] = useState(initial);
  const [state, setState] = useState<State>({ status: "idle" });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setLink(initial);
  }, [open, initial]);

  // Looked up as soon as the link is one: no extra button press.
  const parsed = playlistFromLink(link);
  // A Spotify link: its songs are each found on YouTube Music, which takes a little while.
  const spotify = parsed ? null : spotifyFromLink(link);
  const key = parsed ? `yt:${parsed.id}:${parsed.music}` : spotify ? `sp:${spotify.kind}:${spotify.id}` : null;
  useEffect(() => {
    if (!open || !key) return setState({ status: "idle" });
    const ctrl = new AbortController();
    setState({ status: "loading" });
    (parsed ? api.youtubePlaylist(parsed.id, parsed.music, ctrl.signal) : api.spotifyPlaylist(spotify!.kind, spotify!.id, ctrl.signal))
      .then((playlist) => setState({ status: "ok", playlist }))
      .catch((e: Error) => e.name !== "AbortError" && setState({ status: "error", message: e.message }));
    return () => ctrl.abort();
  }, [open, key]);

  const save = async () => {
    if (state.status !== "ok") return;
    setSaving(true);
    const { playlist } = state;
    const created = await createPlaylist(playlist.title || t.importPlaylist.untitled, playlist.tracks);
    setSaving(false);
    if (!created) return;
    onClose();
    navigate(paths.playlist(created.id));
  };

  return (
    <Modal open={open} onClose={onClose} title={t.importPlaylist.title}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-fg-2">{t.importPlaylist.body}</p>
        <div className="relative">
          <LinkIcon size={18} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-fg-3" />
          <input
            type="url"
            inputMode="url"
            autoComplete="off"
            autoFocus
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder={t.importPlaylist.placeholder}
            aria-label={t.importPlaylist.placeholder}
            className="h-11 w-full rounded-[12px] border border-line-strong bg-surface-2 pr-3 pl-10 text-[15px] placeholder:text-fg-3 focus:border-accent focus:outline-none"
          />
        </div>

        {link.trim() && !key && <p className="text-xs text-fg-2">{t.importPlaylist.notALink}</p>}

        {state.status === "loading" && spotify && <p className="text-xs text-fg-2">{t.importPlaylist.spotifyMatching}</p>}

        {state.status === "loading" && (
          <div className="flex items-center gap-3 rounded-[14px] bg-surface-1 p-3 ring-1 ring-line" aria-busy="true">
            <span className="skeleton size-14 shrink-0 rounded-[10px]" />
            <span className="flex flex-1 flex-col gap-2">
              <span className="skeleton h-4 w-2/3 rounded-full" />
              <span className="skeleton h-3 w-1/3 rounded-full" />
            </span>
          </div>
        )}

        {state.status === "error" && (
          <p className="flex items-start gap-2 text-sm text-danger">
            <WarningCircleIcon size={18} className="mt-0.5 shrink-0" /> {state.message}
          </p>
        )}

        {state.status === "ok" && (
          <div className="flex flex-col gap-2 rounded-[14px] bg-surface-1 p-3 ring-1 ring-line">
            <div className="flex items-center gap-3">
              <Artwork src={state.playlist.tracks[0]?.thumb} className="size-14 shrink-0 rounded-[10px]" />
              <div className="min-w-0">
                <p className="line-clamp-2 font-semibold">{state.playlist.title || t.importPlaylist.untitled}</p>
                <p className="truncate text-xs text-fg-2">
                  {[state.playlist.author, t.common.tracks(state.playlist.tracks.length)].filter(Boolean).join(" · ")}
                </p>
              </div>
            </div>
            <ul className="flex flex-col gap-0.5 pt-1 text-[13px] text-fg-2">
              {state.playlist.tracks.slice(0, 4).map((track) => (
                <li key={track.id} className="truncate">
                  {track.title}
                </li>
              ))}
              {state.playlist.tracks.length > 4 && <li className="text-fg-3">{t.importPlaylist.more(state.playlist.tracks.length - 4)}</li>}
            </ul>
            {spotify && state.playlist.total !== null && state.playlist.total > state.playlist.tracks.length && (
              <p className="text-xs text-fg-3">{t.importPlaylist.spotifyMissing(state.playlist.total - state.playlist.tracks.length)}</p>
            )}
            {/* Only when the 500-track limit cut it short (a few missing ones are private or deleted videos). */}
            {state.playlist.total !== null && state.playlist.tracks.length >= 500 && state.playlist.total > state.playlist.tracks.length && (
              <p className="text-xs text-fg-3">{t.importPlaylist.partial(state.playlist.tracks.length, state.playlist.total)}</p>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="h-11 rounded-full px-5 text-sm font-medium text-fg-2 hover:text-fg">
            {t.common.cancel}
          </button>
          <button
            type="button"
            disabled={state.status !== "ok" || saving}
            onClick={() => void save()}
            className="h-11 rounded-full bg-accent px-6 text-sm font-semibold text-accent-ink disabled:opacity-50"
          >
            {state.status === "ok" ? t.importPlaylist.import(state.playlist.tracks.length) : t.importPlaylist.importShort}
          </button>
        </div>
      </div>
    </Modal>
  );
}
