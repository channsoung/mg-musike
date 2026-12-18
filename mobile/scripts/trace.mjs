// Records a performance trace of Musike running on a phone plugged in over USB, without going through Chrome's
// DevTools window (whose Save can fail when inspecting a phone). Open the file in Chrome DevTools' Performance tab
// (drag it in), or hand it over for a look.
//
//   pnpm --filter @musike/mobile trace          records 15 seconds
//   pnpm --filter @musike/mobile trace 30       records 30 seconds (Enter stops it early)
//
// Needs: USB debugging allowed on the phone, Musike open on it, and an inspectable build (MUSIKE_INSPECT=1, see
// capacitor.config.ts). Writes traces/Trace-<time>.json at the repository root.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE = "app.musike.android";
const PORT = 9333;
// What Chrome DevTools records, plus a picture of the screen now and then so the timeline shows what was on it.
const CATEGORIES = [
  "-*",
  "blink.console",
  "blink.user_timing",
  "devtools.timeline",
  "disabled-by-default-devtools.screenshot",
  "disabled-by-default-devtools.timeline",
  "disabled-by-default-devtools.timeline.frame",
  "disabled-by-default-devtools.timeline.stack",
  "disabled-by-default-v8.cpu_profiler",
  "latencyInfo",
  "loading",
  "toplevel",
  "v8.execute",
];

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const seconds = Math.max(3, Math.min(120, Number(process.argv[2]) || 15));

function findAdb() {
  const exe = process.platform === "win32" ? "adb.exe" : "adb";
  const sdks = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Android", "Sdk")];
  for (const sdk of sdks) {
    if (sdk && existsSync(join(sdk, "platform-tools", exe))) return join(sdk, "platform-tools", exe);
  }
  return "adb";
}
const ADB = findAdb();
const adb = (...args) => {
  const r = spawnSync(ADB, args, { encoding: "utf8" });
  if (r.error) throw new Error(`Couldn't run adb (${ADB}): ${r.error.message}`);
  return { ok: r.status === 0, out: (r.stdout || "") + (r.stderr || "") };
};
const fail = (message) => {
  console.error(`\n${message}`);
  process.exit(1);
};

// The phone, its Musike, and Musike's web view.
const devices = adb("devices").out.split("\n").slice(1).filter((l) => l.trim());
if (!devices.length) fail("No phone found. Plug it in with USB debugging on.");
if (devices.every((l) => l.includes("unauthorized"))) fail('The phone hasn\'t allowed this PC yet: unlock it and tap Allow on "Allow USB debugging?".');
const pid = adb("shell", "pidof", PACKAGE).out.trim().split(/\s+/)[0];
if (!pid) fail("Musike isn't running on the phone: open it and try again.");
const sockets = adb("shell", "cat", "/proc/net/unix").out;
if (!sockets.includes(`webview_devtools_remote_${pid}`)) {
  fail("Musike's web view can't be inspected: install a build made with MUSIKE_INSPECT=1 (see capacitor.config.ts).");
}
if (!adb("forward", `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`).ok) fail("Couldn't connect to the phone (adb forward failed).");

try {
  const version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
  const file = await record(version.webSocketDebuggerUrl);
  console.log(`\nSaved ${file}`);
} catch (e) {
  fail(`Recording failed: ${e instanceof Error ? e.message : e}`);
} finally {
  adb("forward", "--remove", `tcp:${PORT}`);
}

/** Starts tracing, waits (or until Enter), stops, and writes what the phone sends back. */
async function record(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", () => reject(new Error("couldn't open the connection")), { once: true });
  });
  let next = 1;
  const waiting = new Map();
  let complete;
  const done = new Promise((resolve) => (complete = resolve));
  ws.addEventListener("message", (m) => {
    const msg = JSON.parse(String(m.data));
    if (msg.id && waiting.has(msg.id)) {
      const { resolve, reject } = waiting.get(msg.id);
      waiting.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method === "Tracing.tracingComplete") complete(msg.params);
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = next++;
      waiting.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send("Tracing.start", {
    transferMode: "ReturnAsStream",
    streamFormat: "json",
    traceConfig: { recordMode: "recordAsMuchAsPossible", includedCategories: CATEGORIES.filter((c) => c !== "-*"), excludedCategories: ["*"] },
  });

  console.log(`\n● Recording for ${seconds} seconds. Use Musike on the phone now (Enter stops early).`);
  await new Promise((resolve) => {
    let left = seconds;
    const tick = setInterval(() => {
      left -= 1;
      process.stdout.write(`\r  ${left} s left   `);
      if (left <= 0) finish();
    }, 1000);
    const finish = () => {
      clearInterval(tick);
      process.stdin.pause();
      resolve();
    };
    if (process.stdin.isTTY) {
      process.stdin.resume();
      process.stdin.once("data", finish);
    }
  });

  console.log("\n  Stopping and collecting the trace from the phone…");
  await send("Tracing.end");
  const { stream } = await done;
  const parts = [];
  for (;;) {
    const chunk = await send("IO.read", { handle: stream, size: 4 * 1024 * 1024 });
    parts.push(chunk.base64Encoded ? Buffer.from(chunk.data, "base64") : Buffer.from(chunk.data, "utf8"));
    if (chunk.eof) break;
  }
  await send("IO.close", { handle: stream });
  ws.close();

  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "");
  const dir = join(root, "traces");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `Trace-${stamp}.json`);
  writeFileSync(file, Buffer.concat(parts));
  return file;
}
