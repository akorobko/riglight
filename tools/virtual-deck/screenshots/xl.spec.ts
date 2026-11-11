// Takes the XL pictures in docs/images/ (README, setup guide, website): the Perform and Blocks
// pages, the block detail overlay, the Setup Assistant and the layout builder. Run with
// `npm run screenshots` after a change to the keys or the Control Center, and commit the PNGs
// that changed.
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { key, longPress, openDeck, shows } from '../e2e/helpers.ts';
import { deck, OUT } from './shots.ts';

test.describe.configure({ mode: 'serial' });

async function controlCenter(page: Page, section: string): Promise<void> {
  const r = await page.request.get(`/api/control-center?section=${section}`);
  await page.goto(((await r.json()) as { url: string }).url);
  await expect(page.getByTestId('unit-status')).toContainText('Live');
  // Let the once-a-second reports arrive.
  await page.waitForTimeout(1500);
}

test.beforeEach(async ({ page }) => {
  await openDeck(page);
  await shows(page, 'riglight:0,2', { kind: 'status', link: 'live' });
});

test('the Perform page', async ({ page }) => {
  await shows(page, 'riglight:1,1', { kind: 'block', label: 'Amp 1' });
  await shows(page, 'riglight:1,3', { kind: 'preset', name: 'Plexi Crunch' });
  await deck(page, 'perform');
});

test('the Blocks page', async ({ page }) => {
  await key(page, 'riglight:7,3').click();
  await shows(page, 'riglight:7,3', { kind: 'page' });
  await deck(page, 'blocks');
  for (let i = 0; i < 2; i++) await key(page, 'riglight:7,3').click();
  await shows(page, 'riglight:0,0', { kind: 'scene', n: 1 });
});

test('the block detail of Amp 1', async ({ page }) => {
  await longPress(page, 'riglight:1,1');
  await shows(page, 'riglight:7,3', { kind: 'page', name: 'Back', title: 'Amp 1' });
  await deck(page, 'block-detail');
  await key(page, 'riglight:7,3').click();
  await shows(page, 'riglight:0,0', { kind: 'scene', n: 1 });
});

test.describe('Control Center', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('the layout builder', async ({ page }) => {
    await controlCenter(page, 'layout');
    await expect(page.locator('.cell img').first()).toBeVisible();
    await page.screenshot({ path: join(OUT, 'layout-builder.png') });
  });

  test('the Setup Assistant', async ({ page }) => {
    await controlCenter(page, 'connection');
    const check = (id: string) => page.locator(`[data-check="${id}"]`);
    await check('select').getByRole('button', { name: 'Try it' }).click();
    await expect(check('select')).toHaveClass(/check-ok/, { timeout: 10_000 });
    await expect(check('beat')).toHaveClass(/check-ok/);
    await page.locator('#setup').screenshot({ path: join(OUT, 'setup-assistant.png') });
  });
});
