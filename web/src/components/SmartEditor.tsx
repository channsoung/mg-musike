import { useEffect, useMemo, useState } from "react";
import { useT } from "../i18n";
import { cn } from "../lib/format";
import { DEFAULT_RULES, runRules, SMART_PRESETS, type CustomSmart, type SmartPreset, type SmartRules, type SmartSort } from "../lib/smartRules";
import { useDownloads } from "../stores/downloads";
import { useLibrary } from "../stores/library";
import { newSmartId, useSmartLists } from "../stores/smartLists";
import { SwitchRow } from "./CustomizeSection";
import { Modal } from "./Modal";

const SORTS: SmartSort[] = ["plays", "recent", "oldest", "title", "artist", "random"];

/** A number box that's empty when the rule is off. */
function DaysRow({ label, value, onChange, unit }: { label: string; value?: number; onChange: (n: number | undefined) => void; unit: string }) {
  return (
    <label className="flex items-center justify-between gap-3 px-3 py-2">
      <span className="text-sm font-medium">{label}</span>
      <span className="flex items-center gap-2 text-sm text-fg-2">
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={9999}
          value={value ?? ""}
          placeholder="–"
          onChange={(e) => {
            const n = Math.round(Number(e.target.value));
            onChange(e.target.value && n > 0 ? Math.min(9999, n) : undefined);
          }}
          className="h-9 w-20 rounded-[10px] bg-surface-3 px-3 text-right text-fg tabular-nums outline-none focus:ring-2 focus:ring-accent"
        />
        <span className="w-10">{unit}</span>
      </span>
    </label>
  );
}

/** Make or change a smart playlist: rules, a live count of what matches, presets to start from. */
export function SmartEditor({ open, onClose, editing, onSaved }: { open: boolean; onClose: () => void; editing?: CustomSmart; onSaved?: (id: string) => void }) {
  const t = useT();
  const s = t.smartEditor;
  const history = useLibrary((x) => x.history);
  const favorites = useLibrary((x) => x.favorites);
  const entries = useDownloads((x) => x.entries);
  const save = useSmartLists((x) => x.save);
  const [name, setName] = useState("");
  const [rules, setRules] = useState<SmartRules>(DEFAULT_RULES);

  useEffect(() => {
    if (!open) return;
    setName(editing?.name ?? "");
    setRules(editing?.rules ?? DEFAULT_RULES);
  }, [open, editing]);

  const set = (patch: Partial<SmartRules>) => setRules((r) => ({ ...r, ...patch }));
  const count = useMemo(
    () => (open ? runRules({ ...rules, sort: "plays", limit: 100_000 }, { history, favorites, downloads: Object.values(entries).map((e) => e.track) }).length : 0),
    [open, rules, history, favorites, entries],
  );

  const usePreset = (p: SmartPreset) => {
    setRules({ ...SMART_PRESETS[p] });
    if (!name.trim() || Object.values(s.presets).includes(name)) setName(s.presets[p]);
  };

  const submit = () => {
    const id = editing?.id ?? newSmartId();
    save({ id, name: name.trim() || s.untitled, rules });
    onSaved?.(id);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? s.editTitle : s.newTitle}>
      <div className="flex flex-col gap-3">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={s.namePlaceholder}
          maxLength={80}
          className="h-11 rounded-[12px] bg-surface-3 px-3.5 text-[15px] outline-none focus:ring-2 focus:ring-accent"
        />

        <div>
          <p className="px-1 pb-1.5 text-xs font-medium text-fg-3">{s.startFrom}</p>
          <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1">
            {(Object.keys(SMART_PRESETS) as SmartPreset[]).map((p) => (
              <button key={p} type="button" onClick={() => usePreset(p)} className="h-8 shrink-0 rounded-full bg-surface-3 px-3.5 text-[13px] font-medium hover:bg-surface-4">
                {s.presets[p]}
              </button>
            ))}
          </div>
        </div>

        <div className="scroll-area -mx-1 flex max-h-[44dvh] flex-col overflow-y-auto rounded-[14px] bg-surface-2 py-1">
          <div className="flex gap-1.5 px-3 py-2" role="radiogroup" aria-label={s.kind}>
            {(["any", "song", "video"] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={rules.kind === k}
                onClick={() => set({ kind: k })}
                className={cn("h-8 flex-1 rounded-full text-[13px] font-medium", rules.kind === k ? "bg-accent text-accent-ink" : "bg-surface-3 text-fg-2")}
              >
                {s.kinds[k]}
              </button>
            ))}
          </div>
          <DaysRow label={s.playedWithin} unit={s.days} value={rules.playedWithin} onChange={(n) => set({ playedWithin: n })} />
          <DaysRow label={s.notPlayedFor} unit={s.days} value={rules.notPlayedFor} onChange={(n) => set({ notPlayedFor: n })} />
          <DaysRow label={s.minPlays} unit={s.plays} value={rules.minPlays} onChange={(n) => set({ minPlays: n })} />
          <label className="flex items-center justify-between gap-3 px-3 py-2">
            <span className="text-sm font-medium">{s.artist}</span>
            <input
              value={rules.artist ?? ""}
              onChange={(e) => set({ artist: e.target.value || undefined })}
              placeholder="–"
              className="h-9 w-40 rounded-[10px] bg-surface-3 px-3 text-sm outline-none focus:ring-2 focus:ring-accent"
            />
          </label>
          <SwitchRow label={s.likedOnly} checked={!!rules.likedOnly} onChange={(on) => set({ likedOnly: on || undefined })} />
          <SwitchRow label={s.downloadedOnly} checked={!!rules.downloadedOnly} onChange={(on) => set({ downloadedOnly: on || undefined })} />
          <label className="flex items-center justify-between gap-3 px-3 py-2">
            <span className="text-sm font-medium">{s.sort}</span>
            <select
              value={rules.sort}
              onChange={(e) => set({ sort: e.target.value as SmartSort })}
              className="h-9 rounded-[10px] bg-surface-3 px-2 text-sm outline-none focus:ring-2 focus:ring-accent"
            >
              {SORTS.map((x) => (
                <option key={x} value={x}>
                  {s.sorts[x]}
                </option>
              ))}
            </select>
          </label>
          <DaysRow label={s.limit} unit={s.songsUnit} value={rules.limit} onChange={(n) => set({ limit: n ?? 50 })} />
        </div>

        <p className="text-center text-sm text-fg-2 tabular-nums">{s.matching(Math.min(count, rules.limit), count)}</p>
        <button type="button" onClick={submit} className="flex h-12 items-center justify-center rounded-full bg-accent font-semibold text-accent-ink">
          {s.save}
        </button>
      </div>
    </Modal>
  );
}
