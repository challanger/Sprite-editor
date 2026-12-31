export interface Color { r: number; g: number; b: number; a: number }
/** h in degrees 0-360, s and v in 0-1. */
export interface Hsv { h: number; s: number; v: number }

export const TRANSPARENT: Color = { r: 0, g: 0, b: 0, a: 0 };

export function sameColor(x: Color, y: Color): boolean {
  // Two fully transparent pixels look the same whatever is stored under them.
  if (x.a === 0 && y.a === 0) return true;
  return x.r === y.r && x.g === y.g && x.b === y.b && x.a === y.a;
}

/** Accepts rgb, rgba, rrggbb and rrggbbaa, with or without a leading #. */
export function parseHex(text: string): Color | null {
  let hex = text.trim().replace(/^#/, '').toLowerCase();
  if (!/^[0-9a-f]+$/.test(hex)) return null;
  if (hex.length === 3 || hex.length === 4) hex = [...hex].map((c) => c + c).join('');
  if (hex.length === 6) hex += 'ff';
  if (hex.length !== 8) return null;
  const at = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  return { r: at(0), g: at(2), b: at(4), a: at(6) };
}

export function toHex(c: Color): string {
  const part = (n: number) => n.toString(16).padStart(2, '0');
  return `#${part(c.r)}${part(c.g)}${part(c.b)}${c.a === 255 ? '' : part(c.a)}`;
}

export function rgbToHsv({ r, g, b }: Pick<Color, 'r' | 'g' | 'b'>): Hsv {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return { h, s: max ? d / max : 0, v: max / 255 };
}

export function hsvToRgb({ h, s, v }: Hsv, a = 255): Color {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return { r: f(5), g: f(3), b: f(1), a };
}

/** Position on a colour wheel of radius 1: angle is hue, distance from the centre is saturation. */
export function wheelToHs(x: number, y: number): { h: number; s: number } {
  return { h: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360, s: Math.min(1, Math.hypot(x, y)) };
}

export function hsToWheel(h: number, s: number): { x: number; y: number } {
  const t = (h * Math.PI) / 180;
  return { x: Math.cos(t) * s, y: Math.sin(t) * s };
}
