import { useAppearance } from "./stores/appearance";
import { MotionConfig } from "motion/react";
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useLook } from "./stores/look";
import { Navigate, Route, Routes, useLocation, useNavigate, useNavigationType } from "react-router";
import { MiniPlayer, TabBar, useShrinkingNav } from "./components/MobileChrome";
import { NowPlayingSheet, PanelDrawer, SidePanel } from "./components/NowPlaying";
import { PlayerBar } from "./components/PlayerBar";
import { Rail } from "./components/Rail";
import { TitleBar } from "./components/TitleBar";
import { desktop } from "./lib/desktop";
import { Toasts } from "./components/Toasts";
import { TrackMenu } from "./components/TrackMenu";
import { TrackDetails } from "./components/TrackDetails";
import { Welcome } from "./components/Welcome";
import { FloatingVideo, Theater } from "./components/Video";
import { MD, useMediaQuery, XL } from "./hooks/useMediaQuery";
import { useShortcuts } from "./hooks/useShortcuts";
import { getT } from "./i18n";
import { capabilities } from "./lib/api";
import { cn } from "./lib/format";
import { legacyRedirect, NOW_PLAYING_HASH, paths } from "./lib/routes";
import { onSharedLink } from "./lib/sharedLink";
import { usePlayer } from "./player/player";
import { useLibrary } from "./stores/library";
import { useDownloads } from "./stores/downloads";
import { useSync } from "./stores/sync";
import { openSettings, useSystem } from "./stores/system";
import { toast, useUi } from "./stores/ui";
import Home from "./views/Home";
import { useIdentify } from "./stores/identify";
import "./stores/listening";
import "./stores/stations";
import "./stores/sponsor";
import "./stores/scrobble";
import "./stores/equalizer";
import "./stores/releases";
import "./stores/device";
import "./stores/discord";
import { AppUpdateDialog } from "./components/AppUpdate";

// Pages other than Home, and the dialogs, load when first needed: a smaller app to start (phones especially).
const Album = lazy(() => import("./views/Album"));
const Artist = lazy(() => import("./views/Artist"));
const BatchSearch = lazy(() => import("./views/BatchSearch"));
const Channel = lazy(() => import("./views/Channel"));
const Collection = lazy(() => import("./views/Collection"));
const History = lazy(() => import("./views/History"));
const Downloads = lazy(() => import("./views/Downloads"));
const Genre = lazy(() => import("./views/Genre"));
const Library = lazy(() => import("./views/Library"));
const Podcast = lazy(() => import("./views/Podcast"));
const Smart = lazy(() => import("./views/Smart"));
const Stats = lazy(() => import("./views/Stats"));
const Bookmarks = lazy(() => import("./views/Bookmarks"));
const Replay = lazy(() => import("./views/Replay"));
const Explore = lazy(() => import("./views/Explore"));
const YtList = lazy(() => import("./views/YtList"));
const Search = lazy(() => import("./views/Search"));
const SettingsDialog = lazy(() => import("./components/SettingsDialog").then((m) => ({ default: m.SettingsDialog })));
const IdentifyDialog = lazy(() => import("./components/IdentifyDialog").then((m) => ({ default: m.IdentifyDialog })));
const AddToPlaylistDialog = lazy(() => import("./components/Dialogs").then((m) => ({ default: m.AddToPlaylistDialog })));
const ShareCardDialog = lazy(() => import("./components/ShareCard").then((m) => ({ default: m.ShareCardDialog })));
const ShortcutsDialog = lazy(() => import("./components/Dialogs").then((m) => ({ default: m.ShortcutsDialog })));

/** Mounts `children` from the first time `open` is true and keeps them (so they can animate closed). */
function OnceOpened({ open, children }: { open: boolean; children: ReactNode }) {
  const [seen, setSeen] = useState(open);
  useEffect(() => {
    if (open) setSeen(true);
  }, [open]);
  return seen || open ? <Suspense fallback={null}>{children}</Suspense> : null;
}

const SHEET_HASH = `#${NOW_PLAYING_HASH}`;

export default function App() {
  const location = useLocation();
  const legacy = legacyRedirect(location.pathname, location.search, location.hash);
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const isMd = useMediaQuery(MD);
  const isXl = useMediaQuery(XL);
  const panelOpen = useUi((s) => s.panelOpen);
  const miniHidden = useUi((s) => s.miniHidden);
  const settingsOpen = useUi((s) => s.settingsOpen);
  const shortcutsOpen = useUi((s) => s.shortcutsOpen);
  const addingToPlaylist = useUi((s) => !!s.addToPlaylist);
  const sharingCard = useUi((s) => !!s.shareCard);
  const identifyOpen = useIdentify((s) => s.open);
  const hasTrack = usePlayer((s) => s.queue.length > 0);
  const loadLibrary = useLibrary((s) => s.load);
  const loadSystem = useSystem((s) => s.load);
  const main = useRef<HTMLElement>(null);
  const floatingNav = useAppearance((s) => s.navStyle === "floating");

  useShortcuts();
  useShrinkingNav(main);

  // A link shared to the app: Search shows it, plays a song or video at once, and offers to import a playlist.
  useEffect(
    () => onSharedLink((link) => navigate(`${paths.search}?${new URLSearchParams({ q: link, play: "1" })}`)),
    [navigate],
  );

  useEffect(() => {
    // The library first, then sync it with the account (when signed in) against what's on this device.
    void loadLibrary().then(() => useSync.getState().init());
    void useDownloads.getState().load();
  }, [loadLibrary]);

  // Check yt-dlp shortly after start and say so once if something needs doing (not on Android: no yt-dlp there).
  useEffect(() => {
    if (!capabilities.engineSettings) return;
    const t = setTimeout(async () => {
      await loadSystem();
      const info = useSystem.getState().info;
      if (!info) return;
      const t = getT();
      if (!info.ytdlp.path) {
        toast(t.toasts.ytdlpMissing, "error", { label: t.common.install, run: openSettings });
        return;
      }
      const latest = info.ytdlp.latest[info.ytdlp.channel];
      if (info.ytdlp.updateAvailable && latest) {
        try {
          if (sessionStorage.getItem("musike:update-notice") === latest) return;
          sessionStorage.setItem("musike:update-notice", latest);
        } catch {
          /* private mode */
        }
        toast(t.toasts.ytdlpUpdate(latest), "info", { label: t.common.update, run: openSettings });
      }
    }, 1500);
    return () => clearTimeout(t);
  }, [loadSystem]);

  // Where each history entry was scrolled to, so Back returns to the same spot (say, deep in a genre's artists).
  const scrollMemo = useRef(new Map<string, number>());
  const entryKey = useRef(location.key);
  useEffect(() => {
    const el = main.current;
    if (!el) return;
    const onScroll = () => scrollMemo.current.set(entryKey.current, el.scrollTop);
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  // New page, back to the top; Back and Forward return to where it was (the sheet hash is not a page change).
  // A layout effect, so the scroll the old page's removal causes is already filed under the new entry.
  useLayoutEffect(() => {
    entryKey.current = location.key;
    const saved = navigationType === "POP" ? scrollMemo.current.get(location.key) : undefined;
    main.current?.scrollTo({ top: 0 });
    // Pages that keep their data (genre, artist) render in full right away, so one frame is enough.
    if (saved) requestAnimationFrame(() => main.current?.scrollTo({ top: saved }));
  }, [location.pathname]);

  const calm = useLook((s) => s.calm);
  const sheetOpen = !isMd && location.hash === SHEET_HASH;
  const closeSheet = () => {
    // Pop the history entry the sheet pushed, so Back and the close button behave the same.
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate({ hash: "" }, { replace: true });
  };

  return (
    <MotionConfig reducedMotion={calm ? "always" : "user"}>
    <div className={cn("grain flex h-dvh flex-col bg-bg md:gap-2 md:p-2", desktop && "md:pt-0")}>
      {desktop && <TitleBar />}
      <div className="flex min-h-0 flex-1 md:gap-2">
        <Rail />
        <main
          ref={main}
          className={cn(
            "scroll-area relative min-w-0 flex-1 overflow-y-auto md:rounded-[20px] md:bg-surface-1 md:ring-1 md:ring-line",
            // Room under the page for the mini player and tab bar (a floating bar sits a little higher).
            hasTrack && !miniHidden
              ? floatingNav
                ? "pb-[calc(162px+env(safe-area-inset-bottom))]"
                : "pb-[calc(152px+env(safe-area-inset-bottom))]"
              : floatingNav
                ? "pb-[calc(98px+env(safe-area-inset-bottom))]"
                : "pb-[calc(88px+env(safe-area-inset-bottom))]",
            "md:pb-0",
          )}
        >
          {legacy ? (
            <Navigate to={legacy} replace />
          ) : (
            <Suspense fallback={null}>
            <Routes>
              <Route path={paths.home} element={<Home />} />
              <Route path={paths.search} element={<Search />} />
              <Route path={paths.searchList} element={<BatchSearch />} />
              <Route path="/search/genre/:id" element={<Genre />} />
              <Route path="/search/artist/:id" element={<Artist />} />
              <Route path="/search/album/:id" element={<Album />} />
              <Route path={paths.library} element={<Library />} />
              <Route path={paths.favorites} element={<Collection kind="favorites" />} />
              <Route path={paths.history} element={<History />} />
              <Route path={paths.downloads} element={<Downloads />} />
              <Route path="/channel/:id" element={<Channel />} />
              <Route path="/playlist/:id" element={<Collection kind="playlist" />} />
              <Route path="/podcast/:id" element={<Podcast />} />
              <Route path="/smart/:id" element={<Smart />} />
              <Route path={paths.stats} element={<Stats />} />
              <Route path={paths.bookmarks} element={<Bookmarks />} />
              <Route path={paths.replay} element={<Replay />} />
              <Route path={paths.explore} element={<Explore />} />
              <Route path="/list/:id" element={<YtList />} />
              <Route path="*" element={<Home />} />
            </Routes>
            </Suspense>
          )}
        </main>
        {/* Only where it shows (1280px and wider): hidden by CSS it would still load a second copy of the video. */}
        {panelOpen && hasTrack && isXl && <SidePanel />}
      </div>

      {isMd ? (
        <PlayerBar />
      ) : (
        <>
          <MiniPlayer />
          <TabBar />
        </>
      )}

      <PanelDrawer />
      <NowPlayingSheet open={sheetOpen} onClose={closeSheet} />
      <FloatingVideo />
      <Theater />
      <TrackMenu />
      <TrackDetails />
      <AppUpdateDialog />
      <Welcome />
      <OnceOpened open={identifyOpen}>
        <IdentifyDialog />
      </OnceOpened>
      <OnceOpened open={addingToPlaylist}>
        <AddToPlaylistDialog />
      </OnceOpened>
      <OnceOpened open={sharingCard}>
        <ShareCardDialog />
      </OnceOpened>
      <OnceOpened open={shortcutsOpen}>
        <ShortcutsDialog />
      </OnceOpened>
      <OnceOpened open={settingsOpen}>
        <SettingsDialog />
      </OnceOpened>
      <Toasts />
    </div>
    </MotionConfig>
  );
}
