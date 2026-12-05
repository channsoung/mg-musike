import { ArrowClockwiseIcon, HeartIcon, MagnifyingGlassIcon, PauseIcon, PlayIcon, RadioIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { useRemote } from "../hooks/useRemote";
import { useI18n, useT } from "../i18n";
import { api } from "../lib/api";
import { cn } from "../lib/format";
import { stationTrack, type Station } from "../lib/types";
import { selectCurrent, usePlayer } from "../player/player";
import { COUNTRIES, usePopular } from "../stores/popular";
import { useStations } from "../stores/stations";
import { Section } from "./Page";

/** Plays a station from a list: the rest of the list follows it in the queue, so Next tunes to the next one. */
function usePlayStation() {
  const tap = usePlayer((s) => s.tap);
  return (list: Station[], i: number) => tap(list.map(stationTrack), i);
}

function StationLogo({ station, className }: { station: Station; className?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={cn("relative grid shrink-0 place-items-center overflow-hidden bg-surface-3 text-fg-3", className)}>
      {station.favicon && !failed ? (
        <img
          src={station.favicon}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="size-full bg-white object-contain p-2"
        />
      ) : (
        <RadioIcon size={28} />
      )}
    </span>
  );
}

function StationCard({ station, onPlay }: { station: Station; onPlay: () => void }) {
  const t = useT();
  const current = usePlayer(selectCurrent);
  const status = usePlayer((s) => s.status);
  const toggle = usePlayer((s) => s.toggle);
  const favorite = useStations((s) => s.favorites.some((f) => f.id === station.id));
  const toggleFavorite = useStations((s) => s.toggleFavorite);
  const isCurrent = current?.id === station.id;
  const playing = isCurrent && (status === "playing" || status === "loading");
  return (
    <div className="group relative flex w-36 shrink-0 snap-start flex-col gap-2 md:w-44">
      <button
        type="button"
        onClick={() => (isCurrent ? toggle() : onPlay())}
        aria-label={playing ? t.common.pause : t.stations.play(station.name)}
        className="relative block text-left"
      >
        <StationLogo station={station} className={cn("aspect-square w-full rounded-[14px]", isCurrent && "ring-2 ring-accent")} />
        <span
          className={cn(
            "absolute right-2 bottom-2 grid size-10 place-items-center rounded-full bg-accent text-accent-ink shadow-lg transition-opacity",
            isCurrent ? "opacity-100" : "opacity-0 group-hover:opacity-100",
          )}
        >
          {playing ? <PauseIcon size={18} weight="fill" /> : <PlayIcon size={18} weight="fill" />}
        </span>
        {isCurrent && (
          <span className="absolute top-2 left-2 rounded-full bg-danger px-2 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase">
            {t.stations.live}
          </span>
        )}
      </button>
      <span className="flex min-w-0 items-start gap-1">
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-sm leading-snug font-medium">{station.name}</span>
          <span className="block truncate text-xs text-fg-2">{station.tags.slice(0, 2).join(", ") || station.country}</span>
        </span>
        <button
          type="button"
          onClick={() => toggleFavorite(station)}
          aria-label={favorite ? t.stations.unstar : t.stations.star}
          title={favorite ? t.stations.unstar : t.stations.star}
          className={cn("grid size-8 shrink-0 place-items-center rounded-full", favorite ? "text-accent-text" : "text-fg-3 hover:text-fg")}
        >
          <HeartIcon size={16} weight={favorite ? "fill" : "regular"} />
        </button>
      </span>
    </div>
  );
}

function Row({ stations }: { stations: Station[] }) {
  const play = usePlayStation();
  return (
    <div className="no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 md:scroll-px-6 md:px-6">
      {stations.map((s, i) => (
        <StationCard key={s.id} station={s} onPlay={() => play(stations, i)} />
      ))}
    </div>
  );
}

function Grid({ stations }: { stations: Station[] }) {
  const play = usePlayStation();
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-6 px-4 sm:grid-cols-3 md:px-6 lg:grid-cols-4 xl:grid-cols-5 [&>*]:w-auto">
      {stations.map((s, i) => (
        <StationCard key={s.id} station={s} onPlay={() => play(stations, i)} />
      ))}
    </div>
  );
}

function Loading() {
  return (
    <div className="flex gap-4 overflow-hidden px-4 md:px-6">
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="aspect-square w-36 shrink-0 animate-pulse rounded-[14px] bg-surface-2 md:w-44" />
      ))}
    </div>
  );
}

/** Home's "Radio": live stations, nearest first (the country picked for Popular), with search and your own. */
export function RadioShelf() {
  const t = useT();
  const lang = useI18n((s) => s.lang);
  const country = usePopular((s) => s.country);
  const setCountry = usePopular((s) => s.setCountry);
  const favorites = useStations((s) => s.favorites);
  const recent = useStations((s) => s.recent);
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const top = useRemote<Station[]>(`stations:${country}`, () => api.stations(country));
  const world = useRemote<Station[]>("stations:ZZ", () => api.stations("ZZ"));
  const [found, setFound] = useState<Station[] | "loading" | "error" | null>(null);

  // Searched shortly after typing stops.
  useEffect(() => {
    const id = setTimeout(() => setQuery(text.trim()), 400);
    return () => clearTimeout(id);
  }, [text]);
  useEffect(() => {
    if (!query) return setFound(null);
    const ctrl = new AbortController();
    setFound("loading");
    api
      .searchStations(query, ctrl.signal)
      .then(setFound)
      .catch((e: Error) => e.name !== "AbortError" && setFound("error"));
    return () => ctrl.abort();
  }, [query]);

  const names = useMemo(() => {
    try {
      return new Intl.DisplayNames([lang], { type: "region" });
    } catch {
      return null;
    }
  }, [lang]);
  const nameOf = (c: string) => (c === "ZZ" ? t.home.worldwide : (names?.of(c) ?? c));

  return (
    <>
      <div className="relative mx-4 -mt-4 md:mx-6">
        <MagnifyingGlassIcon size={18} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-fg-3" />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t.stations.search}
          aria-label={t.stations.search}
          enterKeyHint="search"
          className="h-11 w-full rounded-full border border-line-strong bg-surface-2 pr-10 pl-10 text-[16px] placeholder:text-fg-3 focus:border-accent focus:outline-none"
        />
        {text && (
          <button
            type="button"
            onClick={() => setText("")}
            aria-label={t.search.clear}
            className="absolute top-1/2 right-2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-fg-3 hover:text-fg"
          >
            <XIcon size={16} />
          </button>
        )}
      </div>

      {found !== null ? (
        <Section title={t.stations.results(query)}>
          {found === "loading" ? (
            <Loading />
          ) : found === "error" ? (
            <p className="px-4 text-sm text-fg-3 md:px-6">{t.stations.failed}</p>
          ) : found.length ? (
            <Grid stations={found} />
          ) : (
            <p className="px-4 text-sm text-fg-3 md:px-6">{t.stations.none}</p>
          )}
        </Section>
      ) : (
        <>
          {favorites.length > 0 && (
            <Section title={t.stations.yours}>
              <Row stations={favorites} />
            </Section>
          )}
          {recent.length > 0 && (
            <Section title={t.stations.recent}>
              <Row stations={recent} />
            </Section>
          )}
          <Section title={t.stations.popularIn(nameOf(country))}>
            <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 md:px-6" role="radiogroup" aria-label={t.home.popularWhere}>
              {COUNTRIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={c === country}
                  onClick={() => setCountry(c)}
                  className={cn(
                    "h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors",
                    c === country ? "bg-fg text-bg" : "bg-surface-2 text-fg-2 hover:bg-surface-3 hover:text-fg",
                  )}
                >
                  {nameOf(c)}
                </button>
              ))}
            </div>
            {top.status === "loading" ? (
              <Loading />
            ) : top.status === "error" || !top.data.length ? (
              <button type="button" onClick={top.retry} className="mx-4 flex items-center gap-2 text-sm text-fg-3 hover:text-fg md:mx-6">
                <ArrowClockwiseIcon size={16} /> {top.status === "error" ? t.stations.failed : t.stations.none}
              </button>
            ) : (
              <Grid stations={top.data} />
            )}
          </Section>
          {country !== "ZZ" && world.status === "ok" && world.data.length > 0 && (
            <Section title={t.stations.popularIn(t.home.worldwide)}>
              <Row stations={world.data.slice(0, 30)} />
            </Section>
          )}
          <p className="px-4 text-xs text-fg-3 md:px-6">{t.stations.credit}</p>
        </>
      )}
    </>
  );
}
