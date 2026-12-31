import { readFrame } from '../../src/core/grid';
import { flipHorizontal } from '../../src/core/raster';
import { Editor, type KeyValue, type Tool } from '../../src/state/editor';
import { picture, show } from './helpers';

function memory(): KeyValue & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

/** Two 3×2 frames side by side. */
function setup(store: KeyValue = memory()) {
  const e = new Editor(store);
  e.create(3, 2, 2);
  e.setHex('#f00');
  return e;
}
const frame = (e: Editor, n = e.frame.value) => show(readFrame(e.doc.sheet, e.grid, n));
const stroke = (e: Editor, tool: Tool, ...points: [number, number][]) => {
  e.tool.value = tool;
  e.beginStroke({ x: points[0][0], y: points[0][1] });
  points.slice(1).forEach(([x, y]) => e.moveStroke({ x, y }));
  e.endStroke();
};

test('drawing stays inside the selected frame and can be undone', () => {
  const e = setup();
  e.select(1);
  stroke(e, 'pencil', [0, 0], [5, 0]);
  expect(show(e.doc.sheet)).toEqual(['...rrr', '......']);
  e.select(0);
  e.undo();
  expect(show(e.doc.sheet)).toEqual(['......', '......']);
  expect(e.frame.value).toBe(1); // goes to where the change was
  e.redo();
  expect(frame(e, 1)[0]).toBe('rrr');
});

test('shapes follow the finger and leave only the final one', () => {
  const e = setup();
  stroke(e, 'line', [0, 0], [2, 1], [2, 0]);
  expect(frame(e)).toEqual(['rrr', '...']);
});

test('a cancelled stroke changes nothing and adds no undo step', () => {
  const e = setup();
  e.beginStroke({ x: 0, y: 0 });
  e.cancelStroke();
  e.endStroke();
  expect(e.canUndo.value).toBe(false);
  expect(frame(e)).toEqual(['...', '...']);
});

test('fill modes, eraser and picker', () => {
  const e = setup();
  stroke(e, 'line', [1, 0], [1, 1]);
  e.setHex('#00f');
  stroke(e, 'fill', [0, 0]);
  expect(frame(e)).toEqual(['br.', 'br.']);
  stroke(e, 'eraser', [0, 0]);
  expect(frame(e)[0]).toBe('.r.');
  e.connected.value = false;
  stroke(e, 'fill', [0, 0]);
  expect(frame(e)).toEqual(['brb', 'brb']);
  stroke(e, 'picker', [1, 0]);
  expect(e.hex.value).toBe('#ff0000');
});

test('text is placed around the finger', () => {
  const e = new Editor(memory());
  e.create(5, 5, 1);
  e.setHex('#f00');
  e.text.value = 'I';
  e.font.value = 'small';
  stroke(e, 'text', [2, 2]);
  expect(frame(e)).toEqual(['.rrr.', '..r..', '..r..', '..r..', '.rrr.']);
});

test('adding, copying, moving and deleting frames', () => {
  const e = setup();
  stroke(e, 'pencil', [0, 0]);
  e.addFrame(true);
  expect(e.grid.count).toBe(3);
  expect(e.frame.value).toBe(1);
  expect(e.playing.value).toEqual([0, 1, 2]);
  e.transform(flipHorizontal);
  expect(show(e.doc.sheet)[0]).toBe('r....r...');
  e.moveFrame(1);
  expect(show(e.doc.sheet)[0]).toBe('r.......r');
  e.playing.value = [2, 0];
  e.select(1);
  e.deleteFrame();
  expect(show(e.doc.sheet)[0]).toBe('r....r');
  expect(e.playing.value).toEqual([1, 0]);
  for (let i = 0; i < 5; i++) e.undo();
  expect(show(e.doc.sheet)[0]).toBe('......');
  for (let i = 0; i < 5; i++) e.redo();
  expect(show(e.doc.sheet)[0]).toBe('r....r');
  e.deleteFrame();
  e.deleteFrame(); // the last frame stays
  expect(e.grid.count).toBe(1);
});

test('an opened image changes nothing until its frame size is approved', () => {
  const e = setup();
  e.propose('new.png', picture('rb', 'rb'));
  expect(e.fileName.value).toBe('sprite.png');
  e.approve({ frameWidth: 1, frameHeight: 2, margin: 0, spacing: 0 });
  expect(e.fileName.value).toBe('new.png');
  expect(e.grid.count).toBe(2);
  expect(e.canUndo.value).toBe(false);
  e.reviewFrames();
  e.approve({ frameWidth: 2, frameHeight: 2, margin: 0, spacing: 0 });
  expect(e.grid.count).toBe(1);
  e.undo();
  expect(e.grid.count).toBe(2);
});

test('favourites, recent colours and the current colour survive a new session', () => {
  const store = memory();
  const e = setup(store);
  e.setHex('#12345678');
  e.favorite(e.hex.value);
  e.unfavorite('#1a1c2c');
  stroke(e, 'pencil', [0, 0]);
  const again = new Editor(store);
  expect(again.hex.value).toBe('#12345678');
  expect(again.favorites.value).toContain('#12345678');
  expect(again.favorites.value).not.toContain('#1a1c2c');
  expect(again.recent.value).toEqual(['#12345678']);
});

test('blocked storage does not break the editor', () => {
  const blocked = () => { throw new Error('blocked'); };
  const e = new Editor({ getItem: blocked, setItem: blocked });
  e.favorite('#abcdef');
  expect(e.favorites.value).toContain('#abcdef');
});

test('hue is remembered while the colour is black or grey', () => {
  const e = setup();
  e.setHsv({ h: 200, s: 0.5, v: 0 });
  e.setHsv({ v: 1 });
  expect(e.hsv.value.h).toBe(200);
  e.setHex('#808080');
  expect(e.hsv.value.h).toBe(200);
});
