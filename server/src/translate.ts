import { config } from "./config.js";

/**
 * Lyrics in another language, or in Latin letters ("romanized": Korean, Japanese, Khmer, Thai… as they sound), from
 * Google Translate's free dictionary-extension endpoint. Used for lyric lines only, a few hundred characters at a time.
 * Runs here or on the phone (config.fetch is the native HTTP there, so there are no CORS rules to meet).
 */

const BASE = "https://clients5.google.com/translate_a";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
/** Characters of lyrics per request: the lines travel in the address. */
const BATCH = 1400;
const DAY = 86_400_000;

export interface Translated {
  /** One per line asked, "" where there was nothing to change. */
  lines: string[];
  /** The language the lyrics are in, as Google detected it ("ko", "ja"…), "" when unsure. */
  from: string;
}

const memo = new Map<string, { at: number; value: Promise<Translated> }>();

async function get(url: string, signal?: AbortSignal): Promise<unknown> {
  const timer = AbortSignal.timeout(12_000);
  const res = await (config.fetch ?? fetch)(url, {
    headers: { "user-agent": UA, accept: "application/json" },
    signal: signal && "any" in AbortSignal ? AbortSignal.any([signal, timer]) : timer,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Groups the lines so each group's text fits one request. */
function batches(lines: string[]): { start: number; lines: string[] }[] {
  const out: { start: number; lines: string[] }[] = [];
  let size = 0;
  lines.forEach((l, i) => {
    const cost = encodeURIComponent(l).length + 3;
    if (!out.length || size + cost > BATCH) {
      out.push({ start: i, lines: [] });
      size = 0;
    }
    out[out.length - 1]!.lines.push(l);
    size += cost;
  });
  return out;
}

/** Most common entry, for the language detected over all the batches. */
const mostOf = (xs: string[]) => {
  const n = new Map<string, number>();
  for (const x of xs) if (x) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
};

async function translateNow(lines: string[], to: string, signal?: AbortSignal): Promise<Translated> {
  const out = lines.map(() => "");
  const langs: string[] = [];
  await Promise.all(
    batches(lines).map(async (b) => {
      const q = b.lines.map((l) => `&q=${encodeURIComponent(l || " ")}`).join("");
      const data = await get(`${BASE}/t?client=dict-chrome-ex&sl=auto&tl=${encodeURIComponent(to)}${q}`, signal);
      // One line asked: [translation, from] or a bare string; several: one of those per line.
      const rows: unknown[] = b.lines.length === 1 && !Array.isArray((data as unknown[])?.[0]) ? [data] : ((data as unknown[]) ?? []);
      rows.forEach((row, i) => {
        const [text, from] = Array.isArray(row) ? row : [row, ""];
        // A line already in that language comes back as it was: nothing to show under it.
        const same = typeof text === "string" && text.trim().toLowerCase() === b.lines[i]?.trim().toLowerCase();
        if (typeof text === "string" && b.lines[i]?.trim() && !same) out[b.start + i] = text.trim();
        if (typeof from === "string") langs.push(from);
      });
    }),
  );
  return { lines: out, from: mostOf(langs) };
}

async function romanizeNow(lines: string[], signal?: AbortSignal): Promise<Translated> {
  const out = lines.map(() => "");
  const langs: string[] = [];
  await Promise.all(
    batches(lines).map(async (b) => {
      // Lines go between "|" marks: a bare line break doesn't survive every language's reading (Japanese joins them).
      const q = encodeURIComponent(b.lines.map((l) => l.replace(/[\n|]/g, " ").trim() || "-").join("\n|\n"));
      const data = (await get(`${BASE}/single?client=dict-chrome-ex&sl=auto&tl=en&dt=t&dt=rm&q=${q}`, signal)) as unknown[];
      const parts = Array.isArray(data?.[0]) ? (data[0] as unknown[]) : [];
      // The last part holds the reading of the whole text: [null, null, (target reading), (source reading)].
      const last = parts[parts.length - 1];
      const reading = Array.isArray(last) && typeof last[3] === "string" ? last[3] : "";
      if (typeof data?.[2] === "string") langs.push(data[2]);
      if (!reading) return;
      const read = reading.split("|").map((l) => l.trim());
      if (read.length !== b.lines.length) return;
      read.forEach((r, i) => {
        // A line already in Latin letters reads the same: nothing to show under it.
        if (b.lines[i]?.trim() && r && r.toLowerCase() !== b.lines[i]!.trim().toLowerCase()) out[b.start + i] = r;
      });
    }),
  );
  return { lines: out, from: mostOf(langs) };
}

function remember(key: string, make: () => Promise<Translated>): Promise<Translated> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < DAY) return hit.value;
  const value = make();
  memo.set(key, { at: Date.now(), value });
  value.catch(() => memo.delete(key));
  if (memo.size > 200) memo.delete(memo.keys().next().value!);
  return value;
}

/** `lines` in the language `to` ("en", "km"…). */
export function translateLines(lines: string[], to: string, signal?: AbortSignal): Promise<Translated> {
  const clean = lines.slice(0, 400).map((l) => l.slice(0, 300));
  return remember(`t:${to}:${clean.join("\n")}`, () => translateNow(clean, to, signal));
}

/** `lines` written in Latin letters as they're said. */
export function romanizeLines(lines: string[], signal?: AbortSignal): Promise<Translated> {
  const clean = lines.slice(0, 400).map((l) => l.slice(0, 300));
  return remember(`r:${clean.join("\n")}`, () => romanizeNow(clean, signal));
}
