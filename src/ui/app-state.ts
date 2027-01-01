import { signal } from '@preact/signals-core';
import type { Raster } from '../core/raster';
import { decodeImage, encodePng, toCanvas } from '../storage/images';
import { LocalFiles } from '../storage/localFiles';
import type { SpriteSource } from '../storage/source';
import { Editor } from '../state/editor';
import { drawText } from './fonts';

let storage: Pick<Storage, 'getItem' | 'setItem'>;
try { storage = window.localStorage; } catch { storage = { getItem: () => null, setItem: () => {} }; }

export const editor = new Editor(storage, drawText);
export const source: SpriteSource = new LocalFiles();

export type Panel = 'menu' | 'new' | 'color' | 'preview' | 'frame' | 'phaser' | 'swap';
export const panel = signal<Panel | null>(null);
export const notice = signal('');

const wideQuery = window.matchMedia('(min-width: 900px)');
export const wide = signal(wideQuery.matches);
wideQuery.addEventListener('change', () => { wide.value = wideQuery.matches; panel.value = null; });

let noticeTimer = 0;
export function say(text: string): void {
  notice.value = text;
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => { notice.value = ''; }, 5000);
}
const report = (e: unknown) => say(e instanceof Error ? e.message : 'Something went wrong. Please try again.');

export async function openBlob(name: string, blob: Blob): Promise<void> {
  try {
    editor.propose(name, await decodeImage(blob));
    panel.value = null;
  } catch (e) { report(e); }
}

export async function openFile(): Promise<void> {
  const file = await source.open();
  if (file) await openBlob(file.name, file.blob);
}

export async function saveFile(): Promise<void> {
  try {
    const name = `${editor.fileName.value.replace(/\.[^.]*$/, '') || 'sprite'}.png`;
    const rev = editor.rev.value;
    const saved = await source.save({ name, blob: await encodePng(editor.doc.sheet), size: editor.grid });
    if (!saved) return;
    editor.fileName.value = name;
    if (editor.rev.value === rev) editor.unsaved.value = false;
    say(`Saved ${name}`);
  } catch (e) { report(e); }
}

let cached: { sheet: Raster; rev: number; canvas: HTMLCanvasElement } | null = null;
/** The sheet as a canvas, shared by every thumbnail and refreshed only when the picture changed. */
export function sheetCanvas(): HTMLCanvasElement {
  const { sheet } = editor.doc;
  const rev = editor.rev.value;
  if (cached?.sheet !== sheet || cached.rev !== rev) cached = { sheet, rev, canvas: toCanvas(sheet, cached?.canvas) };
  return cached.canvas;
}
