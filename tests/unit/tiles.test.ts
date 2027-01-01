import { gridFor } from '../../src/core/grid';
import { phaserTilesCode } from '../../src/core/phaser';
import { cloneRaster, createRaster, flipHorizontal, setPixel } from '../../src/core/raster';
import { addRow, guessTiles, namedAsTiles, phaserAgrees } from '../../src/core/tiles';
import { Editor, type KeyValue, type Tool } from '../../src/state/editor';
import { BLUE, picture, RED, show } from './helpers';

const memory = (data = new Map<string, string>()): KeyValue => ({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) });
const size = (frameWidth: number, margin = 0, spacing = 0) => ({ frameWidth, frameHeight: frameWidth, margin, spacing });

test('spots a tile set by its name', () => {
  expect(['tiles.png', 'forest_tileset.png', 'DungeonTiles.png', 'tile-16x16.png'].map(namedAsTiles)).toEqual([true, true, true, true]);
  expect(['projectiles.png', 'hero.png', 'textile.png'].map(namedAsTiles)).toEqual([false, false, false]);
});

test('offers common sizes for tiles whose borders cannot be seen', () => {
  const grass = createRaster(128, 64);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 128; x++) setPixel(grass, x, y, { r: 30, g: 120 + ((x * 7 + y * 13) % 9), b: 40, a: 255 });
  const sizes = guessTiles(grass).map((g) => g.grid);
  expect(sizes).toContainEqual({ ...size(16), count: 32 });
  expect(sizes.every((g) => g.count > 1)).toBe(true);
  expect(guessTiles(createRaster(13, 7))).toHaveLength(1);
});

test('a new row goes at the bottom, and what was below the tiles stays below them', () => {
  // One pixel of blue margin, 1×1 tiles with gaps of 1.
  const sheet = picture('bbbbb', 'brbrb', 'bbbbb');
  const grown = addRow(sheet, size(1, 1, 1));
  expect(show(grown)).toEqual(['bbbbb', 'brbrb', '.....', '.....', 'bbbbb']);
  expect(gridFor(5, 5, size(1, 1, 1)).count).toBe(4);
  expect(show(addRow(picture('rr', 'rr', 'bb'), size(2)))).toEqual(['rr', 'rr', '..', '..', 'bb']);
});

test('notices a margin that Phaser would count differently', () => {
  expect(phaserAgrees(69, 69, size(16, 1, 1))).toBe(true);
  expect(phaserAgrees(68, 68, size(16, 1, 1))).toBe(false); // no margin on the right
  expect(phaserAgrees(64, 64, size(16))).toBe(true);
});

test('writes code for a Tiled map, with the name Tiled gives the tile set', () => {
  const code = phaserTilesCode('My tiles.png');
  expect(code).toContain("this.load.image('My-tiles', 'My tiles.png');");
  expect(code).toContain("map.addTilesetImage('My tiles', 'My-tiles')");
});

describe('the editor with a tile set', () => {
  const open = () => {
    const e = new Editor(memory());
    e.createTiles(2, 2, 3, 1);
    e.setHex('#f00');
    return e;
  };

  test('grows by a whole row without touching the tiles, even from a single row, and undo takes it back', () => {
    const e = open();
    setPixel(e.doc.sheet, 5, 0, RED);
    const before = cloneRaster(e.doc.sheet);
    expect(e.addTileRow()).toBeNull();
    expect([e.doc.sheet.width, e.doc.sheet.height, e.grid.count, e.frame.value]).toEqual([6, 4, 6, 3]);
    expect(show(e.doc.sheet).slice(0, 2)).toEqual(show(before));
    e.undo();
    expect([e.doc.sheet.height, e.grid.count]).toEqual([2, 3]);
  });

  test('never renumbers tiles', () => {
    const e = open();
    setPixel(e.doc.sheet, 0, 0, RED);
    e.addFrame(true);
    e.addFrame(false);
    e.moveFrame(1);
    e.deleteFrame();
    expect([e.grid.count, show(e.doc.sheet), e.canUndo.value]).toEqual([3, ['r.....', '......'], false]);
  });

  test('stops before the picture is too tall to open again', () => {
    const e = new Editor(memory());
    e.createTiles(16, 512, 1, 8);
    expect(e.addTileRow()).toContain('4096');
    expect(e.grid.count).toBe(8);
  });

  test('is remembered as one after a save, also when it has gained rows elsewhere', () => {
    const store = memory();
    const e = new Editor(store);
    e.load(createRaster(64, 64), gridFor(64, 64, size(32)), 'ground.png', false, [], null, true);
    e.rememberFile();
    const later = new Editor(store);
    later.propose('ground.png', createRaster(64, 96));
    const p = later.pending.value!;
    expect([p.tiles, p.tileGuesses[0].grid, p.info]).toEqual([true, { ...size(32), count: 6 }, null]);
    later.propose('hero.png', createRaster(64, 96));
    expect(later.pending.value!.tiles).toBe(false);
  });

  test('switching an open sprite drops its animations, and undo brings back both', () => {
    const e = new Editor(memory());
    e.create(2, 2, 3);
    e.nameAnimation('walk');
    e.reviewFrames();
    expect([e.keepsAnimations(size(2), false), e.keepsAnimations(size(2), true)]).toEqual([true, false]);
    e.approve(size(2), true);
    expect([e.tiles.value, e.doc.animations.length]).toEqual([true, 0]);
    expect(() => e.importAnimations('{"anims":[{"key":"a","frames":[0]}]}')).toThrow('tile set');
    e.undo();
    expect([e.tiles.value, e.doc.animations.length]).toEqual([false, 1]);
  });
});

describe('several tiles as one picture', () => {
  /** Three by two tiles of 2 pixels. With gaps, blue lines lie between them. */
  const open = (spacing = 0) => {
    const e = new Editor(memory());
    const s = { ...size(2), spacing };
    const sheet = createRaster(6 + 2 * spacing, 4 + spacing);
    if (spacing) for (let y = 0; y < 5; y++) for (let x = 0; x < 8; x++) if (x % 3 === 2 || y === 2) setPixel(sheet, x, y, BLUE);
    e.load(sheet, gridFor(sheet.width, sheet.height, s), 'tiles.png', false, [], null, true);
    e.setHex('#f00');
    return e;
  };
  const line = (e: Editor, tool: Tool, from: [number, number], to: [number, number]) => {
    e.tool.value = tool;
    e.beginStroke({ x: from[0], y: from[1] });
    e.moveStroke({ x: to[0], y: to[1] });
    e.endStroke();
  };

  test('two opposite corners open a block, in any order', () => {
    const e = open();
    e.selectBlock(5, 1);
    expect([e.view, e.area]).toEqual([{ frame: 1, block: { across: 2, down: 2 } }, { width: 4, height: 4 }]);
    e.selectBlock(3, 2);
    expect(e.view).toEqual({ frame: 0, block: { across: 3, down: 2 } });
    e.select(4);
    expect(e.view).toEqual({ frame: 4, block: { across: 1, down: 1 } });
  });

  test('a stroke crosses the borders, and undo reopens the block it was drawn in', () => {
    const e = open();
    e.selectBlock(1, 5);
    line(e, 'line', [0, 0], [3, 3]);
    expect(show(e.doc.sheet)).toEqual(['..r...', '...r..', '....r.', '.....r']);
    e.select(0);
    e.undo();
    expect(show(e.doc.sheet).join('')).not.toContain('r');
    expect(e.view).toEqual({ frame: 1, block: { across: 2, down: 2 } });
    e.redo();
    expect(show(e.doc.sheet)[3]).toBe('.....r');
  });

  test('gaps between tiles are skipped and left as they are', () => {
    const e = open(1);
    const before = show(e.doc.sheet);
    e.selectBlock(0, 4);
    line(e, 'line', [0, 0], [3, 3]);
    expect(show(e.doc.sheet)).toEqual(['r.b..b..', '.rb..b..', 'bbbbbbbb', '..br.b..', '..b.rb..']);
    e.undo();
    expect(show(e.doc.sheet)).toEqual(before);
  });

  test('flipping turns the block as a whole, and a swap counts the tiles it changed', () => {
    const e = open();
    e.selectBlock(0, 1);
    line(e, 'pencil', [0, 0], [0, 0]);
    e.transform(flipHorizontal);
    expect(show(e.doc.sheet)[0]).toBe('...r..');
    expect(e.swapColor(RED, BLUE, false)).toBe(1);
    expect(e.view.block.across).toBe(2);
    expect(e.swapColor(RED, BLUE, false)).toBe(0);
    expect(e.swapColor(BLUE, RED, true)).toBe(1);
    expect(e.view.block.across).toBe(2);
  });

  test('a selection belongs to the block it was made in', () => {
    const e = open();
    e.selectBlock(0, 4);
    e.selectAll();
    expect(e.activeSelection.value).toMatchObject({ width: 4, height: 4 });
    e.select(0);
    expect(e.activeSelection.value).toBeNull();
  });

  test('a text stops being editable once its tiles are drawn on in another view', () => {
    const e = new Editor(memory());
    e.createTiles(16, 16, 2, 1);
    e.selectBlock(0, 1);
    e.tool.value = 'text';
    e.text.value = 'HI';
    e.beginStroke({ x: 16, y: 8 });
    e.endStroke();
    e.select(0);
    expect([e.activeText.value, e.doc.texts.length]).toEqual([null, 1]);
    line(e, 'pencil', [0, 0], [0, 0]);
    expect(e.doc.texts).toHaveLength(0);
    e.undo();
    expect(e.doc.texts).toHaveLength(1);
  });

  test('sprites always open one frame', () => {
    const e = new Editor(memory());
    e.create(2, 2, 4);
    e.selectBlock(0, 3);
    expect(e.view.block).toEqual({ across: 1, down: 1 });
  });
});
