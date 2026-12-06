import { useT } from "../i18n";
import { cn } from "../lib/format";
import { effectsAvailable } from "../stores/equalizer";
import { REMIX_PRESETS, useRemix, type RemixPreset, type Reverb } from "../stores/remix";
import { SwitchRow } from "./CustomizeSection";
import { Modal } from "./Modal";

function Slider({ label, value, min, max, step, shown, onChange, disabled }: { label: string; value: number; min: number; max: number; step: number; shown: string; onChange: (v: number) => void; disabled?: boolean }) {
  return (
    <label className={cn("flex flex-col gap-1.5 px-3 py-2", disabled && "opacity-40")}>
      <span className="flex justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-fg-2 tabular-nums">{shown}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-[var(--color-accent)]" />
    </label>
  );
}

/** Speed and pitch, reverb, bass and 8D, with presets such as Slowed + reverb (stores/remix.ts). */
export function RemixSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const r = t.remix;
  const s = useRemix();

  return (
    <Modal open={open} onClose={onClose} title={r.title}>
      <div className="flex flex-col gap-3">
        <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1">
          {(Object.keys(REMIX_PRESETS) as RemixPreset[]).map((p) => {
            const needsFx = REMIX_PRESETS[p].reverb !== "off" || REMIX_PRESETS[p].eightD;
            return (
              <button
                key={p}
                type="button"
                onClick={() => s.usePreset(p)}
                disabled={needsFx && !effectsAvailable && p === "eightD"}
                className={cn(
                  "h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors disabled:opacity-40",
                  s.preset === p ? "bg-accent text-accent-ink" : "bg-surface-3 hover:bg-surface-4",
                )}
              >
                {r.presets[p]}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col rounded-[14px] bg-surface-2 py-1">
          <Slider label={r.speed} value={s.speed} min={0.5} max={2} step={0.05} shown={`${s.speed.toFixed(2)}×`} onChange={(speed) => s.set({ speed })} />
          <SwitchRow label={r.pitchWithSpeed} body={r.pitchWithSpeedBody} checked={s.pitchWithSpeed} onChange={(pitchWithSpeed) => s.set({ pitchWithSpeed })} />
        </div>

        <div className={cn("flex flex-col rounded-[14px] bg-surface-2 py-1", !effectsAvailable && "opacity-60")}>
          <div className="px-3 py-2">
            <p className="pb-1.5 text-sm font-medium">{r.reverb}</p>
            <div className="flex gap-1.5" role="radiogroup" aria-label={r.reverb}>
              {(["off", "room", "hall", "cathedral"] as Reverb[]).map((v) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={s.reverb === v}
                  disabled={!effectsAvailable}
                  onClick={() => s.set({ reverb: v })}
                  className={cn("h-8 flex-1 rounded-full text-[13px] font-medium", s.reverb === v ? "bg-accent text-accent-ink" : "bg-surface-3 text-fg-2")}
                >
                  {r.reverbs[v]}
                </button>
              ))}
            </div>
          </div>
          <Slider label={r.bass} value={s.bass} min={0} max={12} step={1} shown={`+${s.bass} dB`} disabled={!effectsAvailable} onChange={(bass) => s.set({ bass })} />
          {effectsAvailable ? (
            <SwitchRow label={r.eightD} body={r.eightDBody} checked={s.eightD} onChange={(eightD) => s.set({ eightD })} />
          ) : (
            <p className="px-3 py-2 text-xs text-fg-3">{r.phoneNote}</p>
          )}
        </div>

        <button type="button" onClick={s.reset} className="h-11 rounded-full bg-surface-3 text-sm font-semibold hover:bg-surface-4">
          {r.reset}
        </button>
      </div>
    </Modal>
  );
}
