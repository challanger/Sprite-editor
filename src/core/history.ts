import type { NamedAnimation } from './animation';
import type { Grid } from './grid';
import { paste, type Raster } from './raster';
import type { Selection } from './selection';
import type { TextItem } from './textLayer';
import { ONE, type Block } from './tiles';

/** `texts` are the ones that can still be edited. They last for the session and are never saved. `tiles` is true for a tile set. */
export interface Doc { sheet: Raster; grid: Grid; texts: TextItem[]; selection: Selection | null; animations: NamedAnimation[]; tiles: boolean }
interface Change<T> { before: T; after: T }
export type Entry =
  | { kind: 'patch'; frame: number; block?: Block; x: number; y: number; before: Raster; after: Raster; texts: Change<TextItem[]>; selection: Change<Selection | null>; animations: Change<NamedAnimation[]>; merge?: string }
  | { kind: 'state'; frame: number; block?: Block; before: Doc; after: Doc };

const sizeOf = (e: Entry) =>
  e.kind === 'patch' ? e.before.data.length * 2 : e.before.sheet.data.length + e.after.sheet.data.length;

/** Undo history, limited by memory rather than by number of steps, because phones run out first. */
export class History {
  private past: Entry[] = [];
  private future: Entry[] = [];
  constructor(private readonly maxBytes = 64 * 1024 * 1024) {}

  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }

  /** Steps with the same `merge` key in a row become one, so typing a word is one undo. */
  push(e: Entry): void {
    const top = this.past.at(-1);
    if (e.kind === 'patch' && e.merge && top?.kind === 'patch' && top.merge === e.merge && !this.future.length)
      e = { ...e, before: top.before, texts: { ...e.texts, before: top.texts.before }, selection: { ...e.selection, before: top.selection.before },
        animations: { ...e.animations, before: top.animations.before } };
    else this.past.push(e);
    this.past[this.past.length - 1] = e;
    this.future = [];
    let total = this.past.reduce((n, x) => n + sizeOf(x), 0);
    while (total > this.maxBytes && this.past.length > 1) total -= sizeOf(this.past.shift()!);
  }

  undo(doc: Doc): { doc: Doc; frame: number; block: Block } | null {
    const e = this.past.pop();
    if (!e) return null;
    this.future.push(e);
    return { doc: apply(doc, e, 'before'), frame: e.frame, block: e.block ?? ONE };
  }

  redo(doc: Doc): { doc: Doc; frame: number; block: Block } | null {
    const e = this.future.pop();
    if (!e) return null;
    this.past.push(e);
    return { doc: apply(doc, e, 'after'), frame: e.frame, block: e.block ?? ONE };
  }

  clear(): void { this.past = []; this.future = []; }
}

function apply(doc: Doc, e: Entry, side: 'before' | 'after'): Doc {
  if (e.kind === 'state') {
    // Patches write into the live sheet, so the stored copy must stay separate from it.
    const { sheet } = e[side];
    return { ...e[side], sheet: { ...sheet, data: sheet.data.slice() } };
  }
  paste(doc.sheet, e[side], e.x, e.y);
  return { ...doc, texts: e.texts[side], selection: e.selection[side], animations: e.animations[side] };
}
