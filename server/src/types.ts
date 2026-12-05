export interface Track {
  id: string;
  title: string;
  artist: string;
  album?: string;
  duration: number;
  thumb: string;
  art: string;
  kind: "song" | "video";
  /** The uploading channel ("UC…"), when known: lets the app follow it. */
  channelId?: string;
  /** YouTube Music's artist page ("UC…") and album ("MPRE…"), when known: "Go to artist" and "Go to album". */
  artistId?: string;
  albumId?: string;
  /** History entries only: when it was last played (ms since 1970). */
  playedAt?: number;
  /** History entries only: how many times it was played. */
  plays?: number;
  /** YouTube Music marks the song as explicit (strong language). */
  explicit?: boolean;
}

/** A YouTube channel the listener follows: its newest videos show on Home. */
export interface FollowedChannel {
  id: string;
  name: string;
  /** Avatar URL, or "" when unknown. */
  thumb: string;
}

/** Songs and Videos search YouTube Music; "youtube" searches all of YouTube (news, talks, any channel). */
export type SearchType = "song" | "video" | "youtube";

export interface Playlist {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  tracks: Track[];
}

/** A saved moment in a long track (a book, a news show), to jump back to. */
export interface Bookmark {
  id: string;
  track: Track;
  /** Seconds into the track. */
  position: number;
  /** Optional words of the user's own. */
  note?: string;
  /** When it was made (ms since 1970). */
  at: number;
}

/** An artist or channel the user asked not to be recommended (radio, mixes, charts). */
export interface Blocked {
  /** Its YouTube id when known, else "name:" and its lower-case name. */
  key: string;
  name: string;
  kind: "artist" | "channel";
}

export interface Library {
  favorites: Track[];
  playlists: Playlist[];
  history: Track[];
  /** Absent in libraries from before Musike could follow channels. */
  channels?: FollowedChannel[];
  /** Where each long video was left, by id, for resuming it (like YouTube's watch history). */
  progress?: Record<string, Progress>;
  bookmarks?: Bookmark[];
  blocked?: Blocked[];
}

import { tr, type Text } from "./i18n.js";

export const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
export const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
export const ALBUM_ID = /^MPRE[\w-]{6,60}$/;

/** Machine-readable reason so the web app can offer the right fix (e.g. "update yt-dlp"). */
export type ErrorCode = "tool_missing" | "maybe_outdated" | "bot_check";

/** An error for the person using the app: its text is translated into each request's language when sent. */
export class HttpError extends Error {
  constructor(
    public status: number,
    public text: Text,
    public code?: ErrorCode,
  ) {
    super(tr("en", text));
  }
}

/** How far a long video was played, to resume it there. */
export interface Progress {
  track: Track;
  /** Seconds reached; equal to `duration` once it was played to the end. */
  position: number;
  duration: number;
  /** When it was last played (ms since 1970). */
  at: number;
}

/** A YouTube playlist read from its link, ready to import (see server/src/playlists.ts). `total` is how many it has
 *  when YouTube says, more than `tracks` when it's longer than a Musike playlist keeps (500). */
/** The most played music videos in a country (server/src/charts.ts). `country`: the one the chart is for, "ZZ" for
 *  the world (also when the country asked for has no charts). */
export interface Popular {
  country: string;
  title: string;
  tracks: Track[];
}

export interface ImportedPlaylist {
  id: string;
  title: string;
  author: string;
  tracks: Track[];
  total: number | null;
}

/** A live internet radio station (server/src/stations.ts, from radio-browser.info). */
export interface Station {
  /** Radio Browser's id for it (a UUID). */
  id: string;
  name: string;
  /** Its stream. */
  url: string;
  /** Logo, or "" when it has none (or only an http one). */
  favicon: string;
  country: string;
  countryCode: string;
  tags: string[];
  codec: string;
  /** kbit/s, 0 when unknown. */
  bitrate: number;
}
