import { expect, test, type Page } from '@playwright/test';
import { PNG } from 'pngjs';
import { FakeGitHub } from '../fakeGitHub';
import { blank, drag, setHex, strip } from './helpers';

const JSON_FILE = JSON.stringify({
  anims: [{ key: 'walk', frameRate: 8, repeat: -1, frames: [0, 1].map((frame) => ({ key: 'hero', frame })) }],
  sheet: { frameWidth: 16, frameHeight: 16, margin: 0, spacing: 0 },
});

async function start(page: Page, files: Record<string, string | Buffer> = { 'assets/hero.png': strip(16, 4), 'assets/hero.json': JSON_FILE, 'gem.png': strip(8, 1) }) {
  const server = new FakeGitHub(files);
  await page.route('https://api.github.com/**', async (route) => {
    const r = route.request();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization', 'access-control-allow-methods': '*' };
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const reply = server.handle(r.method(), r.url(), await r.allHeaders(), r.postData());
    return route.fulfill({ status: reply.status, headers, contentType: 'application/json', body: reply.raw ?? JSON.stringify(reply.json) });
  });
  await page.goto('/');
  return server;
}

async function menu(page: Page, item: string) {
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: item, exact: true }).click();
}
async function connect(page: Page, token = 'github_pat_good') {
  await page.getByLabel('Token').fill(token);
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
}
async function openHero(page: Page) {
  await page.getByRole('button', { name: 'Open from GitHub' }).click(); // on the start screen
  await connect(page);
  await page.getByRole('button', { name: /hero\.png/ }).click();
  await page.getByRole('button', { name: 'Use these frames' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('hero.png');
}
const saveButton = (page: Page) => page.getByRole('button', { name: 'Save', exact: true });
const commit = (page: Page) => page.getByRole('dialog').getByRole('button', { name: 'Save to GitHub' });
const pixel = (file: Buffer, x: number, y: number) => {
  const png = PNG.sync.read(file);
  return png.data.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 3).toString('hex');
};

test('opens a sprite with its animations, and saves the drawing back as one commit', async ({ page }) => {
  const server = await start(page);
  await openHero(page);
  await setHex(page, '#00ff00');
  await drag(page, [0, 0]);
  await saveButton(page).click();
  await expect(page.getByLabel('Folder')).toHaveValue('assets');
  await commit(page).click();
  await expect(page.locator('.notice')).toHaveText('Saved hero.png to ann/game');
  expect(server.log()).toEqual(['Update hero.png', 'Start']);
  expect(pixel(server.file('assets/hero.png')!, 0, 0)).toBe('00ff00');
  expect(String(server.file('assets/hero.json'))).toBe(JSON_FILE); // untouched, as no animation changed
  await expect(page.getByLabel('not saved')).toHaveCount(0);

  // The place survives a closed tab, and so does the connection.
  await drag(page, [1, 0]);
  await page.waitForTimeout(600);
  await page.reload();
  await saveButton(page).click();
  await page.getByLabel('Note for the history').fill('Give the hero a hat');
  await commit(page).click();
  await expect(page.locator('.notice')).toHaveText('Saved hero.png to ann/game');
  expect(server.log()[0]).toBe('Give the hero a hat');
});

test('asks before it replaces a file that someone else changed', async ({ page }) => {
  const server = await start(page);
  await openHero(page);
  await setHex(page, '#00ff00');
  await drag(page, [0, 0]);
  const theirs = strip(16, 3);
  server.push({ 'assets/hero.png': theirs });
  await saveButton(page).click();
  await commit(page).click();
  await expect(page.getByRole('alert')).toContainText('assets/hero.png changed on GitHub since you opened it');
  expect(server.file('assets/hero.png')!.equals(theirs)).toBe(true);
  await page.getByLabel('File name').fill('hero-green');
  await commit(page).click();
  await expect(page.locator('.notice')).toHaveText('Saved hero-green.png and hero-green.json to ann/game');
  expect(pixel(server.file('assets/hero-green.png')!, 0, 0)).toBe('00ff00');
  expect(server.file('assets/hero.png')!.equals(theirs)).toBe(true);
});

test('saves a new sprite to another branch', async ({ page }) => {
  const server = await start(page);
  server.branches.set('art/new', server.branches.get('main')!);
  await blank(page, 16);
  await menu(page, 'Save to GitHub');
  await connect(page);
  await page.getByLabel('Branch').selectOption('art/new');
  await page.getByLabel('Folder').fill('assets/items');
  await page.getByLabel('File name').fill('coin');
  await commit(page).click();
  await expect(page.locator('.notice')).toHaveText('Saved coin.png to ann/game');
  expect(server.file('assets/items/coin.png', 'art/new')).toBeDefined();
  expect(server.file('assets/items/coin.png')).toBeUndefined();
});

test('explains a bad token, and forgets a good one on disconnect', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Open from GitHub' }).click(); // on the start screen
  await connect(page, 'wrong');
  await expect(page.getByRole('alert')).toContainText('no longer accepts this token');
  await connect(page);
  await expect(page.getByRole('group', { name: 'Sprites' }).getByRole('button')).toHaveCount(2);
  await page.getByRole('button', { name: 'Disconnect' }).click();
  await expect(page.getByLabel('Token')).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain('github_pat');
});

test('opens the image alone when the JSON beside it is something else, and keeps that file safe', async ({ page }) => {
  const atlas = '{"frames":{}}';
  const server = await start(page, { 'hero.png': strip(16, 4), 'hero.json': atlas });
  await openHero(page);
  await setHex(page, '#00ff00');
  await drag(page, [0, 0]);
  await saveButton(page).click();
  await commit(page).click();
  await expect(page.locator('.notice')).toHaveText('Saved hero.png to ann/game');
  expect(String(server.file('hero.json'))).toBe(atlas);
});
