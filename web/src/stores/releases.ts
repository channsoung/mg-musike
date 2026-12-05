import { create } from "zustand";
import { getT } from "../i18n";
import { api } from "../lib/api";
import type { AlbumCard } from "../lib/types";
import { toast } from "./ui";

/**
 * New-release alerts: follow an artist from their page (no account needed) and Musike looks at their albums and singles
 * once or twice a day. Home lists this year's releases from the artists you follow, and anything that appears after
 * you followed them is announced once.
 *
 * Kept on this device (like stations and the equalizer): the library and its sync only know playlists and tracks.
 */

const KEY = "musike:releases";
const CHECK_EVERY = 12 * 60 * 60_000;
/** Artists asked about at once. */
const PARALLEL = 3;
const MAX_FOLLOWED = 100;

export interface FollowedArtist {
  id: string;
  name: string;
  thumb: string;
  /** When they were followed (ms since 1970): releases already out then aren't "new". */
  since: number;
}

export interface Release {
  album: AlbumCard;
  artistId: string;
  artistName: string;
  /** When Musike first saw it (ms since 1970). */
  seenAt: number;
  /** Came out after the artist was followed, and not opened yet. */
  fresh: boolean;
}

interface Saved {
  artists: FollowedArtist[];
  releases: Release[];
  /** Every release id ever seen, so a release is only ever announced once. */
  known: string[];
  checkedAt: number;
}

function read(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Saved>;
    return {
      artists: Array.isArray(v.artists) ? v.artists.filter((a) => typeof a?.id === "string").slice(0, MAX_FOLLOWED) : [],
      releases: Array.isArray(v.releases) ? v.releases.filter((r) => typeof r?.album?.id === "string") : [],
      known: Array.isArray(v.known) ? v.known.filter((k) => typeof k === "string").slice(-5000) : [],
      checkedAt: typeof v.checkedAt === "number" ? v.checkedAt : 0,
    };
  } catch {
    return { artists: [], releases: [], known: [], checkedAt: 0 };
  }
}

interface ReleasesState extends Saved {
  checking: boolean;
  isFollowing(id: string): boolean;
  follow(artist: Omit<FollowedArtist, "since">): void;
  unfollow(id: string): void;
  /** Looks for new releases (at most every twelve hours unless forced). */
  check(force?: boolean): Promise<void>;
  /** The release was opened: it's no longer new. */
  opened(albumId: string): void;
}

function persist(s: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ artists: s.artists, releases: s.releases, known: s.known, checkedAt: s.checkedAt }));
  } catch {
    /* this session only */
  }
}

/** This year's releases count (and last year's in January, so the shelf isn't empty on New Year's Day). */
function recent(album: AlbumCard): boolean {
  const year = Number(/\d{4}/.exec(album.year)?.[0]);
  const now = new Date();
  return year === now.getFullYear() || (now.getMonth() === 0 && year === now.getFullYear() - 1);
}

export const useReleases = create<ReleasesState>((set, get) => ({
  ...read(),
  checking: false,

  isFollowing: (id) => get().artists.some((a) => a.id === id),

  follow: (artist) => {
    if (get().isFollowing(artist.id)) return;
    set({ artists: [{ ...artist, since: Date.now() }, ...get().artists].slice(0, MAX_FOLLOWED) });
    persist(get());
    toast(getT().releases.following(artist.name));
    void get().check(true);
  },

  unfollow: (id) => {
    set({ artists: get().artists.filter((a) => a.id !== id), releases: get().releases.filter((r) => r.artistId !== id) });
    persist(get());
  },

  opened: (albumId) => {
    if (!get().releases.some((r) => r.album.id === albumId && r.fresh)) return;
    set({ releases: get().releases.map((r) => (r.album.id === albumId ? { ...r, fresh: false } : r)) });
    persist(get());
  },

  async check(force = false) {
    const s = get();
    if (s.checking || !s.artists.length || (!force && Date.now() - s.checkedAt < CHECK_EVERY)) return;
    set({ checking: true });
    const known = new Set(s.known);
    const byId = new Map(s.releases.map((r) => [r.album.id, r]));
    const announced: Release[] = [];
    const queue = [...s.artists];
    await Promise.all(
      Array.from({ length: PARALLEL }, async () => {
        for (let artist = queue.shift(); artist; artist = queue.shift()) {
          try {
            const page = await api.artist(artist.id);
            for (const album of [...page.albums, ...page.singles]) {
              const isNew = !known.has(album.id);
              known.add(album.id);
              if (!recent(album) || byId.has(album.id)) continue;
              // New since the last look at this artist (one made after they were followed): announce it.
              const lookedBefore = artist.since < s.checkedAt;
              const release: Release = { album, artistId: artist.id, artistName: page.name || artist.name, seenAt: Date.now(), fresh: isNew && lookedBefore };
              byId.set(album.id, release);
              if (release.fresh) announced.push(release);
            }
          } catch {
            /* this artist next time */
          }
        }
      }),
    );
    const releases = [...byId.values()].filter((r) => recent(r.album) && get().isFollowing(r.artistId)).sort((a, b) => Number(b.fresh) - Number(a.fresh) || b.seenAt - a.seenAt);
    set({ releases, known: [...known].slice(-5000), checkedAt: Date.now(), checking: false });
    persist(get());
    const t = getT();
    if (announced.length === 1) toast(t.releases.newOne(announced[0]!.artistName, announced[0]!.album.title));
    else if (announced.length > 1) toast(t.releases.newMany(announced.length));
  },
}));

// A look shortly after start, then every so often while the app stays open.
setTimeout(() => void useReleases.getState().check(), 15_000);
setInterval(() => void useReleases.getState().check(), 60 * 60_000);
