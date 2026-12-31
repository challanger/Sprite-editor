import pressStart from '@fontsource/press-start-2p/files/press-start-2p-latin-400-normal.woff2?url';
import silkscreen from '@fontsource/silkscreen/files/silkscreen-latin-400-normal.woff2?url';
import tiny5 from '@fontsource/tiny5/files/tiny5-latin-400-normal.woff2?url';
import { bitmapText, type FontName } from '../core/text';
import type { TextShape } from '../core/textLayer';

interface Font { id: string; label: string; sizes: number[]; family?: string; file?: string }

const range = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
// Pixel fonts are only sharp at whole multiples of the size they were drawn at.
const PIXEL = range(8, 64, 8);
const ANY = [...range(8, 24, 1), ...range(26, 48, 2), ...range(52, 96, 4)];

const FONTS: Font[] = [
  { id: 'regular', label: 'Classic', sizes: PIXEL },
  { id: 'small', label: 'Tiny capitals', sizes: range(5, 40, 5) },
  { id: 'compact', label: 'Compact', sizes: PIXEL, family: '"Sprite Tiny5"', file: tiny5 },
  { id: 'arcade', label: 'Arcade', sizes: PIXEL, family: '"Sprite Press Start"', file: pressStart },
  { id: 'block', label: 'Block capitals', sizes: PIXEL, family: '"Sprite Silkscreen"', file: silkscreen },
  { id: 'sans', label: 'Smooth sans', sizes: ANY, family: 'system-ui, sans-serif' },
  { id: 'serif', label: 'Smooth serif', sizes: ANY, family: 'Georgia, "Noto Serif", serif' },
];
const missing = new Set<string>();

/** A font that does not load is left out of the list, and the rest still work. */
export async function loadFonts(): Promise<void> {
  await Promise.all(FONTS.map(async ({ id, family, file }) => {
    if (!file) return;
    try {
      document.fonts.add(await new FontFace(family!.replaceAll('"', ''), `url("${file}")`).load());
    } catch { missing.add(id); }
  }));
}

export const fonts = () => FONTS.filter((f) => !missing.has(f.id));
export const fontInfo = (id: FontName) => FONTS.find((f) => f.id === id) ?? FONTS[0];
export const nearestSize = (id: FontName, size: number) =>
  fontInfo(id).sizes.reduce((best, n) => (Math.abs(n - size) < Math.abs(best - size) ? n : best));

let last: { key: string; shape: TextShape } | null = null;

/** Letters from a browser font, with each pixel either on or off, as pixel art needs. */
export function drawText(text: string, font: FontName, size: number): TextShape {
  const { family, file } = fontInfo(font);
  if (!family) return bitmapText(text, font, size);
  const key = `${font} ${size} ${text}`;
  if (last?.key === key) return last.shape;

  const canvas = document.createElement('canvas');
  const css = `${file || size >= 24 ? 400 : 600} ${size}px ${family}`;
  let ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.font = css;
  const m = ctx.measureText(text);
  const up = Math.ceil(m.fontBoundingBoxAscent);
  canvas.width = Math.ceil(m.width) + 4;
  canvas.height = up + Math.ceil(m.fontBoundingBoxDescent) + 2;
  ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.font = css; // resizing a canvas resets it
  ctx.fillText(text, 0, up);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  // How much of a pixel a letter must cover. Under half for smooth fonts, so thin strokes do not break up.
  const ink = file ? 128 : 96;
  const points = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] >= ink) points.push({ x, y });
  const shape = { width: Math.max(1, Math.ceil(m.width)), height, points };
  last = { key, shape };
  return shape;
}
