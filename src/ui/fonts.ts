import pressStart from '@fontsource/press-start-2p/files/press-start-2p-latin-400-normal.woff2?url';
import silkscreen from '@fontsource/silkscreen/files/silkscreen-latin-400-normal.woff2?url';
import tiny5 from '@fontsource/tiny5/files/tiny5-latin-400-normal.woff2?url';
import { BITMAP_HEIGHT, bitmapText, setLetters, type FontName } from '../core/text';
import type { TextShape } from '../core/textLayer';

/** `native` is the height a pixel font was drawn at. It is sharpest at whole multiples of that. */
interface Font { id: string; label: string; smallest: number; native?: number; family?: string; file?: string }

const LARGEST = 96;
const FONTS: Font[] = [
  { id: 'regular', label: 'Classic', smallest: BITMAP_HEIGHT.regular, native: BITMAP_HEIGHT.regular },
  { id: 'small', label: 'Tiny capitals', smallest: BITMAP_HEIGHT.small, native: BITMAP_HEIGHT.small },
  { id: 'compact', label: 'Compact', smallest: 8, native: 8, family: '"Sprite Tiny5"', file: tiny5 },
  { id: 'arcade', label: 'Arcade', smallest: 8, native: 8, family: '"Sprite Press Start"', file: pressStart },
  { id: 'block', label: 'Block capitals', smallest: 8, native: 8, family: '"Sprite Silkscreen"', file: silkscreen },
  { id: 'sans', label: 'Smooth sans', smallest: 6, family: 'system-ui, sans-serif' },
  { id: 'serif', label: 'Smooth serif', smallest: 6, family: 'Georgia, "Noto Serif", serif' },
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
/** Every whole size the font can be set in. `sharp` marks the ones where a pixel font has even strokes. */
export const sizesOf = (id: FontName) => {
  const { smallest, native } = fontInfo(id);
  return Array.from({ length: LARGEST - smallest + 1 }, (_, i) => ({ size: smallest + i, sharp: !!native && (smallest + i) % native === 0 }));
};
export const allowedSize = (id: FontName, size: number) => Math.max(fontInfo(id).smallest, Math.min(LARGEST, size));

const cache = new Map<string, TextShape>();

/** Draws with a browser font. Each pixel is either on or off, as pixel art needs. */
function rasterize(text: string, css: string, ink: number): TextShape {
  const key = `${css} ${text}`;
  const known = cache.get(key);
  if (known) return known;
  const canvas = document.createElement('canvas');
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
  const points = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] >= ink) points.push({ x, y });
  const shape = { width: Math.max(1, Math.round(m.width)), height, points };
  if (cache.size > 300) cache.clear();
  cache.set(key, shape);
  return shape;
}

export function drawText(text: string, font: FontName, size: number): TextShape {
  const { family, native } = fontInfo(font);
  if (!family) return bitmapText(text, font, size);
  // Pixel fonts are drawn at their own size and enlarged here, because a browser would blur the in-between sizes.
  if (native) return setLetters([...text].map((char) => rasterize(char, `400 ${native}px ${family}`, 128)), size / native, 0);
  // Below half, so thin strokes of smooth fonts do not break up.
  return rasterize(text, `${size >= 24 ? 400 : 600} ${size}px ${family}`, 96);
}
