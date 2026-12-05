import { CaretRightIcon, SlidersHorizontalIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useT } from "../i18n";
import { cn } from "../lib/format";
import { BANDS, equalizerAvailable, MAX_DB, PRESETS, useEqualizer, type Preset } from "../stores/equalizer";
import { useSponsor } from "../stores/sponsor";
import { SwitchRow } from "./CustomizeSection";
import { Modal } from "./Modal";

const bandLabel = (hz: number) => (hz >= 1000 ? `${hz / 1000}k` : String(hz));

/** Ten vertical sliders (bass to treble) and the ready-made settings. */
export function EqualizerDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const { on, preset, gains, setOn, setPreset, setGain } = useEqualizer();
  return (
    <Modal open={open} onClose={onClose} title={t.eq.title}>
      <div className="flex flex-col gap-4">
        <div className="rounded-[16px] bg-surface-1 ring-1 ring-line">
          <SwitchRow label={t.eq.enable} body={t.eq.body} checked={on} onChange={setOn} />
        </div>

        <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1" role="radiogroup" aria-label={t.eq.presets}>
          {(Object.keys(PRESETS) as Exclude<Preset, "custom">[]).map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={on && preset === p}
              onClick={() => setPreset(p)}
              className={cn(
                "h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors",
                on && preset === p ? "bg-accent text-accent-ink" : "bg-surface-2 text-fg-2 hover:bg-surface-3 hover:text-fg",
              )}
            >
              {t.eq.preset[p]}
            </button>
          ))}
          {preset === "custom" && (
            <span className="flex h-8 shrink-0 items-center rounded-full bg-accent-soft px-3.5 text-[13px] font-medium text-accent-text">
              {t.eq.preset.custom}
            </span>
          )}
        </div>

        <div className={cn("flex flex-col gap-1 rounded-[16px] bg-surface-1 px-2 pt-3 pb-2 ring-1 ring-line transition-opacity", !on && "opacity-60")}>
          <div className="flex justify-between px-1 text-[10px] text-fg-3 tabular-nums">
            <span>+{MAX_DB} dB</span>
            <span>0</span>
            <span>−{MAX_DB} dB</span>
          </div>
          <div className="grid grid-cols-10 gap-0.5">
            {BANDS.map((hz, i) => (
              <div key={hz} className="flex flex-col items-center gap-1.5">
                <span className="text-[10px] font-medium text-fg-2 tabular-nums">{gains[i]! > 0 ? `+${gains[i]}` : gains[i]}</span>
                <input
                  type="range"
                  min={-MAX_DB}
                  max={MAX_DB}
                  step={1}
                  value={gains[i]}
                  onChange={(e) => setGain(i, Number(e.target.value))}
                  aria-label={t.eq.band(bandLabel(hz))}
                  aria-valuetext={`${gains[i]} dB`}
                  className="eq-slider h-36 w-6 cursor-pointer accent-[var(--color-accent)]"
                  style={{ writingMode: "vertical-lr", direction: "rtl" }}
                />
                <span className="text-[10px] text-fg-3 tabular-nums">{bandLabel(hz)}</span>
              </div>
            ))}
          </div>
          <div className="flex justify-between px-1 pt-1 text-[11px] text-fg-3">
            <span>{t.eq.bass}</span>
            <span>{t.eq.mids}</span>
            <span>{t.eq.treble}</span>
          </div>
        </div>
        <p className="text-xs text-fg-3">{t.eq.note}</p>
      </div>
    </Modal>
  );
}

/** Settings › Sound: the equalizer and skipping the non-music parts of videos. */
export function SoundSection() {
  const t = useT();
  const [eqOpen, setEqOpen] = useState(false);
  const eqOn = useEqualizer((s) => s.on);
  const preset = useEqualizer((s) => s.preset);
  const sponsor = useSponsor((s) => s.on);
  const setSponsor = useSponsor((s) => s.setOn);
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-xs font-medium text-fg-3">
        <SlidersHorizontalIcon size={14} /> {t.eq.section}
      </h3>
      <div className="flex flex-col divide-y divide-line rounded-[16px] bg-surface-1 ring-1 ring-line">
        {equalizerAvailable && (
          <button type="button" onClick={() => setEqOpen(true)} className="flex items-center justify-between gap-3 px-3 py-2.5 text-left">
            <span>
              <span className="block text-sm font-medium">{t.eq.title}</span>
              <span className="block text-xs text-fg-2">{eqOn ? t.eq.preset[preset] : t.settings.off}</span>
            </span>
            <CaretRightIcon size={16} className="shrink-0 text-fg-3" />
          </button>
        )}
        <SwitchRow label={t.sponsor.title} body={t.sponsor.body} checked={sponsor} onChange={setSponsor} />
      </div>
      {equalizerAvailable && <EqualizerDialog open={eqOpen} onClose={() => setEqOpen(false)} />}
    </section>
  );
}
