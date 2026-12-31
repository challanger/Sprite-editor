import { batch, computed, signal } from '@preact/signals-core';
import type { LoopMode } from '../core/animation';
import { hsvToRgb, parseHex, rgbToHsv, toHex, TRANSPARENT, type Color, type Hsv } from '../core/color';
import { guessFrames, type Guess } from '../core/detect';
import { boxFrom, drawEllipse, drawRect, floodFill, linePoints, mirrored, replaceColor, stamp, type Mirror, type Point } from '../core/draw';
import { frameOrigin, gridFor, readFrame, rebuild, singleFrame, type FrameSize, type Grid } from '../core/grid';
import { History, type Doc } from '../core/history';
import { addFavorite, addRecent, readPalette, removeFavorite } from '../core/palette';
import { cloneRaster, createRaster, getPixel, paste, sameRaster, type Raster } from '../core/raster';
import { bitmapText, type FontName } from '../core/text';
import { relayText, textAt, type DrawText, type TextItem, type TextSpec } from '../core/textLayer';

export type Tool = 'pencil' | 'eraser' | 'fill' | 'line' | 'rect' | 'ellipse' | 'text' | 'picker' | 'hand';
export interface KeyValue { getItem(key: string): string | null; setItem(key: string, value: string): void }
export interface Pending { fileName: string; sheet: Raster; guesses: Guess[]; isNew: boolean }

const FAVORITES = 'sprite-editor.favorites';
const RECENT = 'sprite-editor.recent';
const COLOR = 'sprite-editor.color';
const STARTER = ['#1a1c2c', '#b13e53', '#ef7d57', '#ffcd75', '#38b764', '#3b5dc9', '#f4f4f4'];

export class Editor {
  // The sheet is changed in place for speed. `rev` goes up on every change, so views read it to stay current.
  doc: Doc = { sheet: createRaster(32, 32), grid: singleFrame(32, 32), texts: [] };
  readonly rev = signal(0);
  readonly fileName = signal('sprite.png');
  readonly unsaved = signal(false);
  readonly frame = signal(0);
  readonly pending = signal<Pending | null>(null);

  readonly tool = signal<Tool>('pencil');
  readonly size = signal(1);
  readonly filled = signal(false);
  readonly equal = signal(false);
  readonly connected = signal(true);
  readonly mirror = signal<Mirror>({ x: false, y: false });
  readonly onion = signal(false);
  readonly text = signal('HI');
  readonly font = signal<FontName>('regular');
  readonly textSize = signal(8);
  private readonly selectedText = signal<number | null>(null);
  /** The text whose words, font, size and colour the controls change now. */
  readonly activeText = computed<TextItem | null>(() => {
    void this.rev.value;
    if (this.tool.value !== 'text') return null;
    return this.doc.texts.find((t) => t.id === this.selectedText.value && t.frame === this.frame.value) ?? null;
  });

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

  private readonly history = new History();
  readonly canUndo = computed(() => (this.rev.value, this.history.canUndo));
  readonly canRedo = computed(() => (this.rev.value, this.history.canRedo));

  /** The frame as it looks during a stroke, or null between strokes. */
  work: Raster | null = null;
  private base: Raster | null = null;
  private start: Point = { x: 0, y: 0 };
  private last: Point = { x: 0, y: 0 };
  /** The text being placed or dragged, and the frame's texts with it at its new spot. */
  private held: { item: Omit<TextItem, 'at' | 'under' | 'width' | 'height'>; grab: Point; isNew: boolean; texts: TextItem[] } | null = null;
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
  propose(fileName: string, sheet: Raster): void {
    this.pending.value = { fileName, sheet, guesses: guessFrames(sheet, fileName), isNew: true };
  }

  reviewFrames(): void {
    this.cancelStroke();
    const { sheet, grid } = this.doc;
    const same = ({ grid: g }: Guess) => g.frameWidth === grid.frameWidth && g.frameHeight === grid.frameHeight
      && g.margin === grid.margin && g.spacing === grid.spacing;
    const others = guessFrames(sheet, this.fileName.value).filter((g) => !same(g));
    this.pending.value = { fileName: this.fileName.value, sheet, isNew: false,
      guesses: [{ grid, score: 1, reason: 'The size in use now' }, ...others] };
  }

  approve(size: FrameSize): void {
    const p = this.pending.value;
    if (!p) return;
    const grid = gridFor(p.sheet.width, p.sheet.height, size);
    if (p.isNew) this.load(p.sheet, grid, p.fileName);
    else {
      this.replaceDoc({ sheet: this.doc.sheet, grid, texts: [] }, 0); // text positions belong to the old frames
      this.playAll();
    }
    this.pending.value = null;
  }

  load(sheet: Raster, grid: Grid, fileName: string, unsaved = false): void {
    batch(() => {
      this.cancelStroke();
      this.doc = { sheet, grid, texts: [] };
      this.selectedText.value = null;
      this.history.clear();
      this.fileName.value = fileName;
      this.unsaved.value = unsaved;
      this.frame.value = 0;
      this.playAll();
      this.rev.value++;
    });
  }

  create(frameWidth: number, frameHeight: number, count: number): void {
    const size = { frameWidth, frameHeight, margin: 0, spacing: 0 };
    this.load(createRaster(frameWidth * count, frameHeight), { ...size, count }, 'sprite.png');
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

  current(): Raster { return this.work ?? readFrame(this.doc.sheet, this.doc.grid, this.frame.value); }

  private inside({ x, y }: Point): boolean {
    return x >= 0 && y >= 0 && x < this.doc.grid.frameWidth && y < this.doc.grid.frameHeight;
  }

  /** `slack` is how far, in pixels, a touch may miss a text and still pick it up. */
  beginStroke(p: Point, slack = 0): void {
    if (this.tool.value === 'hand') return;
    if (this.tool.value === 'text' && !this.grabText(p, slack)) return;
    this.base = readFrame(this.doc.sheet, this.doc.grid, this.frame.value);
    this.work = cloneRaster(this.base);
    this.start = this.last = p;
    this.extend(p);
  }

  moveStroke(p: Point): void {
    if (this.work && (p.x !== this.last.x || p.y !== this.last.y)) this.extend(p);
  }

  private extend(p: Point): void {
    const work = this.work!;
    const tool = this.tool.value;
    const size = this.size.value;
    const plot = mirrored(work, this.mirror.value, tool === 'eraser' ? TRANSPARENT : this.color.value);
    const restart = () => work.data.set(this.base!.data);
    switch (tool) {
      case 'pencil':
      case 'eraser':
        for (const q of linePoints(this.last, p)) stamp(q.x, q.y, size, plot);
        break;
      case 'line':
        restart();
        for (const q of linePoints(this.start, p)) stamp(q.x, q.y, size, plot);
        break;
      case 'rect':
      case 'ellipse':
        restart();
        (tool === 'rect' ? drawRect : drawEllipse)(work, boxFrom(this.start, p, this.equal.value), this.filled.value, size, plot);
        break;
      case 'text': {
        // Text ignores the mirror, which would make it unreadable.
        const held = this.held!;
        const { width, height } = this.drawText(held.item.text, held.item.font, held.item.size);
        const { frameWidth, frameHeight } = this.doc.grid;
        const hold = (n: number, length: number, room: number) => Math.max(1 - length, Math.min(room - 1, n)); // never fully outside
        held.item = { ...held.item, x: hold(p.x - held.grab.x, width, frameWidth), y: hold(p.y - held.grab.y, height, frameHeight) };
        const here = this.textsHere();
        const from = here.find((t) => t.id === held.item.id);
        // A tap only selects. Drawing the text again would undo anything painted over it.
        const next = from && from.x === held.item.x && from.y === held.item.y
          ? { frame: this.base!, texts: here } : relayText(this.base!, here, held.item.id, held.item, this.drawText);
        work.data.set(next.frame.data);
        held.texts = next.texts;
        break;
      }
      case 'picker':
        if (this.inside(p)) {
          const c = getPixel(work, p.x, p.y);
          if (c.a) this.setColor(c);
        }
        break;
      case 'fill': // waits for the finger to lift, so a pinch never fills by accident
      case 'hand':
        break;
    }
    this.last = p;
  }

  endStroke(): void {
    const { work, base, held } = this;
    if (!work || !base) return;
    const tool = this.tool.value;
    if (tool === 'fill' && this.inside(this.last))
      (this.connected.value ? floodFill : replaceColor)(work, this.last.x, this.last.y, this.color.value);
    this.work = this.base = this.held = null;
    if (sameRaster(work, base)) return;
    if (tool !== 'eraser' && (!held || held.isNew)) {
      this.recent.value = addRecent(this.recent.value, this.hex.value);
      this.write(RECENT, JSON.stringify(this.recent.value));
    }
    this.commitFrame(base, work, held ? this.withTextsHere(held.texts) : undefined);
    if (held) this.selectText(held.texts.find((t) => t.id === held.item.id) ?? null);
  }

  cancelStroke(): void { this.work = this.base = this.held = null; }

  private commitFrame(before: Raster, after: Raster, texts = this.doc.texts, merge?: string): void {
    const { x, y } = frameOrigin(this.doc.sheet.width, this.doc.grid, this.frame.value);
    this.history.push({ kind: 'patch', frame: this.frame.value, x, y, before, after, texts: { before: this.doc.texts, after: texts }, merge });
    paste(this.doc.sheet, after, x, y);
    this.doc = { ...this.doc, texts };
    this.touched();
  }

  // Text

  private textsHere(): TextItem[] { return this.doc.texts.filter((t) => t.frame === this.frame.value); }
  private withTextsHere(texts: TextItem[]): TextItem[] {
    return [...this.doc.texts.filter((t) => t.frame !== this.frame.value), ...texts];
  }

  /** Decides what a touch with the text tool does. False means it only let go of the selected text. */
  private grabText(p: Point, slack: number): boolean {
    const { text, font, size, color } = { text: this.text.value, font: this.font.value, size: this.textSize.value, color: this.color.value };
    const hit = textAt(this.doc.texts, this.frame.value, p, slack);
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
      item: { id: this.nextTextId++, frame: this.frame.value, text, font, size, color, x: 0, y: 0 },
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
      if (count !== this.doc.grid.count) this.playAll();
      this.editRun++;
      this.touched();
      if (this.activeText.value) this.showSettings(this.activeText.value);
    });
  }

  // Frames

  select(index: number): void {
    this.cancelStroke();
    this.frame.value = Math.max(0, Math.min(this.doc.grid.count - 1, index));
  }

  addFrame(copy: boolean): void {
    const frames = this.frames();
    const at = this.frame.value;
    const { frameWidth, frameHeight } = this.doc.grid;
    frames.splice(at + 1, 0, copy ? cloneRaster(frames[at]) : createRaster(frameWidth, frameHeight));
    const copies = copy ? this.textsHere().map((t) => ({ ...t, id: this.nextTextId++, frame: at + 1 })) : [];
    this.relist(frames, at + 1, (n) => (n > at ? n + 1 : n), copies);
  }

  deleteFrame(): void {
    const frames = this.frames();
    if (frames.length < 2) return;
    const at = this.frame.value;
    frames.splice(at, 1);
    this.relist(frames, Math.min(at, frames.length - 1), (n) => (n === at ? null : n > at ? n - 1 : n));
  }

  moveFrame(by: -1 | 1): void {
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
    const playing = this.playing.value.flatMap((n) => renumber(n) ?? []);
    batch(() => {
      const texts = this.doc.texts.flatMap((t) => {
        const frame = renumber(t.frame);
        return frame === null ? [] : { ...t, frame };
      });
      this.replaceDoc({ ...rebuild(this.doc.sheet, this.doc.grid, frames), texts: [...texts, ...extra] }, select);
      if (everything) this.playAll();
      else this.playing.value = playing;
    });
  }

  private replaceDoc(after: Doc, frame: number): void {
    const copy = (d: Doc): Doc => ({ ...d, sheet: cloneRaster(d.sheet) });
    batch(() => {
      this.history.push({ kind: 'state', frame, before: copy(this.doc), after: copy(after) });
      this.doc = after;
      this.frame.value = frame;
      this.touched();
    });
  }

  get grid(): Grid { return this.doc.grid; }

  // Preview

  playAll(): void { this.playing.value = Array.from({ length: this.doc.grid.count }, (_, i) => i); }

  /** Frames play in the order they were picked. */
  togglePlaying(n: number): void {
    const list = this.playing.value;
    this.playing.value = list.includes(n) ? list.filter((x) => x !== n) : [...list, n];
  }
}
