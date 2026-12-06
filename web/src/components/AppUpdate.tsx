import { ArrowSquareOutIcon, ArrowsClockwiseIcon, CheckCircleIcon, DownloadSimpleIcon, RocketLaunchIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { useEffect } from "react";
import { useT } from "../i18n";
import { appUpdater } from "../lib/api";
import { cn } from "../lib/format";
import { useAppUpdate } from "../stores/appUpdate";
import { formatBytes } from "../stores/downloads";
import { Modal } from "./Modal";

/** The main button's look: what the dialog and Settings use to start (or go on with) the update. */
function UpdateButton({ className }: { className?: string }) {
  const t = useT();
  const phase = useAppUpdate((s) => s.phase);
  const progress = useAppUpdate((s) => s.progress);
  const update = useAppUpdate((s) => s.update);
  const allow = useAppUpdate((s) => s.allow);
  const downloading = phase === "downloading";
  const label =
    phase === "downloading"
      ? t.appUpdate.downloading(Math.round(progress * 100))
      : phase === "permission"
        ? t.appUpdate.allow
        : phase === "ready"
          ? t.appUpdate.install
          : phase === "failed"
            ? t.appUpdate.retry
            : t.appUpdate.update;
  return (
    <button
      type="button"
      disabled={downloading}
      onClick={() => void (phase === "permission" ? allow() : update())}
      className={cn(
        "relative flex h-12 items-center justify-center gap-2 overflow-hidden rounded-full bg-accent px-6 font-semibold text-accent-ink transition-transform active:scale-[0.98] disabled:opacity-90",
        className,
      )}
    >
      {/* The download filling the button from the left. */}
      {downloading && <span className="absolute inset-y-0 left-0 bg-black/15 transition-[width] duration-200" style={{ width: `${progress * 100}%` }} />}
      <span className="relative flex items-center gap-2">
        {phase === "permission" ? <ShieldCheckIcon size={20} weight="bold" /> : downloading ? <ArrowsClockwiseIcon size={20} weight="bold" className="animate-spin" /> : <DownloadSimpleIcon size={20} weight="bold" />}
        {label}
      </span>
    </button>
  );
}

/**
 * "A new version is ready": opened when the app finds one on start (once per version, unless asked for again from
 * Settings). Shows what's new, downloads it in the app and opens Android's installer.
 */
export function AppUpdateDialog() {
  const t = useT();
  const open = useAppUpdate((s) => s.open);
  const release = useAppUpdate((s) => s.release);
  const installed = useAppUpdate((s) => s.installed);
  const phase = useAppUpdate((s) => s.phase);
  const error = useAppUpdate((s) => s.error);
  const later = useAppUpdate((s) => s.later);
  const close = useAppUpdate((s) => s.close);
  const check = useAppUpdate((s) => s.check);

  // Looked for when the app starts (at most every few hours; see stores/appUpdate.ts), a moment after it's up.
  useEffect(() => {
    if (!appUpdater) return;
    const id = setTimeout(() => void check(), 4000);
    return () => clearTimeout(id);
  }, [check]);

  if (!appUpdater) return null;
  return (
    <Modal open={open && !!release} onClose={phase === "downloading" ? close : later} title={t.appUpdate.title}>
      {release && (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <span className="grid size-12 shrink-0 place-items-center rounded-[14px] bg-accent-soft text-accent-text">
              <RocketLaunchIcon size={24} weight="fill" />
            </span>
            <div className="min-w-0">
              <p className="text-[17px] font-semibold">{t.appUpdate.version(release.version)}</p>
              <p className="text-sm text-fg-2">
                {installed ? t.appUpdate.youHave(installed) : ""}
                {release.size ? ` · ${formatBytes(release.size)}` : ""}
              </p>
            </div>
          </div>

          {release.notes && (
            <div className="selectable max-h-[34dvh] overflow-y-auto rounded-[14px] bg-surface-1 p-3 text-sm leading-relaxed whitespace-pre-wrap text-fg-2">
              {release.notes}
            </div>
          )}

          {phase === "permission" && <p className="text-sm text-fg-2">{t.appUpdate.permissionBody}</p>}
          {phase === "ready" && <p className="text-sm text-fg-2">{t.appUpdate.readyBody}</p>}
          {phase === "failed" && error && <p className="text-sm text-danger">{t.appUpdate.failed(error)}</p>}

          <div className="flex flex-col gap-2">
            <UpdateButton />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={phase === "downloading" ? close : later}
                className="h-10 flex-1 rounded-full bg-surface-2 text-sm font-medium text-fg-2 hover:text-fg"
              >
                {phase === "downloading" ? t.appUpdate.hide : t.appUpdate.later}
              </button>
              <a
                href={release.page}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-surface-2 text-sm font-medium text-fg-2 hover:text-fg"
              >
                <ArrowSquareOutIcon size={15} /> {t.appUpdate.onGitHub}
              </a>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Settings → App updates: the installed version, and a button to look for (or get) a newer one. */
export function AppUpdateSection() {
  const t = useT();
  const phase = useAppUpdate((s) => s.phase);
  const installed = useAppUpdate((s) => s.installed);
  const release = useAppUpdate((s) => s.release);
  const error = useAppUpdate((s) => s.error);
  const check = useAppUpdate((s) => s.check);
  if (!appUpdater) return null;
  const offering = !!release && phase !== "checking" && phase !== "latest";
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-xs font-medium text-fg-3">
        <RocketLaunchIcon size={14} /> {t.appUpdate.section}
      </h3>
      <div className="flex flex-col gap-3 rounded-[16px] bg-surface-1 p-4">
        <div className="flex items-center justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-sm font-medium">Musike {installed ?? __APP_VERSION__}</span>
            <span className={cn("flex items-center gap-1 text-xs", phase === "failed" ? "text-danger" : "text-fg-2")}>
              {phase === "checking"
                ? t.appUpdate.checking
                : phase === "latest"
                  ? (
                      <>
                        <CheckCircleIcon size={13} weight="fill" className="text-accent-text" /> {t.appUpdate.upToDate}
                      </>
                    )
                  : offering
                    ? t.appUpdate.available(release!.version)
                    : phase === "failed"
                      ? t.appUpdate.checkFailed(error ?? "")
                      : t.appUpdate.sectionBody}
            </span>
          </span>
          {!offering && (
            <button
              type="button"
              disabled={phase === "checking"}
              onClick={() => void check(true)}
              className="h-9 shrink-0 rounded-full bg-surface-3 px-4 text-sm font-medium hover:bg-surface-4 disabled:opacity-50"
            >
              {t.appUpdate.check}
            </button>
          )}
        </div>
        {offering && <UpdateButton />}
      </div>
    </section>
  );
}
