import { ChartBarIcon, FireIcon, MicrophoneStageIcon, MusicNotesIcon, TimerIcon } from "@phosphor-icons/react";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Artwork } from "../components/Artwork";
import { BackButton, PageHeader, Section } from "../components/Page";
import { useI18n, useT } from "../i18n";
import { cn } from "../lib/format";
import { paths } from "../lib/routes";
import { plain } from "../lib/smart";
import { usePlayer } from "../player/player";
import { dayKey, useListening } from "../stores/listening";
import { useLibrary } from "../stores/library";

/** Days in each period; Lifetime is everything ever counted (0). */
const PERIODS = { today: 1, week: 7, month: 30, year: 365, lifetime: 0 } as const;
type Period = keyof typeof PERIODS;
const DAY = 86_400_000;
/** A day counts towards a streak once you listened at least this long. */
const STREAK_MIN = 60;

/** "3 h 20 min", "45 min", "<1 min". */
function useDuration() {
  const t = useT();
  return (seconds: number) => {
    const m = Math.round(seconds / 60);
    if (m < 1) return t.stats.underMinute;
    return m < 60 ? t.stats.minutes(m) : t.stats.hours(Math.floor(m / 60), m % 60);
  };
}

interface Bar {
  key: string;
  label: string;
  long: string;
  seconds: number;
}

/** Minutes listened per day (or month): one series, so one colour and no legend; hover or tap a bar for its value. */
function ListeningChart({ bars }: { bars: Bar[] }) {
  const duration = useDuration();
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(60, ...bars.map((b) => b.seconds));
  const shown = active !== null ? bars[active] : null;
  // Every label when there are few bars, else about six.
  const every = bars.length <= 12 ? 1 : Math.ceil(bars.length / 6);
  return (
    <div className="px-4 md:px-6">
      <p className="h-5 text-xs text-fg-2" aria-live="polite">
        {shown ? `${shown.long} · ${duration(shown.seconds)}` : ""}
      </p>
      <div className="relative mt-1 flex h-36 items-end gap-[2px] border-b border-line" onMouseLeave={() => setActive(null)}>
        {bars.map((b, i) => (
          <button
            key={b.key}
            type="button"
            onMouseEnter={() => setActive(i)}
            onFocus={() => setActive(i)}
            onClick={() => setActive(i)}
            aria-label={`${b.long}: ${duration(b.seconds)}`}
            className="group flex h-full min-w-0 flex-1 items-end"
          >
            <span
              className={cn(
                "block w-full rounded-t-[4px] transition-colors",
                b.seconds > 0 ? (active === i ? "bg-accent" : "bg-accent/70 group-hover:bg-accent") : "bg-transparent",
              )}
              style={{ height: b.seconds > 0 ? `${Math.max(3, (b.seconds / max) * 100)}%` : 0 }}
            />
          </button>
        ))}
      </div>
      <div className="mt-1.5 flex gap-[2px]">
        {bars.map((b, i) => (
          <span key={b.key} className="min-w-0 flex-1 truncate text-center text-[10px] text-fg-3">
            {i % every === 0 ? b.label : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[16px] bg-surface-2 p-4 ring-1 ring-line">
      <p className="text-xs text-fg-2">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
    </div>
  );
}

/** One swipeable card: a colour wash, an icon and a title, then whatever it shows. */
function StatCard({ icon, title, tone, art, children }: { icon: ReactNode; title: string; tone: string; art?: string; children: ReactNode }) {
  return (
    <article
      className="relative flex h-48 w-[84%] shrink-0 snap-center flex-col overflow-hidden rounded-[22px] p-5 text-white ring-1 ring-white/10 md:w-[360px]"
      style={{ background: tone }}
    >
      {art && <img src={art} alt="" aria-hidden="true" className="absolute inset-0 size-full scale-125 object-cover opacity-35 blur-2xl" />}
      <span className="absolute inset-0 bg-linear-to-t from-black/45 to-transparent" />
      <p className="relative flex items-center gap-1.5 text-[13px] font-semibold tracking-wide text-white/85 uppercase">
        {icon} {title}
      </p>
      <div className="relative mt-auto min-w-0">{children}</div>
    </article>
  );
}

/** The cards in a row you swipe through, with dots for where you are. */
function Cards({ children, count }: { children: ReactNode; count: number }) {
  const t = useT();
  const row = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const onScroll = () => {
    const el = row.current;
    if (!el) return;
    const card = el.firstElementChild as HTMLElement | null;
    const step = card ? card.offsetWidth + 12 : el.clientWidth;
    setAt(Math.min(count - 1, Math.round(el.scrollLeft / step)));
  };
  const go = (i: number) => {
    const el = row.current;
    const card = el?.children[i] as HTMLElement | undefined;
    if (el && card) el.scrollTo({ left: card.offsetLeft - (el.clientWidth - card.offsetWidth) / 2, behavior: "smooth" });
  };
  return (
    <section aria-label={t.stats.cards}>
      <div ref={row} onScroll={onScroll} className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 md:px-6">
        {children}
      </div>
      <div className="mt-3 flex justify-center gap-1.5">
        {Array.from({ length: count }, (_, i) => (
          <button
            key={i}
            type="button"
            onClick={() => go(i)}
            aria-label={t.stats.cardOf(i + 1, count)}
            aria-current={i === at || undefined}
            className={cn("h-1.5 rounded-full transition-all duration-300", i === at ? "w-5 bg-fg" : "w-1.5 bg-fg-3/50")}
          />
        ))}
      </div>
    </section>
  );
}

/** "Your stats": highlights to swipe through, time listened, top artists and channels, most played tracks. */
export default function Stats() {
  const t = useT();
  const lang = useI18n((s) => s.lang);
  const duration = useDuration();
  const days = useListening((s) => s.days);
  const before = useListening((s) => s.before);
  const history = useLibrary((s) => s.history);
  const tap = usePlayer((s) => s.tap);
  const [period, setPeriod] = useState<Period>("week");
  const span = PERIODS[period];

  const locale = lang === "km" ? "km-KH" : "en";
  const now = Date.now();
  const firstKept = Object.keys(days).sort()[0];
  const firstDay = before.from ?? firstKept;
  const daysSince = (key: string | undefined) => (key ? Math.max(1, Math.round((now - new Date(`${key}T00:00`).getTime()) / DAY) + 1) : 1);
  // Days the period covers: for Lifetime, every day since the first one counted.
  const length = span || daysSince(firstDay);

  const inPeriod = useMemo(() => {
    const keys = span ? new Set(Array.from({ length: span }, (_, i) => dayKey(now - i * DAY))) : null;
    return Object.entries(days).filter(([k]) => !keys || keys.has(k));
  }, [days, span, now]);
  // Lifetime also counts the days too old to be kept one by one.
  const older = span ? null : before;

  const total = inPeriod.reduce((n, [, d]) => n + d.s, 0) + (older?.s ?? 0);
  const songs = inPeriod.reduce((n, [, d]) => n + (d.song ?? 0), 0) + (older?.song ?? 0);
  const videos = inPeriod.reduce((n, [, d]) => n + (d.video ?? 0), 0) + (older?.video ?? 0);

  const bars = useMemo((): Bar[] => {
    // Today and Week: the last seven days (today's bar last); Month: thirty days; Year and Lifetime: twelve months.
    const daysShown = span === 1 || span === 7 ? 7 : span === 30 ? 30 : 0;
    if (daysShown) {
      const short = new Intl.DateTimeFormat(locale, daysShown === 7 ? { weekday: "short" } : { day: "numeric" });
      const long = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" });
      return Array.from({ length: daysShown }, (_, i) => {
        const at = now - (daysShown - 1 - i) * DAY;
        const key = dayKey(at);
        return { key, label: short.format(at), long: long.format(at), seconds: days[key]?.s ?? 0 };
      });
    }
    const short = new Intl.DateTimeFormat(locale, { month: "short" });
    const long = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" });
    const d = new Date(now);
    return Array.from({ length: 12 }, (_, i) => {
      const month = new Date(d.getFullYear(), d.getMonth() - (11 - i), 1);
      const prefix = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}`;
      const seconds = Object.entries(days)
        .filter(([k]) => k.startsWith(prefix))
        .reduce((n, [, v]) => n + v.s, 0);
      return { key: prefix, label: short.format(month), long: long.format(month), seconds };
    });
  }, [days, span, locale, now]);

  const artists = useMemo(() => {
    const by = new Map<string, number>(Object.entries(older?.a ?? {}));
    for (const [, d] of inPeriod) for (const [name, s] of Object.entries(d.a ?? {})) by.set(name, (by.get(name) ?? 0) + s);
    by.delete("?");
    return [...by.entries()].sort((a, b) => b[1] - a[1]);
  }, [inPeriod, older]);
  const topArtists = artists.slice(0, 5);

  const topTracks = useMemo(
    () =>
      history
        .filter((h) => !span || now - (h.playedAt ?? 0) < span * DAY)
        .sort((a, b) => (b.plays ?? 1) - (a.plays ?? 1) || (b.playedAt ?? 0) - (a.playedAt ?? 0))
        .slice(0, 10),
    [history, span, now],
  );
  const topQueue = useMemo(() => topTracks.map(plain), [topTracks]);
  const artistMax = topArtists[0]?.[1] ?? 1;

  // Habits: the streak running up to today (or yesterday, if nothing played yet today), the longest one in the
  // period, how many of its days had any listening, and the busiest of them.
  const habits = useMemo(() => {
    const listened = (k: string) => (days[k]?.s ?? 0) >= STREAK_MIN;
    let current = 0;
    for (let i = listened(dayKey(now)) ? 0 : 1; listened(dayKey(now - i * DAY)); i++) current++;
    let longest = 0;
    let run = 0;
    for (let i = Math.min(length, daysSince(firstKept)) - 1; i >= 0; i--) {
      run = listened(dayKey(now - i * DAY)) ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
    const active = inPeriod.filter(([, d]) => d.s >= STREAK_MIN);
    const busiest = [...active].sort((a, b) => b[1].s - a[1].s)[0];
    return { current, longest, active: active.length, busiest };
  }, [days, inPeriod, length, now, firstKept]);

  const topArtist = artists[0];
  const topSong = topTracks[0];
  const artistArt = topArtist ? history.find((h) => h.artist === topArtist[0] || h.artist?.includes(topArtist[0]))?.thumb : undefined;
  const dateShort = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" });

  return (
    <div className="pb-10">
      <PageHeader title={t.stats.title} actions={<BackButton fallback={paths.library} />} />
      <div className="px-4 pt-2 pb-4 md:px-6 md:pt-8">
        <h1 className="text-[28px] leading-tight font-bold tracking-tight md:text-5xl">{t.stats.title}</h1>
        <p className="mt-1 text-sm text-fg-2">
          {firstDay ? t.stats.since(new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric" }).format(new Date(`${firstDay}T00:00`))) : t.stats.notYet}
        </p>
      </div>

      <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pb-5 md:px-6" role="tablist">
        {(Object.keys(PERIODS) as Period[]).map((p) => (
          <button
            key={p}
            type="button"
            role="tab"
            aria-selected={p === period}
            onClick={() => setPeriod(p)}
            className={cn("h-9 shrink-0 rounded-full px-4 text-sm font-medium whitespace-nowrap transition-colors", p === period ? "bg-accent text-accent-ink" : "bg-surface-2 hover:bg-surface-3")}
          >
            {t.stats.periods[p]}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-10">
        <Cards count={4}>
          <StatCard icon={<TimerIcon size={16} weight="bold" />} title={t.stats.timeCard} tone="linear-gradient(135deg, color-mix(in oklab, var(--accent) 65%, #0f172a), #312e81)">
            <p className="text-[40px] leading-none font-bold tracking-tight tabular-nums">{duration(total)}</p>
            <p className="mt-2 truncate text-sm text-white/80">{t.stats.songsVideos(duration(songs), duration(videos))}</p>
            <p className="truncate text-sm text-white/80">{t.stats.aDay(duration(total / length))}</p>
          </StatCard>
          <StatCard icon={<MicrophoneStageIcon size={16} weight="bold" />} title={t.stats.topArtistCard} tone="linear-gradient(135deg, #be185d, #7c2d12)" art={artistArt}>
            {topArtist ? (
              <>
                <p className="truncate text-[30px] leading-tight font-bold tracking-tight">{topArtist[0]}</p>
                <p className="mt-1 text-sm text-white/80">{duration(topArtist[1])}</p>
                <p className="text-sm text-white/80">{t.stats.share(Math.round((topArtist[1] / Math.max(1, total)) * 100))}</p>
              </>
            ) : (
              <p className="text-sm text-white/80">{t.stats.nothingYet}</p>
            )}
          </StatCard>
          <StatCard icon={<MusicNotesIcon size={16} weight="bold" />} title={t.stats.topSongCard} tone="linear-gradient(135deg, #0e7490, #1e3a8a)" art={topSong?.thumb}>
            {topSong ? (
              <button type="button" onClick={() => tap(topQueue, 0)} className="flex w-full items-center gap-3 text-left">
                <Artwork src={topSong.thumb} className="size-16 shrink-0 rounded-[12px] shadow-lg" />
                <span className="min-w-0">
                  <span className="block truncate text-xl font-bold">{topSong.title}</span>
                  <span className="block truncate text-sm text-white/80">{topSong.artist}</span>
                  <span className="block text-sm text-white/80">{t.stats.plays(topSong.plays ?? 1)}</span>
                </span>
              </button>
            ) : (
              <p className="text-sm text-white/80">{t.stats.nothingYet}</p>
            )}
          </StatCard>
          <StatCard icon={<FireIcon size={16} weight="bold" />} title={t.stats.habitsCard} tone="linear-gradient(135deg, #c2410c, #4c1d95)">
            <p className="text-[30px] leading-tight font-bold tracking-tight">{t.stats.streak(habits.current)}</p>
            <p className="mt-1 truncate text-sm text-white/80">
              {span === 1 ? t.stats.longest(habits.longest) : `${t.stats.longest(habits.longest)} · ${t.stats.daysListened(habits.active, length)}`}
            </p>
            <p className="truncate text-sm text-white/80">
              {habits.busiest && span !== 1
                ? t.stats.busiest(dateShort.format(new Date(`${habits.busiest[0]}T00:00`)), duration(habits.busiest[1].s))
                : t.stats.artistsCount(artists.length)}
            </p>
          </StatCard>
        </Cards>

        <div className="grid grid-cols-2 gap-2 px-4 md:grid-cols-4 md:px-6">
          <Tile label={t.stats.listened} value={duration(total)} />
          <Tile label={t.stats.songs} value={duration(songs)} />
          <Tile label={t.stats.videos} value={duration(videos)} />
          <Tile label={t.stats.dailyAverage} value={duration(total / length)} />
        </div>

        <Section title={span === 365 || span === 0 ? t.stats.perMonth : t.stats.perDay}>
          <ListeningChart bars={bars} />
        </Section>

        <Section title={t.stats.topArtists}>
          {topArtists.length ? (
            <ol className="flex flex-col gap-3 px-4 md:px-6">
              {topArtists.map(([name, s], i) => (
                <li key={name} className="flex items-center gap-3">
                  <span className="w-5 text-right font-mono text-sm text-fg-3">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="truncate font-medium">{name}</span>
                      <span className="shrink-0 text-xs text-fg-2 tabular-nums">{duration(s)}</span>
                    </div>
                    <span className="mt-1.5 block h-1.5 rounded-full bg-surface-3">
                      <span className="block h-full rounded-full bg-accent/70" style={{ width: `${Math.max(3, (s / artistMax) * 100)}%` }} />
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="px-4 text-sm text-fg-3 md:px-6">{t.stats.nothingYet}</p>
          )}
        </Section>

        <Section title={t.stats.topTracks}>
          {topTracks.length ? (
            <ol className="px-2 md:px-3">
              {topTracks.map((track, i) => (
                <li key={track.id}>
                  <button
                    type="button"
                    onClick={() => tap(topQueue, i)}
                    className="flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-surface-2 md:px-3"
                  >
                    <span className="w-5 text-right font-mono text-sm text-fg-3">{i + 1}</span>
                    <Artwork src={track.thumb} className="size-11 shrink-0 rounded-[10px]" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium">{track.title}</span>
                      <span className="block truncate text-[13px] text-fg-2">{track.artist}</span>
                    </span>
                    <span className="shrink-0 text-xs text-fg-2 tabular-nums">{t.stats.plays(track.plays ?? 1)}</span>
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <p className="px-4 text-sm text-fg-3 md:px-6">{t.stats.nothingYet}</p>
          )}
        </Section>

        <p className="flex items-start gap-2 px-4 text-xs text-fg-3 md:px-6">
          <ChartBarIcon size={14} className="mt-0.5 shrink-0" /> {t.stats.note}
        </p>
      </div>
    </div>
  );
}
