import { BooksIcon, CompassIcon, HouseIcon, MagnifyingGlassIcon, SquaresFourIcon, XIcon } from "@phosphor-icons/react";
import { motion } from "motion/react";
import { useEffect, type RefObject } from "react";
import { NavLink, useLocation, useNavigate } from "react-router";
import { useAppearance } from "../stores/appearance";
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

/** Scrolled down this far in one go, the tabs tuck away; back up this far, they return. */
const TUCK_AFTER = 24;
const RETURN_AFTER = 16;

/**
 * "Shrink the menu while scrolling": follows the page's scrolling and tucks the tab bar into its button on the left
 * while scrolling down (more room for the list), back to the full bar when scrolling up, near the top, or on another
 * page.
 */
export function useShrinkingNav(main: RefObject<HTMLElement | null>) {
  const on = useAppearance((s) => s.shrinkNav);
  const setSmall = useUi((s) => s.setNavSmall);
  const { pathname } = useLocation();

  useEffect(() => {
    setSmall(false);
  }, [pathname, on, setSmall]);

  useEffect(() => {
    const el = main.current;
    if (!on || !el) return;
    let last = el.scrollTop;
    // How far the page has moved in the current direction (positive: down).
    let travel = 0;
    const onScroll = () => {
      const y = el.scrollTop;
      const moved = y - last;
      last = y;
      if (y < 40) {
        travel = 0;
        setSmall(false);
        return;
      }
      travel = Math.sign(moved) === Math.sign(travel) ? travel + moved : moved;
      if (travel > TUCK_AFTER) setSmall(true);
      else if (travel < -RETURN_AFTER) setSmall(false);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [on, main, setSmall]);
}

/** The tucked tab bar's button, and the mini player's height beside it. */
const PILL = 66;

/** Frosted glass (Settings → Menu style): see-through, blurred and a little more colourful behind. */
const GLASS = "glass-bar bg-surface-2/55 backdrop-blur-2xl backdrop-saturate-150";

/**
 * Tucking and untucking the tab bar. Only transforms move (motion's layout animation: the bar is measured before and
 * after, then scaled and moved between the two), so nothing is laid out again while it runs, which is what made the
 * old width/height transition stutter on phones.
 */
const TUCK = { type: "spring", stiffness: 420, damping: 40, mass: 0.9 } as const;

export function TabBar() {
  const t = useT();
  const small = useUi((s) => s.navSmall) && useAppearance.getState().shrinkNav;
  const setSmall = useUi((s) => s.setNavSmall);
  const look = useAppearance((s) => s.navStyle);
  const { pathname } = useLocation();
  // The tucked button shows the page you're on (or a generic one on pages outside the four tabs).
  const here = tabs.find(({ to, end }) => (end ? pathname === to : pathname.startsWith(to)));
  const HereIcon = here?.Icon ?? SquaresFourIcon;

  return (
    <motion.nav
      aria-label={t.nav.main}
      layout
      layoutDependency={`${small}${look}`}
      transition={TUCK}
      // Set here rather than as a class, so the layout animation keeps the corners round while it scales the bar.
      style={{ ...(small ? { width: PILL, height: PILL } : {}), borderRadius: small ? PILL / 2 : look === "floating" ? 32 : 0 }}
      className={cn(
        "fixed z-20 overflow-hidden transition-[background-color,box-shadow] duration-300",
        small
          ? cn(
              "bottom-[calc(8px+env(safe-area-inset-bottom))] left-2 border border-line-strong shadow-[0_10px_30px_rgb(0_0_0/0.35)]",
              look === "solid" ? "bg-surface-2" : GLASS,
            )
          : look === "floating"
            ? cn(
                "bottom-[calc(10px+env(safe-area-inset-bottom))] left-3 h-16 w-[calc(100%-24px)] border border-white/10 shadow-[0_12px_32px_rgb(0_0_0/0.4)]",
                GLASS,
              )
            : cn(
                "bottom-0 left-0 h-[calc(64px+env(safe-area-inset-bottom))] w-full border-t",
                look === "glass" ? "bar-blur border-white/10 bg-bg/55 backdrop-blur-2xl backdrop-saturate-150" : "border-line bg-bg",
              ),
      )}
    >
      {/* Always full width, and kept at its own size while the bar scales (layout), so the tabs fade out instead of
          squeezing together. */}
      <motion.ul
        layout
        layoutDependency={`${small}${look}`}
        transition={TUCK}
        aria-hidden={small || undefined}
        style={{ width: look === "floating" ? "calc(100vw - 24px)" : "100vw" }}
        className={cn(
          "absolute top-0 left-0 mx-auto grid h-16 grid-cols-4 transition-opacity duration-200 [&>li]:mx-auto [&>li]:w-full [&>li]:max-w-28",
          small ? "pointer-events-none opacity-0" : "opacity-100 delay-100",
        )}
      >
        {tabs.map(({ to, key, Icon, end }) => (
          <li key={to}>
            <NavLink
              to={to}
              end={end}
              tabIndex={small ? -1 : undefined}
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
      </motion.ul>
      <motion.button
        layout
        layoutDependency={`${small}${look}`}
        transition={TUCK}
        type="button"
        onClick={() => setSmall(false)}
        aria-label={t.nav.showTabs}
        aria-hidden={!small || undefined}
        tabIndex={small ? undefined : -1}
        style={{ width: PILL, height: PILL }}
        className={cn(
          "absolute bottom-0 left-0 grid place-items-center text-fg transition-opacity duration-200",
          small ? "opacity-100 delay-100" : "pointer-events-none opacity-0",
        )}
      >
        <HereIcon size={26} weight="fill" />
      </motion.button>
    </motion.nav>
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
  // Beside the tucked tab bar's button, on the bottom row, while the tabs are tucked away.
  const low = useUi((s) => s.navSmall) && useAppearance.getState().shrinkNav;
  const look = useAppearance((s) => s.navStyle);
  const t = useT();
  const navigate = useNavigate();
  // Hidden under Now Playing, so its cover isn't seen twice while the big one grows out of it.
  const sheetOpen = useLocation().hash === NOW_PLAYING_HASH;

  // Swiped away: back as soon as something plays (a new track, or Play from a notification or headphones).
  const playing = status === "playing";
  useEffect(() => {
    if (playing) setHidden(false);
  }, [playing, track?.id, setHidden]);

  // The player's big cover, fetched and decoded ahead: opening the player then doesn't decode a large image in the
  // middle of its animation (or show an empty square while it loads).
  const art = track?.art;
  useEffect(() => {
    if (!art) return;
    const img = new Image();
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.src = art;
    img.decode?.().catch(() => {});
  }, [art]);

  if (!track || hidden) return null;
  // Where it normally sits above the tab bar, and how far down it moves to sit beside the tucked button.
  const above = look === "floating" ? 82 : 72;
  const dismiss = () => {
    if (status === "playing" || status === "loading") toggle();
    setHidden(true);
  };

  return (
    // The outer box moves (down by a transform, and its left edge); the inner one is the part you swipe.
    <div
      style={{
        left: low ? PILL + 16 : 8,
        bottom: `calc(${above}px + env(safe-area-inset-bottom))`,
        transform: low ? `translateY(${above - 8}px)` : undefined,
        opacity: sheetOpen ? 0 : 1,
      }}
      className="fixed right-2 z-20 transition-[transform,left,opacity] duration-500 ease-out-expo"
    >
    <motion.div
      className="touch-pan-x"
      drag="y"
      dragConstraints={{ top: 0, bottom: 0 }}
      dragElastic={{ top: 0.25, bottom: 0.8 }}
      onDragEnd={(_, info) => {
        if (info.offset.y > 40 || info.velocity.y > 500) dismiss();
        // Swiped up: open the player, as in other music apps.
        else if (info.offset.y < -36 || info.velocity.y < -450) navigate({ hash: NOW_PLAYING_HASH });
      }}
    >
      {/* One smooth card, no outline: the surface (or frosted glass) and a soft shadow. */}
      <div className={cn("overflow-hidden rounded-[20px] shadow-[0_10px_30px_rgb(0_0_0/0.4)]", look === "solid" ? "bg-surface-2" : GLASS)}>
        <div className="relative flex h-[66px] items-center gap-3 pr-1.5 pl-2.5">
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
            {/* The cover Now Playing grows out of (see CoverMorph in NowPlaying.tsx). */}
            <span data-mini-cover="" className="block size-11 shrink-0">
              <Artwork src={track.thumb} className="size-11 rounded-[10px]" />
            </span>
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
    </div>
  );
}

/** The mini player's thin progress line: the only part that changes with every position update. */
function MiniProgress() {
  const pct = usePlayer((s) => (s.duration > 0 ? Math.min(100, (s.position / s.duration) * 100) : 0));
  return <span className="block h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />;
}
