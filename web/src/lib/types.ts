export interface Track {
  id: string;
  title: string;
  artist: string;
  album?: string;
  duration: number;
  thumb: string;
  art: string;
  kind: "song" | "video";
  /** The uploading channel ("UC…"), when known. */
  channelId?: string;
  /** YouTube Music's artist page and album, when known. */
  artistId?: string;
  albumId?: string;
  /** History entries only: when it was last played (ms since 1970). */
  playedAt?: number;
  /** History entries only: how many times it was played. */
  plays?: number;
  /** YouTube Music marks the song as explicit (strong language). */
  explicit?: boolean;
  /** Set when this is a live radio station rather than a YouTube track (see `stationTrack`). Never saved to the library. */
  station?: Station;
}

/** A radio station as something the player can queue: live, so no length; its logo as the cover. */
export function stationTrack(station: Station): Track {
  const where = [station.tags.slice(0, 2).join(", "), station.country].filter(Boolean).join(" · ");
  return { id: station.id, title: station.name, artist: where, duration: 0, thumb: station.favicon, art: station.favicon, kind: "song", station };
}

/** A song recognised from the microphone (see server/src/identify.ts). */
export interface IdentifiedSong {
  title: string;
  artist: string;
  album?: string;
  year?: string;
  genre?: string;
  cover: string;
  url?: string;
}

/** A YouTube channel the listener follows (see server/src/channels.ts). */
export interface FollowedChannel {
  id: string;
  name: string;
  thumb: string;
}

/** A channel's video, with how long ago it was published. */
export interface FeedVideo extends Track {
  published: string;
  age: number;
  /** "14K", or "". */
  views: string;
  tab: "videos" | "live";
}

/** A channel page's header, as YouTube words it. */
export interface ChannelAbout {
  banner: string;
  handle: string;
  stats: string[];
  description: string;
}

export interface ChannelFeed {
  channel: FollowedChannel;
  about: ChannelAbout;
  videos: FeedVideo[];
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
  channels?: FollowedChannel[];
  /** Where each long video was left, by id, for resuming it (like YouTube's watch history). */
  progress?: Record<string, Progress>;
  bookmarks?: Bookmark[];
  blocked?: Blocked[];
}

export interface Genre {
  id: string;
  name: string;
}

export interface ExploreArtist {
  id: string;
  name: string;
  thumb: string;
}

/** A YouTube Music playlist to open: a chart or the week's releases. */
export interface ExplorePlaylist {
  id: string;
  title: string;
  subtitle: string;
  thumb: string;
  art: string;
}

/** Explore's board: moods and genres, new music videos, a country's charts and top artists. */
export interface Explore {
  moods: Genre[];
  genres: Genre[];
  videos: Track[];
  charts: ExplorePlaylist[];
  artists: ExploreArtist[];
  released: ExplorePlaylist | null;
}

export interface GenreArtist {
  id: string;
  name: string;
  /** Cover of one of their releases in the genre. */
  thumb: string;
  art: string;
  /** A few of their songs in the genre. */
  hits: string[];
}

export interface GenrePage {
  id: string;
  name: string;
  /** First page of artists; `api.genreArtists` brings the next ones. */
  artists: GenreArtist[];
  hasMoreArtists: boolean;
  tracks: Track[];
}

/** An album or single as a cover in a list. */
export interface AlbumCard {
  id: string;
  title: string;
  /** Empty on an artist's own page. */
  artist: string;
  year: string;
  thumb: string;
  art: string;
}

export interface ArtistPage {
  id: string;
  name: string;
  description: string;
  banner: string;
  /** YouTube Music's own line, in the page's language: "153M monthly audience". Empty when it gives none. */
  audience: string;
  /** Subscribers, short: "13.7M". */
  subscribers: string;
  /** Views of all the artist's videos, or null. */
  views: number | null;
  tracks: Track[];
  albums: AlbumCard[];
  singles: AlbumCard[];
  /** Their music videos (and live performances), from the page's video rows. */
  videos: Track[];
  /** Rows of YouTube Music playlists, titled as the page titles them ("Featured on", "Playlists by …"). */
  lists: { title: string; items: { id: string; title: string; subtitle: string; thumb: string; art: string }[] }[];
  /** "Fans might also like". */
  related: { id: string; name: string; info: string; thumb: string }[];
}

export interface AlbumPage {
  id: string;
  title: string;
  artist: string;
  artistId: string | null;
  /** YouTube Music's own lines, already in the app language: "Album • 1991", "13 songs • 49 minutes". */
  kind: string;
  info: string;
  thumb: string;
  art: string;
  tracks: Track[];
}

/** One sung word (or syllable: no space at the end of its text then), in seconds from the start of the track. */
export interface LyricWord {
  time: number;
  end: number;
  text: string;
}

/** One line of synced lyrics (see server/src/lyrics.ts); time is in seconds from the start of the track. */
export interface LyricLine {
  time: number;
  text: string;
  end?: number;
  /** Word timings, when the source has them (karaoke). */
  words?: LyricWord[];
  /** Background vocals sung with this line. */
  bg?: { text: string; words?: LyricWord[] };
  /** "end": sung by the second singer of a duet (shown on the other side). */
  side?: "end";
  /** The song part that starts here (Verse, Chorus…). */
  part?: string;
}

/** A track's lyrics (see server/src/lyrics.ts): synced lines when the source has them, else plain text. */
export interface Lyrics {
  source: LyricsSource;
  synced: LyricLine[] | null;
  plain: string | null;
  timing?: "word" | "line";
  writers?: string[];
}

/** Lyrics lines in another language, or written in Latin letters (see server/src/translate.ts). */
export interface LyricsTranslation {
  /** One per line asked, "" where there was nothing to change. */
  lines: string[];
  /** The language the lyrics are in, as Google detected it ("ko", "ja"…). */
  from: string;
}

/** A video's description and channel (see server/src/search.ts). */
export interface VideoDetails {
  description: string;
  channel: string;
  channelId: string;
  views: number | null;
}

/** An artist in search results (see server/src/browse.ts). */
export interface ArtistCard {
  id: string;
  name: string;
  info: string;
  thumb: string;
}

export interface TrackLinks {
  artistId: string | null;
  albumId: string | null;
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

/** A podcast show from the charts (server/src/charts.ts): `id` is its YouTube playlist of episodes. */
export interface PodcastShow {
  id: string;
  title: string;
  author: string;
  thumb: string;
}

/** Full-length audiobooks found on YouTube (server/src/charts.ts), in Khmer and in English. */
export interface Audiobooks {
  khmer: Track[];
  english: Track[];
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

export type LyricsSource = "BetterLyrics" | "LyricsPlus" | "LRCLIB" | "Unison" | "NetEase" | "KuGou" | "YouTube Music";
