// What the specs share: the key views the server reports, key presses, and screenshots.
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';

export const RENDERS = join(import.meta.dirname, '../../../renders');

type Views = Record<string, Record<string, unknown> | undefined>;

export const views = async (page: Page): Promise<Views> =>
  (await (await page.request.get('/api/views')).json()) as Views;

/** Waits until the key shows a view matching `expected`. */
export async function shows(
  page: Page,
  id: string,
  expected: Record<string, unknown>,
): Promise<void> {
  await expect
    .poll(async () => (await views(page))[id], { timeout: 10_000 })
    .toMatchObject(expected);
}

export const key = (page: Page, id: string) => page.locator(`.key[data-id="${id}"]`);

export async function longPress(page: Page, id: string, ms = 700): Promise<void> {
  const box = await key(page, id).boundingBox();
  if (!box) throw new Error('key not on screen');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

export async function unit(page: Page, command: string): Promise<string> {
  const r = await page.request.post('/api/unit', { data: { command } });
  return ((await r.json()) as { reply: string }).reply;
}

export async function openDeck(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('body[data-ready="true"]')).toBeVisible();
}

/** The deck (and the settings beside it) as a picture. */
export async function shot(page: Page, folder: string, name: string): Promise<void> {
  // Let the last frames arrive.
  await page.waitForTimeout(400);
  await page.locator('main').screenshot({ path: join(RENDERS, folder, `${name}.png`) });
}
