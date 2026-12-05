import { CaretLeftIcon, CaretRightIcon, PauseIcon, PlayIcon, ShuffleIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Artwork } from "../components/Artwork";
import { LogoMark } from "../components/Brand";
import { BackButton, EmptyState, PageHeader } from "../components/Page";
import { useI18n, useT } from "../i18n";
import { artistsOf } from "../lib/blocked";
import { cn } from "../lib/format";
import { paths } from "../lib/routes";
import type { Track } from "../lib/types";
import { usePlayer } from "../player/player";
import { useLibrary } from "../stores/library";
import { useListening } from "../stores/listening";

/**
 * Replay: your listening as a short story, a page at a time (tap the sides or wait): the time you spent, your artist,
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

/** One page of the story: big words on a colour wash. */
function Page({ tint, children }: { tint: string; children: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 1.03 }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      className="absolute inset-0 flex flex-col justify-center gap-5 p-7 text-white md:p-10"
      style={{ background: tint }}
    >
      {children}
    </motion.div>
  );
}

const rise = (delay: number) => ({
  initial: { opacity: 0, y: 24 },
  animate: { opacity: 1, y: 0 },
  transition: { delay, duration: 0.6, ease: [0.16, 1, 0.3, 1] as const },
});

export default function Replay() {
  const t = useT();
  const lang = useI18n((s) => s.lang);
  const [range, setRange] = useState<Range>("month");
  const story = useStory(range);
  const playList = usePlayer((s) => s.playList);
  const [page, setPage] = useState(0);
  const [paused, setPaused] = useState(false);
  const locale = lang === "km" ? "km-KH" : "en";

  const minutes = Math.round(story.seconds / 60);
  const hours = Math.floor(minutes / 60);
  const when = range === "year" ? String(new Date().getFullYear()) : new Intl.DateTimeFormat(locale, { month: "long" }).format(new Date());

  const pages: { tint: string; body: ReactNode }[] = [];
  pages.push({
    tint: "linear-gradient(160deg, var(--color-accent) 0%, #0b0c0f 85%)",
    body: (
      <>
        <motion.span {...rise(0.05)} className="grid size-16 place-items-center rounded-[18px] bg-white/15">
          <LogoMark className="size-10" />
        </motion.span>
        <motion.p {...rise(0.15)} className="text-lg font-medium text-white/80">
          {t.replay.intro}
        </motion.p>
        <motion.p {...rise(0.3)} className="text-5xl leading-none font-bold tracking-tight md:text-6xl">
          {when}
        </motion.p>
      </>
    ),
  });
  pages.push({
    tint: "linear-gradient(200deg, #6d28d9 0%, #0b0c0f 90%)",
    body: (
      <>
        <motion.p {...rise(0.1)} className="text-lg font-medium text-white/80">
          {t.replay.youListened}
        </motion.p>
        <motion.p {...rise(0.25)} className="text-7xl leading-none font-bold tracking-tight tabular-nums md:text-8xl">
          {minutes.toLocaleString(locale)}
        </motion.p>
        <motion.p {...rise(0.4)} className="text-2xl font-semibold">
          {t.replay.minutes}
        </motion.p>
        <motion.p {...rise(0.6)} className="text-base text-white/75">
          {hours >= 1 ? t.replay.thatsHours(hours, story.days) : t.replay.overDays(story.days)}
        </motion.p>
      </>
    ),
  });
  if (story.artists[0]) {
    const a = story.artists[0];
    pages.push({
      tint: "linear-gradient(170deg, #be123c 0%, #0b0c0f 90%)",
      body: (
        <>
          <motion.p {...rise(0.1)} className="text-lg font-medium text-white/80">
            {t.replay.topArtist}
          </motion.p>
          <motion.div {...rise(0.25)}>
            <Artwork src={a.art} className="aspect-square w-40 rounded-full shadow-2xl ring-4 ring-white/20 md:w-52" />
          </motion.div>
          <motion.p {...rise(0.4)} className="text-4xl leading-tight font-bold tracking-tight md:text-5xl">
            {a.name}
          </motion.p>
          <motion.p {...rise(0.55)} className="text-base text-white/75">
            {t.replay.artistMinutes(Math.round(a.seconds / 60))}
          </motion.p>
        </>
      ),
    });
  }
  if (story.artists.length > 1) {
    pages.push({
      tint: "linear-gradient(190deg, #0e7490 0%, #0b0c0f 90%)",
      body: (
        <>
          <motion.p {...rise(0.1)} className="text-2xl font-bold">
            {t.replay.topFive}
          </motion.p>
          <ol className="flex flex-col gap-3">
            {story.artists.map((a, i) => (
              <motion.li key={a.name} {...rise(0.2 + i * 0.12)} className="flex items-center gap-4">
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
      tint: "linear-gradient(170deg, #15803d 0%, #0b0c0f 90%)",
      body: (
        <>
          <motion.p {...rise(0.1)} className="text-2xl font-bold">
            {t.replay.topSongs}
          </motion.p>
          <ol className="flex flex-col gap-3">
            {story.songs.slice(0, 5).map((s, i) => (
              <motion.li key={s.id} {...rise(0.2 + i * 0.12)} className="flex items-center gap-4">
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
      tint: "linear-gradient(200deg, #b45309 0%, #0b0c0f 90%)",
      body: (
        <>
          <motion.p {...rise(0.1)} className="text-lg font-medium text-white/80">
            {t.replay.bestDay}
          </motion.p>
          <motion.p {...rise(0.25)} className="text-4xl leading-tight font-bold tracking-tight md:text-5xl">
            {date}
          </motion.p>
          <motion.p {...rise(0.4)} className="text-base text-white/75">
            {t.replay.bestDayMinutes(Math.round(story.bestDay.seconds / 60))}
          </motion.p>
          <motion.p {...rise(0.55)} className="text-base text-white/75">
            {story.songShare >= 0.5 ? t.replay.mostlyMusic(Math.round(story.songShare * 100)) : t.replay.mostlyVideos(Math.round((1 - story.songShare) * 100))}
          </motion.p>
        </>
      ),
    });
  }
  pages.push({
    tint: "linear-gradient(160deg, var(--color-accent) 0%, #0b0c0f 85%)",
    body: (
      <>
        <motion.p {...rise(0.1)} className="text-4xl leading-tight font-bold tracking-tight">
          {t.replay.thanks}
        </motion.p>
        <motion.p {...rise(0.25)} className="text-base text-white/80">
          {t.replay.thanksBody}
        </motion.p>
        {story.songs.length > 0 && (
          <motion.button
            {...rise(0.4)}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              playList([...story.songs].sort(() => Math.random() - 0.5));
            }}
            className="flex h-12 items-center gap-2 self-start rounded-full bg-white pr-6 pl-5 font-semibold text-black active:scale-[0.97]"
          >
            <ShuffleIcon size={20} weight="bold" /> {t.replay.playTop}
          </motion.button>
        )}
      </>
    ),
  });

  const last = pages.length - 1;
  const current = Math.min(page, last);

  // Pages turn on their own; the last one waits.
  useEffect(() => {
    if (paused || current >= last) return;
    const id = setTimeout(() => setPage((p) => Math.min(p + 1, last)), PAGE_MS);
    return () => clearTimeout(id);
  }, [current, paused, last]);

  useEffect(() => setPage(0), [range]);

  if (story.seconds < 60) {
    return (
      <div className="pb-8">
        <PageHeader title={t.replay.title} actions={<BackButton fallback={paths.library} />} />
        <EmptyState icon={<LogoMark className="size-8" />} title={t.replay.emptyTitle} body={t.replay.emptyBody} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 pb-8">
      <PageHeader title={t.replay.title} actions={<BackButton fallback={paths.library} />} />
      <div className="flex items-center justify-between gap-3 px-4 md:px-6">
        <h1 className="text-2xl font-semibold tracking-tight">{t.replay.title}</h1>
        <div className="flex rounded-full bg-surface-2 p-1 ring-1 ring-line" role="radiogroup" aria-label={t.replay.range}>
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
        <div className="relative aspect-[9/16] max-h-[72dvh] w-full overflow-hidden rounded-[24px] bg-black shadow-xl ring-1 ring-line">
          {/* Progress: one bar per page. */}
          <div className="absolute inset-x-3 top-3 z-10 flex gap-1">
            {pages.map((_, i) => (
              <span key={i} className="h-1 flex-1 overflow-hidden rounded-full bg-white/25">
                <span
                  key={`${i}-${current}-${paused}`}
                  className="block h-full rounded-full bg-white"
                  style={{
                    width: i < current ? "100%" : i > current ? "0%" : paused || current === last ? "100%" : undefined,
                    animation: i === current && !paused && current !== last ? `replay-progress ${PAGE_MS}ms linear forwards` : undefined,
                  }}
                />
              </span>
            ))}
          </div>
          <AnimatePresence mode="wait">
            <Page key={`${range}-${current}`} tint={pages[current]!.tint}>
              {pages[current]!.body}
            </Page>
          </AnimatePresence>
          {/* Tap the left third to go back, the rest to go on. */}
          <button type="button" aria-label={t.replay.previous} onClick={() => setPage(Math.max(0, current - 1))} className="absolute inset-y-0 left-0 z-[5] w-1/3" />
          <button type="button" aria-label={t.replay.next} onClick={() => setPage(Math.min(last, current + 1))} className="absolute inset-y-0 right-0 z-[5] w-1/3" />
        </div>
        <div className="mt-3 flex items-center justify-center gap-2">
          <button type="button" onClick={() => setPage(Math.max(0, current - 1))} aria-label={t.replay.previous} className="grid size-10 place-items-center rounded-full bg-surface-2 text-fg-2 hover:text-fg">
            <CaretLeftIcon size={18} />
          </button>
          <button type="button" onClick={() => setPaused((p) => !p)} aria-label={paused ? t.replay.resume : t.replay.pause} className="grid size-10 place-items-center rounded-full bg-surface-2 text-fg-2 hover:text-fg">
            {paused ? <PlayIcon size={18} weight="fill" /> : <PauseIcon size={18} weight="fill" />}
          </button>
          <button type="button" onClick={() => setPage(Math.min(last, current + 1))} aria-label={t.replay.next} className="grid size-10 place-items-center rounded-full bg-surface-2 text-fg-2 hover:text-fg">
            <CaretRightIcon size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}
