import { parseHex } from '../../src/core/color';
import { guessFrames } from '../../src/core/detect';
import { createRaster, setPixel, type Raster } from '../../src/core/raster';
import { BLUE, disc, RED } from './helpers';

const best = (r: Raster, name?: string) => {
  const g = guessFrames(r, name)[0].grid;
  return [g.frameWidth, g.frameHeight, g.margin, g.spacing, g.count];
};

/** A little character that bobs from frame to frame. */
function sheet(fw: number, fh: number, cols: number, rows: number, opts: { margin?: number; spacing?: number; used?: number } = {}): Raster {
  const { margin = 0, spacing = 0, used = cols * rows } = opts;
  const r = createRaster(margin * 2 + cols * fw + (cols - 1) * spacing, margin * 2 + rows * fh + (rows - 1) * spacing);
  for (let n = 0; n < used; n++) {
    const x = margin + (n % cols) * (fw + spacing) + fw / 2;
    const y = margin + Math.floor(n / cols) * (fh + spacing) + fh / 2 + (n % 2);
    disc(r, x, y, Math.min(fw, fh) * 0.4, RED);
    disc(r, x + 2, y - 2, 2, BLUE);
  }
  return r;
}

test.each([
  ['a strip of square frames', sheet(32, 32, 4, 1), [32, 32, 0, 0, 4]],
  ['a grid', sheet(16, 16, 6, 3), [16, 16, 0, 0, 18]],
  ['tall frames', sheet(32, 48, 4, 4), [32, 48, 0, 0, 16]],
  ['narrow frames in a strip', sheet(24, 32, 6, 1), [24, 32, 0, 0, 6]],
  ['a vertical strip', sheet(64, 64, 1, 5), [64, 64, 0, 0, 5]],
  ['frames in a square image', sheet(32, 32, 4, 4), [32, 32, 0, 0, 16]],
  ['blank cells at the end', sheet(32, 32, 4, 2, { used: 6 }), [32, 32, 0, 0, 8]],
  ['a margin and spacing', sheet(16, 16, 5, 4, { margin: 1, spacing: 2 }), [16, 16, 1, 2, 20]],
  ['spacing only', sheet(32, 32, 4, 2, { spacing: 1 }), [32, 32, 0, 1, 8]],
  ['one square sprite', sheet(64, 64, 1, 1), [64, 64, 0, 0, 1]],
  ['one wide sprite', sheet(48, 32, 1, 1), [48, 32, 0, 0, 1]],
])('finds %s', (_name, image, expected) => {
  expect(best(image)).toEqual(expected);
});

test('a solid background works like transparency', () => {
  const r = sheet(32, 32, 4, 1);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 128; x++) if (!r.data[(y * 128 + x) * 4 + 3]) setPixel(r, x, y, parseHex('#ff00ff')!);
  expect(best(r)).toEqual([32, 32, 0, 0, 4]);
});

test('one wide drawing that crosses every border is a single frame', () => {
  const r = createRaster(128, 32);
  for (let y = 8; y < 24; y++) for (let x = 4; x < 124; x++) setPixel(r, x, y, RED);
  expect(best(r)).toEqual([128, 32, 0, 0, 1]);
});

test('an opaque tileset is split where the colours jump', () => {
  const r = createRaster(64, 48);
  for (let y = 0; y < 48; y++) for (let x = 0; x < 64; x++) {
    const tile = (x >> 4) * 5 + (y >> 4) * 7;
    setPixel(r, x, y, { r: (tile * 53) % 256, g: (tile * 97) % 256, b: ((x + y) % 3) * 6, a: 255 });
  }
  expect(best(r)).toEqual([16, 16, 0, 0, 12]);
});

test('a size in the file name wins, but only if it fits', () => {
  expect(best(createRaster(96, 48), 'hero_32x48.png')).toEqual([32, 48, 0, 0, 3]);
  expect(best(createRaster(120, 20), 'run_strip6.png')).toEqual([20, 20, 0, 0, 6]);
  expect(best(sheet(32, 32, 4, 1), 'logo-1920x1080.png')).toEqual([32, 32, 0, 0, 4]);
});

test('an empty image is one frame, and the whole image is always offered', () => {
  expect(best(createRaster(64, 64))).toEqual([64, 64, 0, 0, 1]);
  const guesses = guessFrames(sheet(16, 16, 8, 8));
  expect(guesses.length).toBeLessThanOrEqual(4);
  expect(guesses.some((g) => g.grid.count === 1)).toBe(true);
});

test('a large sheet is analysed quickly', () => {
  const r = sheet(64, 64, 16, 32);
  const t = performance.now();
  expect(best(r)).toEqual([64, 64, 0, 0, 512]);
  expect(performance.now() - t).toBeLessThan(3000);
});
