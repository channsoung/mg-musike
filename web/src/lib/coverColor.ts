/**
 * The colour of a cover: its pixels averaged with the vivid ones counting most (so a grey border or a black
 * background doesn't win), then made bright enough to work as an accent. Null when the picture can't be read.
 */

const memo = new Map<string, string | null>();

function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) * 60 : max === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60;
  return [h, s, l];
}

export function coverColor(url: string): Promise<string | null> {
  if (!url) return Promise.resolve(null);
  if (memo.has(url)) return Promise.resolve(memo.get(url)!);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.referrerPolicy = "no-referrer";
    img.onload = () => {
      try {
        const size = 24;
        const canvas = Object.assign(document.createElement("canvas"), { width: size, height: size });
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);
        let r = 0;
        let g = 0;
        let b = 0;
        let weight = 0;
        for (let i = 0; i < data.length; i += 4) {
          const [, s, l] = rgbToHsl(data[i]!, data[i + 1]!, data[i + 2]!);
          // Vivid, mid-bright pixels count most; near-black, near-white and grey ones hardly at all.
          const w = 0.05 + s * s * (1 - Math.abs(l - 0.5) * 2);
          r += data[i]! * w;
          g += data[i + 1]! * w;
          b += data[i + 2]! * w;
          weight += w;
        }
        const [h, s] = rgbToHsl(r / weight, g / weight, b / weight);
        // Bright and saturated enough to fill a button on the dark theme.
        const color = s < 0.08 ? null : toHex(...hslToRgb(h, Math.max(0.55, s), 0.62));
        memo.set(url, color);
        resolve(color);
      } catch {
        // A picture without CORS taints the canvas.
        memo.set(url, null);
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}
