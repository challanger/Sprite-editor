import { frameAt, sequence } from '../../src/core/animation';
import { hsToWheel, hsvToRgb, parseHex, rgbToHsv, toHex, wheelToHs } from '../../src/core/color';
import { boxFrom, drawEllipse, drawRect, floodFill, linePoints, listColors, mirrored, replaceColor, stamp } from '../../src/core/draw';
import { checkSize, frameOrigin, gridFor, leftover, readFrame, rebuild } from '../../src/core/grid';
import { History, type Doc } from '../../src/core/history';
import { addFavorite, addRecent, readPalette, removeFavorite } from '../../src/core/palette';
import { phaserCode, textureKey } from '../../src/core/phaser';
import { createRaster, crop, flipHorizontal, flipVertical, nudge, paste, rotate } from '../../src/core/raster';
import { bitmapText } from '../../src/core/text';
import { fitView, keepVisible, pinch, toPixel, zoomAt } from '../../src/core/view';
import { BLUE, picture, RED, show } from './helpers';

const plain = { x: false, y: false };

describe('colour', () => {
  test('reads every hex form and rejects the rest', () => {
    expect(parseHex('f00')).toEqual(RED);
    expect(parseHex(' #FF0000 ')).toEqual(RED);
    expect(parseHex('#ff000080')).toEqual({ ...RED, a: 128 });
    for (const bad of ['', '#', '#ff', '#fffff', 'red', '#gggggg']) expect(parseHex(bad)).toBeNull();
  });
  test('hex and hsv survive a round trip', () => {
    for (const hex of ['#000000', '#ffffff', '#b13e53', '#3b5dc9', '#38b764', '#01020304']) {
      const c = parseHex(hex)!;
      expect(toHex(hsvToRgb(rgbToHsv(c), c.a))).toBe(hex);
    }
  });
  test('wheel positions convert both ways, and outside clamps to full saturation', () => {
    const { x, y } = hsToWheel(200, 0.5);
    expect(wheelToHs(x, y).h).toBeCloseTo(200);
    expect(wheelToHs(x, y).s).toBeCloseTo(0.5);
    expect(wheelToHs(0, 3)).toEqual({ h: 90, s: 1 });
  });
});

describe('raster', () => {
  const p = picture('rb', '..');
  test('crop and paste clip at the edges', () => {
    expect(show(crop(p, -1, 0, 3, 1))).toEqual(['.rb']);
    const target = createRaster(3, 2);
    paste(target, p, 2, 1);
    paste(target, p, -1, 0);
    expect(show(target)).toEqual(['b..', '..r']);
  });
  test('a quarter turn goes clockwise and trades the sides', () => {
    expect(show(rotate(picture('rb.', '..r')))).toEqual(['.r', '.b', 'r.']);
  });
  test('flip and nudge', () => {
    expect(show(flipHorizontal(p))).toEqual(['br', '..']);
    expect(show(flipVertical(p))).toEqual(['..', 'rb']);
    expect(show(nudge(p, 1, -1))).toEqual(['..', 'br']);
  });
});

describe('drawing', () => {
  const canvas = (w: number, h: number, draw: (r: ReturnType<typeof createRaster>) => void) => {
    const r = createRaster(w, h);
    draw(r);
    return show(r);
  };
  test('lines join both ends without gaps', () => {
    const line = linePoints({ x: 6, y: 1 }, { x: 0, y: 4 });
    expect(line[0]).toEqual({ x: 6, y: 1 });
    expect(line.at(-1)).toEqual({ x: 0, y: 4 });
    line.slice(1).forEach((q, i) => expect(Math.max(Math.abs(q.x - line[i].x), Math.abs(q.y - line[i].y))).toBe(1));
    expect(linePoints({ x: 2, y: 2 }, { x: 2, y: 2 })).toHaveLength(1);
  });
  test('brush sizes', () => {
    expect(canvas(4, 4, (r) => stamp(1, 1, 3, mirrored(r, plain, RED)))).toEqual(['rrr.', 'rrr.', 'rrr.', '....']);
    expect(canvas(4, 4, (r) => stamp(1, 1, 2, mirrored(r, plain, RED)))).toEqual(['....', '.rr.', '.rr.', '....']);
  });
  test('boxes: outline, thick outline, filled', () => {
    const box = { x0: 0, y0: 0, x1: 4, y1: 4 };
    const rect = (filled: boolean, t: number) => canvas(5, 5, (r) => drawRect(r, box, filled, t, mirrored(r, plain, RED)));
    expect(rect(false, 1)).toEqual(['rrrrr', 'r...r', 'r...r', 'r...r', 'rrrrr']);
    expect(rect(false, 2)).toEqual(['rrrrr', 'rrrrr', 'rr.rr', 'rrrrr', 'rrrrr']);
    expect(rect(true, 1)).toEqual(Array(5).fill('rrrrr'));
  });
  test('circles are symmetric and closed', () => {
    const box = { x0: 0, y0: 0, x1: 6, y1: 6 };
    const ring = canvas(7, 7, (r) => drawEllipse(r, box, false, 1, mirrored(r, plain, RED)));
    expect(ring).toEqual(['..rrr..', '.r...r.', 'r.....r', 'r.....r', 'r.....r', '.r...r.', '..rrr..']);
    const full = canvas(7, 7, (r) => drawEllipse(r, box, true, 1, mirrored(r, plain, RED)));
    expect(full[3]).toBe('rrrrrrr');
  });
  test('equal sides grow the way the finger went', () => {
    expect(boxFrom({ x: 5, y: 5 }, { x: 2, y: 4 }, true)).toEqual({ x0: 2, y0: 2, x1: 5, y1: 5 });
  });
  test('fill stops at other colours; match-all does not', () => {
    const art = () => picture('.r.', 'rr.', '...');
    const a = art();
    floodFill(a, 0, 0, BLUE);
    expect(show(a)).toEqual(['br.', 'rr.', '...']);
    const b = art();
    replaceColor(b, 0, 0, BLUE);
    expect(show(b)).toEqual(['brb', 'rrb', 'bbb']);
    floodFill(b, 0, 0, BLUE); // same colour: must end
    floodFill(b, 9, 9, RED); // outside: ignored
    expect(show(b)).toEqual(['brb', 'rrb', 'bbb']);
  });
  test('lists the colours in use, most used first', () => {
    expect(listColors(picture('rb.', 'b..'))).toEqual(['#0000ff', '#ff0000']);
  });
  test('mirror draws on both sides', () => {
    expect(canvas(4, 2, (r) => mirrored(r, { x: true, y: true }, RED)(0, 0))).toEqual(['r..r', 'r..r']);
  });
});

describe('text', () => {
  const render = (text: string, font: 'small' | 'regular', size = font === 'small' ? 5 : 8) => {
    const { width, height, points } = bitmapText(text, font, size);
    const r = createRaster(width, height);
    for (const q of points) mirrored(r, plain, RED)(q.x, q.y);
    return show(r);
  };
  test('both fonts draw readable letters', () => {
    expect(render('Hi', 'regular')).toEqual(['r...r...r..', 'r...r......', 'r...r..rr..', 'rrrrr...r..', 'r...r...r..', 'r...r...r..', 'r...r..rrr.', '...........']);
    expect(render('a1', 'small')).toEqual(['.r...r.', 'r.r.rr.', 'rrr..r.', 'r.r..r.', 'r.r.rrr']);
  });
  test('scales, and shows ? for letters it lacks', () => {
    expect(bitmapText('AB', 'small', 10)).toMatchObject({ width: 14, height: 10 });
    expect(render('é', 'regular')).toEqual(render('?', 'regular'));
    expect(bitmapText('', 'regular', 8)).toEqual({ width: 0, height: 0, points: [] });
  });
  test('in-between sizes widen some rows and columns but never lose one, and repeat letters alike', () => {
    expect(render('II', 'small', 7)).toEqual(['rrrr..rrrr', ...Array(5).fill('.rr....rr.'), 'rrrr..rrrr']);
    for (let size = 8; size <= 40; size++) {
      const rows = render('E', 'regular', size);
      expect(rows).toHaveLength(size);
      expect(rows.filter((row, y) => y === 0 || row !== rows[y - 1])).toHaveLength(6); // bar, stem, bar, stem, bar, tail space
    }
  });
});

describe('grid', () => {
  const g = { frameWidth: 16, frameHeight: 16, margin: 1, spacing: 2, count: 6 };
  test('numbers frames as Phaser does', () => {
    expect(gridFor(54, 36, g).count).toBe(6);
    expect(frameOrigin(54, g, 4)).toEqual({ x: 19, y: 19 });
  });
  test('explains sizes that cannot work', () => {
    expect(checkSize(32, 32, { ...g, frameWidth: 64 })).toMatch(/does not fit/);
    expect(checkSize(32, 32, { ...g, frameWidth: 0 })).toMatch(/at least 1/);
    expect(checkSize(32, 32, { ...g, frameWidth: NaN })).toMatch(/at least 1/);
    expect(checkSize(32, 32, { ...g, spacing: -1 })).toMatch(/negative/);
    expect(checkSize(4096, 4096, { frameWidth: 1, frameHeight: 1, margin: 0, spacing: 0 })).toMatch(/2048/);
    expect(checkSize(54, 36, g)).toBeNull();
  });
  test('reports pixels that no frame covers', () => {
    expect(leftover(70, 32, { frameWidth: 32, frameHeight: 32, margin: 0, spacing: 0 })).toEqual({ x: 6, y: 0 });
    expect(leftover(54, 36, g)).toEqual({ x: 0, y: 0 });
  });
  test('a strip grows sideways, a grid grows down', () => {
    const size = { frameWidth: 1, frameHeight: 1, margin: 0, spacing: 0 };
    const strip = picture('rb');
    const blue = picture('b');
    expect(show(rebuild(strip, { ...size, count: 2 }, [blue, blue, blue]).sheet)).toEqual(['bbb']);
    const grid = picture('rb', 'br');
    const more = rebuild(grid, { ...size, count: 4 }, [blue, blue, blue, blue, blue]);
    expect(show(more.sheet)).toEqual(['bb', 'bb', 'b.']);
    expect(more.grid.count).toBe(5);
    expect(show(rebuild(grid, { ...size, count: 4 }, [blue, blue]).sheet)).toEqual(['bb']);
  });
  test('growing keeps pixels that belong to no frame', () => {
    const g2 = { frameWidth: 2, frameHeight: 1, margin: 0, spacing: 0, count: 2 };
    const sheet = picture('rrb', 'rrb');
    const out = rebuild(sheet, g2, [readFrame(sheet, g2, 0), picture('bb'), picture('bb')]);
    expect(show(out.sheet)).toEqual(['rrb', 'bbb', 'bb.']);
  });
});

test('history undoes, redoes, and forgets the oldest step when memory runs out', () => {
  const doc: Doc = { sheet: createRaster(2, 1), grid: { frameWidth: 2, frameHeight: 1, margin: 0, spacing: 0, count: 1 }, texts: [], selection: null };
  const rest = { texts: { before: [], after: [] }, selection: { before: null, after: null } };
  const h = new History(40); // each step below costs 16 bytes
  let now = createRaster(2, 1);
  for (const row of ['r.', 'rr', 'rb']) {
    const after = picture(row);
    h.push({ kind: 'patch', frame: 0, x: 0, y: 0, before: now, after, ...rest });
    paste(doc.sheet, after, 0, 0);
    now = after;
  }
  h.undo(doc);
  h.undo(doc);
  expect(show(doc.sheet)).toEqual(['r.']);
  expect(h.undo(doc)).toBeNull();
  h.redo(doc);
  expect(show(doc.sheet)).toEqual(['rr']);
  h.push({ kind: 'patch', frame: 0, x: 0, y: 0, before: now, after: now, ...rest });
  expect(h.canRedo).toBe(false);
});

describe('view', () => {
  const image = { width: 32, height: 32 };
  const screen = { width: 390, height: 500 };
  test('fits with whole-number zoom, centred', () => {
    expect(fitView(image, screen)).toEqual({ scale: 11, x: 19, y: 74 });
    expect(fitView({ width: 2048, height: 64 }, screen).scale).toBe(0.25);
  });
  test('zoom keeps the point under the finger', () => {
    const v = fitView(image, screen);
    const at = { x: 100, y: 200 };
    expect(toPixel(zoomAt(v, at, 2), at)).toEqual(toPixel(v, at));
    expect(zoomAt(v, at, 1e6).scale).toBe(80);
  });
  test('pinch scales with the spread and follows the midpoint', () => {
    const v = pinch({ scale: 2, x: 0, y: 0 }, [{ x: 0, y: 0 }, { x: 10, y: 0 }], [{ x: 10, y: 5 }, { x: 30, y: 5 }]);
    expect(v).toEqual({ scale: 4, x: 10, y: 5 });
  });
  test('the image cannot be lost off screen', () => {
    expect(keepVisible({ scale: 1, x: 9999, y: -9999 }, image, screen)).toEqual({ scale: 1, x: 342, y: 16 });
  });
});

describe('animation and Phaser', () => {
  test('ping-pong does not hold the end frames', () => {
    expect(sequence([0, 1, 2], 'pingpong')).toEqual([0, 1, 2, 1]);
    expect(sequence([0, 1], 'pingpong')).toEqual([0, 1]);
  });
  test('frame for a moment in time', () => {
    expect(frameAt([4, 5], 'loop', 10, 250)).toBe(4);
    expect(frameAt([4, 5], 'loop', 10, 150)).toBe(5);
    expect(frameAt([], 'loop', 10, 150)).toBeNull();
  });
  test('writes matching loader code', () => {
    const grid = { frameWidth: 16, frameHeight: 24, margin: 0, spacing: 2, count: 4 };
    const code = phaserCode("my hero's.png", grid, [0, 2], 6, 'pingpong');
    expect(code).toContain("this.load.spritesheet('my-hero-s', 'my hero\\'s.png', {\n  frameWidth: 16, frameHeight: 24, spacing: 2\n});");
    expect(code).toContain('{ frames: [0, 2] }');
    expect(code).toContain('yoyo: true');
    expect(phaserCode('a.png', { ...grid, count: 1 }, [0], 6, 'loop')).toContain("this.load.image('a', 'a.png')");
    expect(textureKey('.png')).toBe('sprite');
  });
});

test('palettes', () => {
  expect(addFavorite(['#ff0000'], 'F00')).toEqual(['#ff0000']);
  expect(addFavorite([], 'nope')).toEqual([]);
  expect(removeFavorite(['#ff0000', '#0000ff'], '#F00')).toEqual(['#0000ff']);
  expect(addRecent(['#0000ff', '#ff0000'], '#f00')).toEqual(['#ff0000', '#0000ff']);
  expect(addRecent(['#111111', '#222222'], '#333', 2)).toEqual(['#333333', '#111111']);
  expect(readPalette('["#F00","junk",7,"#ff0000"]')).toEqual(['#ff0000']);
  expect(readPalette('{oops')).toBeNull();
  expect(readPalette(null)).toBeNull();
});
