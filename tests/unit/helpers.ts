import { parseHex, type Color } from '../../src/core/color';
import { createRaster, getPixel, setPixel, type Raster } from '../../src/core/raster';

export const RED = parseHex('#ff0000')!;
export const BLUE = parseHex('#0000ff')!;

/** '.' is transparent, 'r' red, 'b' blue. */
export function picture(...rows: string[]): Raster {
  const r = createRaster(rows[0].length, rows.length);
  rows.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') setPixel(r, x, y, ch === 'r' ? RED : BLUE); }));
  return r;
}

export function show(r: Raster): string[] {
  return Array.from({ length: r.height }, (_, y) =>
    Array.from({ length: r.width }, (_, x) => {
      const c = getPixel(r, x, y);
      return !c.a ? '.' : c.r === 255 ? 'r' : c.b === 255 ? 'b' : '?';
    }).join(''));
}

export function disc(r: Raster, cx: number, cy: number, radius: number, c: Color): void {
  for (let y = Math.floor(cy - radius); y <= cy + radius; y++)
    for (let x = Math.floor(cx - radius); x <= cx + radius; x++) if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= radius) setPixel(r, x, y, c);
}
