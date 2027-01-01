import { cover, emptyBoard, isEmpty, place, resize, snap, takeOff, type Board } from '../../src/core/board';
import { createRaster } from '../../src/core/raster';
import { gridFor } from '../../src/core/grid';
import { Editor } from '../../src/state/editor';

const COLUMNS = 8;
const tile = (frame: number, across = 1, down = 1) => ({ frame, block: { across, down } });
/** Each cell as its tiles from the bottom up; '-' stands for no background. */
const show = (b: Board) => Array.from({ length: b.height }, (_, y) =>
  b.cells.slice(y * b.width, (y + 1) * b.width).map((c) => [c.ground ?? '-', ...c.over].join('+')).join(' '));

test('a block covers the background as a pattern', () => {
  expect(show(cover(emptyBoard(3), tile(1, 2, 2), COLUMNS))).toEqual(['1 2 1', '9 10 9', '1 2 1']);
});

test('tiles stack on top, and a new background slides in under them', () => {
  let b = cover(emptyBoard(2), tile(0), COLUMNS);
  b = place(b, { x: 1, y: 0 }, tile(5), COLUMNS, 'over');
  b = place(b, { x: 1, y: 0 }, tile(6), COLUMNS, 'over');
  expect(place(b, { x: 1, y: 0 }, tile(6), COLUMNS, 'over')).toBe(b);
  expect(show(cover(b, tile(3), COLUMNS))).toEqual(['3 3+5+6', '3 3']);
});

test('a block may hang over the edge of the board', () => {
  expect(show(place(emptyBoard(2), { x: 1, y: 1 }, tile(0, 2, 2), COLUMNS, 'over'))).toEqual(['- -', '- -+0']);
  expect(show(place(emptyBoard(2), { x: -1, y: 0 }, tile(0, 2, 1), COLUMNS, 'ground'))).toEqual(['1 -', '- -']);
});

test('taking off removes the top tile first and the background last', () => {
  const at = { x: 0, y: 0 };
  let b = place(cover(emptyBoard(2), tile(0), COLUMNS), at, tile(5), COLUMNS, 'over');
  b = takeOff(b, at);
  expect(show(b)[0]).toBe('0 0');
  b = takeOff(b, at);
  expect(show(b)[0]).toBe('- 0');
  expect(takeOff(b, at)).toBe(b);
});

test('a smaller or larger board keeps the tiles that fit', () => {
  const b = place(emptyBoard(2), { x: 0, y: 1 }, tile(4), COLUMNS, 'ground');
  expect(show(resize(b, 3, 3))).toEqual(['- - -', '4 - -', '- - -']);
  expect(isEmpty(resize(b, 1, 1))).toBe(true);
});

test('copies of a dragged block join up in every direction', () => {
  const block = { across: 2, down: 3 };
  expect([[3, 3], [4, 3], [5, 6], [2, 2]].map(([x, y]) => snap({ x: 3, y: 3 }, { x, y }, block))).toEqual([{ x: 3, y: 3 }, { x: 3, y: 3 }, { x: 5, y: 6 }, { x: 1, y: 0 }]);
});

test('the board is emptied when its tile numbers stop making sense, and adds no undo step', () => {
  const size = { frameWidth: 16, frameHeight: 16, margin: 0, spacing: 0 };
  const e = new Editor({ getItem: () => null, setItem: () => {} });
  e.load(createRaster(64, 64), gridFor(64, 64, size), 'tiles.png', false, [], null, true);
  e.board.value = cover(e.board.value, tile(3), 4);
  expect([e.canUndo.value, e.unsaved.value]).toEqual([false, false]);
  e.addTileRow();
  e.reviewFrames();
  e.approve(size, true);
  expect(isEmpty(e.board.value)).toBe(false);
  e.reviewFrames();
  e.approve({ ...size, frameWidth: 32, frameHeight: 32 }, true);
  expect(isEmpty(e.board.value)).toBe(true);
});
