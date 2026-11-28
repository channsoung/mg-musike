import { ArrowsClockwiseIcon, CloudCheckIcon, CloudSlashIcon, SignOutIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useEffect, useState, type FormEvent } from "react";
import { useShallow } from "zustand/react/shallow";
import { useT } from "../i18n";
import { cn } from "../lib/format";
import { useSync } from "../stores/sync";
import { toast } from "../stores/ui";

/** "3 min ago", from a time in ms; refreshed by the caller. */
function ago(at: number, t: ReturnType<typeof useT>): string {
  const minutes = Math.floor((Date.now() - at) / 60_000);
  return minutes < 1 ? t.sync.justNow : t.sync.minutesAgo(minutes);
}

/** Settings → Account & sync: sign in once per device and the library follows you everywhere. */
export function SyncSection() {
  const t = useT();
  const s = useSync(useShallow((x) => ({ email: x.email, status: x.status, error: x.error, syncedAt: x.syncedAt })));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"in" | "up" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [, tick] = useState(0);

  // Keep "synced 3 min ago" current while the dialog is open.
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);

  const submit = async (e: FormEvent, mode: "in" | "up") => {
    e.preventDefault();
    if (!email.trim() || password.length < 6) {
      setNotice(t.sync.needDetails);
      return;
    }
    setBusy(mode);
    setNotice(null);
    try {
      if (mode === "in") {
        await useSync.getState().signIn(email, password);
        toast(t.sync.signedIn);
      } else {
        const result = await useSync.getState().signUp(email, password);
        if (result === "confirm") setNotice(t.sync.confirmEmail(email.trim()));
        else toast(t.sync.signedIn);
      }
      setPassword("");
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const field =
    "h-11 w-full rounded-[12px] border border-line-strong bg-surface-2 px-3.5 text-[15px] placeholder:text-fg-3 focus:border-accent focus:outline-none";

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xs font-medium text-fg-3">{t.sync.title}</h3>
      <div className="flex flex-col gap-3 rounded-[16px] bg-surface-1 p-4 ring-1 ring-line">
        {s.email ? (
          <>
            <div className="flex items-start gap-3">
              <span className={cn("mt-0.5 shrink-0", s.status === "error" ? "text-danger" : "text-accent-text")}>
                {s.status === "error" ? <WarningCircleIcon size={22} /> : <CloudCheckIcon size={22} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{s.email}</p>
                <p className={cn("text-xs", s.status === "error" ? "text-danger" : "text-fg-2")}>
                  {s.status === "syncing"
                    ? t.sync.syncing
                    : s.status === "error"
                      ? `${t.sync.failed}: ${s.error ?? ""}`
                      : s.syncedAt
                        ? t.sync.syncedAt(ago(s.syncedAt, t))
                        : t.sync.ready}
                </p>
              </div>
            </div>
            <p className="text-xs text-fg-3">{t.sync.whatSyncs}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={s.status === "syncing"}
                onClick={() => void useSync.getState().syncNow()}
                className="flex h-10 items-center gap-1.5 rounded-full bg-surface-3 px-4 text-sm font-medium hover:bg-surface-4 disabled:opacity-50"
              >
                <ArrowsClockwiseIcon size={16} className={cn(s.status === "syncing" && "animate-spin")} /> {t.sync.syncNow}
              </button>
              <button
                type="button"
                onClick={() => void useSync.getState().signOut().then(() => toast(t.sync.signedOut))}
                className="flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-medium text-fg-2 hover:bg-surface-3 hover:text-fg"
              >
                <SignOutIcon size={16} /> {t.sync.signOut}
              </button>
            </div>
          </>
        ) : (
          <form className="flex flex-col gap-2.5" onSubmit={(e) => void submit(e, "in")}>
            <div className="flex items-start gap-3 pb-1">
              <CloudSlashIcon size={22} className="mt-0.5 shrink-0 text-fg-2" />
              <p className="text-sm text-fg-2">{t.sync.pitch}</p>
            </div>
            <label className="sr-only" htmlFor="sync-email">
              {t.sync.email}
            </label>
            <input
              id="sync-email"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder={t.sync.email}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={field}
            />
            <label className="sr-only" htmlFor="sync-password">
              {t.sync.password}
            </label>
            <input
              id="sync-password"
              type="password"
              autoComplete="current-password"
              placeholder={t.sync.password}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={field}
            />
            {notice && <p className="text-xs text-fg-2">{notice}</p>}
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="submit"
                disabled={busy !== null}
                className="h-10 rounded-full bg-accent px-5 text-sm font-semibold text-accent-ink disabled:opacity-60"
              >
                {busy === "in" ? t.sync.working : t.sync.signIn}
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={(e) => void submit(e, "up")}
                className="h-10 rounded-full bg-surface-3 px-5 text-sm font-medium hover:bg-surface-4 disabled:opacity-60"
              >
                {busy === "up" ? t.sync.working : t.sync.createAccount}
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
