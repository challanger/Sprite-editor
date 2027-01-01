import { layout, singleFrame, type FrameSize, type Grid } from './grid';
import type { Raster } from './raster';

export interface Guess { grid: Grid; score: number; reason: string }

const MAX_FRAMES = 512;
const MIN_FRAME = 8;
const COMMON = new Set([8, 16, 24, 32, 48, 64, 96, 128, 256]);
/** [margin, spacing] pairs that packing tools commonly write. */
const GAPS: [number, number][] = [[0, 0], [0, 1], [1, 1], [1, 2], [0, 2], [2, 2], [2, 4]];

interface Analysis {
  mask: Uint8Array | null; // 1 where the picture has content; null when there is no background to tell apart
  seamX: Float64Array; // how strongly column x looks like the inside of a drawing, not a border
  seamY: Float64Array;
  uniformX: Uint8Array; // columns and rows of one flat colour
  uniformY: Uint8Array;
}

/**
 * Guesses how a sheet is divided, best guess first. The whole image as one frame is always in the list.
 * It looks for borders that no drawing crosses, cells that all hold something, and neighbours that
 * resemble each other, as frames of one animation do.
 */
export function guessFrames(sheet: Raster, fileName = '', maxFrames = MAX_FRAMES): Guess[] {
  const { width: W, height: H } = sheet;
  const guesses: Guess[] = [];
  const named = fromName(fileName, W, H, maxFrames);
  if (named) guesses.push({ grid: named, score: 1, reason: 'The file name gives this size' });

  const a = analyse(sheet);
  const candidates: { size: FrameSize; clean: number }[] = [];
  for (const [margin, spacing] of GAPS) {
    const widths = axisSizes(W, margin, spacing);
    const heights = axisSizes(H, margin, spacing);
    for (const frameWidth of widths) {
      const cx = cleanliness(a.seamX, a.uniformX, W, frameWidth, margin, spacing);
      if (cx < 0.75) continue;
      for (const frameHeight of heights) {
        const size = { frameWidth, frameHeight, margin, spacing };
        const { columns, rows } = layout(W, H, size);
        const n = columns * rows;
        if (n < 2 || n > maxFrames) continue;
        // With gaps, sizes are rarely odd: demand a familiar one before believing in the gap.
        if (spacing && (frameWidth % 8 || frameHeight % 8)) continue;
        const cy = cleanliness(a.seamY, a.uniformY, H, frameHeight, margin, spacing);
        if (cy >= 0.75) candidates.push({ size, clean: Math.min(cx, cy) });
      }
    }
  }

  for (const { size, clean } of candidates) {
    const { columns, rows } = layout(W, H, size);
    const n = columns * rows;
    const cells = a.mask ? compareCells(a.mask, W, size, columns, rows) : { filled: 1, alike: 0.5 };
    if (cells.filled < 0.5) continue;
    const { frameWidth: fw, frameHeight: fh } = size;
    const score = clean * 0.4 + cells.filled * 0.2 + cells.alike * 0.2
      + (fw === fh ? 0.1 : 0)
      + (fw % 8 === 0 && fh % 8 === 0 ? 0.04 : 0)
      + (COMMON.has(fw) && COMMON.has(fh) ? 0.04 : 0)
      + Math.min(0.3, 0.04 * Math.log2(n)) // two steps of a walk also look alike; prefer the smaller unit
      + (size.spacing ? 0.03 : 0);
    guesses.push({
      grid: { ...size, count: n },
      score: score,
      reason: !a.mask ? 'The picture changes sharply at these borders'
        : cells.alike > 0.6 ? 'Clear borders, and neighbouring frames look alike'
          : 'No drawing crosses these borders',
    });
  }

  const ratio = Math.max(W, H) / Math.min(W, H);
  guesses.push({
    grid: singleFrame(W, H),
    score: 0.6 + (ratio === 1 && W <= 64 ? 0.12 : 0) - (ratio >= 2 && Number.isInteger(ratio) ? 0.12 : 0),
    reason: candidates.length ? 'Treat the whole image as one picture' : 'No repeating borders found',
  });

  guesses.sort((x, y) => y.score - x.score);
  const seen = new Set<string>();
  const unique = guesses.filter(({ grid: g }) => {
    const key = [g.frameWidth, g.frameHeight, g.margin, g.spacing].join();
    return !seen.has(key) && seen.add(key);
  });
  const top = unique.slice(0, 4);
  const whole = unique.find((g) => g.grid.count === 1)!;
  if (!top.includes(whole)) top[top.length - 1] = whole;
  return top;
}

/** "hero_32x48.png" or "run-strip6.png". The numbers must divide the image, or they mean something else. */
function fromName(name: string, W: number, H: number, maxFrames: number): Grid | null {
  const size = /(?:^|[^0-9a-z])(\d{1,4})x(\d{1,4})(?![0-9])/i.exec(name);
  if (size) {
    const [fw, fh] = [Number(size[1]), Number(size[2])];
    if (fw && fh && W % fw === 0 && H % fh === 0 && (fw < W || fh < H) && (W * H) / (fw * fh) <= maxFrames)
      return { frameWidth: fw, frameHeight: fh, margin: 0, spacing: 0, count: (W * H) / (fw * fh) };
  }
  const strip = /strip[_-]?(\d{1,3})/i.exec(name);
  const n = strip ? Number(strip[1]) : 0;
  if (n > 1 && W % n === 0) return { frameWidth: W / n, frameHeight: H, margin: 0, spacing: 0, count: n };
  return null;
}

function axisSizes(length: number, margin: number, spacing: number): number[] {
  const out = new Set<number>();
  // Sheets with a margin may have it on both sides or only at the start.
  for (const room of margin ? [length - margin, length - 2 * margin] : [length]) {
    for (let n = 1; n <= 128; n++) {
      const size = (room - (n - 1) * spacing) / n;
      if (size < MIN_FRAME) break;
      if (Number.isInteger(size)) out.add(size);
    }
  }
  return [...out];
}

/** 1 when every border between frames is clear, 0 when borders look like any other column. */
function cleanliness(seam: Float64Array, uniform: Uint8Array, length: number, size: number, margin: number, spacing: number): number {
  let sum = 0;
  let borders = 0;
  for (let m = 0; m < margin; m++) if (!uniform[m]) return 0;
  for (let at = margin + size; at + spacing + size <= length; at += size + spacing) {
    if (spacing) {
      for (let s = 0; s < spacing; s++) if (!uniform[at + s]) return 0;
    } else sum += seam[at];
    borders++;
  }
  return borders ? 1 - Math.min(1, sum / borders) : 1;
}

function analyse({ width: W, height: H, data }: Raster): Analysis {
  const px = new Uint32Array(data.buffer, data.byteOffset, W * H);
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] === 0) clear++;
  const corners = [px[0], px[W - 1], px[(H - 1) * W], px[H * W - 1]];
  const flat = corners.find((c) => corners.filter((d) => d === c).length >= 3);
  let mask: Uint8Array | null = null;
  if (clear > 0 || flat !== undefined) {
    mask = new Uint8Array(W * H);
    for (let i = 0; i < mask.length; i++) mask[i] = clear > 0 ? +(data[i * 4 + 3] !== 0) : +(px[i] !== flat);
  }
  const uniformX = new Uint8Array(W).fill(1);
  const uniformY = new Uint8Array(H).fill(1);
  const seamX = new Float64Array(W);
  const seamY = new Float64Array(H);
  const diff = (i: number, j: number) =>
    Math.abs(data[i * 4] - data[j * 4]) + Math.abs(data[i * 4 + 1] - data[j * 4 + 1]) + Math.abs(data[i * 4 + 2] - data[j * 4 + 2]);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (px[i] !== px[x]) uniformX[x] = 0;
      if (px[i] !== px[y * W]) uniformY[y] = 0;
      if (x) seamX[x] += mask ? mask[i] & mask[i - 1] : diff(i, i - 1);
      if (y) seamY[y] += mask ? mask[i] & mask[i - W] : diff(i, i - W);
    }
  }
  for (const seam of [seamX, seamY]) {
    const mean = seam.reduce((a, b) => a + b, 0) / Math.max(1, seam.length - 1);
    for (let i = 0; i < seam.length; i++) {
      const relative = mean ? seam[i] / mean : mask ? 0 : 1;
      // With a background, a border is where little continues across. Without one, it is where colour jumps.
      seam[i] = mask ? relative : Math.max(0, 1 - Math.max(0, relative - 1));
    }
  }
  return { mask, seamX, seamY, uniformX, uniformY };
}

function compareCells(mask: Uint8Array, W: number, g: FrameSize, columns: number, rows: number) {
  const { frameWidth: fw, frameHeight: fh, margin, spacing } = g;
  const step = Math.max(1, Math.floor(Math.sqrt((columns * rows * fw * fh) / 250_000)));
  let filled = 0;
  let overlap = 0;
  let pairs = 0;
  let lastFilled = -1;
  for (let n = 0; n < columns * rows; n++) {
    const at = (cell: number) => (margin + Math.floor(cell / columns) * (fh + spacing)) * W + margin + (cell % columns) * (fw + spacing);
    const here = at(n);
    const before = n ? at(n - 1) : here;
    let any = 0;
    let both = 0;
    let either = 0;
    for (let y = 0; y < fh; y += step) {
      for (let x = 0; x < fw; x += step) {
        const a = mask[here + y * W + x];
        const b = mask[before + y * W + x];
        any |= a;
        both += a & b;
        either += a | b;
      }
    }
    if (any) {
      filled++;
      if (n && lastFilled === n - 1) { overlap += both / either; pairs++; }
      lastFilled = n;
    }
  }
  // Blank cells after the last frame are normal padding, so they count as half.
  const total = lastFilled + 1 + (columns * rows - lastFilled - 1) / 2;
  return { filled: filled / total, alike: pairs ? overlap / pairs : 0 };
}
