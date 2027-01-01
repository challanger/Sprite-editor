import { batch, computed, signal } from '@preact/signals-core';
import { checkName, type LoopMode, type NamedAnimation, type Playback } from '../core/animation';
import { fitsSheet, infoName, readInfo, writeInfo, type SheetInfo } from '../core/animationFile';
import { emptyBoard, type Board } from '../core/board';
import { hsvToRgb, parseHex, rgbToHsv, sameColor, toHex, TRANSPARENT, type Color, type Hsv } from '../core/color';
import { guessFrames, type Guess } from '../core/detect';
import { boxFrom, drawEllipse, drawRect, floodFill, linePoints, mirrored, replaceColor, stamp, swapColor, type Mirror, type Point } from '../core/draw';
import { checkSize, layout, gridFor, readFrame, rebuild, sameNumbering, singleFrame, type FrameSize, type Grid } from '../core/grid';
import { History, type Doc } from '../core/history';
import { joinPath, type Origin } from '../core/origin';
import { addFavorite, addRecent, readPalette, removeFavorite } from '../core/palette';
import { cloneRaster, createRaster, crop, getPixel, paste, restore, sameRaster, type Raster } from '../core/raster';
import { around, contains, holdInside, lift, overlap, settle, type Rect, type Selection } from '../core/selection';
import { bitmapText, type FontName } from '../core/text';
import { addRow, guessTiles, namedAsTiles, ONE, patchFor, readView, sameView, shareTiles, span, tilesOf, type Block, type View } from '../core/tiles';
import { relayText, swapTextColor, textAt, type DrawText, type TextItem, type TextSpec } from '../core/textLayer';

export type Tool = 'pencil' | 'eraser' | 'fill' | 'line' | 'rect' | 'ellipse' | 'text' | 'picker' | 'select' | 'hand';
export interface KeyValue { getItem(key: string): string | null; setItem(key: string, value: string): void }
export interface Pending { fileName: string; sheet: Raster; guesses: Guess[]; tileGuesses: Guess[]; tiles: boolean; isNew: boolean; info: FoundInfo | null; origin: Origin | null }
/** Animations that belong to an image being opened, and where they were found. */
export interface FoundInfo extends SheetInfo { from: 'file' | 'memory'; tiles?: boolean }

const FAVORITES = 'sprite-editor.favorites';
const RECENT = 'sprite-editor.recent';
const FILES = 'sprite-editor.files';
const REMEMBERED_FILES = 100;
const MAX_SIDE = 4096;
const COLOR = 'sprite-editor.color';
const STARTER = ['#1a1c2c', '#b13e53', '#ef7d57', '#ffcd75', '#38b764', '#3b5dc9', '#f4f4f4'];

export class Editor {
  // The sheet is changed in place for speed. `rev` goes up on every change, so views read it to stay current.
  doc: Doc = { sheet: createRaster(32, 32), grid: singleFrame(32, 32), texts: [], selection: null, animations: [], tiles: false };
  readonly rev = signal(0);
  /** False until a sprite is opened or created. Until then `doc` is only a stand-in. */
  readonly opened = signal(false);
  readonly fileName = signal('sprite.png');
  readonly unsaved = signal(false);
  /** Where on GitHub the sprite came from, or null if it is not from there. */
  readonly origin = signal<Origin | null>(null);
  readonly frame = signal(0);
  /** In a tile set, how many tiles are open as one picture. `frame` is the top left one. Always one tile for a sprite. */
  readonly block = signal<Block>(ONE);
  /** Tiles laid out to see how they look together. Kept with the draft, but not part of the picture or its undo steps. */
  readonly board = signal<Board>(emptyBoard());
  readonly pending = signal<Pending | null>(null);

  /** True for a tile set, where every tile keeps its number because maps refer to it. */
  readonly tiles = computed(() => (this.rev.value, this.doc.tiles));

  readonly tool = signal<Tool>('pencil');
  readonly size = signal(1);
  readonly filled = signal(false);
  readonly equal = signal(false);
  readonly connected = signal(true);
  readonly mirror = signal<Mirror>({ x: false, y: false });
  readonly onion = signal(false);
  /** Shows a tile repeated around itself. */
  readonly repeat = signal(true);
  readonly text = signal('HI');
  readonly font = signal<FontName>('regular');
  readonly textSize = signal(8);
  private readonly selectedText = signal<number | null>(null);
  /** The text whose words, font, size and colour the controls change now. */
  readonly activeText = computed<TextItem | null>(() => {
    void this.rev.value;
    if (this.tool.value !== 'text') return null;
    return this.doc.texts.find((t) => t.id === this.selectedText.value && this.isOpen(t)) ?? null;
  });

  /** The selected area, while the select tool is on and its frame is showing. */
  readonly activeSelection = computed<Selection | null>(() => {
    void this.rev.value;
    const s = this.doc.selection;
    return this.tool.value === 'select' && s && this.isOpen(s) ? s : null;
  });
  /** What was last copied and where it was. It outlives the file, so parts can go from one sprite to another. */
  readonly clipboard = signal<{ pixels: Raster; x: number; y: number } | null>(null);

  // Hue and saturation are kept apart from the colour, because black and grey would forget them.
  readonly hsv = signal<Hsv>({ h: 0, s: 0, v: 0 });
  readonly alpha = signal(255);
  readonly color = computed<Color>(() => hsvToRgb(this.hsv.value, this.alpha.value));
  readonly hex = computed(() => toHex(this.color.value));
  readonly favorites = signal<string[]>([]);
  readonly recent = signal<string[]>([]);

  readonly playing = signal<number[]>([]);
  readonly fps = signal(8);
  readonly loop = signal<LoopMode>('loop');
  private readonly selectedAnimation = signal<number | null>(null);
  /** The named animation that the preview shows and its controls change, or null for a free pick of frames. */
  readonly activeAnimation = computed<NamedAnimation | null>(() => {
    void this.rev.value;
    return this.doc.animations.find((a) => a.id === this.selectedAnimation.value) ?? null;
  });
  private nextAnimationId = 1;

  private readonly history = new History();
  readonly canUndo = computed(() => (this.rev.value, this.history.canUndo));
  readonly canRedo = computed(() => (this.rev.value, this.history.canRedo));

  /** The frame as it looks during a stroke, or null between strokes. */
  work: Raster | null = null;
  private base: Raster | null = null;
  /** The area of `work` that changed since the view last asked. */
  private dirty: Rect | null = null;
  /** The area that the line, box or circle being dragged covers now. */
  private shape: Rect | null = null;
  private start: Point = { x: 0, y: 0 };
  private last: Point = { x: 0, y: 0 };
  /** The text being placed or dragged, and the frame's texts with it at its new spot. */
  private held: { item: Omit<TextItem, 'at' | 'under' | 'width' | 'height'>; grab: Point; isNew: boolean; texts: TextItem[] } | null = null;
  /** The area being drawn (`grab` is null) or dragged with the select tool. */
  private marking: { grab: Point | null; next: Selection | null } | null = null;
  private nextTextId = 1;
  private editRun = 0;

  constructor(private readonly store: KeyValue, private readonly drawText: DrawText = bitmapText) {
    this.favorites.value = readPalette(this.read(FAVORITES)) ?? STARTER;
    this.recent.value = readPalette(this.read(RECENT)) ?? [];
    this.setHex(this.read(COLOR) ?? '#b13e53');
  }

  private read(key: string): string | null {
    try { return this.store.getItem(key); } catch { return null; }
  }
  private write(key: string, value: string): void {
    try { this.store.setItem(key, value); } catch { /* storage is full or blocked; the session still works */ }
  }

  // Files

  /** Puts a new image up for the user to approve its frame size. Nothing changes until they do. */
  propose(fileName: string, sheet: Raster, infoText?: string, origin: Origin | null = null): void {
    const info: FoundInfo | null = infoText !== undefined ? { ...readInfo(infoText), from: 'file' } : this.recall(fileName, sheet);
    const tiles = info?.from === 'memory' ? !!info.tiles : !info && namedAsTiles(fileName);
    let guesses = guessFrames(sheet, fileName);
    let tileGuesses = guessTiles(sheet, fileName);
    const size = info?.size;
    if (size && !checkSize(sheet.width, sheet.height, size, tiles)) {
      const same = (g: FrameSize) => g.frameWidth === size.frameWidth && g.frameHeight === size.frameHeight && g.margin === size.margin && g.spacing === size.spacing;
      const known: Guess = { grid: gridFor(sheet.width, sheet.height, size), score: 1, reason: info.from === 'file' ? 'From the JSON file' : 'What you used last time' };
      guesses = [known, ...guesses.filter((g) => !same(g.grid))];
      tileGuesses = [known, ...tileGuesses.filter((g) => !same(g.grid))];
    }
    this.pending.value = { fileName, sheet, guesses, tileGuesses, tiles, isNew: true, info: info?.animations.length ? info : null, origin };
  }

  private remembered(): Record<string, { width: number; height: number; info: string; tiles?: boolean }> {
    try {
      const v: unknown = JSON.parse(this.read(FILES) ?? '{}');
      return typeof v === 'object' && v !== null && !Array.isArray(v) ? v as ReturnType<Editor['remembered']> : {};
    } catch { return {}; }
  }

  /** What this browser knows about a file of this name and size from the last time it was saved. */
  private recall(fileName: string, { width, height }: Raster): FoundInfo | null {
    const files = this.remembered();
    const found = Object.hasOwn(files, fileName) ? files[fileName] : null;
    // A tile set may have gained rows elsewhere. Its tiles are still the same size.
    if (found?.width !== width || (found.height !== height && !found.tiles)) return null;
    try { return { ...readInfo(found.info), from: 'memory', tiles: !!found.tiles }; } catch { return null; }
  }

  infoText(): string { return writeInfo(this.fileName.value, this.doc.grid, this.doc.animations); }

  /** Called after a save, so that opening the same file again brings its animations, or its tile size, back. */
  rememberFile(): void {
    const name = this.fileName.value;
    const { [name]: had, ...rest } = this.remembered();
    const { tiles } = this.doc;
    if (!had && !this.doc.animations.length && !tiles) return;
    const { width, height } = this.doc.sheet;
    const newest = Object.entries(rest).slice(1 - REMEMBERED_FILES);
    this.write(FILES, JSON.stringify(Object.fromEntries([...newest, [name, { width, height, info: this.infoText(), tiles }]])));
  }

  /** Replaces the animations of the open sheet with those from a JSON file. Throws a message if they do not fit. */
  importAnimations(text: string): number {
    const info = readInfo(text);
    const { sheet, grid } = this.doc;
    if (this.doc.tiles) throw new Error('This JSON file holds animations, and a tile set has none. Open it together with its image.');
    if (!info.animations.length) throw new Error('This JSON file has no animations in it.');
    if ((info.size && !sameNumbering(sheet.width, sheet.height, info.size, grid)) || !fitsSheet(info, grid.count))
      throw new Error('These animations are for a sheet with other frames. Open the JSON file together with its image.');
    this.changeAnimations(this.withIds(info.animations));
    this.playAnimation(this.doc.animations[0].id);
    return info.animations.length;
  }

  private withIds(list: Omit<NamedAnimation, 'id'>[]): NamedAnimation[] { return list.map((a) => ({ ...a, id: this.nextAnimationId++ })); }

  reviewFrames(): void {
    this.cancelStroke();
    const { sheet, grid } = this.doc;
    const same = ({ grid: g }: Guess) => g.frameWidth === grid.frameWidth && g.frameHeight === grid.frameHeight
      && g.margin === grid.margin && g.spacing === grid.spacing;
    const now: Guess = { grid, score: 1, reason: 'The size in use now' };
    const others = (list: Guess[]) => [now, ...list.filter((g) => !same(g))];
    this.pending.value = { fileName: this.fileName.value, sheet, isNew: false, info: null, origin: null, tiles: this.doc.tiles,
      guesses: others(guessFrames(sheet, this.fileName.value)), tileGuesses: others(guessTiles(sheet, this.fileName.value)) };
  }

  /** True if the animations found for an image, or already on the sheet, still fit at this frame size. A tile set has none. */
  keepsAnimations(size: FrameSize, tiles = false): boolean {
    const p = this.pending.value;
    if (!p) return true;
    if (tiles) return !(p.isNew ? p.info?.animations : this.doc.animations)?.length;
    const { width, height } = p.sheet;
    if (!p.isNew) return sameNumbering(width, height, size, this.doc.grid);
    return !p.info || ((!p.info.size || sameNumbering(width, height, size, p.info.size)) && fitsSheet(p.info, gridFor(width, height, size).count));
  }

  approve(size: FrameSize, tiles = false): void {
    const p = this.pending.value;
    if (!p) return;
    const grid = gridFor(p.sheet.width, p.sheet.height, size);
    const keep = this.keepsAnimations(size, tiles);
    if (p.isNew) {
      this.load(p.sheet, grid, p.fileName, false, keep ? p.info?.animations : [], p.origin, tiles);
      const o = p.origin;
      if (o && keep && Object.hasOwn(o.known, joinPath(o.folder, infoName(p.fileName)))) this.origin.value = { ...o, info: this.infoText() };
    }
    else {
      if (!sameNumbering(p.sheet.width, p.sheet.height, size, this.doc.grid)) this.board.value = emptyBoard(); // its tiles have other numbers now
      this.replaceDoc({ sheet: this.doc.sheet, grid, texts: [], selection: null, animations: keep ? this.doc.animations : [], tiles }, 0); // text positions belong to the old frames
      this.playAnimation(null);
    }
    this.pending.value = null;
  }

  load(sheet: Raster, grid: Grid, fileName: string, unsaved = false, animations: Omit<NamedAnimation, 'id'>[] = [], origin: Origin | null = null, tiles = false): void {
    batch(() => {
      this.cancelStroke();
      this.doc = { sheet, grid, texts: [], selection: null, animations: this.withIds(animations), tiles };
      this.selectedText.value = null;
      this.history.clear();
      this.opened.value = true;
      this.fileName.value = fileName;
      this.unsaved.value = unsaved;
      this.origin.value = origin;
      this.frame.value = 0;
      this.block.value = ONE;
      this.board.value = emptyBoard();
      this.rev.value++;
      this.playAnimation(this.doc.animations[0]?.id ?? null);
    });
  }

  create(frameWidth: number, frameHeight: number, count: number): void {
    const size = { frameWidth, frameHeight, margin: 0, spacing: 0 };
    this.load(createRaster(frameWidth * count, frameHeight), { ...size, count }, 'sprite.png');
  }

  createTiles(frameWidth: number, frameHeight: number, columns: number, rows: number): void {
    const size = { frameWidth, frameHeight, margin: 0, spacing: 0 };
    this.load(createRaster(frameWidth * columns, frameHeight * rows), { ...size, count: columns * rows }, 'tiles.png', false, [], null, true);
  }

  // Colours

  setHex(text: string): boolean {
    const c = parseHex(text);
    if (!c) return false;
    this.setColor(c);
    return true;
  }

  setColor(c: Color): void {
    const next = rgbToHsv(c);
    const { h, s } = this.hsv.value;
    batch(() => {
      this.hsv.value = { h: next.s ? next.h : h, s: next.v ? next.s : s, v: next.v };
      this.alpha.value = c.a;
    });
    this.write(COLOR, toHex(c));
    this.editText({ color: this.color.value });
  }

  setHsv(part: Partial<Hsv>): void {
    this.hsv.value = { ...this.hsv.value, ...part };
    this.write(COLOR, this.hex.value);
    this.editText({ color: this.color.value });
  }

  setAlpha(alpha: number): void {
    this.alpha.value = alpha;
    this.write(COLOR, this.hex.value);
    this.editText({ color: this.color.value });
  }

  favorite(hex: string): void {
    this.favorites.value = addFavorite(this.favorites.value, hex);
    this.write(FAVORITES, JSON.stringify(this.favorites.value));
  }

  unfavorite(hex: string): void {
    this.favorites.value = removeFavorite(this.favorites.value, hex);
    this.write(FAVORITES, JSON.stringify(this.favorites.value));
  }

  // Drawing

  current(): Raster { return this.work ?? readView(this.doc.sheet, this.doc.grid, this.view); }

  /** What is open for drawing. */
  get view(): Required<View> { return { frame: this.frame.value, block: this.block.value }; }
  private isOpen(v: View): boolean { return sameView(v, this.view); }
  private get columns(): number { return layout(this.doc.sheet.width, this.doc.sheet.height, this.doc.grid).columns; }

  /** The size of the picture being drawn on. */
  get area(): { width: number; height: number } {
    const { across, down } = this.block.value;
    return { width: this.doc.grid.frameWidth * across, height: this.doc.grid.frameHeight * down };
  }

  private inside({ x, y }: Point): boolean {
    const { width, height } = this.area;
    return x >= 0 && y >= 0 && x < width && y < height;
  }

  /** `slack` is how far, in pixels, a touch may miss a text and still pick it up. */
  beginStroke(p: Point, slack = 0): void {
    if (this.tool.value === 'hand') return;
    if (this.tool.value === 'text' && !this.grabText(p, slack)) return;
    if (this.tool.value === 'select') this.grabArea(p, slack);
    this.base = readView(this.doc.sheet, this.doc.grid, this.view);
    this.work = cloneRaster(this.base);
    this.start = this.last = p;
    this.dirty = this.shape = null;
    this.extend(p);
  }

  moveStroke(p: Point): void {
    if (this.work && (p.x !== this.last.x || p.y !== this.last.y)) this.extend(p);
  }

  /** Hands over the area of the stroke that needs to be drawn again, and starts a new one. */
  takeDirty(): Rect | null {
    const { dirty } = this;
    this.dirty = null;
    return dirty;
  }

  /** The area a brush can touch between two points, mirror images included. */
  private reach(a: Point, b: Point, size: number): Rect {
    const { width, height } = this.area;
    const box = { x: Math.min(a.x, b.x) - size, y: Math.min(a.y, b.y) - size, width: Math.abs(a.x - b.x) + 1 + size * 2, height: Math.abs(a.y - b.y) + 1 + size * 2 };
    const mirror = this.mirror.value;
    const across = mirror.x ? around(box, { ...box, x: width - box.x - box.width }) : box;
    return mirror.y ? around(across, { ...across, y: height - across.y - across.height }) : across;
  }

  private extend(p: Point): void {
    const work = this.work!;
    const tool = this.tool.value;
    const size = this.size.value;
    const plot = mirrored(work, this.mirror.value, tool === 'eraser' ? TRANSPARENT : this.color.value);
    const touch = (area: Rect) => { this.dirty = around(this.dirty, area); };
    const whole = { x: 0, y: 0, width: work.width, height: work.height };
    /** Takes back the shape as it was and makes room for the one to draw now. */
    const reshape = (a: Point, b: Point) => {
      if (this.shape) {
        restore(work, this.base!, this.shape.x, this.shape.y, this.shape.width, this.shape.height);
        touch(this.shape);
      }
      this.shape = this.reach(a, b, size);
      touch(this.shape);
    };
    switch (tool) {
      case 'pencil':
      case 'eraser':
        for (const q of linePoints(this.last, p)) stamp(q.x, q.y, size, plot);
        touch(this.reach(this.last, p, size));
        break;
      case 'line':
        reshape(this.start, p);
        for (const q of linePoints(this.start, p)) stamp(q.x, q.y, size, plot);
        break;
      case 'rect':
      case 'ellipse': {
        const box = boxFrom(this.start, p, this.equal.value);
        reshape({ x: box.x0, y: box.y0 }, { x: box.x1, y: box.y1 });
        (tool === 'rect' ? drawRect : drawEllipse)(work, box, this.filled.value, size, plot);
        break;
      }
      case 'text': {
        // Text ignores the mirror, which would make it unreadable.
        const held = this.held!;
        const { width, height } = this.drawText(held.item.text, held.item.font, held.item.size);
        held.item = { ...held.item, ...holdInside({ x: p.x - held.grab.x, y: p.y - held.grab.y, width, height }, work.width, work.height) };
        const here = this.textsHere();
        const from = here.find((t) => t.id === held.item.id);
        // A tap only selects. Drawing the text again would undo anything painted over it.
        const next = from && from.x === held.item.x && from.y === held.item.y
          ? { frame: this.base!, texts: here } : relayText(this.base!, here, held.item.id, held.item, this.drawText);
        work.data.set(next.frame.data);
        held.texts = next.texts;
        touch(whole);
        break;
      }
      case 'picker':
        if (this.inside(p)) {
          const c = getPixel(work, p.x, p.y);
          if (c.a) this.setColor(c);
        }
        break;
      case 'select':
        this.dragArea(p);
        touch(whole);
        break;
      case 'fill': // waits for the finger to lift, so a pinch never fills by accident
      case 'hand':
        break;
    }
    this.last = p;
  }

  endStroke(): void {
    const { work, base, held, marking } = this;
    if (!work || !base) return;
    const tool = this.tool.value;
    if (tool === 'fill' && this.inside(this.last))
      (this.connected.value ? floodFill : replaceColor)(work, this.last.x, this.last.y, this.color.value);
    this.work = this.base = this.held = this.marking = null;
    if (marking) {
      this.commitSelection(base, work, marking.next);
      return;
    }
    if (sameRaster(work, base)) return;
    if (tool !== 'eraser' && (!held || held.isNew)) this.remember(this.hex.value);
    this.commitFrame(base, work, held ? this.withTextsHere(held.texts) : undefined);
    if (held) this.selectText(held.texts.find((t) => t.id === held.item.id) ?? null);
  }

  cancelStroke(): void { this.work = this.base = this.held = this.marking = null; }

  /** Any change not made to the selection itself leaves the area marked but no longer floating. */
  private commitFrame(before: Raster, after: Raster, texts = this.doc.texts, merge?: string,
    selection: Selection | null = this.doc.selection && { ...this.doc.selection, lifted: null }): void {
    const { view, columns } = this;
    if (this.doc.tiles) texts = texts.filter((t) => this.isOpen(t) || !shareTiles(t, view, columns)); // placed in another block, over these same tiles
    const patch = patchFor(this.doc.sheet, this.doc.grid, view, before, after);
    this.history.push({ kind: 'patch', ...view, ...patch, texts: { before: this.doc.texts, after: texts }, selection: { before: this.doc.selection, after: selection },
      animations: { before: this.doc.animations, after: this.doc.animations }, merge });
    paste(this.doc.sheet, patch.after, patch.x, patch.y);
    this.doc = { ...this.doc, texts, selection };
    this.touched();
  }

  // Selection

  private grabArea(p: Point, slack: number): void {
    const s = this.activeSelection.value;
    // The slack is only for areas too small to hit; around a larger one it would block starting a new area.
    const reach = s && Math.min(s.width, s.height) <= slack * 2 ? slack : 0;
    this.marking = s && contains(s, p, reach) ? { grab: { x: p.x - s.x, y: p.y - s.y }, next: s } : { grab: null, next: null };
  }

  private dragArea(p: Point): void {
    const area = this.marking!;
    const work = this.work!;
    const whole = { x: 0, y: 0, width: work.width, height: work.height };
    if (!area.grab) {
      const x0 = Math.max(0, Math.min(this.start.x, p.x));
      const y0 = Math.max(0, Math.min(this.start.y, p.y));
      const box = { x: x0, y: y0, width: Math.min(work.width, Math.max(this.start.x, p.x) + 1) - x0, height: Math.min(work.height, Math.max(this.start.y, p.y) + 1) - y0 };
      const tap = p.x === this.start.x && p.y === this.start.y;
      area.next = !tap && overlap(box, whole) ? { ...box, ...this.view, lifted: null } : null;
      return;
    }
    const s = area.next!;
    const to = holdInside({ ...s, x: p.x - area.grab.x, y: p.y - area.grab.y }, work.width, work.height);
    if (to.x === s.x && to.y === s.y) return;
    const lifted = s.lifted ?? lift(this.base!, s);
    area.next = { ...s, ...to, lifted };
    work.data.set(settle(lifted, to.x, to.y).data);
  }

  private commitSelection(before: Raster, after: Raster, next: Selection | null): void {
    if (sameRaster(before, after)) {
      this.doc = { ...this.doc, selection: next };
      this.rev.value++;
    } else this.commitFrame(before, after, this.textsOutside(this.doc.selection), undefined, next);
  }

  /** Letters picked up with an area become ordinary pixels. Left editable, they would reappear where they were. */
  private textsOutside(area: Selection | null): TextItem[] {
    if (!area || area.lifted) return this.doc.texts;
    return this.doc.texts.filter((t) => !sameView(t, area) || !overlap(t, area));
  }

  selectAll(): void {
    this.cancelStroke();
    this.tool.value = 'select';
    const { width, height } = this.area;
    this.setSelection({ x: 0, y: 0, width, height, ...this.view, lifted: null });
  }

  deselect(): void {
    this.cancelStroke();
    this.setSelection(null);
  }

  private setSelection(selection: Selection | null): void {
    this.doc = { ...this.doc, selection };
    this.rev.value++;
  }

  copy(): void {
    const s = this.activeSelection.value;
    if (!s) return;
    // A floating piece is copied by itself, without what lies under it, and with any part past the edge.
    this.clipboard.value = { x: s.x, y: s.y, pixels: s.lifted?.pixels ?? crop(this.current(), s.x, s.y, s.width, s.height) };
  }

  cut(): void {
    this.copy();
    this.deleteSelection();
  }

  deleteSelection(): void {
    this.changeSelection(() => null);
  }

  /** Pastes at the place it was copied from, so a part lands in the same spot on another frame. */
  pasteCopy(): void {
    const c = this.clipboard.value;
    if (!c) return;
    this.cancelStroke();
    this.tool.value = 'select';
    const under = this.current();
    const { width, height } = c.pixels;
    const at = holdInside({ x: c.x, y: c.y, width, height }, under.width, under.height);
    const lifted = { pixels: c.pixels, under };
    this.commitFrame(under, settle(lifted, at.x, at.y), this.doc.texts, undefined, { ...at, width, height, ...this.view, lifted });
  }

  /** Flips or turns the selected part around its middle. */
  transformSelection(change: (r: Raster) => Raster): void {
    this.changeSelection((s, lifted) => {
      const pixels = change(lifted.pixels);
      const { width, height } = pixels;
      return { x: s.x + Math.floor((s.width - width) / 2), y: s.y + Math.floor((s.height - height) / 2), width, height, pixels };
    });
  }

  moveSelection(dx: number, dy: number): void {
    this.changeSelection((s, { pixels }) => ({ ...s, x: s.x + dx, y: s.y + dy, pixels }));
  }

  private changeSelection(change: (s: Selection, lifted: NonNullable<Selection['lifted']>) => (Rect & { pixels: Raster }) | null): void {
    this.cancelStroke();
    const s = this.activeSelection.value;
    if (!s) return;
    const before = this.current();
    const lifted = s.lifted ?? lift(before, s);
    const next = change(s, lifted);
    if (!next) {
      this.commitSelection(before, lifted.under, null);
      return;
    }
    const { pixels, width, height } = next;
    const at = holdInside(next, before.width, before.height);
    const floating = { pixels, under: lifted.under };
    this.commitSelection(before, settle(floating, at.x, at.y), { ...at, width, height, frame: s.frame, block: s.block, lifted: floating });
  }

  /** Where to draw the selection's outline, following it during a drag. */
  selectionBox(): Rect | null { return this.marking ? this.marking.next : this.activeSelection.value; }

  // Text

  private textsHere(): TextItem[] { return this.doc.texts.filter((t) => this.isOpen(t)); }
  private withTextsHere(texts: TextItem[]): TextItem[] {
    return [...this.doc.texts.filter((t) => !this.isOpen(t)), ...texts];
  }

  /** Decides what a touch with the text tool does. False means it only let go of the selected text. */
  private grabText(p: Point, slack: number): boolean {
    const { text, font, size, color } = { text: this.text.value, font: this.font.value, size: this.textSize.value, color: this.color.value };
    const hit = textAt(this.textsHere(), p, slack);
    if (hit) {
      this.selectText(hit);
      this.held = { item: hit, grab: { x: p.x - hit.x, y: p.y - hit.y }, isNew: false, texts: [] };
      return true;
    }
    if (this.activeText.value) {
      this.selectText(null);
      return false;
    }
    if (!text.trim()) return false;
    const { width, height } = this.drawText(text, font, size);
    this.held = {
      item: { id: this.nextTextId++, ...this.view, text, font, size, color, x: 0, y: 0 },
      grab: { x: Math.floor(width / 2), y: Math.floor(height / 2) }, isNew: true, texts: [],
    };
    return true;
  }

  /** Makes a text the one being edited and shows its settings in the controls. */
  selectText(t: TextItem | null): void {
    batch(() => {
      this.editRun++;
      const left = this.activeText.value;
      if (left && left.id !== t?.id && !left.text.trim()) this.doc = { ...this.doc, texts: this.doc.texts.filter((x) => x.id !== left.id) };
      this.selectedText.value = t?.id ?? null;
      if (t) this.showSettings(t);
    });
  }

  private showSettings(t: TextItem): void {
    this.text.value = t.text;
    this.font.value = t.font;
    this.textSize.value = t.size;
    const { a } = t.color;
    const now = this.color.value;
    if (toHex(now) !== toHex(t.color)) { this.hsv.value = rgbToHsv(t.color); this.alpha.value = a; }
  }

  /** Sets the words, font, size or colour for the selected text, or for the next one if none is selected. */
  editText(change: Partial<TextSpec>): void {
    batch(() => {
      if (change.text !== undefined) this.text.value = change.text;
      if (change.font !== undefined) this.font.value = change.font;
      if (change.size !== undefined) this.textSize.value = change.size;
      const t = this.activeText.value;
      if (!t || this.work) return;
      if ((Object.keys(change) as (keyof TextSpec)[]).every((k) => JSON.stringify(change[k]) === JSON.stringify(t[k]))) return;
      const before = this.current();
      const next = relayText(before, this.textsHere(), t.id, { ...t, ...change }, this.drawText);
      this.commitFrame(before, next.frame, this.withTextsHere(next.texts), `${this.editRun} ${Object.keys(change).join()}`);
    });
  }

  deleteText(): void {
    const t = this.activeText.value;
    if (!t) return;
    this.cancelStroke();
    const before = this.current();
    const next = relayText(before, this.textsHere(), t.id, null, this.drawText);
    batch(() => {
      this.commitFrame(before, next.frame, this.withTextsHere(next.texts));
      this.selectedText.value = null;
    });
  }

  /** Where to draw the outline of the selected text, following it during a drag. */
  textBox(): { x: number; y: number; width: number; height: number } | null {
    return this.held?.texts.find((t) => t.id === this.held!.item.id) ?? this.activeText.value;
  }

  /** Applies a whole-frame change such as a flip or a nudge. The frame's texts become part of the picture. */
  transform(change: (r: Raster) => Raster): void {
    this.cancelStroke();
    const before = this.current();
    const after = change(before);
    if (!sameRaster(before, after)) this.commitFrame(before, after, this.withTextsHere([]));
  }

  private touched(): void {
    this.unsaved.value = true;
    this.rev.value++;
  }

  undo(): void { this.travel('undo'); }
  redo(): void { this.travel('redo'); }

  private travel(way: 'undo' | 'redo'): void {
    this.cancelStroke();
    const result = this.history[way](this.doc);
    if (!result) return;
    batch(() => {
      const count = this.doc.grid.count;
      this.doc = result.doc;
      this.frame.value = Math.min(result.frame, this.doc.grid.count - 1);
      this.block.value = result.block;
      this.editRun++;
      this.touched();
      this.followAnimation(count !== this.doc.grid.count);
      if (this.activeText.value) this.showSettings(this.activeText.value);
    });
  }

  /** Swaps one exact colour for another as a single undo step. Returns how many frames changed. */
  swapColor(from: Color, to: Color, everyFrame: boolean): number {
    if (sameColor(from, to)) return 0;
    const changed = this.frames().map((f) => swapColor(f, from, to) > 0); // works on copies
    const here = this.frame.value;
    const texts = this.doc.texts.map((t) => (everyFrame || this.isOpen(t) ? swapTextColor(t, from, to) : t));
    if (everyFrame) {
      const sheet = cloneRaster(this.doc.sheet); // the whole sheet, so the space between frames matches too
      if (!swapColor(sheet, from, to)) return 0;
      const { selection } = this.doc;
      this.replaceDoc({ ...this.doc, sheet, texts, selection: selection && { ...selection, lifted: null } }, here, this.block.value);
    } else {
      const before = this.current();
      const after = cloneRaster(before);
      if (!swapColor(after, from, to)) return 0;
      this.commitFrame(before, after, texts);
    }
    this.remember(toHex(to));
    return (everyFrame ? changed : tilesOf(this.view, this.columns).map((n) => changed[n])).filter(Boolean).length;
  }

  private remember(hex: string): void {
    this.recent.value = addRecent(this.recent.value, hex);
    this.write(RECENT, JSON.stringify(this.recent.value));
  }

  // Frames

  select(index: number): void {
    this.cancelStroke();
    batch(() => {
      this.frame.value = Math.max(0, Math.min(this.doc.grid.count - 1, index));
      this.block.value = ONE;
    });
  }

  /** Opens every tile between two corners as one picture, so that a tree or a house can be drawn in one go. */
  selectBlock(a: number, b: number): void { this.open(span(a, b, this.columns)); }

  open({ frame, block }: Required<View>): void {
    if (!this.doc.tiles) return;
    this.cancelStroke();
    batch(() => {
      this.frame.value = frame;
      this.block.value = block;
    });
  }

  /** The only way a tile set grows. Returns a message if the picture would become too tall to open again. */
  addTileRow(): string | null {
    const { sheet, grid } = this.doc;
    if (sheet.height + grid.frameHeight + grid.spacing > MAX_SIDE) return `The picture can be at most ${MAX_SIDE} pixels tall, so there is no room for another row.`;
    this.cancelStroke();
    const grown = addRow(sheet, grid);
    const next = gridFor(grown.width, grown.height, grid);
    this.replaceDoc({ ...this.doc, sheet: grown, grid: next, selection: null }, grid.count);
    return null;
  }

  // The next three change frame numbers, so they leave a tile set alone.

  addFrame(copy: boolean): void {
    if (this.doc.tiles) return;
    const frames = this.frames();
    const at = this.frame.value;
    const { frameWidth, frameHeight } = this.doc.grid;
    frames.splice(at + 1, 0, copy ? cloneRaster(frames[at]) : createRaster(frameWidth, frameHeight));
    const copies = copy ? this.textsHere().map((t) => ({ ...t, id: this.nextTextId++, frame: at + 1 })) : [];
    this.relist(frames, at + 1, (n) => (n > at ? n + 1 : n), copies);
  }

  deleteFrame(): void {
    if (this.doc.tiles) return;
    const frames = this.frames();
    if (frames.length < 2) return;
    const at = this.frame.value;
    frames.splice(at, 1);
    this.relist(frames, Math.min(at, frames.length - 1), (n) => (n === at ? null : n > at ? n - 1 : n));
  }

  moveFrame(by: -1 | 1): void {
    if (this.doc.tiles) return;
    const frames = this.frames();
    const at = this.frame.value;
    const to = at + by;
    if (to < 0 || to >= frames.length) return;
    [frames[at], frames[to]] = [frames[to], frames[at]];
    this.relist(frames, to, (n) => (n === at ? to : n === to ? at : n));
  }

  private frames(): Raster[] {
    this.cancelStroke();
    return Array.from({ length: this.doc.grid.count }, (_, i) => readFrame(this.doc.sheet, this.doc.grid, i));
  }

  private relist(frames: Raster[], select: number, renumber: (n: number) => number | null, extra: TextItem[] = []): void {
    const everything = this.playing.value.length === this.doc.grid.count;
    const follow = (list: number[]) => list.flatMap((n) => renumber(n) ?? []);
    const playing = follow(this.playing.value);
    const animations = this.doc.animations.map((a) => ({ ...a, frames: follow(a.frames) }));
    batch(() => {
      const texts = this.doc.texts.flatMap((t) => {
        const frame = renumber(t.frame);
        return frame === null ? [] : { ...t, frame };
      });
      this.replaceDoc({ ...rebuild(this.doc.sheet, this.doc.grid, frames), texts: [...texts, ...extra], selection: null, animations, tiles: false }, select);
      if (this.activeAnimation.value) this.followAnimation(false);
      else if (everything) this.playAll();
      else this.playing.value = playing;
    });
  }

  private replaceDoc(after: Doc, frame: number, block = ONE): void {
    const copy = (d: Doc): Doc => ({ ...d, sheet: cloneRaster(d.sheet) });
    batch(() => {
      this.history.push({ kind: 'state', frame, block, before: copy(this.doc), after: copy(after) });
      this.doc = after;
      this.frame.value = frame;
      this.block.value = block;
      this.touched();
    });
  }

  get grid(): Grid { return this.doc.grid; }

  // Preview and animations

  playAll(): void { this.setPlayback({ frames: Array.from({ length: this.doc.grid.count }, (_, i) => i) }); }

  /** Frames play in the order they were picked. */
  togglePlaying(n: number): void {
    const list = this.playing.value;
    this.setPlayback({ frames: list.includes(n) ? list.filter((x) => x !== n) : [...list, n] });
  }

  /** Changes what the preview plays. If a named animation is selected, this edits it. */
  setPlayback(change: Partial<Playback>): void {
    batch(() => {
      if (change.frames) this.playing.value = change.frames;
      if (change.fps) this.fps.value = change.fps;
      if (change.loop) this.loop.value = change.loop;
      const active = this.activeAnimation.value;
      if (active) this.updateAnimation(active.id, change);
    });
  }

  /** Shows a named animation in the preview. Null goes back to picking freely, starting from every frame. */
  playAnimation(id: number | null): void {
    batch(() => {
      this.editRun++;
      this.selectedAnimation.value = id;
      if (this.activeAnimation.value) this.followAnimation(false);
      else this.playAll();
    });
  }

  /** Brings the preview in line with the selected animation after something else changed it. */
  private followAnimation(reset: boolean): void {
    const a = this.activeAnimation.value;
    if (a) {
      this.playing.value = a.frames;
      this.fps.value = a.fps;
      this.loop.value = a.loop;
    } else if (reset || this.selectedAnimation.value !== null) {
      this.selectedAnimation.value = null;
      this.playAll();
    }
  }

  /** Saves what the preview plays under a name. Returns a message if the name cannot be used. */
  nameAnimation(name: string): string | null {
    const problem = checkName(name, this.doc.animations.map((a) => a.name))
      ?? (this.playing.value.length ? null : 'Pick at least one frame first.');
    if (problem) return problem;
    const id = this.nextAnimationId++;
    batch(() => {
      this.changeAnimations([...this.doc.animations, { id, name: name.trim(), frames: this.playing.value, fps: this.fps.value, loop: this.loop.value }]);
      this.playAnimation(id);
    });
    return null;
  }

  renameAnimation(id: number, name: string): string | null {
    const problem = checkName(name, this.doc.animations.filter((a) => a.id !== id).map((a) => a.name));
    if (!problem) this.updateAnimation(id, { name: name.trim() });
    return problem;
  }

  deleteAnimation(id: number): void {
    batch(() => {
      this.changeAnimations(this.doc.animations.filter((a) => a.id !== id));
      this.playAnimation(null);
    });
  }

  private updateAnimation(id: number, change: Partial<NamedAnimation>): void {
    const was = this.doc.animations.find((a) => a.id === id);
    if (!was || (Object.keys(change) as (keyof NamedAnimation)[]).every((k) => JSON.stringify(change[k]) === JSON.stringify(was[k]))) return;
    // Dragging the speed slider is one undo step; each frame picked is its own.
    const merge = change.fps ? `${this.editRun} ${id} fps` : undefined;
    this.changeAnimations(this.doc.animations.map((a) => (a.id === id ? { ...a, ...change } : a)), merge);
  }

  /** Records a change that leaves the picture alone, as a step with an empty patch. */
  private changeAnimations(after: NamedAnimation[], merge?: string): void {
    const nothing = createRaster(0, 0);
    const { texts, selection, animations } = this.doc;
    this.history.push({ kind: 'patch', frame: this.frame.value, x: 0, y: 0, before: nothing, after: nothing,
      texts: { before: texts, after: texts }, selection: { before: selection, after: selection },
      animations: { before: animations, after }, merge });
    this.doc = { ...this.doc, animations: after };
    this.touched();
  }
}
