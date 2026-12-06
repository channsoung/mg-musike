import { CARD_H, CARD_W, loadImage, roundRect, wrap, type CardStyle } from "./lyricCard";

/**
 * Share cards: a song (its cover, big), a playlist (a 2 × 2 collage of its covers) or Replay (the period, minutes
 * listened and top songs), drawn like the lyric card on a 1080 × 1350 canvas to share as a PNG.
 */

export interface CardRow {
  title: string;
  artist: string;
  cover: string;
}

export interface ShareCardData {
  layout: "song" | "playlist" | "replay";
  /** Small, above everything: "Now playing", "Playlist", "My Replay". */
  label: string;
  title: string;
  subtitle: string;
  covers: string[];
  /** Replay: the minutes, in big type. */
  big?: string;
  /** Replay: the top songs. */
  rows?: CardRow[];
  /** Replay: the heading of the rows. */
  rowsTitle?: string;
  accent: string;
  style: CardStyle;
  font: string;
}

function cover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const s = Math.max(w / img.width, h / img.height);
  ctx.drawImage(img, x + (w - img.width * s) / 2, y + (h - img.height * s) / 2, img.width * s, img.height * s);
}

function ellipsize(ctx: CanvasRenderingContext2D, s: string, width: number) {
  if (ctx.measureText(s).width <= width) return s;
  let cut = s;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1);
  return `${cut}…`;
}

export async function drawShareCard(canvas: HTMLCanvasElement, d: ShareCardData): Promise<void> {
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext("2d")!;
  const images = (await Promise.all(d.covers.slice(0, 4).map(loadImage))).filter((i): i is HTMLImageElement => !!i);
  const rowImages = await Promise.all((d.rows ?? []).map((r) => loadImage(r.cover)));
  const first = images[0];
  const pad = 96;
  const width = CARD_W - pad * 2;

  // Background, as on the lyric card.
  if (d.style === "cover" && first) {
    ctx.save();
    ctx.filter = "blur(70px) saturate(1.4)";
    const s = Math.max(CARD_W / first.width, CARD_H / first.height) * 1.3;
    ctx.drawImage(first, (CARD_W - first.width * s) / 2, (CARD_H - first.height * s) / 2, first.width * s, first.height * s);
    ctx.restore();
    const shade = ctx.createLinearGradient(0, 0, 0, CARD_H);
    shade.addColorStop(0, "rgba(0,0,0,0.3)");
    shade.addColorStop(1, "rgba(0,0,0,0.72)");
    ctx.fillStyle = shade;
  } else if (d.style === "accent") {
    const g = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
    g.addColorStop(0, d.accent);
    g.addColorStop(1, "#0b0c0f");
    ctx.fillStyle = g;
  } else ctx.fillStyle = "#0b0c0f";
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // The label and the mark.
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.font = `700 32px ${d.font}`;
  ctx.fillText(d.label.toUpperCase(), pad, 120);
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.font = `600 30px ${d.font}`;
  ctx.textAlign = "right";
  ctx.fillText("Musike", CARD_W - pad, 120);
  ctx.textAlign = "left";

  if (d.layout === "replay") {
    ctx.fillStyle = "#ffffff";
    ctx.font = `800 76px ${d.font}`;
    const titleLines = wrap(ctx, d.title, width).slice(0, 2);
    let y = 240;
    for (const l of titleLines) {
      ctx.fillText(l, pad, y);
      y += 88;
    }
    if (d.big) {
      ctx.fillStyle = d.style === "accent" ? "#ffffff" : d.accent;
      ctx.font = `800 120px ${d.font}`;
      ctx.fillText(ellipsize(ctx, d.big, width), pad, y + 70);
      ctx.fillStyle = "rgba(255,255,255,0.75)";
      ctx.font = `500 38px ${d.font}`;
      ctx.fillText(ellipsize(ctx, d.subtitle, width), pad, y + 130);
      y += 220;
    }
    if (d.rowsTitle) {
      ctx.fillStyle = "rgba(255,255,255,0.6)";
      ctx.font = `700 30px ${d.font}`;
      ctx.fillText(d.rowsTitle.toUpperCase(), pad, y + 20);
      y += 50;
    }
    const art = 112;
    (d.rows ?? []).slice(0, 5).forEach((r, i) => {
      const top = y + i * (art + 26);
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.font = `800 44px ${d.font}`;
      ctx.fillText(String(i + 1), pad, top + art / 2 + 16);
      const img = rowImages[i];
      if (img) {
        ctx.save();
        roundRect(ctx, pad + 64, top, art, art, 18);
        ctx.clip();
        cover(ctx, img, pad + 64, top, art, art);
        ctx.restore();
      }
      const tx = pad + 64 + art + 30;
      const tw = CARD_W - tx - pad;
      ctx.fillStyle = "#ffffff";
      ctx.font = `700 40px ${d.font}`;
      ctx.fillText(ellipsize(ctx, r.title, tw), tx, top + 48);
      ctx.fillStyle = "rgba(255,255,255,0.68)";
      ctx.font = `500 32px ${d.font}`;
      ctx.fillText(ellipsize(ctx, r.artist, tw), tx, top + 94);
    });
    return;
  }

  // Song and playlist: the art, then the title and subtitle under it.
  const size = 760;
  const x = (CARD_W - size) / 2;
  const y = 190;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 20;
  roundRect(ctx, x, y, size, size, 36);
  ctx.fillStyle = "#1b1d22";
  ctx.fill();
  ctx.restore();
  ctx.save();
  roundRect(ctx, x, y, size, size, 36);
  ctx.clip();
  if (d.layout === "playlist" && images.length >= 4) {
    const half = size / 2;
    images.slice(0, 4).forEach((img, i) => cover(ctx, img, x + (i % 2) * half, y + Math.floor(i / 2) * half, half, half));
  } else if (first) cover(ctx, first, x, y, size, size);
  ctx.restore();

  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  let size2 = 68;
  ctx.font = `800 ${size2}px ${d.font}`;
  while (size2 > 44 && ctx.measureText(d.title).width > width) {
    size2 -= 4;
    ctx.font = `800 ${size2}px ${d.font}`;
  }
  ctx.fillText(ellipsize(ctx, d.title, width), CARD_W / 2, y + size + 120);
  ctx.fillStyle = "rgba(255,255,255,0.72)";
  ctx.font = `500 40px ${d.font}`;
  ctx.fillText(ellipsize(ctx, d.subtitle, width), CARD_W / 2, y + size + 182);
  ctx.textAlign = "left";
}
