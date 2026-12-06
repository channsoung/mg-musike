import { create } from "zustand";
import type { CustomSmart } from "../lib/smartRules";

/** The smart playlists you made (lib/smartRules.ts), kept on this device. */

const KEY = "musike:smart-lists";

function read(): CustomSmart[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]") as CustomSmart[];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function write(lists: CustomSmart[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(lists));
  } catch {
    /* storage full or off */
  }
}

interface SmartListsState {
  lists: CustomSmart[];
  save: (list: CustomSmart) => void;
  remove: (id: string) => void;
}

export const useSmartLists = create<SmartListsState>((set, get) => ({
  lists: read(),
  save: (list) => {
    const lists = get().lists.some((l) => l.id === list.id) ? get().lists.map((l) => (l.id === list.id ? list : l)) : [...get().lists, list];
    write(lists);
    set({ lists });
  },
  remove: (id) => {
    const lists = get().lists.filter((l) => l.id !== id);
    write(lists);
    set({ lists });
  },
}));

export const newSmartId = () => `c-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
