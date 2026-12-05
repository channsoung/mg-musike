import { connect, type Socket } from "node:net";
import path from "node:path";

/**
 * "Show on Discord": the song you play as your Discord status ("Listening to …"), through the Discord desktop app's
 * local IPC pipe. No dependency and nothing sent anywhere but the Discord app on this computer.
 *
 * Discord needs an application id to show a status under. Make a free one at
 * https://discord.com/developers/applications (name it "Musike", the name shows on the status), then put its
 * "Application ID" here or in the MUSIKE_DISCORD_CLIENT_ID environment variable. Without one the setting stays hidden.
 */
export const DISCORD_CLIENT_ID = process.env.MUSIKE_DISCORD_CLIENT_ID ?? "";

export interface NowPlaying {
  title: string;
  artist: string;
  /** Cover picture, an https address. */
  art: string;
  /** Seconds into the song and its length; 0 for live radio. */
  position: number;
  duration: number;
  playing: boolean;
}

const HANDSHAKE = 0;
const FRAME = 1;

function pipePath(n: number): string {
  if (process.platform === "win32") return `\\\\?\\pipe\\discord-ipc-${n}`;
  const dir = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || process.env.TMP || process.env.TEMP || "/tmp";
  return path.join(dir, `discord-ipc-${n}`);
}

function frame(op: number, payload: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  const head = Buffer.alloc(8);
  head.writeInt32LE(op, 0);
  head.writeInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

/** Tries the pipes Discord may listen on (0 to 9), first that answers. */
function open(n = 0): Promise<Socket> {
  return new Promise((resolve, reject) => {
    if (n > 9) return reject(new Error("Discord isn't running"));
    const socket = connect(pipePath(n));
    socket.once("connect", () => resolve(socket));
    socket.once("error", () => open(n + 1).then(resolve, reject));
  });
}

let socket: Socket | null = null;
let ready: Promise<Socket | null> | null = null;
let nonce = 0;

function session(): Promise<Socket | null> {
  if (!DISCORD_CLIENT_ID) return Promise.resolve(null);
  ready ??= open()
    .then(
      (s) =>
        new Promise<Socket>((resolve) => {
          s.write(frame(HANDSHAKE, { v: 1, client_id: DISCORD_CLIENT_ID }));
          // Discord answers the handshake with READY; anything it sends after is ignored.
          s.once("data", () => resolve(s));
          s.on("close", () => {
            socket = null;
            ready = null;
          });
          s.on("error", () => s.destroy());
          socket = s;
        }),
    )
    .catch(() => {
      ready = null;
      return null;
    });
  return ready;
}

/** Shows `now` as the status, or clears it (null, or paused). */
export async function setActivity(now: NowPlaying | null): Promise<void> {
  const s = await session();
  if (!s) return;
  const start = Date.now() - (now?.position ?? 0) * 1000;
  const activity =
    now && now.playing
      ? {
          type: 2,
          details: now.title.slice(0, 128),
          state: (now.artist || " ").slice(0, 128),
          ...(now.duration > 0 ? { timestamps: { start: Math.round(start), end: Math.round(start + now.duration * 1000) } } : {}),
          assets: now.art.startsWith("https://") ? { large_image: now.art, large_text: now.title.slice(0, 128) } : undefined,
        }
      : null;
  s.write(frame(FRAME, { cmd: "SET_ACTIVITY", args: { pid: process.pid, activity }, nonce: String(++nonce) }));
}

export function closeDiscord() {
  socket?.destroy();
  socket = null;
  ready = null;
}
