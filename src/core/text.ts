import type { Point } from './draw';
import type { TextShape } from './textLayer';

export type BitmapFont = 'small' | 'regular';
/** The built-in bitmap fonts, or the id of one the interface provides. */
export type FontName = BitmapFont | (string & {});

// Printable ASCII, five columns per letter, one byte per column, lowest bit at the top.
const REGULAR =
  '000000000000005f00000007000700147f147f14242a7f2a12231308646236495620500008070300001c2241000041221c00' +
  '2a1c7f1c2a08083e080800807030000808080808000060600020100804023e5149453e00427f400072494949462141494d33' +
  '1814127f1027454545393c4a49493141211109073649494936464949291e0000140000004034000000081422411414141414' +
  '004122140802015909063e415d594e7c1211127c7f494949363e414141227f4141413e7f494949417f090909013e41415173' +
  '7f0808087f00417f41002040413f017f081422417f404040407f021c027f7f0408107f3e4141413e7f090909063e4151215e' +
  '7f09192946264949493203017f01033f4040403f1f2040201f3f4038403f631408146303047804036159494d43007f414141' +
  '0204081020004141417f04020102044040404040000307080020545478407f284444383844444428384444287f3854545418' +
  '00087e090218a4a49c787f0804047800447d40002040403d007f1028440000417f40007c047804787c080404783844444438' +
  'fc1824241818242418fc7c08040408485454542404043f44243c4040207c1c2040201c3c4030403c44281028444c9090907c' +
  '4464544c440008364100000077000000413608000201020402';

// Capitals, digits and common signs, three columns by five rows, written row by row.
const SMALL: Record<string, string> = {
  'A': '010101111101101',
  'B': '110101110101110',
  'C': '011100100100011',
  'D': '110101101101110',
  'E': '111100110100111',
  'F': '111100110100100',
  'G': '011100101101011',
  'H': '101101111101101',
  'I': '111010010010111',
  'J': '001001001101010',
  'K': '101101110101101',
  'L': '100100100100111',
  'M': '101111111101101',
  'N': '110101101101101',
  'O': '010101101101010',
  'P': '110101110100100',
  'Q': '010101101111011',
  'R': '110101110101101',
  'S': '011100010001110',
  'T': '111010010010010',
  'U': '101101101101111',
  'V': '101101101101010',
  'W': '101101111111101',
  'X': '101101010101101',
  'Y': '101101010010010',
  'Z': '111001010100111',
  '0': '111101101101111',
  '1': '010110010010111',
  '2': '110001010100111',
  '3': '110001010001110',
  '4': '101101111001001',
  '5': '111100110001110',
  '6': '011100111101111',
  '7': '111001010010010',
  '8': '111101111101111',
  '9': '111101111001110',
  ' ': '000000000000000',
  '.': '000000000000010',
  ',': '000000000010100',
  '!': '010010010000010',
  '?': '110001010000010',
  ':': '000010000010000',
  '-': '000000111000000',
  '+': '000010111010000',
  '/': '001001010100100',
  '\'': '010010000000000',
  '"': '101101000000000',
  '(': '001010010010001',
  ')': '100010010010100',
  '%': '101001010100101',
  '=': '000111000111000',
  '*': '101010101000000',
  '#': '101111101111101',
  '<': '001010100010001',
  '>': '100010001010100',
  '_': '000000000000111',
};

const HEIGHT: Record<BitmapFont, number> = { small: 5, regular: 8 }; // regular: 7 rows and 1 for tails such as "g"
const WIDTH: Record<BitmapFont, number> = { small: 3, regular: 5 };

function glyph(char: string, font: BitmapFont): Point[] {
  const out: Point[] = [];
  if (font === 'small') {
    const bits = SMALL[char.toUpperCase()] ?? SMALL['?'];
    for (let i = 0; i < 15; i++) if (bits[i] === '1') out.push({ x: i % 3, y: Math.floor(i / 3) });
    return out;
  }
  const code = char.charCodeAt(0);
  const at = (code >= 32 && code < 127 ? code - 32 : 31) * 10; // 31 is "?"
  for (let x = 0; x < 5; x++) {
    const column = parseInt(REGULAR.slice(at + x * 2, at + x * 2 + 2), 16);
    for (let y = 0; y < 8; y++) if (column & (1 << y)) out.push({ x, y });
  }
  return out;
}

/** One letter at its natural size. `width` includes the gap to the next letter. */
export type Glyph = TextShape;

/**
 * Sets a line of pixel letters at any scale of 1 or more. Rows and columns are repeated, never dropped, so an
 * in-between scale gives uneven strokes but no holes. Each letter is scaled by itself, so it looks the same
 * wherever it stands in the word. Whole scales come out exact.
 */
export function setLetters(letters: Glyph[], scale: number, gap: number): TextShape {
  const points: Point[] = [];
  const start = (n: number) => Math.round(n * scale);
  let left = 0;
  let right = 0;
  for (const { width, points: dots } of letters) {
    for (const p of dots)
      for (let y = start(p.y); y < start(p.y + 1); y++)
        for (let x = start(p.x); x < start(p.x + 1); x++) points.push({ x: left + x, y });
    right = left + start(width - gap);
    left += start(width);
  }
  return { width: right, height: Math.round((letters[0]?.height ?? 0) * scale), points };
}

/** The height at which each built-in font was drawn. */
export const BITMAP_HEIGHT = HEIGHT;

/** Built-in fonts at any height from their own upwards. Bitmap letters stay sharp at sprite sizes. */
export function bitmapText(text: string, font: FontName, size: number): TextShape {
  const name: BitmapFont = font === 'small' ? 'small' : 'regular';
  const letters = [...text].map((char) => ({ width: WIDTH[name] + 1, height: HEIGHT[name], points: glyph(char, name) }));
  return setLetters(letters, Math.max(1, size / HEIGHT[name]), 1);
}
