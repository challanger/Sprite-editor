import { parseHex } from './core/color';
import { drawEllipse, mirrored } from './core/draw';
import { singleFrame } from './core/grid';
import type { Grid } from './core/grid';
import { createRaster, paste, setPixel, type Raster } from './core/raster';

/** A bouncing slime, so a first visit opens on something to draw on and play. */
export function sampleSprite(): { sheet: Raster; grid: Grid } {
  const size = 32;
  // [width, height, lift] of the body in each frame
  const poses = [[22, 16, 0], [26, 12, 0], [18, 20, 3], [20, 18, 7], [18, 20, 3], [26, 12, 0]];
  const sheet = createRaster(size * poses.length, size);
  const [outline, body, shade, light, eye] = ['#1a1c2c', '#38b764', '#257179', '#a7f070', '#f4f4f4'].map((h) => parseHex(h)!);
  poses.forEach(([w, h, lift], n) => {
    const f = createRaster(size, size);
    const ink = (c: typeof outline) => mirrored(f, { x: false, y: false }, c);
    const x0 = (size - w) / 2;
    const y1 = 28 - lift;
    const box = { x0, y0: y1 - h + 1, x1: x0 + w - 1, y1 };
    const inner = { x0: box.x0 + 1, y0: box.y0 + 1, x1: box.x1 - 1, y1: box.y1 - 1 };
    drawEllipse(f, box, true, 1, ink(outline));
    drawEllipse(f, inner, true, 1, ink(shade));
    drawEllipse(f, { ...inner, y1: inner.y1 - 2 }, true, 1, ink(body));
    drawEllipse(f, { x0: x0 + 4, y0: box.y0 + 2, x1: x0 + 8, y1: box.y0 + 3 }, true, 1, ink(light));
    const eyeY = Math.round(box.y0 + h * 0.42);
    for (const x of [12, 18]) for (let j = 0; j < 3; j++) {
      setPixel(f, x, eyeY + j, eye);
      setPixel(f, x + 1, eyeY + j, j ? outline : eye);
    }
    for (let x = 14; x < 18; x++) setPixel(f, x, eyeY + 4 + (x > 14 && x < 17 ? 1 : 0), outline);
    paste(sheet, f, n * size, 0);
  });
  return { sheet, grid: { ...singleFrame(size, size), count: poses.length } };
}
