import { App } from "@capacitor/app";
import { Capacitor, registerPlugin, SystemBars, SystemBarsStyle, type PluginListenerHandle } from "@capacitor/core";
import { linkInText } from "../lib/playlistLink";
import { receiveLink } from "../lib/sharedLink";
import { installTvMode } from "../tv/tvMode";

/** MusikeDevicePlugin.java: what kind of device this is, and the links shared to the app. */
export const Device = registerPlugin<{
  info(): Promise<{ tv: boolean }>;
  launchLink(): Promise<{ text?: string | null }>;
  cacheSize(): Promise<{ bytes: number }>;
  clearCache(): Promise<{ freed: number }>;
  immersive(options: { on: boolean; landscape: boolean }): Promise<void>;
  keepScreenOn(options: { on: boolean }): Promise<void>;
  ready(): Promise<void>;
  addListener(event: "link", handler: (data: { text?: string | null }) => void): Promise<PluginListenerHandle>;
  addListener(event: "headphones", handler: (data: { connected: boolean }) => void): Promise<PluginListenerHandle>;
  addListener(event: "volume", handler: (data: { level: number; max: number }) => void): Promise<PluginListenerHandle>;
}>("MusikeDevice");

/** MusikeUpdatePlugin.java: downloads a newer APK and hands it to Android's installer. */
export const Updater = registerPlugin<{
  version(): Promise<{ name: string; code: number }>;
  download(options: { url: string }): Promise<{ path: string }>;
  canInstall(): Promise<{ allowed: boolean }>;
  allowInstalls(): Promise<void>;
  install(): Promise<void>;
  addListener(event: "progress", handler: (data: { received: number; total: number }) => void): Promise<PluginListenerHandle>;
}>("MusikeUpdate");

// How the app fits into Android itself: Android TV, the Back button and the system bars.
if (Capacitor.isNativePlatform()) {
  // Stylesheets tone down effects that are slow in Android's web view (see .bar-blur in styles.css).
  document.documentElement.dataset.native = Capacitor.getPlatform();
  // The launch splash stays until the first screen is drawn (MainActivity): tell it once React has put something on
  // the page and the browser has painted it.
  const root = document.getElementById("root");
  const painted = () => requestAnimationFrame(() => requestAnimationFrame(() => void Device.ready().catch(() => {})));
  if (!root || root.childElementCount) painted();
  else {
    const seen = new MutationObserver(() => {
      if (!root.childElementCount) return;
      seen.disconnect();
      painted();
    });
    seen.observe(root, { childList: true });
  }
  // One APK for phones and TVs: on a TV, switch to the remote-friendly 10-foot UI (web/src/tv).
  void Device.info()
    .then(({ tv }) => {
      if (!tv) return;
      document.documentElement.dataset.tv = "1";
      installTvMode();
    })
    .catch(() => {});

  // A YouTube (or Spotify) link shared to Musike from another app, or opened with it: the app plays or imports it.
  if (Capacitor.getPlatform() === "android") {
    const take = (text?: string | null) => text && receiveLink(linkInText(text));
    void Device.launchLink()
      .then(({ text }) => take(text))
      .catch(() => {});
    void Device.addListener("link", ({ text }) => take(text)).catch(() => {});
  }

  // Back closes what's on top (a dialog, a menu), then goes back through pages, then sends the app to the
  // background, where the music keeps playing.
  void App.addListener("backButton", () => {
    const overlay = [...document.querySelectorAll("[data-escape-closes]")].some((el) => el.getClientRects().length > 0);
    if (overlay) {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      return;
    }
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) window.history.back();
    else void App.minimizeApp();
  });

  // Status and navigation bar icons stay readable in both themes.
  const syncBars = () => {
    const light = document.documentElement.dataset.theme === "light";
    void SystemBars.setStyle({ style: light ? SystemBarsStyle.Light : SystemBarsStyle.Dark });
  };
  syncBars();
  new MutationObserver(syncBars).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
}
