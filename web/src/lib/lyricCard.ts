/**
 * A lyric card: a few lines of a song set big over its blurred cover, with the cover, title and artist underneath.
 * Drawn on a canvas, 1080 × 1350 (a portrait post), to share as a PNG.
 */

export const CARD_W = 1080;
export const CARD_H = 1350;

export type CardStyle = "cover" | "accent" | "dark";

export function loadImage(src: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    // Covers come from YouTube's image hosts, which allow it: the canvas stays exportable.
    img.crossOrigin = "anonymous";
    img.referrerPolicy = "no-referrer";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Breaks text into lines that fit `width`, word by word (or character by character for scripts without spaces). */
export function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const words = /\s/.test(text) ? text.split(/\s+/) : [...text];
  const joiner = /\s/.test(text) ? " " : "";
  const out: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? line + joiner + word : word;
    if (ctx.measureText(next).width > width && line) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Draws the card; `font` is the app's own (so Khmer lyrics get a font that has Khmer). */
export async function drawLyricCard(
  canvas: HTMLCanvasElement,
  opts: { lines: string[]; title: string; artist: string; cover: string; accent: string; style: CardStyle; font: string },
): Promise<void> {
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext("2d")!;
  const cover = await loadImage(opts.cover);

  // Background.
  if (opts.style === "cover" && cover) {
    ctx.save();
    ctx.filter = "blur(60px) saturate(1.3)";
    const scale = Math.max(CARD_W / cover.width, CARD_H / cover.height) * 1.25;
    const w = cover.width * scale;
    const h = cover.height * scale;
    ctx.drawImage(cover, (CARD_W - w) / 2, (CARD_H - h) / 2, w, h);
    ctx.restore();
    const shade = ctx.createLinearGradient(0, 0, 0, CARD_H);
    shade.addColorStop(0, "rgba(0,0,0,0.35)");
    shade.addColorStop(1, "rgba(0,0,0,0.7)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
  } else if (opts.style === "accent") {
    const g = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
    g.addColorStop(0, opts.accent);
    g.addColorStop(1, "#0b0c0f");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
  } else {
    ctx.fillStyle = "#0b0c0f";
    ctx.fillRect(0, 0, CARD_W, CARD_H);
  }

  const pad = 96;
  const textWidth = CARD_W - pad * 2;

  // The lines: as big as they fit, centred in the space above the credit.
  const text = opts.lines.join("\n");
  let size = 84;
  let wrapped: string[] = [];
  for (; size >= 40; size -= 4) {
    ctx.font = `700 ${size}px ${opts.font}`;
    wrapped = text.split("\n").flatMap((l) => wrap(ctx, l, textWidth));
    if (wrapped.length * size * 1.25 <= CARD_H - 520) break;
  }
  const lineH = size * 1.25;
  const blockH = wrapped.length * lineH;
  let y = 120 + (CARD_H - 520 - blockH) / 2 + size;
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 ${size}px ${opts.font}`;
  // An opening quote mark, in the accent.
  ctx.save();
  ctx.fillStyle = opts.style === "accent" ? "rgba(255,255,255,0.5)" : opts.accent;
  ctx.font = `800 200px ${opts.font}`;
  ctx.fillText("“", pad - 10, 230);
  ctx.restore();
  for (const line of wrapped) {
    ctx.fillText(line, pad, y);
    y += lineH;
  }

  // The credit: cover, title, artist.
  const art = 150;
  const by = CARD_H - pad - art;
  if (cover) {
    ctx.save();
    roundRect(ctx, pad, by, art, art, 24);
    ctx.clip();
    const s = Math.max(art / cover.width, art / cover.height);
    ctx.drawImage(cover, pad + (art - cover.width * s) / 2, by + (art - cover.height * s) / 2, cover.width * s, cover.height * s);
    ctx.restore();
  }
  const tx = cover ? pad + art + 36 : pad;
  const tw = CARD_W - tx - pad;
  const ellipsize = (s: string) => {
    if (ctx.measureText(s).width <= tw) return s;
    let cut = s;
    while (cut.length > 1 && ctx.measureText(`${cut}…`).width > tw) cut = cut.slice(0, -1);
    return `${cut}…`;
  };
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 46px ${opts.font}`;
  ctx.fillText(ellipsize(opts.title), tx, by + 62);
  ctx.fillStyle = "rgba(255,255,255,0.72)";
  ctx.font = `500 38px ${opts.font}`;
  ctx.fillText(ellipsize(opts.artist), tx, by + 118);

  // A small mark in the corner.
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.font = `600 30px ${opts.font}`;
  ctx.textAlign = "right";
  ctx.fillText("Musike", CARD_W - pad, 120);
  ctx.textAlign = "left";
}

export function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("canvas"))), "image/png"));
}
