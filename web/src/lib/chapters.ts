import { useMemo } from "react";
import type { Track } from "./types";
import { useVideoDetails } from "./details";

export interface Chapter {
  /** Seconds from the start. */
  start: number;
  title: string;
}

/** "1:02:03" or "12:34" to seconds. */
const toSeconds = (stamp: string) => stamp.split(":").reduce((total, part) => total * 60 + Number(part), 0);

const STAMP = /(?:^|\s|\()((?:\d{1,2}:)?\d{1,2}:\d{2})(?=$|\s|\)|[-–—:|.])/;

/**
 * Chapters from a video description, by YouTube's own rules: one timestamp per line, the first at 0:00, at least
 * three, in order, each at least ten seconds after the one before (and before the end). Anything else is just a
 * description with a time in it.
 */
export function parseChapters(description: string, duration: number): Chapter[] {
  const chapters: Chapter[] = [];
  for (const raw of description.split(/\r?\n/)) {
    const line = raw.trim();
    const m = STAMP.exec(line);
    if (!m) continue;
    const start = toSeconds(m[1]);
    const title = (line.slice(0, m.index) + " " + line.slice(m.index + m[0].length))
      .replace(/^[\s\-–—:|.)•▶►]+|[\s\-–—:|.(•]+$/g, "")
      .trim();
    chapters.push({ start, title });
  }
  if (chapters.length < 3 || chapters[0].start !== 0) return [];
  for (let i = 1; i < chapters.length; i++) {
    if (chapters[i].start - chapters[i - 1].start < 10) return [];
    if (duration > 0 && chapters[i].start >= duration) return [];
  }
  return chapters.map((c, i) => ({ ...c, title: c.title || `${i + 1}` }));
}

/** The chapter playing at `position`, by index; -1 before the first. */
export function chapterAt(chapters: Chapter[], position: number): number {
  let found = -1;
  for (let i = 0; i < chapters.length; i++) if (chapters[i].start <= position + 0.5) found = i;
  return found;
}

/** A video's chapters (none for songs, which don't have them). */
export function useChapters(track: Track | null): Chapter[] {
  const isVideo = !!track && track.kind === "video";
  const state = useVideoDetails(track?.id, isVideo);
  const description = isVideo && state.status === "ok" ? state.details.description : "";
  const duration = track?.duration ?? 0;
  // Parsed once per description, not on every position update of the player.
  return useMemo(() => (description ? parseChapters(description, duration) : []), [description, duration]);
}
