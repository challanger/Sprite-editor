import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { blank, CLEAR, drag, makePng, openPng, save, setHex, spot, strip, tool } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await blank(page, 32, 6);
  await expect(page.locator('#stage')).toHaveAttribute('data-view', /./);
});

const frames = (page: import('@playwright/test').Page) => page.getByRole('group', { name: 'Frames', exact: true }).getByRole('button');

test('opens a sheet: shows the guess, waits for approval, then loads the frames', async ({ page }) => {
  await openPng(page, 'hero.png', strip(32, 4));
  const dialog = page.getByRole('dialog', { name: 'Check the frames' });
  await expect(dialog.getByRole('status')).toHaveText('4 frames of 32 × 32, 4 across and 1 down');
  await expect(page.getByRole('heading', { name: 'sprite.png' })).toBeAttached();
  await dialog.getByRole('button', { name: 'Use these frames' }).click();
  await expect(frames(page)).toHaveCount(4);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('hero.png');
});

test('takes a custom size, and explains one that cannot work', async ({ page }) => {
  await openPng(page, 'hero.png', strip(32, 4));
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Frame width').fill('999');
  await expect(dialog.getByRole('status')).toContainText('does not fit');
  await expect(dialog.locator('.primary')).toBeDisabled();
  await dialog.getByLabel('Frame width').fill('16');
  await dialog.getByLabel('Frame height').fill('16');
  await dialog.getByRole('button', { name: 'Use these frames' }).click();
  await expect(frames(page)).toHaveCount(16);
});

test('recognises a single picture, and cancel keeps the current sprite', async ({ page }) => {
  await openPng(page, 'gem.png', strip(48, 1));
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('One frame, the whole picture');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('sprite.png');
});

test('a file that is not an image gives a message', async ({ page }) => {
  await openPng(page, 'notes.png', Buffer.from('hello'));
  await expect(page.locator('.notice')).toHaveText('This file could not be read as an image.');
});

test('draws, erases, undoes and saves the right pixels', async ({ page }) => {
  await blank(page, 16);
  await setHex(page, '#ff8800');
  await drag(page, [2, 2], [6, 2]);
  await drag(page, [9, 9]);
  await tool(page, 'Eraser');
  await drag(page, [4, 2]);
  let png = await save(page);
  expect(png.name).toBe('sprite.png');
  expect([png.width, png.height]).toEqual([16, 16]);
  expect([2, 3, 4, 5, 6, 7].map((x) => png.at(x, 2))).toEqual(['ff8800ff', 'ff8800ff', CLEAR, 'ff8800ff', 'ff8800ff', CLEAR]);
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  png = await save(page);
  expect(png.at(4, 2)).toBe('ff8800ff');
  expect(png.at(9, 9)).toBe(CLEAR);
  await page.getByRole('button', { name: 'Redo' }).click();
  expect((await save(page)).at(9, 9)).toBe('ff8800ff');
});

test('line, box, circle, fill and text', async ({ page }) => {
  await blank(page, 32);
  await setHex(page, '#f00');
  await tool(page, 'Line');
  await drag(page, [0, 0], [5, 5]);
  await tool(page, 'Box');
  await drag(page, [10, 2], [16, 8]);
  await tool(page, 'Circle');
  await drag(page, [20, 2], [28, 10]);
  await setHex(page, '#00f');
  await tool(page, 'Fill');
  await drag(page, [13, 5]);
  await tool(page, 'Text');
  await page.getByLabel('Text to add').fill('I');
  await drag(page, [8, 24]);
  const png = await save(page);
  const [red, blue] = ['ff0000ff', '0000ffff'];
  expect(png.at(3, 3)).toBe(red);
  expect(png.at(10, 5)).toBe(red);
  expect(png.at(13, 5)).toBe(blue);
  expect(png.at(9, 5)).toBe(CLEAR);
  expect(png.at(24, 2)).toBe(red);
  expect(png.at(24, 6)).toBe(CLEAR);
  expect(png.at(8, 24)).toBe(blue);
});

test('text can be restyled, edited, moved and deleted after it is placed', async ({ page }) => {
  await blank(page, 64);
  await setHex(page, '#ff0000');
  await tool(page, 'Text');
  await page.getByLabel('Text to add').fill('I');
  await drag(page, [20, 20]);
  const inked = async () => {
    const png = await save(page);
    const spots: [number, number][] = [];
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (png.at(x, y) !== CLEAR) spots.push([x, y]);
    const [xs, ys] = [spots.map((s) => s[0]), spots.map((s) => s[1])];
    return { n: spots.length, left: Math.min(...xs), top: Math.min(...ys), height: Math.max(...ys) - Math.min(...ys) + 1, colors: [...new Set(spots.map(([x, y]) => png.at(x, y)))] };
  };
  const first = await inked();
  expect(first).toMatchObject({ height: 7, colors: ['ff0000ff'] });

  await page.getByLabel('Font', { exact: true }).selectOption('Arcade');
  await page.getByLabel('Font size').selectOption('8');
  const small = await inked();
  await page.getByLabel('Font size').selectOption('24');
  const large = await inked();
  expect(large.height).toBe(21);
  expect(large.n).toBe(small.n * 9); // a pixel font grows in whole pixels, with no smoothing or fake bold
  await page.getByLabel('Font', { exact: true }).selectOption('Smooth sans');
  await page.getByLabel('Font size').selectOption('15');
  await page.getByLabel('Edit the selected text').fill('Go');
  await setHex(page, '#0000ff');
  const styled = await inked();
  expect(styled.colors).toEqual(['0000ffff']);

  await page.getByRole('button', { name: 'Done' }).click();
  await tool(page, 'Pencil'); // other tools do not end the text
  await tool(page, 'Text');
  await drag(page, [22, 26], [32, 36]);
  expect(await inked()).toEqual({ ...styled, left: styled.left + 10, top: styled.top + 10 });
  await expect(page.getByLabel('Edit the selected text')).toHaveValue('Go');
  await page.getByRole('button', { name: 'Delete text' }).click();
  expect((await inked()).n).toBe(0);

  await page.getByRole('button', { name: 'Undo' }).click();
  await page.waitForTimeout(700);
  await page.reload(); // a new session keeps the picture but not the editable text
  await tool(page, 'Text');
  await expect(page.getByText('Tap a text to edit or move it')).toHaveCount(0);
  expect((await inked()).n).toBe(styled.n);
});

test('selects a part, moves it, and copies it to another frame', async ({ page }) => {
  await blank(page, 16, 2);
  await setHex(page, '#ff0000');
  await tool(page, 'Box');
  await page.getByRole('button', { name: 'Filled' }).click();
  await drag(page, [2, 2], [4, 4]);
  await tool(page, 'Select');
  await drag(page, [1, 1], [5, 5]);
  await drag(page, [3, 3], [9, 8]);
  const red = 'ff0000ff';
  let png = await save(page);
  expect([png.at(3, 3), png.at(8, 7), png.at(10, 9), png.at(7, 7)]).toEqual([CLEAR, red, red, CLEAR]);

  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await frames(page).nth(1).click();
  await page.getByRole('button', { name: 'Paste' }).click();
  await page.getByRole('button', { name: 'Deselect' }).click();
  png = await save(page);
  expect([png.at(8, 7), png.at(16 + 8, 7), png.at(16 + 10, 9)]).toEqual([red, red, red]);

  await page.getByRole('button', { name: 'Select all' }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  png = await save(page);
  expect([png.at(8, 7), png.at(16 + 8, 7)]).toEqual([red, CLEAR]);
});

test('keyboard shortcuts work on a selection', async ({ page, isMobile }) => {
  test.skip(isMobile, 'for a desktop keyboard');
  await blank(page, 16);
  await setHex(page, '#ff0000');
  await drag(page, [2, 2]);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await page.keyboard.press('ArrowDown');
  let png = await save(page);
  expect([png.at(2, 2), png.at(3, 2), png.at(3, 3)]).toEqual([CLEAR, 'ff0000ff', 'ff0000ff']);
  await page.keyboard.press('Delete');
  png = await save(page);
  expect([png.at(3, 2), png.at(3, 3)]).toEqual(['ff0000ff', CLEAR]);
});

test('swaps a colour in every frame, with a preview before it happens', async ({ page }) => {
  await openPng(page, 'hero.png', strip(32, 4));
  await page.getByRole('button', { name: 'Use these frames' }).click();
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Swap a colour' }).click();
  const dialog = page.getByRole('dialog', { name: 'Swap a colour' });
  await dialog.getByRole('button', { name: 'Replace #dc2828' }).click();
  const apply = dialog.getByRole('button', { name: 'Swap in all frames' });
  await dialog.getByLabel('Hex').fill('#dc2828');
  await dialog.getByLabel('Hex').press('Enter');
  await expect(apply).toBeDisabled(); // nothing to do yet
  await dialog.getByLabel('Hex').fill('#2850dc');
  await dialog.getByLabel('Hex').press('Enter');
  const middle = (name: string) => dialog.getByLabel(name).evaluate((el) => {
    const c = el as HTMLCanvasElement;
    return [...c.getContext('2d')!.getImageData(c.width / 2, c.height / 2, 1, 1).data];
  });
  expect(await middle('Frame before the swap')).toEqual([220, 40, 40, 255]);
  expect(await middle('Frame after the swap')).toEqual([40, 80, 220, 255]);
  await apply.click();
  await expect(dialog.getByRole('status')).toHaveText('Swapped in 4 frames.');
  await dialog.getByRole('button', { name: 'Undo' }).click();
  await expect(dialog.getByRole('button', { name: 'Replace #dc2828' })).toHaveAttribute('aria-pressed', 'true');
  await apply.click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  const png = await save(page);
  expect([0, 1, 2, 3].map((n) => png.at(n * 32 + 16, 16))).toEqual(Array(4).fill('2850dcff'));
  expect(png.at(0, 0)).toBe(CLEAR);
});

test('every font offers every whole size, and keeps the size when the font changes', async ({ page }) => {
  await tool(page, 'Text');
  const [font, size] = [page.getByLabel('Font', { exact: true }), page.getByLabel('Font size')];
  const labels = await font.locator('option').allInnerTexts();
  expect(labels).toHaveLength(7);
  for (const label of labels) {
    await font.selectOption(label);
    const sizes = await size.locator('option').evaluateAll((all) => all.map((o) => Number((o as HTMLOptionElement).value)));
    expect(sizes[0], label).toBeLessThanOrEqual(8);
    expect(sizes, label).toEqual(Array.from({ length: 97 - sizes[0] }, (_, i) => sizes[0] + i));
  }
  await size.selectOption('13');
  await font.selectOption('Arcade');
  await expect(size).toHaveValue('13');
});

test('fill can recolour every matching pixel', async ({ page }) => {
  await openPng(page, 'dots.png', makePng(16, 16, (x, y) => (y === 4 && x % 4 === 0 ? [255, 0, 0, 255] : null)));
  await page.getByRole('dialog').getByRole('button', { name: /Single picture/ }).click();
  await page.getByRole('button', { name: 'Use as one picture' }).click();
  await setHex(page, '#00ff00');
  await tool(page, 'Fill');
  await page.getByRole('button', { name: 'Every matching pixel' }).click();
  await drag(page, [4, 4]);
  const png = await save(page);
  expect([0, 4, 8, 12].map((x) => png.at(x, 4))).toEqual(Array(4).fill('00ff00ff'));
  expect(png.at(1, 4)).toBe(CLEAR);
});

test('the colour wheel, and favourites that survive a reload', async ({ page, isMobile }) => {
  if (isMobile) await page.getByRole('button', { name: /Open the colour wheel/ }).click();
  await page.getByLabel('Hex').fill('#00000');
  await page.getByLabel('Hex').press('Enter');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByLabel('Hex').fill('#ffffff');
  await page.getByLabel('Hex').press('Enter');
  const wheel = (await page.getByRole('slider', { name: 'Colour wheel' }).boundingBox())!;
  await page.mouse.click(wheel.x + wheel.width - 2, wheel.y + wheel.height / 2);
  await expect(page.getByLabel('Hex')).toHaveValue(/^#ff0[0-9a-f]0[0-9a-f]$/);
  const hex = await page.getByLabel('Hex').inputValue();
  await page.getByRole('button', { name: 'Save current colour to favourites' }).last().click();
  await page.waitForTimeout(700); // for the draft, so that the reload does not land on the start screen
  await page.reload();
  if (isMobile) await page.getByRole('button', { name: /Open the colour wheel/ }).click();
  const favorites = page.getByRole('group', { name: 'Favourite colours' });
  await expect(favorites.getByRole('button', { name: hex })).toBeVisible();
  await page.getByRole('button', { name: 'Remove…' }).click();
  await favorites.getByRole('button', { name: hex }).click();
  await expect(favorites.getByRole('button', { name: hex })).toHaveCount(0);
});

test('work in progress survives a reload', async ({ page }) => {
  await blank(page, 16);
  await setHex(page, '#123456');
  await drag(page, [3, 3]);
  await page.waitForTimeout(700); // the draft is written shortly after the last change
  await page.reload();
  await expect(frames(page)).toHaveCount(1);
  expect((await save(page)).at(3, 3)).toBe('123456ff');
});

test('zooms with the buttons and still draws where you touch', async ({ page }) => {
  await blank(page, 32);
  const level = page.getByLabel('Zoom level');
  const before = parseInt(await level.innerText());
  await page.getByRole('button', { name: 'Zoom in' }).click();
  expect(parseInt(await level.innerText())).toBeGreaterThan(before);
  await setHex(page, '#0000ff');
  await drag(page, [16, 16]);
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await page.getByRole('button', { name: 'Zoom out' }).click();
  expect(parseInt(await level.innerText())).toBeLessThan(before);
  await page.getByRole('button', { name: 'Fit to screen' }).click();
  await expect(level).toHaveText(`${before}%`);
  expect((await save(page)).at(16, 16)).toBe('0000ffff');
});

test('two fingers zoom without leaving a mark', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'uses the Chrome DevTools protocol to send touches');
  await blank(page, 16);
  const [a, b] = [await spot(page, 5, 8), await spot(page, 10, 8)];
  const level = page.getByLabel('Zoom level');
  const before = parseInt(await level.innerText());
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number; id: number }[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  await touch('touchStart', [{ ...a, id: 0 }]);
  await touch('touchStart', [{ ...a, id: 0 }, { ...b, id: 1 }]);
  for (let i = 1; i <= 5; i++) await touch('touchMove', [{ x: a.x - i * 10, y: a.y, id: 0 }, { x: b.x + i * 10, y: b.y, id: 1 }]);
  await touch('touchEnd', [{ x: a.x - 50, y: a.y, id: 0 }]);
  await touch('touchMove', [{ x: a.x, y: a.y + 20, id: 0 }]);
  await touch('touchEnd', []);
  expect(parseInt(await level.innerText())).toBeGreaterThan(before);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  // One finger draws again afterwards.
  const p = await spot(page, 8, 8);
  await touch('touchStart', [{ ...p, id: 0 }]);
  await touch('touchEnd', []);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled();
});

test('duplicates and deletes frames', async ({ page }) => {
  await blank(page, 16, 2);
  await setHex(page, '#ff0000');
  await drag(page, [0, 0]);
  await page.getByRole('button', { name: 'Duplicate this frame' }).click();
  await expect(frames(page)).toHaveCount(3);
  const png = await save(page);
  expect(png.width).toBe(48);
  expect([0, 16, 32].map((x) => png.at(x, 0))).toEqual(['ff0000ff', 'ff0000ff', CLEAR]);
  await page.getByRole('button', { name: 'Frame actions' }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(frames(page)).toHaveCount(2);
});

test('previews only the chosen frames, in the chosen order', async ({ page, isMobile }) => {
  if (isMobile) await page.getByRole('button', { name: 'Preview animation' }).click();
  const canvas = page.getByLabel('Animation preview');
  const seen = () => page.evaluate(async () => {
    const el = document.querySelector<HTMLElement>('.preview canvas')!;
    const list: string[] = [];
    const end = performance.now() + 700;
    while (performance.now() < end) {
      if (list.at(-1) !== el.dataset.frame) list.push(el.dataset.frame!);
      await new Promise(requestAnimationFrame);
    }
    return list;
  });
  await page.getByLabel(/frames a second/).fill('20');
  expect(new Set(await seen())).toEqual(new Set(['0', '1', '2', '3', '4', '5']));
  await page.getByRole('button', { name: 'None' }).click();
  await expect(canvas).toHaveAttribute('data-frame', '');
  await page.getByRole('button', { name: 'Play frame 4' }).click();
  await page.getByRole('button', { name: 'Play frame 1' }).click();
  expect(new Set(await seen())).toEqual(new Set(['4', '1']));
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(canvas).toHaveAttribute('data-frame', '4');
});

test('names animations, saves them as JSON, and opens them again', async ({ page, isMobile }) => {
  const sheet = strip(32, 6);
  const preview = async () => { if (isMobile) await page.getByRole('button', { name: 'Preview animation' }).click(); };
  const close = async () => { if (isMobile) await page.getByRole('button', { name: 'Close' }).click(); };
  const list = page.getByRole('group', { name: 'Animations', exact: true });
  await openPng(page, 'hero.png', sheet);
  await page.getByRole('button', { name: 'Use these frames' }).click();

  await preview();
  await page.getByRole('button', { name: 'Save animation' }).click();
  await expect(page.getByRole('alert')).toContainText('Type a name');
  await page.getByRole('button', { name: 'None' }).click();
  for (const n of [1, 3, 2]) await page.getByRole('button', { name: `Play frame ${n}` }).click();
  await page.getByLabel(/frames a second/).fill('12');
  await page.getByRole('button', { name: 'Once', exact: true }).click();
  await page.getByLabel('Name for a new animation').fill('walk');
  await page.getByLabel('Name for a new animation').press('Enter');
  await list.getByRole('button', { name: '+ New' }).click();
  await page.getByLabel('Name for a new animation').fill('idle');
  await page.getByRole('button', { name: 'Save animation' }).click();
  await close();

  const downloads: import('@playwright/test').Download[] = [];
  page.on('download', (d) => downloads.push(d));
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.notice')).toHaveText('Saved hero.png and hero.json');
  await expect.poll(() => downloads.length).toBe(2);
  const json = await readFile(await downloads[1].path());
  expect(JSON.parse(json.toString()).anims[0]).toMatchObject({ key: 'walk', frames: [{ key: 'hero', frame: 1 }, { frame: 3 }, { frame: 2 }], frameRate: 12, repeat: 0 });

  // Another device: nothing remembered, only the two files.
  await page.evaluate(() => localStorage.clear());
  await openPng(page, 'hero.png', sheet, json);
  await expect(page.getByText('Animations in the JSON file: walk (3 frames), idle (6 frames).')).toBeVisible();
  await page.getByRole('button', { name: 'Use these frames' }).click();
  await preview();
  await expect(list.getByRole('button', { name: 'walk' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel(/frames a second/)).toHaveValue('12');
  await list.getByRole('button', { name: 'idle' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(list.getByRole('button')).toHaveText(['walk', '+ New']);
  await close();

  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Phaser code' }).click();
  await expect(page.locator('pre')).toContainText("this.load.animation('hero-animations', 'hero.json')");
  await page.getByRole('button', { name: 'All in code' }).click();
  await expect(page.locator('pre')).toContainText('frames: [1, 3, 2]');
});

test('writes Phaser code for the sheet', async ({ page }) => {
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Phaser code' }).click();
  await expect(page.locator('pre')).toContainText('frameWidth: 32, frameHeight: 32');
});

test('everything fits the screen', async ({ page }) => {
  for (const [width, height] of [[360, 640], [390, 844], [844, 390], [1280, 720]]) {
    await page.setViewportSize({ width, height });
    await expect(async () => { // the layout settles a moment after the resize
      const { overflow, stage } = await page.evaluate(() => ({
        overflow: [document.documentElement.scrollWidth - innerWidth, document.querySelector('.tools')!.getBoundingClientRect().bottom - innerHeight],
        stage: document.querySelector('.stage')!.getBoundingClientRect().height,
      }));
      expect(Math.max(...overflow), `${width}×${height}`).toBeLessThanOrEqual(0);
      expect(stage, `${width}×${height}`).toBeGreaterThan(150);
    }).toPass({ timeout: 3000 });
  }
});
