import { expect, test, type Page } from '@playwright/test';
import { blank, strip } from './helpers';

const title = (page: Page) => page.getByRole('heading', { level: 1 });
async function pick(page: Page, name: string, mimeType: string, buffer: Buffer) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open from this device' }).click();
  await (await chooser).setFiles({ name, mimeType, buffer });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(title(page)).toHaveText('Sprite editor');
});

test('a first visit asks for a sprite, and backing out returns to the question', async ({ page }) => {
  await expect(page.locator('#stage')).toHaveCount(0);
  await page.getByRole('button', { name: 'New sprite' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await pick(page, 'hero.png', 'image/png', strip(32, 4));
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.waitForTimeout(700); // long enough for a draft, which there should not be
  await page.reload();
  await expect(title(page)).toHaveText('Sprite editor');
});

test('opens a file from the device', async ({ page }) => {
  await pick(page, 'hero.png', 'image/png', strip(32, 4));
  await page.getByRole('button', { name: 'Use these frames' }).click();
  await expect(title(page)).toHaveText('hero.png');
  await expect(page.locator('#stage')).toHaveAttribute('data-view', /./);
});

test('explains a file it cannot start from', async ({ page }) => {
  await pick(page, 'hero.json', 'application/json', Buffer.from('{"anims":[]}'));
  await expect(page.locator('.notice')).toHaveText('This file holds only animations. Open it together with its image.');
  await pick(page, 'notes.png', 'image/png', Buffer.from('hello'));
  await expect(page.locator('.notice')).toHaveText('This file could not be read as an image.');
});

test('a new sprite comes back on the next visit', async ({ page }) => {
  await blank(page, 16);
  await page.waitForTimeout(700);
  await page.reload();
  await expect(title(page)).toHaveText('sprite.png');
});

test('fits the screen', async ({ page }) => {
  for (const [width, height] of [[360, 640], [844, 390], [1280, 720]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.locator('.start').evaluate((el) => Math.max(el.scrollWidth - innerWidth, el.scrollHeight - innerHeight)), { message: `${width}×${height}` }).toBeLessThanOrEqual(0);
  }
});
