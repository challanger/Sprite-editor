import type { Point } from './draw';

/** Screen position = image position × scale + offset. */
export interface View { scale: number; x: number; y: number }
export interface Size { width: number; height: number }

export const MIN_SCALE = 0.25;
export const MAX_SCALE = 80;

export function fitView(image: Size, screen: Size, padding = 16): View {
  const fit = Math.min((screen.width - padding * 2) / image.width, (screen.height - padding * 2) / image.height);
  // Whole-number zoom keeps every pixel the same size on screen.
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, fit >= 1 ? Math.floor(fit) : fit));
  return { scale, x: (screen.width - image.width * scale) / 2, y: (screen.height - image.height * scale) / 2 };
}

/** Zooms while the image point under `at` stays put. */
export function zoomAt(v: View, at: Point, factor: number): View {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * factor));
  const k = scale / v.scale;
  return { scale, x: at.x - (at.x - v.x) * k, y: at.y - (at.y - v.y) * k };
}

/** Two-finger gesture: follows the midpoint and scales by how far the fingers spread. */
export function pinch(v: View, from: [Point, Point], to: [Point, Point]): View {
  const mid = (p: [Point, Point]) => ({ x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 });
  const gap = (p: [Point, Point]) => Math.max(1, Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y));
  const a = mid(from);
  const b = mid(to);
  const z = zoomAt(v, a, gap(to) / gap(from));
  return { ...z, x: z.x + b.x - a.x, y: z.y + b.y - a.y };
}

export function toPixel(v: View, at: Point): Point {
  return { x: Math.floor((at.x - v.x) / v.scale), y: Math.floor((at.y - v.y) / v.scale) };
}

/** Stops the image from being dragged out of reach. */
export function keepVisible(v: View, image: Size, screen: Size, margin = 48): View {
  const hold = (pos: number, length: number, room: number) =>
    Math.min(room - margin, Math.max(margin - length, pos));
  return { ...v, x: hold(v.x, image.width * v.scale, screen.width), y: hold(v.y, image.height * v.scale, screen.height) };
}
