import { signal } from '@preact/signals-core';
import { infoName } from '../core/animationFile';
import type { Raster } from '../core/raster';
import { decodeImage, encodePng, toCanvas } from '../storage/images';
import { LocalFiles } from '../storage/localFiles';
import type { SpriteFile, SpriteSource } from '../storage/source';
import { Editor } from '../state/editor';
import { drawText } from './fonts';

let storage: Pick<Storage, 'getItem' | 'setItem'>;
try { storage = window.localStorage; } catch { storage = { getItem: () => null, setItem: () => {} }; }

export const editor = new Editor(storage, drawText);
export const source: SpriteSource = new LocalFiles();

export type Panel = 'menu' | 'new' | 'new-tiles' | 'tiles' | 'board' | 'color' | 'preview' | 'frame' | 'phaser' | 'swap' | 'github-open' | 'github-save';
export const panel = signal<Panel | null>(null);
export const notice = signal('');

/** What one cell of the open sheet is called. Call it where signals are read. */
export const cell = () => (editor.tiles.value ? 'tile' : 'frame');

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

const isJson = (f: SpriteFile) => /\.json$/i.test(f.name) || f.blob.type === 'application/json';

/** Opens an image, alone or with its JSON file. A JSON file by itself goes onto the sheet that is open. */
export async function openFiles(files: SpriteFile[]): Promise<void> {
  const image = files.find((f) => !isJson(f));
  const jsons = files.filter(isJson);
  // With several JSON files picked, only the one named after the image belongs to it.
  const json = (image && jsons.find((f) => f.name === infoName(image.name))) ?? (jsons.length === 1 ? jsons[0] : undefined);
  try {
    if (image) {
      editor.propose(image.name, await decodeImage(image.blob), await json?.blob.text());
      panel.value = null;
    } else if (json) {
      if (!editor.opened.value) throw new Error('This file holds only animations. Open it together with its image.');
      const n = editor.importAnimations(await json.blob.text());
      panel.value = wide.value ? null : 'preview';
      say(`Added ${n} ${n === 1 ? 'animation' : 'animations'} from ${json.name}`);
    }
  } catch (e) { report(e); }
}

export const openFile = async (): Promise<void> => openFiles(await source.open());

/** Saves the PNG and, if the sheet has named animations, the JSON file beside it. */
export async function saveFile(what: 'all' | 'json' = 'all'): Promise<void> {
  try {
    const name = `${editor.fileName.value.replace(/\.[^.]*$/, '') || 'sprite'}.png`;
    const rev = editor.rev.value;
    editor.fileName.value = name; // the JSON file refers to the image by name
    const files: SpriteFile[] = [];
    if (what === 'all') files.push({ name, blob: await encodePng(editor.doc.sheet) });
    if (editor.doc.animations.length) files.push({ name: infoName(name), blob: new Blob([editor.infoText()], { type: 'application/json' }) });
    const saved = await source.save(files);
    if (!saved.length) return;
    if (what === 'all' && saved.length === files.length) {
      editor.rememberFile();
      if (editor.rev.value === rev) editor.unsaved.value = false;
    }
    say(`Saved ${saved.join(' and ')}`);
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
