import type { Color } from './color';
import type { Point } from './draw';
import { cloneRaster, type Raster } from './raster';
import type { FontName } from './text';
import type { Block } from './tiles';

/** What a text looks like, independent of where the letters come from (built-in bitmaps or a browser font). */
export interface TextShape { width: number; height: number; points: Point[] }
export type DrawText = (text: string, font: FontName, size: number) => TextShape;

export interface TextSpec { text: string; font: FontName; size: number; color: Color; x: number; y: number }

/**
 * A text that can still be moved and edited. Its letters are already in the sheet, so saving needs no extra
 * step; `at` and `under` remember which pixels it covers and what was there before.
 */
export interface TextItem extends TextSpec {
  id: number;
  frame: number;
  block?: Block;
  width: number;
  height: number;
  at: number[];
  under: number[];
}

const pack = (c: Color) => ((c.a << 24) | (c.b << 16) | (c.g << 8) | c.r) >>> 0;
const pixels = (r: Raster) => new Uint32Array(r.data.buffer, r.data.byteOffset, r.width * r.height);

/**
 * Changes, adds or removes one text of a frame. `texts` are that frame's texts, lowest first.
 *
 * Every text is lifted off, top one first, then all are put back. A pixel painted over a letter is no longer
 * the letter's colour, so it is left alone and stays where it was painted. The changed text is drawn whole.
 */
export function relayText(frame: Raster, texts: TextItem[], id: number, next: Omit<TextItem, 'at' | 'under' | 'width' | 'height'> | null, draw: DrawText): { frame: Raster; texts: TextItem[] } {
  const out = cloneRaster(frame);
  const px = pixels(out);
  const visible = new Map<number, number[]>();
  for (const t of [...texts].reverse()) {
    const ink = pack(t.color);
    visible.set(t.id, t.at.filter((i, k) => {
      if (px[i] !== ink) return false;
      px[i] = t.under[k];
      return true;
    }));
  }
  const place = <T extends { color: Color }>(t: T, at: number[]) => {
    const under = at.map((i) => px[i]);
    for (const i of at) px[i] = pack(t.color);
    return { ...t, at, under };
  };
  const result: TextItem[] = [];
  const list = next && !texts.some((t) => t.id === id) ? [...texts, null] : texts;
  for (const t of list) {
    if (t && t.id !== id) result.push(place(t, visible.get(t.id)!));
    else if (next) {
      const { width, height, points } = draw(next.text, next.font, next.size);
      const at = new Set<number>();
      for (const p of points) {
        const x = next.x + p.x;
        const y = next.y + p.y;
        if (x >= 0 && y >= 0 && x < out.width && y < out.height) at.add(y * out.width + x);
      }
      result.push(place({ ...next, width, height }, [...at]));
    }
  }
  return { frame: out, texts: result };
}

/** Keeps a text attached to its letters when a colour is swapped, both in the letters and in what they cover. */
export function swapTextColor(t: TextItem, from: Color, to: Color): TextItem {
  const [was, now] = [pack(from), pack(to)];
  return { ...t, color: pack(t.color) === was ? to : t.color, under: t.under.map((c) => (c === was ? now : c)) };
}

/** The topmost of these texts at a point. `slack` widens each text, because small letters are hard to hit with a finger. */
export function textAt(texts: TextItem[], p: Point, slack: number): TextItem | undefined {
  return texts.findLast((t) => t.text.trim() !== ''
    && p.x >= t.x - slack && p.x < t.x + t.width + slack && p.y >= t.y - slack && p.y < t.y + t.height + slack);
}
