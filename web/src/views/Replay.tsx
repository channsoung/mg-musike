import { CaretLeftIcon, CaretRightIcon, PauseIcon, PlayIcon, ShareNetworkIcon, ShuffleIcon } from "@phosphor-icons/react";
import { animate, AnimatePresence, motion, useMotionValue, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { Artwork } from "../components/Artwork";
import { LogoMark } from "../components/Brand";
import { BackButton, EmptyState, PageHeader } from "../components/Page";
import { useI18n, useT } from "../i18n";
import { artistsOf } from "../lib/blocked";
import { cn } from "../lib/format";
import { paths } from "../lib/routes";
import type { Track } from "../lib/types";
import { usePlayer } from "../player/player";
import { useUi } from "../stores/ui";
import { useLibrary } from "../stores/library";
import { useListening } from "../stores/listening";
import { buzz } from "../stores/look";

/**
 * Replay: your listening as a short story, a page at a time (tap, hold to pause, or wait): the time you spent, your artist,
 * your top five, your most played songs, your biggest day, then a mix of your top songs to play.
 *
 * Built from this device's listening log (time, by day and artist) and History (play counts, which sync).
 */

type Range = "month" | "year";
const PAGE_MS = 6500;

interface Story {
  seconds: number;
  days: number;
  artists: { name: string; seconds: number; art?: string }[];
  songs: Track[];
  bestDay: { key: string; seconds: number } | null;
  songShare: number;
}

function useStory(range: Range): Story {
  const days = useListening((s) => s.days);
  const history = useLibrary((s) => s.history);
  return useMemo(() => {
    const now = new Date();
    const prefix = range === "year" ? `${now.getFullYear()}-` : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-`;
    const since = range === "year" ? new Date(now.getFullYear(), 0, 1).getTime() : new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const entries = Object.entries(days).filter(([k]) => k.startsWith(prefix));
    const byArtist = new Map<string, number>();
    let seconds = 0;
    let songs = 0;
    let bestDay: Story["bestDay"] = null;
    for (const [key, d] of entries) {
      seconds += d.s;
      songs += d.song ?? 0;
      if (!bestDay || d.s > bestDay.seconds) bestDay = { key, seconds: d.s };
      for (const [name, s] of Object.entries(d.a)) if (name !== "?") byArtist.set(name, (byArtist.get(name) ?? 0) + s);
    }
    const played = history.filter((h) => (h.playedAt ?? 0) >= since && !h.station);
    const top = [...played].sort((a, b) => (b.plays ?? 1) - (a.plays ?? 1) || (b.playedAt ?? 0) - (a.playedAt ?? 0));
    const coverOf = (name: string) => played.find((h) => artistsOf(h).includes(name) || h.artist === name)?.art;
    const artists = [...byArtist.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, s]) => ({ name, seconds: s, art: coverOf(name) }));
    return {
      seconds,
      days: entries.filter(([, d]) => d.s > 0).length,
      artists,
      songs: top.slice(0, 25),
      bestDay,
      songShare: seconds ? songs / seconds : 0,
    };
  }, [days, history, range]);
}

/** The ease everything in the story moves with: quick to start, long and soft to settle. */
const EASE = [0.16, 1, 0.3, 1] as const;
/** How long a new page takes to open over the last one. */
const REVEAL = 0.8;
/** A press longer than this holds the story (it pauses) instead of turning the page. */
const HOLD_MS = 200;

/** A page's look: its wash, and the two shapes that drift behind its words. */
interface Look {
  wash: string;
  shapes: [string, string];
}
const ACCENT = "var(--color-accent)";
const LOOKS: Look[] = [
  { wash: `linear-gradient(160deg, ${ACCENT} 0%, #0b0c0f 85%)`, shapes: [ACCENT, "#a78bfa"] },
  { wash: "linear-gradient(200deg, #6d28d9 0%, #0b0c0f 90%)", shapes: ["#8b5cf6", "#f472b6"] },
  { wash: "linear-gradient(170deg, #be123c 0%, #0b0c0f 90%)", shapes: ["#f43f5e", "#f59e0b"] },
  { wash: "linear-gradient(190deg, #0e7490 0%, #0b0c0f 90%)", shapes: ["#06b6d4", "#818cf8"] },
  { wash: "linear-gradient(170deg, #15803d 0%, #0b0c0f 90%)", shapes: ["#22c55e", "#facc15"] },
  { wash: "linear-gradient(200deg, #b45309 0%, #0b0c0f 90%)", shapes: ["#f59e0b", "#f87171"] },
];
/** Where the shapes sit (corners, mostly, to keep the middle clear for the words) and what they are. */
const SPOTS: CSSProperties[] = [
  { width: "90%", left: "-30%", top: "-14%" },
  { width: "75%", right: "-28%", bottom: "-10%" },
  { width: "62%", right: "-18%", top: "-8%" },
  { width: "80%", left: "-26%", bottom: "-16%" },
];
const SHAPES = ["50%", "34% 66% 58% 42% / 40% 38% 62% 60%", "28%"];

/**
 * The art behind a page: two big flat shapes that grow in as the page opens, then drift on a slow loop, a cover
 * (blurred) when the page is about one artist or song, and a fine grain over all of it. Transforms only.
 */
function Art({ look, seed, image }: { look: Look; seed: number; image?: string }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {image && (
        <motion.img
          src={image}
          alt=""
          className="absolute inset-0 size-full scale-125 object-cover blur-2xl"
          initial={{ opacity: 0 }}
          animate={{ opacity: 0.4 }}
          transition={{ duration: 1.4, ease: EASE }}
        />
      )}
      {look.shapes.map((color, k) => (
        <div
          key={k}
          className="story-drift absolute aspect-square"
          style={{ ...SPOTS[(seed + k * 2) % SPOTS.length], animationDuration: `${26 + k * 11}s`, animationDelay: `${-k * 7}s` }}
        >
          <motion.div
            className="size-full"
            style={{
              borderRadius: SHAPES[(seed + k) % SHAPES.length],
              background: k === 0 ? color : `radial-gradient(closest-side, ${color}, transparent)`,
            }}
            initial={{ scale: 0.3, opacity: 0, rotate: -20 }}
            animate={{ scale: 1, opacity: k === 0 ? 0.5 : 0.75, rotate: 0 }}
            transition={{ duration: 1.4, delay: 0.05 + k * 0.12, ease: EASE }}
          />
        </div>
      ))}
      <div className="story-grain absolute inset-0" />
    </div>
  );
}

/** Fades up from a little below, `delay` seconds after the page opens. */
const rise = (delay: number) => ({
  initial: { opacity: 0, y: 28 },
  animate: { opacity: 1, y: 0 },
  transition: { delay, duration: 0.9, ease: EASE },
});

/** Big words come in as if inked from left to right (a soft-edged wipe), rising a little as they do. */
function Wipe({ delay, className, children }: { delay: number; className?: string; children: ReactNode }) {
  return (
    <motion.p {...rise(delay)} className={cn("story-wipe", className)} style={{ animationDelay: `${delay}s` }}>
      {children}
    </motion.p>
  );
}

/** A number that counts up to `to` as its page opens. */
function CountUp({ to, delay, locale }: { to: number; delay: number; locale: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const show = (v: number) => (el.textContent = Math.round(v).toLocaleString(locale));
    if (reduce) return void show(to);
    show(0);
    const controls = animate(0, to, { duration: 2, delay, ease: EASE, onUpdate: show });
    return () => controls.stop();
  }, [to, delay, locale, reduce]);
  return <span ref={ref}>{to.toLocaleString(locale)}</span>;
}

/** Where a page turn started (it opens from there), and how many turns so far (newer pages draw on top). */
interface Turn {
  x: string;
  y: string;
  n: number;
}

export default function Replay() {
  const t = useT();
  const lang = useI18n((s) => s.lang);
  const [range, setRange] = useState<Range>("month");
  const story = useStory(range);
  const playList = usePlayer((s) => s.playList);
  const [page, setPage] = useState(0);
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  const [turn, setTurn] = useState<Turn>({ x: "50%", y: "50%", n: 0 });
  const progress = useMotionValue(0);
  const reduce = useReducedMotion();
  const press = useRef<{ timer: number; held: boolean } | null>(null);
  const locale = lang === "km" ? "km-KH" : "en";

  const minutes = Math.round(story.seconds / 60);
  const hours = Math.floor(minutes / 60);
  const when = range === "year" ? String(new Date().getFullYear()) : new Intl.DateTimeFormat(locale, { month: "long" }).format(new Date());

  const pages: { look: Look; image?: string; body: ReactNode }[] = [];
  pages.push({
    look: LOOKS[0]!,
    body: (
      <>
        <motion.span {...rise(0.1)} className="grid size-16 place-items-center rounded-[18px] bg-white/15 backdrop-blur-md">
          <LogoMark className="size-10" />
        </motion.span>
        <motion.p {...rise(0.25)} className="text-lg font-medium text-white/80">
          {t.replay.intro}
        </motion.p>
        <Wipe delay={0.4} className="text-5xl leading-none font-bold tracking-tight md:text-6xl">
          {when}
        </Wipe>
      </>
    ),
  });
  pages.push({
    look: LOOKS[1]!,
    body: (
      <>
        <motion.p {...rise(0.15)} className="text-lg font-medium text-white/80">
          {t.replay.youListened}
        </motion.p>
        <motion.p {...rise(0.3)} className="text-7xl leading-none font-bold tracking-tight tabular-nums md:text-8xl">
          <CountUp to={minutes} delay={0.35} locale={locale} />
        </motion.p>
        <Wipe delay={0.55} className="text-2xl font-semibold">
          {t.replay.minutes}
        </Wipe>
        <motion.p {...rise(1.1)} className="text-base text-white/75">
          {hours >= 1 ? t.replay.thatsHours(hours, story.days) : t.replay.overDays(story.days)}
        </motion.p>
      </>
    ),
  });
  if (story.artists[0]) {
    const a = story.artists[0];
    pages.push({
      look: LOOKS[2]!,
      image: a.art,
      body: (
        <>
          <motion.p {...rise(0.15)} className="text-lg font-medium text-white/80">
            {t.replay.topArtist}
          </motion.p>
          <motion.div
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.25, duration: 1.1, ease: EASE }}
            className="self-start"
          >
            <Artwork src={a.art} className="aspect-square w-40 rounded-full shadow-2xl ring-4 ring-white/20 md:w-52" />
          </motion.div>
          <Wipe delay={0.5} className="text-4xl leading-tight font-bold tracking-tight md:text-5xl">
            {a.name}
          </Wipe>
          <motion.p {...rise(0.8)} className="text-base text-white/75">
            {t.replay.artistMinutes(Math.round(a.seconds / 60))}
          </motion.p>
        </>
      ),
    });
  }
  if (story.artists.length > 1) {
    pages.push({
      look: LOOKS[3]!,
      body: (
        <>
          <Wipe delay={0.15} className="text-2xl font-bold">
            {t.replay.topFive}
          </Wipe>
          <ol className="flex flex-col gap-3">
            {story.artists.map((a, i) => (
              <motion.li key={a.name} {...rise(0.3 + i * 0.13)} className="flex items-center gap-4">
                <span className="w-7 text-right text-2xl font-bold text-white/60 tabular-nums">{i + 1}</span>
                <Artwork src={a.art} className="size-14 rounded-full" />
                <span className="min-w-0 flex-1 truncate text-xl font-semibold">{a.name}</span>
              </motion.li>
            ))}
          </ol>
        </>
      ),
    });
  }
  if (story.songs.length) {
    pages.push({
      look: LOOKS[4]!,
      image: story.songs[0]!.thumb,
      body: (
        <>
          <Wipe delay={0.15} className="text-2xl font-bold">
            {t.replay.topSongs}
          </Wipe>
          <ol className="flex flex-col gap-3">
            {story.songs.slice(0, 5).map((s, i) => (
              <motion.li key={s.id} {...rise(0.3 + i * 0.13)} className="flex items-center gap-4">
                <span className="w-7 text-right text-2xl font-bold text-white/60 tabular-nums">{i + 1}</span>
                <Artwork src={s.thumb} className="size-14 rounded-[10px]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-lg font-semibold">{s.title}</span>
                  <span className="block truncate text-sm text-white/70">
                    {s.artist}
                    {s.plays ? ` · ${t.replay.plays(s.plays)}` : ""}
                  </span>
                </span>
              </motion.li>
            ))}
          </ol>
        </>
      ),
    });
  }
  if (story.bestDay && story.bestDay.seconds >= 60) {
    const [y, m, d] = story.bestDay.key.split("-").map(Number);
    const date = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(new Date(y!, m! - 1, d!));
    pages.push({
      look: LOOKS[5]!,
      body: (
        <>
          <motion.p {...rise(0.15)} className="text-lg font-medium text-white/80">
            {t.replay.bestDay}
          </motion.p>
          <Wipe delay={0.3} className="text-4xl leading-tight font-bold tracking-tight md:text-5xl">
            {date}
          </Wipe>
          <motion.p {...rise(0.6)} className="text-base text-white/75">
            {t.replay.bestDayMinutes(Math.round(story.bestDay.seconds / 60))}
          </motion.p>
          <motion.p {...rise(0.75)} className="text-base text-white/75">
            {story.songShare >= 0.5 ? t.replay.mostlyMusic(Math.round(story.songShare * 100)) : t.replay.mostlyVideos(Math.round((1 - story.songShare) * 100))}
          </motion.p>
        </>
      ),
    });
  }
  pages.push({
    look: LOOKS[0]!,
    body: (
      <>
        <Wipe delay={0.15} className="text-4xl leading-tight font-bold tracking-tight">
          {t.replay.thanks}
        </Wipe>
        <motion.p {...rise(0.35)} className="text-base text-white/80">
          {t.replay.thanksBody}
        </motion.p>
        {story.songs.length > 0 && (
          <motion.button
            {...rise(0.5)}
            type="button"
            onClick={() => playList([...story.songs].sort(() => Math.random() - 0.5))}
            className="pointer-events-auto flex h-12 items-center gap-2 self-start rounded-full bg-white pr-6 pl-5 font-semibold text-black active:scale-[0.97]"
          >
            <ShuffleIcon size={20} weight="bold" /> {t.replay.playTop}
          </motion.button>
        )}
        <motion.button
          {...rise(0.6)}
          type="button"
          onClick={() =>
            useUi.getState().openShareCard({
              kind: "replay",
              period: new Intl.DateTimeFormat(locale, range === "year" ? { year: "numeric" } : { month: "long", year: "numeric" }).format(new Date()),
              minutes: story.seconds / 60,
              tracks: story.songs,
              artists: story.artists.map((a) => a.name),
            })
          }
          className="pointer-events-auto flex h-12 items-center gap-2 self-start rounded-full bg-white/15 pr-6 pl-5 font-semibold text-white backdrop-blur active:scale-[0.97]"
        >
          <ShareNetworkIcon size={20} weight="bold" /> {t.shareCard.open}
        </motion.button>
      </>
    ),
  });

  const last = pages.length - 1;
  const current = Math.min(page, last);

  /** To another page, opening from `at` (where the tap was; the middle when it turned by itself). */
  const go = (to: number, at?: { x: number; y: number }) => {
    const next = Math.max(0, Math.min(last, to));
    if (next === current) return;
    buzz(6);
    progress.set(0);
    setTurn((p) => ({ x: at ? `${at.x}px` : "50%", y: at ? `${at.y}px` : "50%", n: p.n + 1 }));
    setPage(next);
  };
  const goRef = useRef(go);
  goRef.current = go;

  // The page's bar fills while it's shown, then the next page comes; pausing (or holding) stops it where it is, and
  // it goes on from there. The last page waits.
  useEffect(() => {
    if (paused || held || current >= last) return;
    const controls = animate(progress, 1, {
      duration: ((1 - progress.get()) * PAGE_MS) / 1000,
      ease: "linear",
      onComplete: () => goRef.current(current + 1),
    });
    return () => controls.stop();
  }, [current, paused, held, last, progress]);

  useEffect(() => {
    progress.set(0);
    setPage(0);
  }, [range, progress]);

  // Arrow keys turn the pages too.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") goRef.current(current - 1);
      else if (e.key === "ArrowRight") goRef.current(current + 1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [current]);

  if (story.seconds < 60) {
    return (
      <div className="pb-8">
        <PageHeader title={t.replay.title} actions={<BackButton fallback={paths.library} />} />
        <EmptyState icon={<LogoMark className="size-8" />} title={t.replay.emptyTitle} body={t.replay.emptyBody} />
      </div>
    );
  }

  // Tap the left third to go back, anywhere else to go on; hold to pause (as long as the finger stays down).
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest("button") || e.button > 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = { timer: 0, held: false };
    p.timer = window.setTimeout(() => {
      p.held = true;
      setHeld(true);
    }, HOLD_MS);
    press.current = p;
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    clearTimeout(p.timer);
    if (p.held) return setHeld(false);
    const box = e.currentTarget.getBoundingClientRect();
    const at = { x: e.clientX - box.left, y: e.clientY - box.top };
    go(at.x < box.width * 0.3 ? current - 1 : current + 1, at);
  };
  const cancel = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
    setHeld(false);
  };

  const shown = pages[current]!;
  return (
    <div className="flex flex-col gap-4 pb-8">
      <PageHeader title={t.replay.title} actions={<BackButton fallback={paths.library} />} />
      <div className="flex items-center justify-between gap-3 px-4 md:px-6">
        <h1 className="text-2xl font-semibold tracking-tight">{t.replay.title}</h1>
        <div className="flex rounded-full bg-surface-2 p-1" role="radiogroup" aria-label={t.replay.range}>
          {(["month", "year"] as const).map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={range === r}
              onClick={() => setRange(r)}
              className={cn("h-8 rounded-full px-3.5 text-[13px] font-medium", range === r ? "bg-surface-4 text-fg" : "text-fg-2 hover:text-fg")}
            >
              {r === "month" ? t.replay.thisMonth : t.replay.thisYear}
            </button>
          ))}
        </div>
      </div>

      <div className="mx-auto w-full max-w-[440px] px-4">
        <div
          className="relative aspect-[9/16] max-h-[72dvh] w-full touch-pan-y overflow-hidden rounded-[24px] bg-black shadow-xl"
          onPointerDown={down}
          onPointerUp={up}
          onPointerCancel={cancel}
        >
          {/* Each page opens over the last as a circle growing from where the tap was; the last one stays, still,
              underneath until it's covered. */}
          <AnimatePresence initial={false}>
            <motion.div
              key={`${range}-${current}`}
              className="absolute inset-0"
              style={{ zIndex: turn.n, background: shown.look.wash }}
              initial={reduce ? { opacity: 0 } : { clipPath: `circle(0% at ${turn.x} ${turn.y})` }}
              animate={reduce ? { opacity: 1 } : { clipPath: `circle(150% at ${turn.x} ${turn.y})` }}
              // Kept (still) for as long as the new page takes to cover it. A value it's already at would end at once.
              exit={{ opacity: 0.99, transition: { duration: REVEAL } }}
              transition={{ duration: reduce ? 0.3 : REVEAL, ease: [0.65, 0, 0.35, 1] }}
            >
              <Art look={shown.look} seed={current} image={shown.image} />
              <div className="pointer-events-none relative flex size-full flex-col justify-center gap-5 p-7 text-white md:p-10">{shown.body}</div>
            </motion.div>
          </AnimatePresence>
          {/* Progress: one bar per page. Dims while the story is held. */}
          <div className={cn("pointer-events-none absolute inset-x-3 top-3 z-[100000] flex gap-1 transition-opacity duration-300", held && "opacity-40")}>
            {pages.map((_, i) => (
              <span key={i} className="h-1 flex-1 overflow-hidden rounded-full bg-white/25">
                <motion.span
                  className="block h-full origin-left rounded-full bg-white"
                  style={{ scaleX: i === current && current !== last ? progress : i <= current ? 1 : 0 }}
                />
              </span>
            ))}
          </div>
        </div>
        <div className="mt-3 flex items-center justify-center gap-2">
          <button type="button" onClick={() => go(current - 1)} aria-label={t.replay.previous} className="grid size-10 place-items-center rounded-full bg-surface-2 text-fg-2 hover:text-fg">
            <CaretLeftIcon size={18} />
          </button>
          <button type="button" onClick={() => setPaused((p) => !p)} aria-label={paused ? t.replay.resume : t.replay.pause} className="grid size-10 place-items-center rounded-full bg-surface-2 text-fg-2 hover:text-fg">
            {paused ? <PlayIcon size={18} weight="fill" /> : <PauseIcon size={18} weight="fill" />}
          </button>
          <button type="button" onClick={() => go(current + 1)} aria-label={t.replay.next} className="grid size-10 place-items-center rounded-full bg-surface-2 text-fg-2 hover:text-fg">
            <CaretRightIcon size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}
