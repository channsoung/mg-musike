import { CheckCircleIcon, ScrollIcon } from "@phosphor-icons/react";
import { useState, type ReactNode } from "react";
import { useT } from "../i18n";
import { useScrobble } from "../stores/scrobble";
import { SwitchRow } from "./CustomizeSection";

const field =
  "h-10 w-full rounded-[10px] border border-line-strong bg-surface-2 px-3 font-mono text-[13px] placeholder:font-sans placeholder:text-fg-3 focus:border-accent focus:outline-none";
const button = "h-9 shrink-0 rounded-full bg-accent px-4 text-[13px] font-semibold text-accent-ink disabled:opacity-50";
const quiet = "h-9 shrink-0 rounded-full bg-surface-3 px-4 text-[13px] font-medium hover:bg-surface-4";

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2.5 rounded-[16px] bg-surface-1 p-3 ring-1 ring-line">
      <p className="text-sm font-semibold">{title}</p>
      {children}
    </div>
  );
}

/** Wraps a call so its error shows under the form instead of being lost. */
function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

function LastfmCard() {
  const t = useT();
  const lastfm = useScrobble((s) => s.lastfm);
  const connect = useScrobble((s) => s.connectLastfm);
  const finish = useScrobble((s) => s.finishLastfm);
  const disconnect = useScrobble((s) => s.disconnectLastfm);
  const [key, setKey] = useState(lastfm?.key ?? "");
  const [secret, setSecret] = useState(lastfm?.secret ?? "");
  const { busy, error, run } = useAction();

  return (
    <Card title="Last.fm">
      {lastfm?.sk ? (
        <div className="flex items-center gap-2">
          <CheckCircleIcon size={18} weight="fill" className="shrink-0 text-accent-text" />
          <span className="min-w-0 flex-1 truncate text-sm">{t.scrobble.connectedAs(lastfm.user ?? "")}</span>
          <button type="button" onClick={disconnect} className={quiet}>
            {t.scrobble.disconnect}
          </button>
        </div>
      ) : lastfm?.token ? (
        <>
          <p className="text-xs text-fg-2">{t.scrobble.approveBody}</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void run(finish)} className={button}>
              {t.scrobble.approved}
            </button>
            <button type="button" onClick={disconnect} className={quiet}>
              {t.common.cancel}
            </button>
          </div>
        </>
      ) : (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => connect(key, secret));
          }}
        >
          <p className="text-xs text-fg-2">
            {t.scrobble.lastfmBody}{" "}
            <a href="https://www.last.fm/api/account/create" target="_blank" rel="noreferrer" className="text-accent-text underline-offset-2 hover:underline">
              last.fm/api/account/create
            </a>
          </p>
          <input value={key} onChange={(e) => setKey(e.target.value)} placeholder={t.scrobble.apiKey} aria-label={t.scrobble.apiKey} autoComplete="off" spellCheck={false} className={field} />
          <input value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={t.scrobble.secret} aria-label={t.scrobble.secret} autoComplete="off" spellCheck={false} className={field} />
          <button type="submit" disabled={busy || key.trim().length !== 32 || secret.trim().length !== 32} className={`${button} self-start`}>
            {t.scrobble.connect}
          </button>
        </form>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}
    </Card>
  );
}

function ListenbrainzCard() {
  const t = useT();
  const lb = useScrobble((s) => s.listenbrainz);
  const connect = useScrobble((s) => s.connectListenbrainz);
  const disconnect = useScrobble((s) => s.disconnectListenbrainz);
  const [token, setToken] = useState("");
  const { busy, error, run } = useAction();
  return (
    <Card title="ListenBrainz">
      {lb ? (
        <div className="flex items-center gap-2">
          <CheckCircleIcon size={18} weight="fill" className="shrink-0 text-accent-text" />
          <span className="min-w-0 flex-1 text-sm">{t.scrobble.connected}</span>
          <button type="button" onClick={disconnect} className={quiet}>
            {t.scrobble.disconnect}
          </button>
        </div>
      ) : (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => connect(token));
          }}
        >
          <p className="text-xs text-fg-2">
            {t.scrobble.listenbrainzBody}{" "}
            <a href="https://listenbrainz.org/settings/" target="_blank" rel="noreferrer" className="text-accent-text underline-offset-2 hover:underline">
              listenbrainz.org/settings
            </a>
          </p>
          <input value={token} onChange={(e) => setToken(e.target.value)} placeholder={t.scrobble.token} aria-label={t.scrobble.token} autoComplete="off" spellCheck={false} className={field} />
          <button type="submit" disabled={busy || token.trim().length < 8} className={`${button} self-start`}>
            {t.scrobble.connect}
          </button>
        </form>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}
    </Card>
  );
}

/** Settings › Scrobbling: Last.fm and ListenBrainz. */
export function ScrobbleSection() {
  const t = useT();
  const videos = useScrobble((s) => s.videos);
  const setVideos = useScrobble((s) => s.setVideos);
  const connected = useScrobble((s) => !!s.lastfm?.sk || !!s.listenbrainz);
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-xs font-medium text-fg-3">
        <ScrollIcon size={14} /> {t.scrobble.title}
      </h3>
      <p className="text-xs text-fg-3">{t.scrobble.body}</p>
      <LastfmCard />
      <ListenbrainzCard />
      {connected && (
        <div className="rounded-[16px] bg-surface-1 ring-1 ring-line">
          <SwitchRow label={t.scrobble.videos} body={t.scrobble.videosBody} checked={videos} onChange={setVideos} />
        </div>
      )}
    </section>
  );
}
