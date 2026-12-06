import { BooksIcon, CompassIcon, HouseIcon, MagnifyingGlassIcon, XIcon } from "@phosphor-icons/react";
import { motion } from "motion/react";
import { useEffect } from "react";
import { NavLink, useNavigate } from "react-router";
import { useUi } from "../stores/ui";
import { cn } from "../lib/format";
import { useT } from "../i18n";
import { NOW_PLAYING_HASH, paths } from "../lib/routes";
import { selectCurrent, usePlayer, useStatusText } from "../player/player";
import { Artwork } from "./Artwork";
import { Marquee } from "./Marquee";
import { PlayPauseIcon } from "./Controls";

const tabs = [
  { to: paths.home, key: "home", Icon: HouseIcon, end: true },
  { to: paths.explore, key: "explore", Icon: CompassIcon, end: false },
  { to: paths.search, key: "search", Icon: MagnifyingGlassIcon, end: false },
  { to: paths.library, key: "library", Icon: BooksIcon, end: false },
] as const;

export function TabBar() {
  const t = useT();
  return (
    <nav
      aria-label={t.nav.main}
      className="bar-blur safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg/85 backdrop-blur-xl"
    >
      <ul className="mx-auto grid h-16 max-w-md grid-cols-4">
        {tabs.map(({ to, key, Icon, end }) => (
          <li key={to}>
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  "relative flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors",
                  isActive ? "text-fg" : "text-fg-3",
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={cn(
                      "absolute top-0 h-[3px] w-8 rounded-b-full bg-accent transition-transform duration-300 ease-out-expo",
                      isActive ? "scale-x-100" : "scale-x-0",
                    )}
                  />
                  <Icon size={24} weight={isActive ? "fill" : "regular"} />
                  {t.nav[key]}
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function MiniPlayer() {
  const track = usePlayer(selectCurrent);
  const status = usePlayer((s) => s.status);
  const statusText = useStatusText();
  const toggle = usePlayer((s) => s.toggle);
  const hidden = useUi((s) => s.miniHidden);
  const setHidden = useUi((s) => s.setMiniHidden);
  const openMenu = useUi((s) => s.openMenu);
  const t = useT();
  const navigate = useNavigate();

  // Swiped away: back as soon as something plays (a new track, or Play from a notification or headphones).
  const playing = status === "playing";
  useEffect(() => {
    if (playing) setHidden(false);
  }, [playing, track?.id, setHidden]);

  if (!track || hidden) return null;
  const dismiss = () => {
    if (status === "playing" || status === "loading") toggle();
    setHidden(true);
  };

  return (
    <motion.div
      className="fixed inset-x-2 bottom-[calc(72px+env(safe-area-inset-bottom))] z-20 touch-pan-x"
      drag="y"
      dragConstraints={{ top: 0, bottom: 0 }}
      dragElastic={{ top: 0.05, bottom: 0.8 }}
      onDragEnd={(_, info) => {
        if (info.offset.y > 40 || info.velocity.y > 500) dismiss();
      }}
    >
      <div className="island p-1! shadow-[0_10px_30px_rgb(0_0_0/0.35)]">
        <div className="island-core relative flex h-14 items-center gap-3 overflow-hidden pr-1 pl-1.5">
          <button
            type="button"
            onClick={() => navigate({ hash: NOW_PLAYING_HASH })}
            onContextMenu={(e) => {
              e.preventDefault();
              openMenu({ track, x: e.clientX, y: e.clientY });
            }}
            className="flex min-w-0 flex-1 items-center gap-3 text-left"
            aria-label={t.player.openNowPlaying(track.title)}
          >
            <Artwork src={track.thumb} className="size-11 rounded-[10px]" />
            <span className="min-w-0">
              <Marquee text={track.title} className="text-sm font-medium" />
              <span className={cn("block truncate text-xs", status === "error" ? "text-danger" : "text-fg-2")}>
                {statusText ?? track.artist}
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={toggle}
            aria-label={status === "playing" ? t.common.pause : t.common.play}
            className="grid size-11 shrink-0 place-items-center rounded-full text-fg active:scale-90"
          >
            <PlayPauseIcon size={24} />
          </button>
          {/* Like YouTube Music: while paused, ✕ puts the player away. */}
          {!playing && status !== "loading" && (
            <button
              type="button"
              onClick={dismiss}
              aria-label={t.player.dismiss}
              className="grid size-10 shrink-0 place-items-center rounded-full text-fg-2 active:scale-90"
            >
              <XIcon size={20} />
            </button>
          )}
          <span className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-surface-4">
            <MiniProgress />
          </span>
        </div>
      </div>
    </motion.div>
  );
}

/** The mini player's thin progress line: the only part that changes with every position update. */
function MiniProgress() {
  const pct = usePlayer((s) => (s.duration > 0 ? Math.min(100, (s.position / s.duration) * 100) : 0));
  return <span className="block h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />;
}
