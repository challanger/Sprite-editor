import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import { PNG } from 'pngjs';

export type Rgba = [number, number, number, number];

export function makePng(width: number, height: number, at: (x: number, y: number) => Rgba | null): Buffer {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) png.data.set(at(x, y) ?? [0, 0, 0, 0], (y * width + x) * 4);
  return PNG.sync.write(png);
}

/** A strip of round red characters, one per frame. */
export const strip = (size: number, frames: number) => makePng(size * frames, size, (x, y) =>
  Math.hypot((x % size) + 0.5 - size / 2, y + 0.5 - size / 2) < size * 0.4 ? [220, 40, 40, 255] : null);

export async function openPng(page: Page, name: string, buffer: Buffer, json?: Buffer): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open image' }).click();
  await (await chooser).setFiles([
    { name, mimeType: 'image/png', buffer },
    ...(json ? [{ name: name.replace('.png', '.json'), mimeType: 'application/json', buffer: json }] : []),
  ]);
}

/** Starts a blank sprite, from the start screen or through the menu. */
export async function blank(page: Page, size: number, frames = 1): Promise<void> {
  const menu = page.getByRole('button', { name: 'Menu' });
  const create = page.getByRole('button', { name: 'New sprite' });
  await menu.or(create).waitFor();
  if (await menu.isVisible()) await menu.click();
  await create.click();
  await page.getByLabel('Width').fill(String(size));
  await page.getByLabel('Height').fill(String(size));
  await page.getByRole('spinbutton', { name: 'Frames' }).fill(String(frames));
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('group', { name: 'Frames', exact: true }).getByRole('button')).toHaveCount(frames);
}

/** Middle of an image pixel, in page coordinates. */
export async function spot(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const stage = page.locator('#stage');
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const [scale, left, top] = (await stage.getAttribute('data-view'))!.split(' ').map(Number);
  const box = (await stage.boundingBox())!;
  return { x: box.x + left + (x + 0.5) * scale, y: box.y + top + (y + 0.5) * scale };
}

export async function drag(page: Page, ...points: [number, number][]): Promise<void> {
  const spots = [];
  for (const [x, y] of points) spots.push(await spot(page, x, y));
  await page.mouse.move(spots[0].x, spots[0].y);
  await page.mouse.down();
  for (const s of spots.slice(1)) await page.mouse.move(s.x, s.y, { steps: 4 });
  await page.mouse.up();
}

export const tool = (page: Page, name: string) => page.getByRole('navigation', { name: 'Tools' }).getByRole('button', { name }).click();

/** Types a hex colour, opening the colour sheet first on a phone. */
export async function setHex(page: Page, hex: string): Promise<void> {
  const open = page.getByRole('button', { name: /Open the colour wheel/ });
  const phone = await open.isVisible();
  if (phone) await open.click();
  await page.getByLabel('Hex').fill(hex);
  await page.getByLabel('Hex').press('Enter');
  if (phone) await page.getByRole('button', { name: 'Close' }).click();
}

export async function save(page: Page): Promise<{ name: string; width: number; height: number; at: (x: number, y: number) => string }> {
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const file = await download;
  const png = PNG.sync.read(await readFile(await file.path()));
  return {
    name: file.suggestedFilename(), width: png.width, height: png.height,
    at: (x, y) => png.data.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 4).toString('hex'),
  };
}
export const CLEAR = '00000000';
