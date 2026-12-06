import { create } from "zustand";
import { appUpdater } from "../lib/api";

/**
 * Updating the Android app from inside it. New versions are GitHub releases of the app's repository, each with the
 * signed APK attached (mobile/scripts/publish-release.mjs puts them there). The app looks for one when it starts (at
 * most every few hours) and from Settings; a newer one is offered in a dialog, downloaded in the app, and handed to
 * Android's installer, which asks the user to confirm. Library, settings and downloads stay, as with any update.
 */

/** The repository whose releases are the app's updates. */
export const RELEASES_REPO = "channsoung/mg-musike";
const LATEST = `https://api.github.com/repos/${RELEASES_REPO}/releases/latest`;
/** Looked for on start at most this often. */
const CHECK_EVERY = 6 * 60 * 60 * 1000;
const LAST_CHECK = "musike.update.lastCheck";
const SKIPPED = "musike.update.skipped";

export interface Release {
  version: string;
  /** What's new, as written on the release. */
  notes: string;
  /** The APK's download link. */
  url: string;
  /** The APK's size, in bytes. */
  size: number;
  /** The release's page on GitHub. */
  page: string;
}

type Phase =
  | "idle"
  | "checking"
  | "latest" // Already up to date.
  | "available"
  | "downloading"
  | "permission" // Android hasn't allowed Musike to install apps yet.
  | "ready" // Downloaded: the installer was (or can be) opened.
  | "failed";

interface UpdateState {
  phase: Phase;
  installed: string | null;
  release: Release | null;
  /** 0–1 while downloading. */
  progress: number;
  error: string | null;
  /** The dialog offering the update is open. */
  open: boolean;
  check(manual?: boolean): Promise<void>;
  update(): Promise<void>;
  /** "Allow" in the dialog: opens Android's setting; the install goes on when the user comes back. */
  allow(): Promise<void>;
  /** "Later": closed, and not offered again on start for this version. */
  later(): void;
  close(): void;
}

/** "v2.0.10" → [2, 0, 10]. */
const parts = (v: string) => v.replace(/^v/i, "").split(/[.-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0);
/** Whether `a` is a newer version than `b`. */
export function newer(a: string, b: string) {
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

interface GitHubRelease {
  tag_name: string;
  body?: string | null;
  html_url: string;
  draft?: boolean;
  prerelease?: boolean;
  assets: { name: string; browser_download_url: string; size: number }[];
}

/** The newest release with a signed Android APK, or null. */
async function latestRelease(): Promise<Release | null> {
  const res = await fetch(LATEST, { headers: { Accept: "application/vnd.github+json" }, cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const body = (await res.json()) as GitHubRelease;
  const apk = body.assets.find((a) => /android\.apk$/i.test(a.name) && !/unsigned/i.test(a.name));
  if (!apk || body.draft) return null;
  return { version: body.tag_name.replace(/^v/i, ""), notes: (body.body ?? "").trim(), url: apk.browser_download_url, size: apk.size, page: body.html_url };
}

export const useAppUpdate = create<UpdateState>((set, get) => ({
  phase: "idle",
  installed: null,
  release: null,
  progress: 0,
  error: null,
  open: false,

  async check(manual = false) {
    if (!appUpdater) return;
    const busy = get().phase;
    if (busy === "checking" || busy === "downloading") return;
    if (!manual && Date.now() - Number(localStorage.getItem(LAST_CHECK) ?? 0) < CHECK_EVERY) return;
    set({ phase: "checking", error: null });
    try {
      const [installed, release] = await Promise.all([appUpdater.version(), latestRelease()]);
      localStorage.setItem(LAST_CHECK, String(Date.now()));
      if (!release || !newer(release.version, installed)) {
        set({ phase: "latest", installed, release: null });
        return;
      }
      const skipped = localStorage.getItem(SKIPPED) === release.version;
      set({ phase: "available", installed, release, open: manual || !skipped });
    } catch (e) {
      set({ phase: manual ? "failed" : "idle", error: e instanceof Error ? e.message : String(e) });
    }
  },

  async update() {
    const { release, phase } = get();
    if (!appUpdater || !release || phase === "downloading") return;
    set({ open: true, error: null });
    try {
      if (phase !== "ready" && phase !== "permission") {
        set({ phase: "downloading", progress: 0 });
        await appUpdater.download(release.url, (progress) => set({ progress }));
      }
      if (!(await appUpdater.canInstall())) {
        set({ phase: "permission" });
        return;
      }
      set({ phase: "ready" });
      await appUpdater.install();
    } catch (e) {
      set({ phase: "failed", error: e instanceof Error ? e.message : String(e) });
    }
  },

  async allow() {
    if (!appUpdater) return;
    await appUpdater.allowInstalls();
    // Back from Android's setting: install if it was switched on.
    const back = () => {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", back);
      void get().update();
    };
    document.addEventListener("visibilitychange", back);
  },

  later() {
    const { release } = get();
    if (release) localStorage.setItem(SKIPPED, release.version);
    set({ open: false });
  },

  close() {
    set({ open: false });
  },
}));
