import { parseHex, toHex } from './color';

const clean = (hex: string) => { const c = parseHex(hex); return c && toHex(c); };

export function addFavorite(list: string[], hex: string): string[] {
  const h = clean(hex);
  return !h || list.includes(h) ? list : [...list, h];
}

export const removeFavorite = (list: string[], hex: string) => list.filter((x) => x !== clean(hex));

/** Newest first, no repeats. */
export function addRecent(list: string[], hex: string, max = 12): string[] {
  const h = clean(hex);
  return h ? [h, ...list.filter((x) => x !== h)].slice(0, max) : list;
}

/** Reads a saved list. Anything damaged or unknown is dropped instead of breaking the app. */
export function readPalette(json: string | null): string[] | null {
  try {
    const v: unknown = JSON.parse(json ?? 'null');
    if (!Array.isArray(v)) return null;
    return [...new Set(v.flatMap((x) => (typeof x === 'string' && clean(x)) || []))];
  } catch {
    return null;
  }
}
