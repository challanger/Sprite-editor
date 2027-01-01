import { expect, test, type Page } from '@playwright/test';
import { blank, drag, makePng, openPng, save, setHex } from './helpers';

/** Four by two tiles of 16 pixels. The last one is a white square with clear edges. */
const sheet = makePng(64, 32, (x, y) => {
  const n = Math.floor(y / 16) * 4 + Math.floor(x / 16);
  if (n < 7) return [0, 100 + n * 10, 0, 255];
  return x % 16 > 3 && x % 16 < 12 && y % 16 > 3 && y % 16 < 12 ? [255, 255, 255, 255] : null;
});
const green = (n: number) => [0, 100 + n * 10, 0, 255];
const white = [255, 255, 255, 255];

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await blank(page, 16);
  await openPng(page, 'forest-tiles.png', sheet);
  await page.getByRole('button', { name: 'Use these tiles' }).click();
  await page.getByRole('button', { name: 'Try tiles together' }).click();
});

const board = (page: Page) => page.getByLabel(/^Board,/);
const button = (page: Page, name: string) => page.getByRole('dialog').getByRole('button', { name, exact: true });
/** Chooses a tile by its column and row in the sheet. */
async function choose(page: Page, column: number, row: number) {
  const map = page.getByRole('dialog').getByRole('button', { name: /^Tile sheet/ });
  const tile = (await map.boundingBox())!.width / 4;
  await map.click({ position: { x: (column + 0.5) * tile, y: (row + 0.5) * tile } });
}
async function cell(page: Page, x: number, y: number) {
  const box = (await board(page).boundingBox())!;
  return { x: box.x + ((x + 0.5) * box.width) / 6, y: box.y + ((y + 0.5) * box.height) / 6 };
}
async function put(page: Page, ...cells: [number, number][]) {
  const spots = [];
  for (const [x, y] of cells) spots.push(await cell(page, x, y));
  await page.mouse.move(spots[0].x, spots[0].y);
  await page.mouse.down();
  for (const s of spots.slice(1)) await page.mouse.move(s.x, s.y);
  await page.mouse.up();
}
/** The colour in the middle of a cell, and the one near its corner. */
const look = (page: Page, x: number, y: number) => board(page).evaluate((el, [cx, cy]) => {
  const at = (dx: number) => [...(el as HTMLCanvasElement).getContext('2d')!.getImageData(cx * 16 + dx, cy * 16 + dx, 1, 1).data];
  return { middle: at(8), corner: at(1) };
}, [x, y]);

test('lays a background, puts tiles on top, and leaves the tile set alone', async ({ page }) => {
  await choose(page, 1, 0);
  await button(page, 'Fill all').click();
  await choose(page, 2, 0);
  await put(page, [0, 5], [5, 5]); // a path along the bottom, in one quick drag
  await expect.poll(() => look(page, 3, 5)).toEqual({ middle: green(2), corner: green(2) });
  expect((await look(page, 3, 4)).middle).toEqual(green(1));

  await button(page, 'On top').click();
  await choose(page, 3, 1);
  await put(page, [3, 5]);
  await expect.poll(() => look(page, 3, 5)).toEqual({ middle: white, corner: green(2) });
  await button(page, 'Take off').click();
  await put(page, [3, 5]);
  await expect.poll(() => look(page, 3, 5)).toEqual({ middle: green(2), corner: green(2) });
  await button(page, 'Undo on the board').click();
  await expect.poll(async () => (await look(page, 3, 5)).middle).toEqual(white);

  await button(page, 'Close').click();
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  const png = await save(page);
  expect([png.width, png.height, png.at(0, 0)]).toEqual([64, 32, '006400ff']);
});

test('shows a tile as it is now, and comes back after a reload', async ({ page }) => {
  await choose(page, 1, 0);
  await button(page, 'Fill all').click();
  await button(page, 'Edit tile 1').click();
  await expect(page.getByRole('button', { name: /^Choose tiles/ })).toContainText('Tile 1');
  await setHex(page, '#ff0000');
  await drag(page, [8, 8]);
  await page.getByRole('button', { name: 'Try tiles together' }).click();
  await expect.poll(() => look(page, 4, 2)).toEqual({ middle: [255, 0, 0, 255], corner: green(1) });
  await page.waitForTimeout(700); // the draft is written shortly after the last change
  await page.reload();
  await page.getByRole('button', { name: 'Try tiles together' }).click();
  await expect.poll(() => look(page, 4, 2)).toEqual({ middle: [255, 0, 0, 255], corner: green(1) });
});

test('puts down a block of tiles, also with the keyboard', async ({ page }) => {
  await button(page, 'Several tiles').click();
  await choose(page, 0, 0);
  await choose(page, 1, 1);
  await board(page).focus();
  for (const key of ['ArrowRight', 'ArrowRight', 'ArrowDown', 'Enter']) await page.keyboard.press(key);
  await expect.poll(async () => (await look(page, 1, 1)).middle).toEqual(green(0));
  expect((await look(page, 2, 2)).middle).toEqual(green(5));
});

test('fits the screen', async ({ page }) => {
  for (const [width, height] of [[360, 640], [844, 390], [1280, 720]]) {
    await button(page, 'Close').click();
    await page.setViewportSize({ width, height });
    await page.getByRole('button', { name: 'Try tiles together' }).click();
    await expect.poll(() => page.evaluate(() => {
      const box = document.querySelector('.board-grid')!.getBoundingClientRect();
      const around = document.querySelector('.board-screen')!.getBoundingClientRect();
      const dialog = document.querySelector('dialog')!;
      const tools = document.querySelector('.board-tools')!;
      return box.width > 130 && Math.abs(box.width - box.height) < 2 && box.height <= around.height + 1 && box.width <= around.width + 1 && dialog.scrollWidth <= dialog.clientWidth && tools.scrollWidth <= tools.clientWidth;
    }), { message: `${width}×${height}` }).toBe(true);
  }
});
