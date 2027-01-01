import { createRaster, crop, paste, type Raster } from './raster';

/** Same meaning as Phaser's spritesheet config: margin before the first frame, spacing between frames. */
export interface Grid { frameWidth: number; frameHeight: number; margin: number; spacing: number; count: number }
export type FrameSize = Omit<Grid, 'count'>;

/** Phaser's own column and row arithmetic, so frame numbers here match frame numbers in the game. */
export function layout(width: number, height: number, g: FrameSize): { columns: number; rows: number } {
  const along = (length: number, size: number) =>
    size > 0 ? Math.max(0, Math.floor((length - g.margin + g.spacing) / (size + g.spacing))) : 0;
  return { columns: along(width, g.frameWidth), rows: along(height, g.frameHeight) };
}

export function gridFor(width: number, height: number, size: FrameSize): Grid {
  const { columns, rows } = layout(width, height, size);
  return { ...size, count: columns * rows };
}

export const singleFrame = (width: number, height: number): Grid =>
  ({ frameWidth: width, frameHeight: height, margin: 0, spacing: 0, count: 1 });

/** A tile set can hold far more tiles than an animation has frames. */
export const maxCount = (tiles: boolean) => (tiles ? 16384 : 2048);

export function checkSize(width: number, height: number, g: FrameSize, tiles = false): string | null {
  const word = tiles ? 'tile' : 'frame';
  const whole = [g.frameWidth, g.frameHeight, g.margin, g.spacing].every(Number.isInteger);
  if (!whole || g.frameWidth < 1 || g.frameHeight < 1) return `Enter a whole number of at least 1 for the ${word} width and height.`;
  if (g.margin < 0 || g.spacing < 0) return 'Margin and spacing cannot be negative.';
  const { columns, rows } = layout(width, height, g);
  if (columns * rows < 1) return `A ${word} this size does not fit in a ${width} × ${height} image.`;
  if (columns * rows > maxCount(tiles)) return `That makes ${columns * rows} ${word}s. The most this editor opens is ${maxCount(tiles)}.`;
  return null;
}

/** Whether frame numbers mean the same pictures under both sizes, near enough to keep animations. */
export function sameNumbering(width: number, height: number, a: FrameSize, b: FrameSize): boolean {
  const [x, y] = [layout(width, height, a), layout(width, height, b)];
  return x.columns === y.columns && x.rows === y.rows;
}

/** Pixels at the right and bottom that no frame covers. A trailing margin does not count. */
export function leftover(width: number, height: number, g: FrameSize): { x: number; y: number } {
  const { columns, rows } = layout(width, height, g);
  const rest = (length: number, n: number, size: number) => {
    const r = length - g.margin - n * size - (n - 1) * g.spacing;
    return r === g.margin || r === g.spacing ? 0 : r;
  };
  return { x: rest(width, columns, g.frameWidth), y: rest(height, rows, g.frameHeight) };
}

export function frameOrigin(sheetWidth: number, g: Grid, index: number): { x: number; y: number } {
  const columns = Math.max(1, layout(sheetWidth, 0, g).columns);
  return {
    x: g.margin + (index % columns) * (g.frameWidth + g.spacing),
    y: g.margin + Math.floor(index / columns) * (g.frameHeight + g.spacing),
  };
}

export function readFrame(sheet: Raster, g: Grid, index: number): Raster {
  const { x, y } = frameOrigin(sheet.width, g, index);
  return crop(sheet, x, y, g.frameWidth, g.frameHeight);
}

/** Lays a changed list of frames out again. A strip stays one row; a grid keeps its columns. */
export function rebuild(sheet: Raster, g: Grid, frames: Raster[]): { sheet: Raster; grid: Grid } {
  const old = layout(sheet.width, sheet.height, g);
  const columns = old.rows <= 1 ? frames.length : old.columns;
  const rows = old.rows <= 1 ? 1 : Math.ceil(frames.length / columns);
  const length = (was: number, had: number, n: number, size: number) => was + (n - had) * (size + g.spacing);
  const out = createRaster(
    length(sheet.width, old.columns, columns, g.frameWidth),
    length(sheet.height, old.rows, rows, g.frameHeight),
  );
  const grid = { ...g, count: frames.length };
  if (columns === old.columns) paste(out, sheet, 0, 0); // keeps anything drawn between or around frames
  const blank = createRaster(g.frameWidth, g.frameHeight);
  for (let i = 0; i < columns * rows; i++) {
    const { x, y } = frameOrigin(out.width, grid, i);
    paste(out, frames[i] ?? blank, x, y);
  }
  return { sheet: out, grid };
}
