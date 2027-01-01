import { readFrame } from '../../src/core/grid';
import { flipHorizontal, rotate } from '../../src/core/raster';
import { Editor, type KeyValue, type Tool } from '../../src/state/editor';
import { BLUE, picture, RED, show } from './helpers';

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
  e.editText({ text: 'I', font: 'small', size: 5 });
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

describe('text', () => {
  /** One empty 9×7 frame, with the text tool ready to write a red "I" that is 3 wide and 5 high. */
  function ready() {
    const e = new Editor(memory());
    e.create(9, 7, 1);
    e.setHex('#f00');
    e.tool.value = 'text';
    e.editText({ text: 'I', font: 'small', size: 5 });
    return e;
  }
  const letterAt = (x: number, bg = '.') => ['rrr', '.r.', '.r.', '.r.', 'rrr']
    .map((row) => (bg.repeat(x) + row.replaceAll('.', bg)).padEnd(9, bg)).concat([bg.repeat(9), bg.repeat(9)]);

  test('drags to a new place and gives back what was under it', () => {
    const e = ready();
    stroke(e, 'fill', [0, 0]); // red
    e.setHex('#00f');
    stroke(e, 'fill', [0, 0]);
    e.setHex('#f00');
    stroke(e, 'text', [1, 2]);
    expect(frame(e)).toEqual(letterAt(0, 'b'));
    stroke(e, 'text', [1, 2], [3, 2], [5, 2]);
    expect(frame(e)).toEqual(letterAt(4, 'b'));
    e.undo();
    expect(frame(e)).toEqual(letterAt(0, 'b'));
    stroke(e, 'text', [1, 2], [2, 2]); // still movable after an undo
    expect(frame(e)).toEqual(letterAt(1, 'b'));
  });

  test('changes words, font, size and colour in place, and typing is one undo step', () => {
    const e = ready();
    stroke(e, 'text', [1, 2]);
    for (const text of ['', 'L', 'LT']) e.editText({ text });
    expect(frame(e).slice(0, 5)).toEqual(['r...rrr..', 'r....r...', 'r....r...', 'r....r...', 'rrr..r...']);
    e.undo();
    expect(frame(e)).toEqual(letterAt(0));
    expect(e.text.value).toBe('I');
    e.setHex('#00f');
    expect(frame(e)[0]).toBe('bbb......');
    e.editText({ font: 'regular', size: 8 });
    expect(frame(e)[6]).toBe('.bbb.....');
  });

  test('a tap elsewhere lets go, and the next tap adds a second text', () => {
    const e = ready();
    stroke(e, 'text', [1, 2]);
    expect(e.activeText.value?.text).toBe('I');
    stroke(e, 'text', [7, 2]);
    expect(e.activeText.value).toBeNull();
    e.editText({ text: 'T' });
    expect(e.doc.texts).toHaveLength(1);
    stroke(e, 'text', [7, 2]);
    expect(e.doc.texts.map((t) => t.text)).toEqual(['I', 'T']);
    stroke(e, 'text', [1, 2]); // picking the first one up shows its words again
    expect(e.text.value).toBe('I');
    e.deleteText();
    expect(frame(e)[0]).toBe('......rrr');
  });

  test('overlapping texts come apart cleanly', () => {
    const e = ready();
    stroke(e, 'text', [1, 2]);
    e.selectText(null);
    e.setHex('#00f');
    stroke(e, 'text', [4, 2]);
    const second = e.activeText.value!;
    stroke(e, 'text', [4, 2], [2, 2]);
    expect(frame(e)[0]).toBe('rbbb.....');
    e.selectText(e.doc.texts[0]);
    e.editText({ x: 6 });
    expect(frame(e)[0]).toBe('.bbb..rrr');
    e.selectText(e.doc.texts.find((t) => t.id === second.id)!);
    e.editText({ x: 3 });
    expect(frame(e)).toEqual(['...bbbrrr', '....b..r.', '....b..r.', '....b..r.', '...bbbrrr', '.........', '.........']);
  });

  test('paint over a text stays put, and only tapping the text leaves it alone', () => {
    const e = ready();
    stroke(e, 'text', [1, 2]);
    e.setHex('#f00');
    e.selectText(null);
    e.setHex('#00f');
    stroke(e, 'pencil', [1, 0]);
    stroke(e, 'text', [1, 2]);
    expect(frame(e)[0]).toBe('rbr......');
    stroke(e, 'text', [1, 2], [5, 2]);
    expect(frame(e)[0]).toBe('.b..rrr..');
  });

  test('follows its frame, is copied with it, and ends when the frame is flipped or a file is opened', () => {
    const e = ready();
    stroke(e, 'text', [1, 2]);
    e.addFrame(true);
    expect(e.doc.texts.map((t) => t.frame)).toEqual([0, 1]);
    e.moveFrame(-1);
    e.select(0);
    stroke(e, 'text', [1, 2], [2, 2]);
    expect(frame(e, 0)[0]).toBe('.rrr.....');
    expect(frame(e, 1)[0]).toBe('rrr......');
    e.transform(flipHorizontal);
    expect(e.doc.texts.map((t) => t.frame)).toEqual([1]);
    e.undo();
    expect(e.doc.texts).toHaveLength(2);
    e.load(picture('r'), { frameWidth: 1, frameHeight: 1, margin: 0, spacing: 0, count: 1 }, 'x.png');
    expect(e.doc.texts).toEqual([]);
  });

  test('cannot be dragged fully out of the frame', () => {
    const e = ready();
    stroke(e, 'text', [1, 2], [90, -90]);
    expect(e.activeText.value).toMatchObject({ x: 8, y: -4 });
  });
});

describe('select', () => {
  /** A 5×3 frame holding a red and blue piece on the left, next to a second, empty frame. */
  function ready() {
    const e = new Editor(memory());
    e.load(picture('rb........', '.r........', '..........'), { frameWidth: 5, frameHeight: 3, margin: 0, spacing: 0, count: 2 }, 'a.png');
    stroke(e, 'select', [0, 0], [1, 1]);
    return e;
  }

  test('marks an area without changing the picture, and a tap outside lets go', () => {
    const e = ready();
    expect(e.activeSelection.value).toMatchObject({ x: 0, y: 0, width: 2, height: 2 });
    expect(e.canUndo.value).toBe(false);
    expect(e.unsaved.value).toBe(false);
    stroke(e, 'select', [4, 2]);
    expect(e.activeSelection.value).toBeNull();
    stroke(e, 'select', [3, 1], [99, 99]); // clipped to the frame
    expect(e.activeSelection.value).toMatchObject({ x: 3, y: 1, width: 2, height: 2 });
  });

  test('can pass over other pixels, and past the edge, without wearing them away', () => {
    const e = ready();
    e.deselect();
    e.setHex('#00f');
    stroke(e, 'pencil', [3, 0], [3, 2]);
    stroke(e, 'select', [0, 0], [1, 1]);
    stroke(e, 'select', [0, 0], [3, 0]);
    expect(frame(e)).toEqual(['...rb', '...br', '...b.']); // the piece's clear corner shows the line
    stroke(e, 'select', [4, 0], [5, 0]);
    stroke(e, 'select', [4, 1], [1, 2]);
    expect(frame(e)).toEqual(['...b.', '.rbb.', '..rb.']);
    e.undo();
    e.undo();
    expect(e.activeSelection.value).toMatchObject({ x: 3, y: 0 });
    stroke(e, 'select', [3, 0], [0, 0]); // still in one piece after an undo
    expect(frame(e)).toEqual(['rb.b.', '.r.b.', '...b.']);
  });

  test('copies to the same place on another frame, and to another file', () => {
    const e = ready();
    e.copy();
    e.select(1);
    expect(e.activeSelection.value).toBeNull();
    e.pasteCopy();
    expect(frame(e, 1)).toEqual(['rb...', '.r...', '.....']);
    e.moveSelection(1, 1);
    expect(frame(e, 1)).toEqual(['.....', '.rb..', '..r..']);
    e.undo();
    e.undo();
    expect(frame(e, 1)).toEqual(['.....', '.....', '.....']);
    e.create(1, 1, 1);
    e.pasteCopy();
    expect(frame(e)).toEqual(['r']);
  });

  test('cut, delete, flip and turn', () => {
    const e = ready();
    e.transformSelection(flipHorizontal);
    expect(frame(e)).toEqual(['br...', 'r....', '.....']);
    e.transformSelection(rotate);
    expect(frame(e)).toEqual(['rb...', '.r...', '.....']);
    e.cut();
    expect(frame(e)).toEqual(['.....', '.....', '.....']);
    e.pasteCopy();
    expect(frame(e)[0]).toBe('rb...');
    e.deleteSelection();
    expect(frame(e)[0]).toBe('.....');
    e.undo();
    e.selectAll();
    stroke(e, 'select', [0, 0], [1, 0]);
    expect(frame(e)[0]).toBe('.rb..');
  });

  test('drawing on a moved part ends the float, so the drawing is not lost', () => {
    const e = ready();
    stroke(e, 'select', [0, 0], [1, 0]);
    e.setHex('#00f');
    stroke(e, 'pencil', [0, 2]);
    stroke(e, 'select', [1, 0], [2, 0]);
    expect(frame(e)).toEqual(['..rb.', '...r.', 'b....']);
  });

  test('text picked up with an area becomes pixels, and other text stays editable', () => {
    const e = new Editor(memory());
    e.create(12, 5, 1);
    e.setHex('#f00');
    e.editText({ text: 'I', font: 'small', size: 5 });
    stroke(e, 'text', [1, 2]);
    e.selectText(null);
    stroke(e, 'text', [10, 2]);
    stroke(e, 'select', [0, 0], [2, 4]);
    expect(e.doc.texts).toHaveLength(2);
    stroke(e, 'select', [0, 0], [4, 0]);
    expect(e.doc.texts.map((t) => t.x)).toEqual([9]);
    expect(frame(e)[0]).toBe('....rrr..rrr');
    e.undo();
    expect(e.doc.texts).toHaveLength(2);
  });
});

describe('colour swap', () => {
  const two = () => {
    const e = new Editor(memory());
    e.load(picture('rb.rr.', '......'), { frameWidth: 3, frameHeight: 2, margin: 0, spacing: 0, count: 2 }, 'a.png');
    return e;
  };

  test('changes every frame in one undo step, or only the current one', () => {
    const e = two();
    expect(e.swapColor(RED, BLUE, true)).toBe(2);
    expect(show(e.doc.sheet)[0]).toBe('bb.bb.');
    expect(e.recent.value[0]).toBe('#0000ff');
    e.undo();
    expect(show(e.doc.sheet)[0]).toBe('rb.rr.');
    e.select(1);
    expect(e.swapColor(RED, BLUE, false)).toBe(1);
    expect(show(e.doc.sheet)[0]).toBe('rb.bb.');
  });

  test('a colour that is not there, or the same one, adds no undo step', () => {
    const e = two();
    expect(e.swapColor({ ...RED, a: 128 }, BLUE, true)).toBe(0);
    expect(e.swapColor(RED, RED, true)).toBe(0);
    e.select(1);
    expect(e.swapColor(BLUE, RED, false)).toBe(0);
    expect(e.canUndo.value).toBe(false);
  });

  test('text stays editable, and what it covers is swapped too', () => {
    const e = new Editor(memory());
    e.create(7, 5, 1);
    e.setHex('#f00');
    stroke(e, 'fill', [0, 0]);
    e.setHex('#00f');
    e.editText({ text: 'I', font: 'small', size: 5 });
    stroke(e, 'text', [1, 2]);
    const green = { r: 0, g: 255, b: 0, a: 255 };
    e.swapColor(RED, green, true);
    e.swapColor(BLUE, RED, true);
    expect(e.activeText.value?.color).toEqual(RED);
    stroke(e, 'text', [1, 2], [5, 2]);
    expect(frame(e)[0]).toBe('????rrr'); // green shows as ?, with no blue left behind
    expect(frame(e)[1]).toBe('?????r?');
  });
});

describe('named animations', () => {
  /** Six 1×1 frames, with walk on frames 1, 2, 3 and idle on 0. */
  function ready(store: KeyValue = memory()) {
    const e = new Editor(store);
    e.load(picture('rbrbrb'), { frameWidth: 1, frameHeight: 1, margin: 0, spacing: 0, count: 6 }, 'hero.png');
    e.setPlayback({ frames: [1, 2, 3], fps: 12, loop: 'pingpong' });
    expect(e.nameAnimation(' walk ')).toBeNull();
    e.playAnimation(null);
    e.setPlayback({ frames: [0], fps: 2, loop: 'loop' });
    e.nameAnimation('idle');
    return e;
  }
  const list = (e: Editor) => e.doc.animations.map((a) => [a.name, ...a.frames]);
  const id = (e: Editor, name: string) => e.doc.animations.find((a) => a.name === name)!.id;

  test('each keeps its own frames, speed and loop, and the controls edit the chosen one', () => {
    const e = ready();
    e.playAnimation(id(e, 'walk'));
    expect([e.playing.value, e.fps.value, e.loop.value]).toEqual([[1, 2, 3], 12, 'pingpong']);
    e.togglePlaying(4);
    e.setPlayback({ loop: 'once' });
    expect(e.doc.animations).toMatchObject([{ name: 'walk', frames: [1, 2, 3, 4], fps: 12, loop: 'once' }, { name: 'idle', frames: [0], fps: 2, loop: 'loop' }]);
    e.playAnimation(null);
    e.togglePlaying(0); // a free pick changes no animation
    expect(list(e)).toEqual([['walk', 1, 2, 3, 4], ['idle', 0]]);
  });

  test('refuses names that are blank or taken, and groups with no frames', () => {
    const e = ready();
    e.playAnimation(null);
    expect(e.nameAnimation('  ')).toMatch(/Type a name/);
    expect(e.nameAnimation('walk')).toMatch(/already/);
    expect(e.renameAnimation(id(e, 'idle'), 'walk')).toMatch(/already/);
    expect(e.renameAnimation(id(e, 'idle'), 'rest')).toBeNull();
    e.setPlayback({ frames: [] });
    expect(e.nameAnimation('jump')).toMatch(/at least one frame/);
    expect(list(e).map(([n]) => n)).toEqual(['walk', 'rest']);
  });

  test('follow their pictures when frames are added, moved and deleted', () => {
    const e = ready();
    e.playAnimation(id(e, 'walk'));
    e.select(0);
    e.addFrame(false);
    expect(list(e)).toEqual([['walk', 2, 3, 4], ['idle', 0]]);
    expect(e.playing.value).toEqual([2, 3, 4]);
    e.select(2);
    e.moveFrame(-1);
    expect(list(e)[0]).toEqual(['walk', 1, 3, 4]);
    e.select(3);
    e.deleteFrame();
    expect(list(e)[0]).toEqual(['walk', 1, 3]);
    for (let i = 0; i < 3; i++) e.undo();
    expect(list(e)[0]).toEqual(['walk', 1, 2, 3]);
    expect(e.playing.value).toEqual([1, 2, 3]);
  });

  test('undo takes back a deletion, and a drag of the speed slider is one step', () => {
    const e = ready();
    e.setPlayback({ fps: 3 });
    e.setPlayback({ fps: 4 });
    e.undo();
    expect(e.fps.value).toBe(2);
    e.deleteAnimation(id(e, 'idle'));
    expect(e.activeAnimation.value).toBeNull();
    e.undo();
    expect(list(e)).toHaveLength(2);
  });

  test('come back when a saved file is opened again, but not for a different image', () => {
    const store = memory();
    const e = ready(store);
    e.rememberFile();
    const again = new Editor(store);
    again.propose('hero.png', picture('rbrbrb'));
    expect(again.pending.value).toMatchObject({ info: { from: 'memory' }, guesses: [{ grid: { frameWidth: 1, count: 6 } }, {}] });
    again.approve({ frameWidth: 1, frameHeight: 1, margin: 0, spacing: 0 });
    expect(list(again)).toEqual([['walk', 1, 2, 3], ['idle', 0]]);
    expect(again.unsaved.value).toBe(false);
    again.propose('hero.png', picture('rb'));
    expect(again.pending.value?.info).toBeNull();
    again.propose('constructor', picture('rb')); // not a name from the store
    expect(again.pending.value?.info).toBeNull();
  });

  test('a JSON file opens with its image or onto the open sheet, if the frames match', () => {
    const text = ready().infoText();
    const e = new Editor(memory());
    e.propose('other.png', picture('rbrbrb'), text);
    expect(e.keepsAnimations({ frameWidth: 2, frameHeight: 1, margin: 0, spacing: 0 })).toBe(false);
    e.approve({ frameWidth: 2, frameHeight: 1, margin: 0, spacing: 0 });
    expect(list(e)).toEqual([]);
    expect(() => e.importAnimations(text)).toThrow(/other frames/);
    e.reviewFrames();
    e.approve({ frameWidth: 1, frameHeight: 1, margin: 0, spacing: 0 });
    expect(e.importAnimations(text)).toBe(2);
    expect(e.activeAnimation.value?.name).toBe('walk');
    e.undo();
    expect(list(e)).toEqual([]);
  });

  test('changing the frame size removes them, and undo brings them back', () => {
    const e = ready();
    e.reviewFrames();
    e.approve({ frameWidth: 3, frameHeight: 1, margin: 0, spacing: 0 });
    expect(list(e)).toEqual([]);
    e.undo();
    expect(list(e)).toHaveLength(2);
  });
});

describe('the area a stroke asks the view to draw again', () => {
  const tools: Tool[] = ['pencil', 'eraser', 'line', 'rect', 'ellipse', 'select', 'text'];
  const mirrors = [{ x: false, y: false }, { x: true, y: false }, { x: false, y: true }, { x: true, y: true }];
  const cases = tools.flatMap((tool) => mirrors.flatMap((mirror) => [1, 2, 5].map((size) => ({ tool, mirror, size }))));

  test.each(cases)('$tool, size $size, mirror $mirror.x $mirror.y', ({ tool, mirror, size }) => {
    const e = new Editor(memory());
    e.create(24, 20, 1);
    for (let i = 0; i < e.doc.sheet.data.length; i++) e.doc.sheet.data[i] = (i * 37) % 251;
    e.setHex('#f00');
    e.size.value = size;
    e.mirror.value = mirror;
    e.tool.value = tool;
    if (tool === 'select') stroke(e, 'select', [2, 2], [8, 8]);
    const view = e.current().data.slice();
    e.beginStroke({ x: 4, y: 5 });
    // Out past the edges and back, so that shapes shrink, turn around and leave the frame.
    for (const [x, y] of [[9, 3], [30, 22], [6, 6], [-4, 12], [3, 4]]) {
      e.moveStroke({ x, y });
      const d = e.takeDirty();
      const work = e.work!;
      if (d) for (let r = Math.max(0, d.y); r < Math.min(20, d.y + d.height); r++) for (let c = Math.max(0, d.x); c < Math.min(24, d.x + d.width); c++)
        view.set(work.data.subarray((r * 24 + c) * 4, (r * 24 + c) * 4 + 4), (r * 24 + c) * 4);
      expect(view).toEqual(work.data);
    }
  });

  test('is small for a short pencil stroke on a large picture', () => {
    const e = new Editor(memory());
    e.create(1000, 1000, 1);
    e.beginStroke({ x: 500, y: 500 });
    e.moveStroke({ x: 503, y: 500 });
    const { width, height } = e.takeDirty()!;
    expect(width * height).toBeLessThan(50);
    expect(e.takeDirty()).toBeNull();
  });
});
