import type { NamedAnimation } from '../core/animation';
import type { Board } from '../core/board';
import type { Grid } from '../core/grid';
import type { Origin } from '../core/origin';
import type { Raster } from '../core/raster';

export interface Draft { sheet: Raster; grid: Grid; fileName: string; unsaved: boolean; animations?: NamedAnimation[]; origin?: Origin | null; tiles?: boolean; board?: Board }

function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('sprite-editor', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('draft');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('draft', mode);
      const request = run(tx.objectStore('draft'));
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onabort = tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
}

/** Keeps the current sprite across a closed tab. Failure only costs the draft, so callers may ignore it. */
export const saveDraft = (d: Draft) => store('readwrite', (s) => s.put(d, 'current'));
export const clearDraft = () => store('readwrite', (s) => s.delete('current'));
export const loadDraft = () => store<Draft | undefined>('readonly', (s) => s.get('current'));
