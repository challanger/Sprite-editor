import { sameColor, toHex, type Color } from './color';
import { getPixel, setPixel, type Raster } from './raster';

export interface Point { x: number; y: number }
export interface Mirror { x: boolean; y: boolean }
type Plot = (x: number, y: number) => void;

/** Stamps a square brush. Even sizes extend down and right of the pixel that was touched. */
export function stamp(x: number, y: number, size: number, plot: Plot): void {
  const o = Math.floor((size - 1) / 2);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) plot(x - o + i, y - o + j);
}

export function linePoints(a: Point, b: Point): Point[] {
  const out: Point[] = [];
  let { x, y } = a;
  const dx = Math.abs(b.x - x);
  const dy = -Math.abs(b.y - y);
  const sx = x < b.x ? 1 : -1;
  const sy = y < b.y ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    out.push({ x, y });
    if (x === b.x && y === b.y) return out;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
}

export interface Box { x0: number; y0: number; x1: number; y1: number }

/** Inclusive bounds between two corners. `equal` makes the sides match, growing away from `a`. */
export function boxFrom(a: Point, b: Point, equal = false): Box {
  let { x, y } = b;
  if (equal) {
    const side = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    x = a.x + (b.x < a.x ? -side : side);
    y = a.y + (b.y < a.y ? -side : side);
  }
  return { x0: Math.min(a.x, x), y0: Math.min(a.y, y), x1: Math.max(a.x, x), y1: Math.max(a.y, y) };
}

function clipped(box: Box, r: Raster, visit: Plot): void {
  for (let y = Math.max(0, box.y0); y <= Math.min(r.height - 1, box.y1); y++)
    for (let x = Math.max(0, box.x0); x <= Math.min(r.width - 1, box.x1); x++) visit(x, y);
}

/** The outline's thickness grows inwards, so the shape never exceeds the box. */
export function drawRect(r: Raster, box: Box, filled: boolean, thickness: number, plot: Plot): void {
  clipped(box, r, (x, y) => {
    const edge = Math.min(x - box.x0, box.x1 - x, y - box.y0, box.y1 - y);
    if (filled || edge < thickness) plot(x, y);
  });
}

function insideEllipse(box: Box, x: number, y: number): boolean {
  const rx = (box.x1 - box.x0 + 1) / 2;
  const ry = (box.y1 - box.y0 + 1) / 2;
  if (rx <= 0 || ry <= 0) return false;
  const nx = (x + 0.5 - box.x0 - rx) / rx;
  const ny = (y + 0.5 - box.y0 - ry) / ry;
  return nx * nx + ny * ny <= 1;
}

export function drawEllipse(r: Raster, box: Box, filled: boolean, thickness: number, plot: Plot): void {
  clipped(box, r, (x, y) => {
    if (!insideEllipse(box, x, y)) return;
    // An outline pixel is one with a non-member within `thickness` steps, straight up, down or across.
    let edge = filled;
    for (let t = 1; t <= thickness && !edge; t++) {
      edge = !insideEllipse(box, x - t, y) || !insideEllipse(box, x + t, y)
        || !insideEllipse(box, x, y - t) || !insideEllipse(box, x, y + t);
    }
    if (edge) plot(x, y);
  });
}

/** Fills the touching area of one colour. Diagonal neighbours do not count as touching. */
export function floodFill(r: Raster, x: number, y: number, c: Color): void {
  if (x < 0 || y < 0 || x >= r.width || y >= r.height) return;
  const target = getPixel(r, x, y);
  if (sameColor(target, c)) return;
  const stack = [y * r.width + x];
  while (stack.length) {
    const i = stack.pop()!;
    const px = i % r.width;
    const py = (i - px) / r.width;
    if (!sameColor(getPixel(r, px, py), target)) continue;
    setPixel(r, px, py, c);
    if (px > 0) stack.push(i - 1);
    if (px < r.width - 1) stack.push(i + 1);
    if (py > 0) stack.push(i - r.width);
    if (py < r.height - 1) stack.push(i + r.width);
  }
}

/** Recolours every pixel that matches the one at x, y, touching or not. */
export function replaceColor(r: Raster, x: number, y: number, c: Color): void {
  if (x < 0 || y < 0 || x >= r.width || y >= r.height) return;
  swapColor(r, getPixel(r, x, y), c);
}

/** Recolours every pixel of exactly one colour. Returns how many changed. */
export function swapColor(r: Raster, from: Color, to: Color): number {
  let n = 0;
  for (let y = 0; y < r.height; y++)
    for (let x = 0; x < r.width; x++) if (sameColor(getPixel(r, x, y), from)) { setPixel(r, x, y, to); n++; }
  return n;
}

/** The colours in a picture as hex, most used first. Clear pixels are not a colour. */
export function listColors(r: Raster): string[] {
  const counts = new Map<number, number>();
  const view = new DataView(r.data.buffer, r.data.byteOffset);
  for (let i = 0; i < r.data.length; i += 4) {
    if (r.data[i + 3]) {
      const rgba = view.getUint32(i);
      counts.set(rgba, (counts.get(rgba) ?? 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .map(([c]) => toHex({ r: c >>> 24, g: (c >>> 16) & 255, b: (c >>> 8) & 255, a: c & 255 }));
}

/** A plotter that repeats each pixel across the mirror lines that are on. */
export function mirrored(r: Raster, mirror: Mirror, c: Color): Plot {
  return (x, y) => {
    const mx = r.width - 1 - x;
    const my = r.height - 1 - y;
    setPixel(r, x, y, c);
    if (mirror.x) setPixel(r, mx, y, c);
    if (mirror.y) setPixel(r, x, my, c);
    if (mirror.x && mirror.y) setPixel(r, mx, my, c);
  };
}
