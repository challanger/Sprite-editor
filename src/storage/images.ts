import { createRaster, type Raster } from '../core/raster';
import type { Rect } from '../core/selection';

const MAX_SIDE = 4096;

export async function decodeImage(blob: Blob): Promise<Raster> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error('This file could not be read as an image.'); });
    const { naturalWidth: width, naturalHeight: height } = img;
    if (!width || !height) throw new Error('This image has no pixel size. Try a PNG.');
    if (width > MAX_SIDE || height > MAX_SIDE)
      throw new Error(`This image is ${width} × ${height}. The largest this editor opens is ${MAX_SIDE} × ${MAX_SIDE}.`);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0);
    const out = createRaster(width, height);
    out.data.set(ctx.getImageData(0, 0, width, height).data);
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function toCanvas(r: Raster, canvas = document.createElement('canvas')): HTMLCanvasElement {
  if (canvas.width !== r.width) canvas.width = r.width;
  if (canvas.height !== r.height) canvas.height = r.height;
  canvas.getContext('2d')!.putImageData(new ImageData(r.data, r.width, r.height), 0, 0);
  return canvas;
}

/** Copies one area of the raster to a canvas that already holds the rest. */
export function updateCanvas(r: Raster, canvas: HTMLCanvasElement, { x, y, width, height }: Rect): void {
  canvas.getContext('2d')!.putImageData(new ImageData(r.data, r.width, r.height), 0, 0, x, y, width, height);
}

export function encodePng(r: Raster): Promise<Blob> {
  return new Promise((resolve, reject) =>
    toCanvas(r).toBlob((b) => (b ? resolve(b) : reject(new Error('The image could not be saved.'))), 'image/png'));
}
