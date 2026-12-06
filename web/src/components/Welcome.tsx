import { CheckIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { useI18n, useT } from "../i18n";
import { api } from "../lib/api";
import { cn } from "../lib/format";
import { useLibrary } from "../stores/library";
import { COUNTRIES, usePopular } from "../stores/popular";
import { useTaste, type PickedArtist } from "../stores/taste";
import { Artwork } from "./Artwork";

/**
 * First launch: pick a few artists from your country's top artists. Each pick brings in artists like them (from its
 * page's "Fans also like"); the picks start "Made for you" before there's any History.
 */
export function Welcome() {
  const t = useT();
  const lang = useI18n((s) => s.lang);
  const done = useTaste((s) => s.done);
  const finish = useTaste((s) => s.finish);
  const ready = useLibrary((s) => s.status === "ready");
  const hasHistory = useLibrary((s) => s.history.length > 0);
  const country = usePopular((s) => s.country);
  const setCountry = usePopular((s) => s.setCountry);
  const [artists, setArtists] = useState<PickedArtist[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const open = ready && !done && !hasHistory;

  // Someone who already listens doesn't need it.
  useEffect(() => {
    if (ready && !done && hasHistory) finish([]);
  }, [ready, done, hasHistory, finish]);

  useEffect(() => {
    if (!open) return;
    setFailed(false);
    let live = true;
    api
      .explore(country)
      .then((e) => {
        if (!live) return;
        // Picks stay (on top); the new country's artists come after them.
        setArtists((had) => {
          const kept = had.filter((a) => picked.includes(a.id));
          return [...kept, ...e.artists.filter((a) => !kept.some((k) => k.id === a.id))];
        });
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [open, country]);

  const names = useMemo(() => {
    try {
      return new Intl.DisplayNames([lang], { type: "region" });
    } catch {
      return null;
    }
  }, [lang]);
  const nameOf = (c: string) => (c === "ZZ" ? t.home.worldwide : (names?.of(c) ?? c));

  const toggle = (a: PickedArtist) => {
    if (picked.includes(a.id)) return setPicked((p) => p.filter((x) => x !== a.id));
    setPicked((p) => [...p, a.id]);
    // Artists like this one join the grid right after it.
    void api
      .artist(a.id)
      .then((page) =>
        setArtists((list) => {
          const at = list.findIndex((x) => x.id === a.id);
          const known = new Set(list.map((x) => x.id));
          const more = page.related
            .filter((r) => !known.has(r.id) && r.thumb)
            .slice(0, 4)
            .map((r) => ({ id: r.id, name: r.name, thumb: r.thumb }));
          return [...list.slice(0, at + 1), ...more, ...list.slice(at + 1)];
        }),
      )
      .catch(() => {});
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.03 }}
          transition={{ duration: 0.3 }}
          className="fixed inset-0 z-[60] flex flex-col bg-bg pt-[env(safe-area-inset-top)]"
        >
          <div className="flex flex-col gap-2 px-5 pt-8 pb-4 md:px-10">
            <h1 className="text-[28px] leading-tight font-bold tracking-tight md:text-4xl">{t.welcome.title}</h1>
            <p className="text-sm text-fg-2">{t.welcome.body}</p>
            <div className="no-scrollbar -mx-5 mt-2 flex gap-2 overflow-x-auto px-5 md:-mx-10 md:px-10">
              {COUNTRIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCountry(c)}
                  className={cn("h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium", c === country ? "bg-accent text-accent-ink" : "bg-surface-2 text-fg-2")}
                >
                  {nameOf(c)}
                </button>
              ))}
            </div>
          </div>

          <div className="scroll-area min-h-0 flex-1 overflow-y-auto px-4 pb-32 md:px-9">
            {failed ? (
              <p className="py-16 text-center text-sm text-fg-2">{t.welcome.failed}</p>
            ) : !artists.length ? (
              <div className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 md:grid-cols-6">
                {Array.from({ length: 12 }, (_, i) => (
                  <span key={i} className="aspect-square animate-pulse rounded-full bg-surface-2" />
                ))}
              </div>
            ) : (
              <motion.ul layout className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 md:grid-cols-6">
                <AnimatePresence initial={false}>
                  {artists.map((a) => {
                    const on = picked.includes(a.id);
                    return (
                      <motion.li
                        key={a.id}
                        layout
                        initial={{ opacity: 0, scale: 0.6 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ type: "spring", stiffness: 380, damping: 30 }}
                      >
                        <button type="button" onClick={() => toggle(a)} aria-pressed={on} className="flex w-full flex-col items-center gap-2 text-center">
                          <span className="relative block w-full">
                            <Artwork src={a.thumb} className={cn("aspect-square w-full rounded-full transition-transform duration-200", on && "scale-90")} />
                            <AnimatePresence>
                              {on && (
                                <motion.span
                                  initial={{ scale: 0 }}
                                  animate={{ scale: 1 }}
                                  exit={{ scale: 0 }}
                                  className="absolute right-1 bottom-1 grid size-7 place-items-center rounded-full bg-accent text-accent-ink ring-4 ring-bg"
                                >
                                  <CheckIcon size={15} weight="bold" />
                                </motion.span>
                              )}
                            </AnimatePresence>
                          </span>
                          <span className={cn("line-clamp-2 text-[13px] font-medium", on ? "text-accent-text" : "text-fg")}>{a.name}</span>
                        </button>
                      </motion.li>
                    );
                  })}
                </AnimatePresence>
              </motion.ul>
            )}
          </div>

          <div className="safe-bottom absolute inset-x-0 bottom-0 flex items-center gap-3 bg-linear-to-t from-bg via-bg/95 to-transparent px-5 pt-10 pb-5 md:px-10">
            <button type="button" onClick={() => finish([])} className="h-12 rounded-full px-5 text-sm font-semibold text-fg-2 hover:text-fg">
              {t.welcome.skip}
            </button>
            <button
              type="button"
              disabled={!picked.length}
              onClick={() => finish(picked.map((id) => artists.find((a) => a.id === id)).filter((a): a is PickedArtist => !!a))}
              className="h-12 flex-1 rounded-full bg-accent font-semibold text-accent-ink transition-opacity disabled:opacity-40"
            >
              {picked.length ? t.welcome.done(picked.length) : t.welcome.pickSome}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
