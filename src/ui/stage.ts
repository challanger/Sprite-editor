import { effect } from '@preact/signals-core';
import type { Point } from '../core/draw';
import { readFrame } from '../core/grid';
import type { Raster } from '../core/raster';
import type { Rect } from '../core/selection';
import { fitView, keepVisible, pinch, toPixel, zoomAt, type View } from '../core/view';
import type { Editor } from '../state/editor';
import { toCanvas, updateCanvas } from '../storage/images';

const ZOOM_BAR = 44; // kept clear when fitting, so the buttons do not cover the drawing
const LOUPE = 96;
const REPEAT_ROOM = 1.5;
const LOUPE_PIXELS = 12;

/** Draws the current frame and turns touches, pen and mouse into strokes, panning and zooming. */
export class Stage {
  private view: View = { scale: 1, x: 0, y: 0 };
  private fitted = true;
  private pointers = new Map<number, Point>();
  private mode: 'idle' | 'draw' | 'pan' | 'pinch' | 'done' = 'idle';
  private touch = false;
  private hover: Point | null = null; // image pixel under the mouse or finger
  private queued = 0;
  // What the two canvases below hold, so that a large picture is not copied again on every redraw.
  private shown = '';
  private shownWork: Raster | null = null;
  private shownGhost = '';
  private readonly ctx: CanvasRenderingContext2D;
  private readonly frameCanvas = document.createElement('canvas');
  private readonly ghost = document.createElement('canvas');
  private readonly checker: CanvasPattern;
  private readonly cleanup: (() => void)[] = [];
  spaceHeld = false;
  onZoom: (scale: number) => void = () => {};

  constructor(private readonly canvas: HTMLCanvasElement, private readonly editor: Editor) {
    this.ctx = canvas.getContext('2d')!;
    const tile = document.createElement('canvas');
    tile.width = tile.height = 16;
    const t = tile.getContext('2d')!;
    t.fillStyle = '#e6e5ea';
    t.fillRect(0, 0, 16, 16);
    t.fillStyle = '#cdccd4';
    t.fillRect(0, 0, 8, 8);
    t.fillRect(8, 8, 8, 8);
    this.checker = this.ctx.createPattern(tile, 'repeat')!;

    const listen = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) => {
      canvas.addEventListener(type, fn, { passive: false });
      this.cleanup.push(() => canvas.removeEventListener(type, fn));
    };
    listen('pointerdown', this.down);
    listen('pointermove', this.move);
    listen('pointerup', (e) => this.up(e, false));
    listen('pointercancel', (e) => this.up(e, true));
    listen('pointerleave', () => { if (!this.pointers.size) { this.hover = null; this.redraw(); } });
    listen('contextmenu', (e) => e.preventDefault());
    listen('wheel', (e) => {
      e.preventDefault();
      if (e.ctrlKey || !e.shiftKey) this.zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.01 : 0.004)), this.at(e));
      else this.setView({ ...this.view, x: this.view.x - (e.deltaX || e.deltaY) });
    });

    const resize = new ResizeObserver(() => { if (this.fitted) this.fit(); else this.setView(this.view); });
    resize.observe(canvas);
    this.cleanup.push(() => resize.disconnect());

    let shown = '';
    this.cleanup.push(effect(() => {
      const e = editor;
      void [e.rev.value, e.frame.value, e.block.value, e.onion.value, e.repeat.value, e.mirror.value, e.tool.value, e.size.value, e.activeText.value, e.activeSelection.value];
      const now = `${e.fileName.value} ${e.area.width} ${e.area.height} ${this.repeats}`;
      if (now !== shown) { shown = now; this.fit(); }
      this.redraw();
    }));
  }

  destroy(): void {
    cancelAnimationFrame(this.queued);
    this.cleanup.forEach((f) => f());
  }

  private get image() { return this.editor.area; }
  private get screen() { return { width: this.canvas.clientWidth, height: this.canvas.clientHeight }; }

  private get repeats() { return this.editor.tiles.value && this.editor.repeat.value; }

  fit(): void {
    if (!this.screen.width) return;
    const { width, height } = this.screen;
    const screen = { width, height: height - ZOOM_BAR };
    const { image } = this;
    if (this.repeats) {
      // Leaves room for a good part of the copies around the tile.
      const { scale } = fitView({ width: image.width * REPEAT_ROOM, height: image.height * REPEAT_ROOM }, screen, 0);
      this.setView({ scale, x: (screen.width - image.width * scale) / 2, y: (screen.height - image.height * scale) / 2 });
    } else this.setView(fitView(image, screen));
    this.fitted = true;
  }

  zoom(factor: number, at: Point = { x: this.screen.width / 2, y: this.screen.height / 2 }): void {
    this.setView(zoomAt(this.view, at, factor));
  }

  private setView(v: View): void {
    this.view = keepVisible(v, this.image, this.screen);
    this.fitted = false;
    this.onZoom(this.view.scale);
    this.redraw();
  }

  private at(e: MouseEvent): Point {
    const box = this.canvas.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  }

  private down = (e: PointerEvent): void => {
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.(); // closes the phone keyboard
    this.canvas.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, this.at(e));
    this.touch = e.pointerType === 'touch';
    if (this.pointers.size === 2 && this.mode !== 'done') {
      this.editor.cancelStroke(); // the first finger was the start of a pinch, not a stroke
      this.mode = 'pinch';
    } else if (this.pointers.size === 1) {
      if (this.editor.tool.value === 'hand' || this.spaceHeld || e.button === 1) this.mode = 'pan';
      else if (e.button === 0) {
        this.mode = 'draw';
        this.hover = toPixel(this.view, this.at(e));
        // Half a fingertip, in image pixels, so small text can be picked up again.
        this.editor.beginStroke(this.hover, Math.min(6, Math.ceil((this.touch ? 14 : 4) / this.view.scale)));
      }
    }
    this.redraw();
  };

  private move = (e: PointerEvent): void => {
    const to = this.at(e);
    const from = this.pointers.get(e.pointerId);
    if (!from) {
      this.hover = e.pointerType === 'mouse' ? toPixel(this.view, to) : null;
      this.redraw();
      return;
    }
    if (this.mode === 'pinch') {
      const before = [...this.pointers.values()] as [Point, Point];
      this.pointers.set(e.pointerId, to);
      if (before.length === 2) this.setView(pinch(this.view, before, [...this.pointers.values()] as [Point, Point]));
      return;
    }
    this.pointers.set(e.pointerId, to);
    if (this.mode === 'pan') this.setView({ ...this.view, x: this.view.x + to.x - from.x, y: this.view.y + to.y - from.y });
    else if (this.mode === 'draw') {
      this.hover = toPixel(this.view, to);
      this.editor.moveStroke(this.hover);
      this.redraw();
    }
  };

  private up(e: PointerEvent, cancelled: boolean): void {
    if (!this.pointers.delete(e.pointerId)) return;
    if (this.mode === 'draw') {
      if (cancelled) this.editor.cancelStroke();
      else this.editor.endStroke();
    }
    // After a pinch, the finger still down must not start drawing.
    this.mode = this.pointers.size ? 'done' : 'idle';
    if (this.touch) this.hover = null;
    this.redraw();
  }

  redraw(): void {
    if (!this.queued) this.queued = requestAnimationFrame(() => { this.queued = 0; this.draw(); });
  }

  private draw(): void {
    const { ctx, canvas, editor, view } = this;
    const dpr = window.devicePixelRatio || 1;
    const { width: sw, height: sh } = this.screen;
    if (!sw || !sh) return;
    if (canvas.width !== Math.round(sw * dpr)) canvas.width = Math.round(sw * dpr);
    if (canvas.height !== Math.round(sh * dpr)) canvas.height = Math.round(sh * dpr);
    canvas.dataset.view = [view.scale, view.x, view.y].join(' '); // read by the UI tests to aim at a pixel
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, sw, sh);
    ctx.imageSmoothingEnabled = false;

    const { width, height } = this.image;
    const w = width * view.scale;
    const h = height * view.scale;
    // One checker square covers a whole number of pixels, so it lines up with the grid.
    const square = view.scale * Math.ceil(8 / view.scale);
    this.checker.setTransform(new DOMMatrix().translate(view.x, view.y).scale(square / 8));
    ctx.fillStyle = this.checker;
    const copies = this.repeats ? 1 : 0;
    ctx.fillRect(view.x - copies * w, view.y - copies * h, w * (1 + copies * 2), h * (1 + copies * 2));

    const n = editor.frame.value;
    if (editor.onion.value && !editor.doc.tiles && n > 0) {
      ctx.globalAlpha = 0.3;
      const key = `${editor.rev.value} ${n}`;
      if (key !== this.shownGhost) toCanvas(readFrame(editor.doc.sheet, editor.grid, n - 1), this.ghost);
      this.shownGhost = key;
      ctx.drawImage(this.ghost, view.x, view.y, w, h);
      ctx.globalAlpha = 1;
    }
    this.refresh();
    this.paste(view.x, view.y, w, h);

    if (view.scale >= 8) this.gridLines(w, h);
    this.tileLines(w, h);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.strokeRect(view.x - 0.5, view.y - 0.5, w + 1, h + 1);

    const mirror = editor.mirror.value;
    ctx.strokeStyle = '#ff4fa0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (mirror.x) { ctx.moveTo(view.x + w / 2, view.y - 8); ctx.lineTo(view.x + w / 2, view.y + h + 8); }
    if (mirror.y) { ctx.moveTo(view.x - 8, view.y + h / 2); ctx.lineTo(view.x + w + 8, view.y + h / 2); }
    ctx.stroke();

    const text = editor.textBox();
    if (text) this.outline(text, 4);
    const selected = editor.selectionBox();
    if (selected) this.outline(selected, 0);

    if (this.hover && editor.tool.value !== 'hand') {
      this.cursor(this.hover);
      if (this.touch && this.mode === 'draw') this.loupe(this.hover);
    }
  }

  /** Draws the frame, and its copies if it repeats. */
  private paste(x: number, y: number, w: number, h: number): void {
    const n = this.repeats ? 1 : 0;
    for (let row = -n; row <= n; row++) for (let column = -n; column <= n; column++) this.ctx.drawImage(this.frameCanvas, x + column * w, y + row * h, w, h);
  }

  /** Brings the frame's canvas up to date, copying only what a stroke touched since the last time. */
  private refresh(): void {
    const { editor } = this;
    const { work } = editor;
    const { frame, block } = editor.view;
    const key = `${editor.rev.value} ${frame} ${block.across} ${block.down}`;
    const dirty = editor.takeDirty();
    // A stroke starts out as a copy of the frame, so the canvas that holds the frame holds the stroke too.
    const follows = key === this.shown && (this.shownWork === null || this.shownWork === work);
    if (!follows) toCanvas(editor.current(), this.frameCanvas);
    else if (work && dirty) updateCanvas(work, this.frameCanvas, dirty);
    this.shown = key;
    this.shownWork = work;
  }

  private gridLines(w: number, h: number): void {
    const { ctx, view } = this;
    ctx.strokeStyle = 'rgba(40,40,60,.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.max(1, Math.floor(-view.x / view.scale)); x < this.image.width; x++) {
      const at = Math.round(view.x + x * view.scale) + 0.5;
      if (at > this.screen.width) break;
      ctx.moveTo(at, view.y);
      ctx.lineTo(at, view.y + h);
    }
    for (let y = Math.max(1, Math.floor(-view.y / view.scale)); y < this.image.height; y++) {
      const at = Math.round(view.y + y * view.scale) + 0.5;
      if (at > this.screen.height) break;
      ctx.moveTo(view.x, at);
      ctx.lineTo(view.x + w, at);
    }
    ctx.stroke();
  }

  /** Where one tile of an open block ends and the next begins. */
  private tileLines(w: number, h: number): void {
    const { ctx, view } = this;
    const { across, down } = this.editor.block.value;
    if (across * down === 1) return;
    ctx.beginPath();
    for (let n = 1; n < across; n++) { const x = Math.round(view.x + (w * n) / across) + 0.5; ctx.moveTo(x, view.y); ctx.lineTo(x, view.y + h); }
    for (let n = 1; n < down; n++) { const y = Math.round(view.y + (h * n) / down) + 0.5; ctx.moveTo(view.x, y); ctx.lineTo(view.x + w, y); }
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(20,20,26,.35)';
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,255,255,.85)';
    ctx.stroke();
  }

  private outline(t: Rect, room: number): void {
    const { ctx, view } = this;
    const box = [view.x + t.x * view.scale - room, view.y + t.y * view.scale - room, t.width * view.scale + room * 2, t.height * view.scale + room * 2] as const;
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255,255,255,.9)';
    ctx.strokeRect(...box);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#a3195b';
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(...box);
    ctx.setLineDash([]);
  }

  /** Outlines the pixels the next touch would change. */
  private cursor(p: Point): void {
    const { ctx, view, editor } = this;
    const brush = ['pencil', 'eraser', 'line'].includes(editor.tool.value) ? editor.size.value : 1;
    const o = Math.floor((brush - 1) / 2);
    const box = [view.x + (p.x - o) * view.scale, view.y + (p.y - o) * view.scale, brush * view.scale, brush * view.scale] as const;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,.6)';
    ctx.strokeRect(...box);
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#fff';
    ctx.strokeRect(...box);
  }

  /** A magnifier in the corner, because a finger covers the pixel it is drawing. */
  private loupe(p: Point): void {
    const { ctx } = this;
    const finger = [...this.pointers.values()][0];
    if (!finger) return;
    const left = finger.x < LOUPE + 60 && finger.y < LOUPE + 60 ? this.screen.width - LOUPE - 12 : 12;
    const cell = LOUPE / LOUPE_PIXELS;
    const x = left - (p.x + 0.5 - LOUPE_PIXELS / 2) * cell;
    const y = 12 - (p.y + 0.5 - LOUPE_PIXELS / 2) * cell;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(left, 12, LOUPE, LOUPE, 10);
    ctx.fillStyle = '#55555f';
    ctx.fill();
    ctx.clip();
    this.checker.setTransform(new DOMMatrix().translate(x, y));
    ctx.fillStyle = this.checker;
    const [w, h] = [this.image.width * cell, this.image.height * cell];
    const copies = this.repeats ? 1 : 0;
    ctx.fillRect(x - copies * w, y - copies * h, w * (1 + copies * 2), h * (1 + copies * 2));
    this.paste(x, y, w, h);
    ctx.restore();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(left, 12, LOUPE, LOUPE, 10);
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.strokeRect(left + (LOUPE - cell) / 2, 12 + (LOUPE - cell) / 2, cell, cell);
  }
}
