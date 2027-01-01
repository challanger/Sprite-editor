import type { Point } from './draw';
import { ONE, type Block, type View } from './tiles';

/**
 * A scratch board for trying tiles together. Each cell holds tile numbers from the bottom up: the background first,
 * if `ground` says there is one, then whatever lies on top. It is never part of the tile set that gets saved.
 */
export interface Board { width: number; height: number; cells: Cell[] }
export interface Cell { ground: number | null; over: number[] }
export type Layer = 'ground' | 'over';

export const MIN_BOARD = 2;
export const MAX_BOARD = 20;
const EMPTY: Cell = { ground: null, over: [] };

export const emptyBoard = (width = 6, height = width): Board => ({ width, height, cells: Array.from({ length: width * height }, () => EMPTY) });
export const isEmpty = (b: Board) => b.cells.every((c) => c.ground === null && !c.over.length);

/** Changes some cells. Gives back the same board if that made no difference, so it costs no undo step. */
function change(b: Board, next: (c: Cell, x: number, y: number) => Cell): Board {
  const cells = b.cells.map((c, i) => next(c, i % b.width, Math.floor(i / b.width)));
  return cells.some((c, i) => c !== b.cells[i]) ? { ...b, cells } : b;
}

function put(c: Cell, tile: number, layer: Layer): Cell {
  if (layer === 'ground') return c.ground === tile ? c : { ...c, ground: tile };
  return c.over.at(-1) === tile ? c : { ...c, over: [...c.over, tile] }; // the same tile twice in a row would only hide itself
}

/** Puts a tile or a block down with its top left corner at a cell. What falls outside the board is left out. */
export function place(b: Board, at: Point, { frame, block = ONE }: View, columns: number, layer: Layer): Board {
  return change(b, (c, x, y) => {
    const [dx, dy] = [x - at.x, y - at.y];
    return dx >= 0 && dy >= 0 && dx < block.across && dy < block.down ? put(c, frame + dy * columns + dx, layer) : c;
  });
}

/** Covers the whole background, repeating a block as a pattern. */
export const cover = (b: Board, { frame, block = ONE }: View, columns: number): Board =>
  change(b, (c, x, y) => put(c, frame + (y % block.down) * columns + (x % block.across), 'ground'));

/** Takes the topmost tile off a cell. */
export const takeOff = (b: Board, at: Point): Board =>
  change(b, (c, x, y) => (x !== at.x || y !== at.y ? c : c.over.length ? { ...c, over: c.over.slice(0, -1) } : c.ground === null ? c : EMPTY));

export function resize(b: Board, width: number, height: number): Board {
  return { width, height, cells: Array.from({ length: width * height }, (_, i) => {
    const [x, y] = [i % width, Math.floor(i / width)];
    return x < b.width && y < b.height ? b.cells[y * b.width + x] : EMPTY;
  }) };
}

/** Where a block dragged over the board lands, so that its copies join up and do not cover each other. */
export function snap(start: Point, p: Point, { across, down }: Block): Point {
  return { x: start.x + Math.floor((p.x - start.x) / across) * across, y: start.y + Math.floor((p.y - start.y) / down) * down };
}
