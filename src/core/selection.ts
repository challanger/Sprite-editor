import type { Point } from './draw';
import { createRaster, crop, paste, type Raster } from './raster';
import type { Block } from './tiles';

export interface Rect { x: number; y: number; width: number; height: number }

/**
 * A selected area of one frame. Once it has been moved or pasted it floats: `lifted` keeps the picked-up pixels
 * and the frame without them, so it can be dragged again and again without wearing away what it passes over.
 * The sheet always shows the result, so nothing has to be "dropped" before saving.
 */
export interface Selection extends Rect {
  frame: number;
  block?: Block;
  lifted: { pixels: Raster; under: Raster } | null;
}

export function lift(frame: Raster, r: Rect): NonNullable<Selection['lifted']> {
  const under = crop(frame, 0, 0, frame.width, frame.height);
  paste(under, createRaster(r.width, r.height), r.x, r.y);
  return { pixels: crop(frame, r.x, r.y, r.width, r.height), under };
}

/** Puts floating pixels on the frame. Their transparent parts let the frame show through. */
export function settle({ pixels, under }: NonNullable<Selection['lifted']>, x: number, y: number): Raster {
  const out = crop(under, 0, 0, under.width, under.height);
  const from = new Uint32Array(pixels.data.buffer);
  const to = new Uint32Array(out.data.buffer);
  for (let j = Math.max(0, -y); j < pixels.height && y + j < out.height; j++) {
    for (let i = Math.max(0, -x); i < pixels.width && x + i < out.width; i++) {
      const k = j * pixels.width + i;
      if (pixels.data[k * 4 + 3]) to[(y + j) * out.width + x + i] = from[k];
    }
  }
  return out;
}

export const contains = (r: Rect, p: Point, slack = 0) =>
  p.x >= r.x - slack && p.y >= r.y - slack && p.x < r.x + r.width + slack && p.y < r.y + r.height + slack;

export const overlap = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The smallest area that holds both. */
export function around(a: Rect | null, b: Rect): Rect {
  if (!a) return b;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

/** Keeps at least one row and column of something inside the frame, so it can always be grabbed again. */
export function holdInside(r: Rect, width: number, height: number): Point {
  return { x: Math.max(1 - r.width, Math.min(width - 1, r.x)), y: Math.max(1 - r.height, Math.min(height - 1, r.y)) };
}
