import { CheckIcon, GaugeIcon, MoonIcon, RadioIcon } from "@phosphor-icons/react";
import { useEffect, useState, type ReactNode } from "react";
import { useT } from "../i18n";
import { cn, formatTime } from "../lib/format";
import { SPEEDS, selectCurrent, speedKind, usePlayer } from "../player/player";
import { Modal } from "./Modal";

const SLEEP_MINUTES = [15, 30, 45, 60, 90] as const;

function Pill({ active, onClick, label, children }: { active?: boolean; onClick: () => void; label: string; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium ring-1 transition-colors",
        active ? "bg-accent-soft text-accent-text ring-accent/40" : "text-fg-2 ring-line hover:text-fg",
      )}
    >
      {children}
    </button>
  );
}

function Option({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={selected}
      onClick={onClick}
      className="flex w-full items-center justify-between rounded-xl px-3 py-3 text-left text-[15px] hover:bg-surface-3"
    >
      {children}
      {selected && <CheckIcon size={18} weight="bold" className="text-accent-text" />}
    </button>
  );
}

/** Time left on the sleep timer, ticking every second while it runs. */
function useSleepLeft(endsAt: number | null): number | null {
  const [, tick] = useState(0);
  useEffect(() => {
    if (endsAt === null) return;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [endsAt]);
  return endsAt === null ? null : Math.max(0, Math.round((endsAt - Date.now()) / 1000));
}

/**
 * Speed and sleep timer, under the player's controls. Speed is kept apart for songs and for videos, so news can run at
 * 1.25× while music plays as it is; the menu says which one it's setting.
 */
/** Speed and sleep timer pills; with `radio`, also one to start a radio from what's playing (the phone's full player). */
export function PlayerExtras({ className, radio = false }: { className?: string; radio?: boolean }) {
  const t = useT();
  const track = usePlayer(selectCurrent);
  const speeds = usePlayer((s) => s.speeds);
  const sleep = usePlayer((s) => s.sleep);
  const setSpeed = usePlayer((s) => s.setSpeed);
  const setSleep = usePlayer((s) => s.setSleep);
  const startRadio = usePlayer((s) => s.startRadio);
  const [menu, setMenu] = useState<"speed" | "sleep" | null>(null);
  const left = useSleepLeft(sleep.endsAt);

  const kind = speedKind(track);
  const rate = speeds[kind] || 1;
  const sleeping = sleep.endsAt !== null || sleep.atTrackEnd;
  const sleepLabel = sleep.atTrackEnd ? t.player.sleepEndShort : left !== null ? formatTime(left) : t.player.sleep;

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Pill active={rate !== 1} onClick={() => setMenu("speed")} label={t.player.speedFor(kind === "video")}>
        <GaugeIcon size={16} /> {rate === 1 ? "1×" : `${rate}×`}
      </Pill>
      <Pill active={sleeping} onClick={() => setMenu("sleep")} label={t.player.sleepTimer}>
        <MoonIcon size={16} weight={sleeping ? "fill" : "regular"} /> {sleepLabel}
      </Pill>
      {radio && track && (
        <Pill onClick={() => void startRadio(track)} label={t.nowPlaying.startRadio}>
          <RadioIcon size={16} /> {t.player.radio}
        </Pill>
      )}

      <Modal open={menu === "speed"} onClose={() => setMenu(null)} title={t.player.speedFor(kind === "video")}>
        <div role="menu" className="flex flex-col">
          {SPEEDS.map((value) => (
            <Option
              key={value}
              selected={value === rate}
              onClick={() => {
                setSpeed(value);
                setMenu(null);
              }}
            >
              {value === 1 ? t.player.speedNormal : `${value}×`}
            </Option>
          ))}
        </div>
        <p className="px-3 pt-2 text-xs text-fg-3">{t.player.speedNote}</p>
      </Modal>

      <Modal open={menu === "sleep"} onClose={() => setMenu(null)} title={t.player.sleepTimer}>
        <div role="menu" className="flex flex-col">
          {SLEEP_MINUTES.map((minutes) => (
            <Option
              key={minutes}
              selected={false}
              onClick={() => {
                setSleep(minutes);
                setMenu(null);
              }}
            >
              {t.player.sleepIn(minutes)}
            </Option>
          ))}
          <Option
            selected={sleep.atTrackEnd}
            onClick={() => {
              setSleep("track");
              setMenu(null);
            }}
          >
            {t.player.sleepEnd}
          </Option>
          {sleeping && (
            <button
              type="button"
              onClick={() => {
                setSleep(null);
                setMenu(null);
              }}
              className="mt-1 rounded-xl px-3 py-3 text-left text-[15px] text-danger hover:bg-surface-3"
            >
              {t.player.sleepOff}
            </button>
          )}
        </div>
      </Modal>
    </div>
  );
}
