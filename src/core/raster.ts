import type { Color } from './color';

export interface Raster { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> }

export function createRaster(width: number, height: number): Raster {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

export function cloneRaster(r: Raster): Raster {
  return { width: r.width, height: r.height, data: r.data.slice() };
}

export function getPixel(r: Raster, x: number, y: number): Color {
  const i = (y * r.width + x) * 4;
  return { r: r.data[i], g: r.data[i + 1], b: r.data[i + 2], a: r.data[i + 3] };
}

/** Writes outside the raster are ignored, so drawing code does not need to clip. */
export function setPixel(r: Raster, x: number, y: number, c: Color): void {
  if (x < 0 || y < 0 || x >= r.width || y >= r.height) return;
  const i = (y * r.width + x) * 4;
  r.data[i] = c.r;
  r.data[i + 1] = c.g;
  r.data[i + 2] = c.b;
  r.data[i + 3] = c.a;
}

/** Copies a region. Parts that fall outside the source come back transparent. */
export function crop(r: Raster, x: number, y: number, width: number, height: number): Raster {
  const out = createRaster(width, height);
  const x0 = Math.max(0, x);
  const x1 = Math.min(r.width, x + width);
  if (x1 <= x0) return out;
  for (let row = Math.max(0, -y); row < height && y + row < r.height; row++) {
    const from = ((y + row) * r.width + x0) * 4;
    out.data.set(r.data.subarray(from, from + (x1 - x0) * 4), (row * width + x0 - x) * 4);
  }
  return out;
}

/** Makes one area of `target` the same as in `src`, which has the same size. */
export function restore(target: Raster, src: Raster, x: number, y: number, width: number, height: number): void {
  const x0 = Math.max(0, x);
  const x1 = Math.min(target.width, x + width);
  if (x1 <= x0) return;
  for (let row = Math.max(0, y); row < Math.min(target.height, y + height); row++) {
    const from = (row * target.width + x0) * 4;
    target.data.set(src.data.subarray(from, from + (x1 - x0) * 4), from);
  }
}

/** Overwrites a region, transparency included. */
export function paste(target: Raster, src: Raster, x: number, y: number): void {
  const x0 = Math.max(0, x);
  const x1 = Math.min(target.width, x + src.width);
  if (x1 <= x0) return;
  for (let row = Math.max(0, -y); row < src.height && y + row < target.height; row++) {
    const from = (row * src.width + x0 - x) * 4;
    target.data.set(src.data.subarray(from, from + (x1 - x0) * 4), ((y + row) * target.width + x0) * 4);
  }
}

export function sameRaster(a: Raster, b: Raster): boolean {
  if (a.width !== b.width || a.height !== b.height) return false;
  for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) return false;
  return true;
}

function remap(r: Raster, from: (x: number, y: number) => [number, number]): Raster {
  const out = createRaster(r.width, r.height);
  const src = new Uint32Array(r.data.buffer);
  const dst = new Uint32Array(out.data.buffer);
  for (let y = 0; y < r.height; y++) {
    for (let x = 0; x < r.width; x++) {
      const [sx, sy] = from(x, y);
      dst[y * r.width + x] = src[sy * r.width + sx];
    }
  }
  return out;
}

export const flipHorizontal = (r: Raster) => remap(r, (x, y) => [r.width - 1 - x, y]);
export const flipVertical = (r: Raster) => remap(r, (x, y) => [x, r.height - 1 - y]);

/** A quarter turn clockwise. Width and height trade places. */
export function rotate(r: Raster): Raster {
  const out = createRaster(r.height, r.width);
  const src = new Uint32Array(r.data.buffer);
  const dst = new Uint32Array(out.data.buffer);
  for (let y = 0; y < r.height; y++) for (let x = 0; x < r.width; x++) dst[x * out.width + r.height - 1 - y] = src[y * r.width + x];
  return out;
}

/** Shifts the picture; pixels that leave one side come back on the other. */
export function nudge(r: Raster, dx: number, dy: number): Raster {
  const mod = (n: number, m: number) => ((n % m) + m) % m;
  return remap(r, (x, y) => [mod(x - dx, r.width), mod(y - dy, r.height)]);
}
