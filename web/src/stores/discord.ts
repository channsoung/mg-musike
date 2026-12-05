import { create } from "zustand";
import { desktop } from "../lib/desktop";
import { selectCurrent, usePlayer } from "../player/player";

/**
 * "Show on Discord" (desktop app): what you play as your Discord status. Sent when the song, play/pause or the place
 * in the song changes (a seek), not every second; Discord counts the time itself from the start it is given.
 */

const KEY = "musike:discord";

export const discordAvailable = Boolean(desktop?.discordAvailable && desktop.setDiscord);

export const useDiscord = create<{ on: boolean; setOn(on: boolean): void }>((set) => ({
  on: discordAvailable && localStorage.getItem(KEY) === "1",
  setOn: (on) => {
    set({ on });
    localStorage.setItem(KEY, on ? "1" : "0");
    if (!on) desktop?.setDiscord?.(null);
    else last = "";
  },
}));

let last = "";
let lastAt = 0;
let lastPosition = 0;

function send() {
  if (!discordAvailable || !useDiscord.getState().on) return;
  const p = usePlayer.getState();
  const track = selectCurrent(p);
  const playing = p.status === "playing";
  // A jump of more than a few seconds from where the clock says it should be is a seek: tell Discord again.
  const expected = lastPosition + (playing ? (Date.now() - lastAt) / 1000 : 0);
  const key = `${track?.id ?? ""}|${playing}`;
  if (key === last && Math.abs(p.position - expected) < 4) return;
  last = key;
  lastAt = Date.now();
  lastPosition = p.position;
  desktop!.setDiscord!(
    track
      ? {
          title: track.title,
          artist: track.artist,
          art: track.art || track.thumb,
          position: p.position,
          duration: track.station ? 0 : p.duration || track.duration,
          playing,
        }
      : null,
  );
}

usePlayer.subscribe(send);
useDiscord.subscribe(send);
