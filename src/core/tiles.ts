import { guessFrames, type Guess } from './detect';
import { gridFor, layout, maxCount, type FrameSize } from './grid';
import { createRaster, crop, paste, type Raster } from './raster';

/*
 * A map stores each tile as a number, counted row by row from the top left. Existing maps stay right only if the
 * number of columns, the tile size, the margin and the spacing stay the same, and no tile moves to another place.
 * So a tile set grows by whole rows at the bottom, and nothing here inserts, moves or removes a tile.
 */

/** Whether a file name says that it holds tiles: "tiles.png", "forest_tileset.png", "DungeonTiles.png", but not "projectiles.png". */
export const namedAsTiles = (fileName: string) =>
  fileName.replace(/([a-z])([A-Z])/g, '$1 $2').split(/[^a-z]+/i).some((w) => /^tile(s|sets?|sheet|map)?$/i.test(w));

const TILE_SIZES = [16, 32, 48, 64, 24, 8, 128];

/** Like `guessFrames`, but tiles are meant to join up, which hides their borders. So familiar sizes that fit are offered too. */
export function guessTiles(sheet: Raster, fileName = ''): Guess[] {
  const { width, height } = sheet;
  const found = guessFrames(sheet, fileName, maxCount(true));
  const list = found.filter((g) => g.grid.count > 1);
  for (const n of TILE_SIZES) {
    if (width % n || height % n || width * height === n * n || (width * height) / (n * n) > maxCount(true)) continue;
    if (list.some(({ grid: g }) => g.frameWidth === n && g.frameHeight === n && !g.margin && !g.spacing)) continue;
    list.push({ grid: gridFor(width, height, { frameWidth: n, frameHeight: n, margin: 0, spacing: 0 }), score: 0, reason: 'A common tile size that fits' });
  }
  return list.length ? list.slice(0, 4) : found.filter((g) => g.grid.count === 1);
}

/** Adds one row of blank tiles at the bottom. What lies below the last row, such as a margin, stays at the bottom. */
export function addRow(sheet: Raster, g: FrameSize): Raster {
  const { rows } = layout(sheet.width, sheet.height, g);
  const pitch = g.frameHeight + g.spacing;
  const end = g.margin + rows * pitch - g.spacing;
  const out = createRaster(sheet.width, sheet.height + pitch);
  paste(out, crop(sheet, 0, 0, sheet.width, end), 0, 0);
  paste(out, crop(sheet, 0, end, sheet.width, sheet.height - end), 0, end + pitch);
  return out;
}

/**
 * Whether Phaser's tile maps cut the picture up as Tiled and this editor do. Phaser expects the margin on all four
 * sides, and without it on the right it counts one column fewer, which shifts every tile after the first row.
 */
export function phaserAgrees(width: number, height: number, g: FrameSize): boolean {
  const along = (length: number, size: number) => Math.floor((length - g.margin * 2 + g.spacing) / (size + g.spacing));
  const { columns, rows } = layout(width, height, g);
  return along(width, g.frameWidth) === columns && along(height, g.frameHeight) === rows;
}
