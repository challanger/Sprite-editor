import { expect, test, type Page } from '@playwright/test';
import { blank, drag, save, setHex, spot, tool } from './helpers';

const ready = (page: Page) => expect(page.locator('#stage')).toHaveAttribute('data-view', /./);

test('sends the security rules, and they stop a request to another address', async ({ page }) => {
  const res = await page.goto('/');
  expect(res!.headers()['content-security-policy']).toContain("connect-src 'self' https://api.github.com;");
  const blocked = await page.evaluate(() => new Promise<string>((resolve) => {
    document.addEventListener('securitypolicyviolation', (e) => resolve(e.blockedURI));
    fetch('https://example.com/?token=secret').catch(() => {});
  }));
  expect(blocked).toContain('example.com');
});

test('a shape that is dragged smaller leaves no trail on the screen', async ({ page }) => {
  await page.goto('/');
  await blank(page, 16);
  await setHex(page, '#ff0000');
  await tool(page, 'Box');
  const shade = async (x: number, y: number) => {
    const at = await spot(page, x, y);
    return page.evaluate(({ x, y }) => {
      const el = document.querySelector<HTMLCanvasElement>('#stage')!;
      const box = el.getBoundingClientRect();
      const ratio = el.width / box.width;
      return [...el.getContext('2d')!.getImageData((x - box.left) * ratio, (y - box.top) * ratio, 1, 1).data].slice(0, 3).join();
    }, at);
  };
  const [from, far, near] = [await spot(page, 2, 2), await spot(page, 13, 13), await spot(page, 5, 5)];
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(far.x, far.y, { steps: 3 });
  expect(await shade(2, 9)).toBe('255,0,0');
  await page.mouse.move(near.x, near.y, { steps: 3 });
  expect(await shade(2, 9)).not.toBe('255,0,0');
  expect(await shade(2, 4)).toBe('255,0,0');
  await page.mouse.up();
  expect(await shade(2, 4)).toBe('255,0,0');
});

test('shows a way back when the editor crashes', async ({ page }) => {
  await page.goto('/');
  await blank(page, 16);
  await page.waitForTimeout(700);
  // A draft that no version of the editor would write, which breaks it on every load.
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('sprite-editor');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('draft', 'readwrite');
      const box = tx.objectStore('draft');
      const get = box.get('current');
      get.onsuccess = () => box.put({ ...get.result, fileName: { broken: true } }, 'current');
      tx.oncomplete = () => { open.result.close(); resolve(); };
    };
  }));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'The editor stopped working' })).toBeVisible();
  await page.getByRole('button', { name: 'Load again' }).click();
  await expect(page.getByRole('heading', { name: 'The editor stopped working' })).toBeVisible();
  await page.getByRole('button', { name: 'Start over without this drawing' }).click();
  await page.getByRole('button', { name: 'Yes, delete the drawing and start over' }).click();
  await ready(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('slime.png');
});

test.describe('offline', () => {
  test.use({ serviceWorkers: 'allow' });
  test('opens, draws and saves without a connection', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'Playwright can only cut the connection of a service worker in Chromium');
    await page.goto('/');
    await ready(page);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
    });
    await context.setOffline(true);
    await page.reload();
    await ready(page);
    await page.getByRole('button', { name: 'Menu' }).waitFor();
    await blank(page, 16);
    await setHex(page, '#123456');
    await drag(page, [3, 3]);
    expect((await save(page)).at(3, 3)).toBe('123456ff');
    await expect.poll(() => page.evaluate(() => document.fonts.size)).toBe(3);
  });
});
