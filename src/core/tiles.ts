import { guessFrames, type Guess } from './detect';
import { frameOrigin, gridFor, layout, maxCount, readFrame, type FrameSize, type Grid } from './grid';
import { createRaster, crop, paste, type Raster } from './raster';

/*
 * A map stores each tile as a number, counted row by row from the top left. Existing maps stay right only if the
 * number of columns, the tile size, the margin and the spacing stay the same, and no tile moves to another place.
 * So a tile set grows by whole rows at the bottom, and nothing here inserts, moves or removes a tile.
 */

/** Whether a file name says that it holds tiles: "tiles.png", "forest_tileset.png", "DungeonTiles.png", but not "projectiles.png". */
export const namedAsTiles = (fileName: string) =>
  fileName.replace(/([a-z])([A-Z])/g, '$1 $2').split(/[^a-z]+/i).some((w) => /^tile(s|sets?|sheet|map)?$/i.test(w));

/** How many neighbouring tiles are edited together as one picture. */
export interface Block { across: number; down: number }
export const ONE: Block = { across: 1, down: 1 };
/** The open tiles: a block by its top left tile. Texts and selections keep this, because their positions count from there. */
export interface View { frame: number; block?: Block }

export const sameView = (a: View, b: View) => a.frame === b.frame
  && (a.block ?? ONE).across === (b.block ?? ONE).across && (a.block ?? ONE).down === (b.block ?? ONE).down;

const corner = ({ frame }: View, columns: number) => ({ column: frame % columns, row: Math.floor(frame / columns) });

/** The block with these two tiles in opposite corners. */
export function span(a: number, b: number, columns: number): Required<View> {
  const [p, q] = [corner({ frame: a }, columns), corner({ frame: b }, columns)];
  return {
    frame: Math.min(p.row, q.row) * columns + Math.min(p.column, q.column),
    block: { across: Math.abs(p.column - q.column) + 1, down: Math.abs(p.row - q.row) + 1 },
  };
}

/** The numbers of the tiles in a block, row by row. */
export function tilesOf({ frame, block = ONE }: View, columns: number): number[] {
  return Array.from({ length: block.across * block.down }, (_, i) => frame + Math.floor(i / block.across) * columns + (i % block.across));
}

export function shareTiles(a: View, b: View, columns: number): boolean {
  const [p, q, m, n] = [corner(a, columns), corner(b, columns), a.block ?? ONE, b.block ?? ONE];
  return p.column < q.column + n.across && q.column < p.column + m.across && p.row < q.row + n.down && q.row < p.row + m.down;
}

/** Reads a block as one picture, leaving out any space between the tiles. */
export function readView(sheet: Raster, g: Grid, v: Required<View>): Raster {
  if (v.block.across * v.block.down === 1) return readFrame(sheet, g, v.frame);
  const out = createRaster(g.frameWidth * v.block.across, g.frameHeight * v.block.down);
  tilesOf(v, layout(sheet.width, sheet.height, g).columns).forEach((n, i) =>
    paste(out, readFrame(sheet, g, n), (i % v.block.across) * g.frameWidth, Math.floor(i / v.block.across) * g.frameHeight));
  return out;
}

/** The part of the sheet that a block covers, before and after its picture changes. Space between the tiles stays as it is. */
export function patchFor(sheet: Raster, g: Grid, v: Required<View>, before: Raster, after: Raster): { x: number; y: number; before: Raster; after: Raster } {
  const { across, down } = v.block;
  const at = frameOrigin(sheet.width, g, v.frame);
  if (!g.spacing || across * down === 1) return { ...at, before, after };
  const [width, height] = [across * (g.frameWidth + g.spacing) - g.spacing, down * (g.frameHeight + g.spacing) - g.spacing];
  const next = crop(sheet, at.x, at.y, width, height);
  for (let row = 0; row < down; row++) for (let column = 0; column < across; column++)
    paste(next, crop(after, column * g.frameWidth, row * g.frameHeight, g.frameWidth, g.frameHeight), column * (g.frameWidth + g.spacing), row * (g.frameHeight + g.spacing));
  return { ...at, before: crop(sheet, at.x, at.y, width, height), after: next };
}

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
