import { ArrowSquareOutIcon, MicrophoneIcon, MicrophoneSlashIcon, MusicNotesIcon, PlayIcon, WarningCircleIcon, XIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useT } from "../i18n";
import { usePlayer } from "../player/player";
import { useIdentify } from "../stores/identify";
import { Artwork } from "./Artwork";
import { TrackList, TrackListSkeleton } from "./TrackList";

/** The listening animation: rings that swell with the sound the microphone hears. */
function Listening() {
  const t = useT();
  const level = useIdentify((s) => s.level);
  const seconds = useIdentify((s) => s.seconds);
  const scale = 1 + Math.min(1, level) * 0.35;
  return (
    <div className="flex flex-col items-center gap-8 text-center">
      <div className="relative grid size-56 place-items-center">
        <span className="absolute inset-0 animate-ping rounded-full bg-accent/15 [animation-duration:2s]" />
        <span
          className="absolute inset-6 rounded-full bg-accent/25 transition-transform duration-150"
          style={{ transform: `scale(${scale})` }}
        />
        <span className="relative grid size-32 place-items-center rounded-full bg-accent text-accent-ink shadow-[0_16px_48px_rgb(0_0_0/0.4)]">
          <MicrophoneIcon size={56} weight="fill" />
        </span>
      </div>
      <div>
        <p className="text-2xl font-bold tracking-tight">{t.identify.listening}</p>
        <p className="mt-2 text-sm text-fg-2">{t.identify.listeningBody}</p>
        <p className="mt-3 font-mono text-xs text-fg-3 tabular-nums">{Math.floor(seconds)}s</p>
      </div>
    </div>
  );
}

function Found() {
  const t = useT();
  const song = useIdentify((s) => s.song)!;
  const matches = useIdentify((s) => s.matches);
  const start = useIdentify((s) => s.start);
  const close = useIdentify((s) => s.close);
  const playList = usePlayer((s) => s.playList);
  const details = [song.album, song.year, song.genre].filter(Boolean).join(" · ");
  return (
    <div className="flex w-full max-w-xl flex-col items-center gap-5">
      <Artwork src={song.cover} className="size-52 rounded-[18px] shadow-[0_24px_60px_rgb(0_0_0/0.45)]" />
      <div className="w-full text-center">
        <p className="text-xs font-medium text-accent-text">{t.identify.found}</p>
        <h2 className="mt-1 text-2xl leading-tight font-bold tracking-tight">{song.title}</h2>
        <p className="mt-1 text-fg-2">{song.artist}</p>
        {details && <p className="mt-1 text-sm text-fg-3">{details}</p>}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <button
          type="button"
          disabled={!matches?.length}
          onClick={() => {
            if (!matches?.length) return;
            playList(matches.slice(0, 1), 0);
            close();
          }}
          className="flex h-11 items-center gap-2 rounded-full bg-accent px-6 text-sm font-semibold text-accent-ink disabled:opacity-50"
        >
          <PlayIcon size={18} weight="fill" /> {t.identify.play}
        </button>
        <button type="button" onClick={start} className="flex h-11 items-center gap-2 rounded-full bg-surface-3 px-5 text-sm font-medium">
          <MicrophoneIcon size={18} /> {t.identify.again}
        </button>
        {song.url && (
          <a
            href={song.url}
            target="_blank"
            rel="noopener"
            className="flex h-11 items-center gap-2 rounded-full px-4 text-sm font-medium text-fg-2 hover:text-fg"
          >
            <ArrowSquareOutIcon size={18} /> Shazam
          </a>
        )}
      </div>
      <div className="w-full">
        <p className="px-2 pb-1 text-sm font-semibold text-fg-2">{t.identify.onYoutube}</p>
        {matches === null ? (
          <TrackListSkeleton rows={2} />
        ) : matches.length ? (
          <div onClickCapture={(e) => (e.target as HTMLElement).closest("button[aria-label]") && setTimeout(close, 0)}>
            <TrackList tracks={matches} header={false} showAlbum={false} />
          </div>
        ) : (
          <p className="px-2 py-3 text-sm text-fg-2">{t.identify.notOnYoutube}</p>
        )}
      </div>
    </div>
  );
}

function Message({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  const t = useT();
  const start = useIdentify((s) => s.start);
  return (
    <div className="flex max-w-sm flex-col items-center gap-4 text-center">
      <span className="grid size-20 place-items-center rounded-full bg-surface-3 text-fg-2">{icon}</span>
      <h2 className="text-xl font-bold tracking-tight">{title}</h2>
      <p className="text-sm text-fg-2">{body}</p>
      <button type="button" onClick={start} className="mt-2 flex h-11 items-center gap-2 rounded-full bg-accent px-6 text-sm font-semibold text-accent-ink">
        <MicrophoneIcon size={18} weight="fill" /> {t.identify.tryAgain}
      </button>
    </div>
  );
}

/** Full screen while listening and for the result; opened from the microphone button in Search. */
export function IdentifyDialog() {
  const t = useT();
  const open = useIdentify((s) => s.open);
  const phase = useIdentify((s) => s.phase);
  const error = useIdentify((s) => s.error);
  const close = useIdentify((s) => s.close);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={t.identify.title}
          data-escape-closes
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className="safe-top safe-bottom fixed inset-0 z-50 overflow-y-auto bg-bg"
        >
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-96 bg-linear-to-b from-accent-soft to-transparent" />
          <div className="relative flex min-h-full flex-col">
            <div className="flex items-center justify-between px-3 pt-2">
              <span className="flex items-center gap-2 px-2 text-sm font-semibold text-fg-2">
                <MusicNotesIcon size={18} /> {t.identify.title}
              </span>
              <button
                type="button"
                onClick={close}
                aria-label={t.common.close}
                className="grid size-11 place-items-center rounded-full text-fg-2 hover:bg-surface-3 hover:text-fg"
              >
                <XIcon size={22} />
              </button>
            </div>
            <div className="flex flex-1 flex-col items-center justify-center px-5 py-8">
              {phase === "listening" && <Listening />}
              {phase === "found" && <Found />}
              {phase === "none" && <Message icon={<MusicNotesIcon size={36} />} title={t.identify.none} body={t.identify.noneBody} />}
              {phase === "denied" && (
                <Message icon={<MicrophoneSlashIcon size={36} />} title={t.identify.denied} body={t.identify.deniedBody} />
              )}
              {phase === "failed" && (
                <Message icon={<WarningCircleIcon size={36} />} title={t.identify.failed} body={error || t.identify.failedBody} />
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
