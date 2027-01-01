import { expect, test, type Page } from '@playwright/test';
import { CLEAR, drag, makePng, openPng, save, setHex, blank, tool } from './helpers';

/** Four by three tiles of 16 pixels, each with its own shade of green. */
const sheet = makePng(64, 48, (x, y) => [0, 100 + (Math.floor(y / 16) * 4 + Math.floor(x / 16)) * 10, 0, 255]);
const now = (page: Page) => page.getByRole('button', { name: /^Choose tiles/ });

async function openTiles(page: Page): Promise<void> {
  await page.goto('/');
  await blank(page, 16);
  await openPng(page, 'forest-tiles.png', sheet);
  const dialog = page.getByRole('dialog', { name: 'Check the tiles' });
  await expect(dialog.getByRole('button', { name: 'Tile set' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('status')).toHaveText('12 tiles of 16 × 16, 4 across and 3 down');
  await dialog.getByRole('button', { name: 'Use these tiles' }).click();
  await expect(now(page)).toContainText('Tile 0');
}

/** Opens the sheet, on a phone in a dialog and on a desktop at the side. */
async function pickTile(page: Page, isMobile: boolean, column: number, row: number): Promise<void> {
  if (isMobile) await now(page).click();
  const map = page.getByRole('button', { name: /^Tile sheet/ });
  const box = (await map.boundingBox())!;
  const tile = box.width / 4;
  await map.click({ position: { x: (column + 0.5) * tile, y: (row + 0.5) * tile } });
}

test('opens a tile set, and a tap on the sheet picks the tile to draw on', async ({ page, isMobile }) => {
  await openTiles(page);
  await pickTile(page, isMobile, 1, 1);
  await expect(now(page)).toContainText('Tile 5');
  await expect(now(page)).toContainText('Row 2, column 2');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await setHex(page, '#ff0000');
  await drag(page, [3, 2]);
  const png = await save(page);
  expect([png.name, png.width, png.height]).toEqual(['forest-tiles.png', 64, 48]);
  expect([png.at(16 + 3, 16 + 2), png.at(3, 2), png.at(16 + 4, 16 + 2)]).toEqual(['ff0000ff', '006400ff', '009600ff']);
});

test('the arrow keys choose a tile', async ({ page, isMobile }) => {
  test.skip(isMobile, 'for a desktop keyboard');
  await openTiles(page);
  await page.getByRole('button', { name: /^Tile sheet/ }).focus();
  for (const key of ['ArrowDown', 'ArrowRight', 'ArrowDown', 'ArrowDown']) await page.keyboard.press(key);
  await expect(now(page)).toContainText('Tile 9');
});

test('draws across several tiles at once', async ({ page, isMobile }) => {
  await openTiles(page);
  if (isMobile) await now(page).click();
  const map = page.getByRole('button', { name: /^Tile sheet/ });
  const picker = page.locator('.tile-picker');
  await picker.getByRole('button', { name: 'Several tiles' }).click();
  const tile = (await map.boundingBox())!.width / 4;
  const tap = (column: number, row: number) => map.click({ position: { x: (column + 0.5) * tile, y: (row + 0.5) * tile } });
  await tap(2, 2);
  await expect(picker.getByRole('status')).toContainText('Now tap the opposite corner');
  await tap(1, 1);
  await expect(now(page)).toContainText('2 × 2 tiles');
  await expect(now(page)).toContainText('From tile 5');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await setHex(page, '#ff0000');
  await tool(page, 'Line');
  await drag(page, [8, 20], [24, 20]); // in the two lower tiles
  const png = await save(page);
  const red = 'ff0000ff';
  expect([23, 24, 31, 32, 40, 41].map((x) => png.at(x, 36) === red)).toEqual([false, true, true, true, true, false]);
  expect(png.at(24, 20)).toBe('009600ff');
});

test('Shift opens several tiles with a mouse or the arrow keys', async ({ page, isMobile }) => {
  test.skip(isMobile, 'for a desktop keyboard');
  await openTiles(page);
  const map = page.getByRole('button', { name: /^Tile sheet/ });
  const tile = (await map.boundingBox())!.width / 4;
  await map.click({ position: { x: tile * 2.5, y: tile * 1.5 }, modifiers: ['Shift'] });
  await expect(now(page)).toContainText('3 × 2 tiles');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(now(page)).toContainText('2 × 2 tiles');
});

test('repeats the tile around itself while it is drawn', async ({ page }) => {
  await openTiles(page);
  await setHex(page, '#ff0000');
  await drag(page, [8, 1]);
  // The same pixel in the copy below the tile.
  const below = () => page.evaluate(() => new Promise<number[]>((done) => requestAnimationFrame(() => requestAnimationFrame(() => {
    const c = document.querySelector<HTMLCanvasElement>('#stage')!;
    const [scale, x, y] = c.dataset.view!.split(' ').map(Number);
    const dpr = c.width / c.clientWidth;
    done([...c.getContext('2d')!.getImageData((x + 8.25 * scale) * dpr, (y + 17.25 * scale) * dpr, 1, 1).data]);
  }))));
  expect(await below()).toEqual([255, 0, 0, 255]);
  const repeat = page.getByRole('button', { name: 'Repeat the picture around itself' });
  await repeat.click();
  await expect(repeat).toHaveAttribute('aria-pressed', 'false');
  expect(await below()).toEqual([0, 0, 0, 0]);
});

test('adds tiles only as a row at the end, and offers nothing that renumbers them', async ({ page }) => {
  await openTiles(page);
  await page.getByRole('button', { name: 'Tile actions' }).click();
  const dialog = page.getByRole('dialog', { name: 'Tile 0' });
  for (const name of ['Delete', 'Duplicate', 'Move later', 'Add blank after']) await expect(dialog.getByRole('button', { name })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Add a row of tiles' }).click();
  await expect(now(page)).toContainText('Tile 12');
  const png = await save(page);
  expect([png.width, png.height, png.at(63, 47), png.at(0, 48)]).toEqual([64, 64, '00d200ff', CLEAR]);
});

test('a new tile set is still one after a reload, and has code for a Tiled map', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New tile set' }).click();
  await page.getByLabel('Columns').fill('4');
  await page.getByLabel('Rows').fill('2');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(now(page)).toBeVisible();
  await page.waitForTimeout(700); // the draft is written shortly after the last change
  await page.reload();
  await expect(now(page)).toContainText('Tile 0');
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Phaser code' }).click();
  await expect(page.locator('pre')).toContainText("map.addTilesetImage('tiles', 'tiles')");
});

test('everything fits the screen', async ({ page }) => {
  await openTiles(page);
  for (const [width, height] of [[360, 640], [844, 390], [1280, 720]]) {
    await page.setViewportSize({ width, height });
    await expect(async () => {
      const { overflow, stage } = await page.evaluate(() => ({
        overflow: [document.documentElement.scrollWidth - innerWidth, ...['.tools', '.frames'].map((s) => document.querySelector(s)!.getBoundingClientRect().bottom - innerHeight)],
        stage: document.querySelector('.stage')!.getBoundingClientRect().height,
      }));
      expect(Math.max(...overflow), `${width}×${height}`).toBeLessThanOrEqual(0);
      expect(stage, `${width}×${height}`).toBeGreaterThan(150);
    }).toPass({ timeout: 3000 });
  }
});
