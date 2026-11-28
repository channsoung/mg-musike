import { useEffect, useState } from "react";
import { api } from "./api";
import type { VideoDetails } from "./types";

/** Description, channel and views, asked once per video per session (the description and chapters share them). */
const cache = new Map<string, Promise<VideoDetails>>();

export function fetchDetails(id: string): Promise<VideoDetails> {
  let job = cache.get(id);
  if (!job) {
    job = api.details(id);
    // A failure isn't remembered: the next look tries again.
    job.catch(() => cache.delete(id));
    cache.set(id, job);
    if (cache.size > 50) cache.delete(cache.keys().next().value as string);
  }
  return job;
}

export type DetailsState = { status: "loading" } | { status: "ok"; details: VideoDetails } | { status: "error" };

/** A video's details, fetched when `enabled`. */
export function useVideoDetails(id: string | undefined, enabled = true): DetailsState {
  const [state, setState] = useState<DetailsState>({ status: "loading" });
  useEffect(() => {
    if (!id || !enabled) return;
    let alive = true;
    setState({ status: "loading" });
    fetchDetails(id).then(
      (details) => alive && setState({ status: "ok", details }),
      () => alive && setState({ status: "error" }),
    );
    return () => {
      alive = false;
    };
  }, [id, enabled]);
  return state;
}
