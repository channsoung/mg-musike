import { withClient } from "./search.js";
import { VIDEO_ID } from "./types.js";

/**
 * Where a song's chorus probably starts: the peak of YouTube's "Most replayed" graph, which most popular songs have.
 * The first tenth is left out (everyone hears the start), and the graph is smoothed so a single spike doesn't win.
 * Null when the video has no graph (too few views) or the peak is near the start anyway.
 */

const DAY = 86_400_000;
const memo = new Map<string, { at: number; value: Promise<number | null> }>();

async function find(id: string): Promise<number | null> {
  const info: any = await withClient((yt) => yt.getInfo(id));
  const markers: { start: number; length: number; score: number }[] = (info?.heat_map?.heat_markers ?? [])
    .map((m: any) => ({
      start: Number(m.time_range_start_millis) / 1000,
      length: Number(m.marker_duration_millis) / 1000,
      score: Number(m.heat_marker_intensity_score_normalized),
    }))
    .filter((m: { start: number; score: number }) => Number.isFinite(m.start) && Number.isFinite(m.score));
  if (markers.length < 10) return null;
  const skip = Math.ceil(markers.length / 10);
  let best = -1;
  let at = -1;
  for (let i = skip; i < markers.length - 1; i++) {
    const smooth = (markers[i - 1]!.score + markers[i]!.score * 2 + markers[i + 1]!.score) / 4;
    if (smooth > best) {
      best = smooth;
      at = i;
    }
  }
  if (at < 0) return null;
  // Back up to where the climb to the peak begins, so the jump lands just before the chorus, not inside it.
  const peak = markers[at]!.score;
  for (let back = 0; back < 3 && at > skip && markers[at - 1]!.score >= peak * 0.9; back++) at--;
  const start = Math.max(0, markers[at]!.start - markers[at]!.length);
  return start < 15 ? null : Math.round(start);
}

export function chorusStart(id: string): Promise<number | null> {
  if (!VIDEO_ID.test(id)) return Promise.resolve(null);
  const hit = memo.get(id);
  if (hit && Date.now() - hit.at < DAY) return hit.value;
  if (memo.size > 500) memo.delete(memo.keys().next().value!);
  const value = find(id).catch(() => null);
  memo.set(id, { at: Date.now(), value });
  return value;
}
