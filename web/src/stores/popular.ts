import { create } from "zustand";
import { api } from "../lib/api";
import type { Popular } from "../lib/types";

/** Countries offered on Home ("ZZ": the world). Cambodia has no YouTube Music chart: the server builds one. */
export const COUNTRIES = ["ZZ", "KH", "US", "KR", "TH", "VN", "JP", "FR", "GB", "IN", "PH", "ID"] as const;

const KEY = "musike:popular-country";

function readCountry(): string {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && (COUNTRIES as readonly string[]).includes(saved)) return saved;
  } catch {
    /* storage off: the world */
  }
  return "ZZ";
}

type ChartState = { status: "loading" } | { status: "ok"; chart: Popular } | { status: "error" };

interface PopularStore {
  country: string;
  charts: Record<string, ChartState>;
  setCountry(country: string): void;
  load(country: string, force?: boolean): Promise<void>;
}

/** The chart shown on Home, kept per country for the session (the server keeps them an hour too). */
export const usePopular = create<PopularStore>((set, get) => ({
  country: readCountry(),
  charts: {},
  setCountry(country) {
    set({ country });
    try {
      localStorage.setItem(KEY, country);
    } catch {
      /* remembered for this session only */
    }
    void get().load(country);
  },
  async load(country, force = false) {
    const now = get().charts[country];
    if (now && !force && now.status !== "error") return;
    set((s) => ({ charts: { ...s.charts, [country]: { status: "loading" } } }));
    try {
      const chart = await api.popular(country);
      set((s) => ({ charts: { ...s.charts, [country]: { status: "ok", chart } } }));
    } catch {
      set((s) => ({ charts: { ...s.charts, [country]: { status: "error" } } }));
    }
  },
}));
