// The layout builder in a browser: a key picked from the list, a drag that swaps two keys, a new
// page, Save, and the deck following; then the reset to the built-in layout. Screenshots go to
// renders/control-center/.
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { RENDERS, shows } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

test.use({ viewport: { width: 1440, height: 1000 } });

async function openLayout(page: Page): Promise<void> {
  const r = await page.request.get('/api/control-center?section=layout');
  await page.goto(((await r.json()) as { url: string }).url);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Layout');
  await expect(page.locator('.cell img').first()).toBeVisible();
}

const cell = (page: Page, i: number) => page.locator(`.cell[data-key="${String(i)}"]`);
const bar = (page: Page) => page.getByRole('region', { name: 'Unsaved changes' });

test('a key from the list and a swap, saved, show on the deck', async ({ page }) => {
  await openLayout(page);
  await expect(cell(page, 6)).toHaveAccessibleName(/Scene 7/);
  // Scene 7 becomes the tuner.
  await cell(page, 6).click();
  await page.getByRole('button', { name: 'Tuner', exact: true }).click();
  await expect(cell(page, 6)).toHaveAccessibleName(/Tuner/);
  // Scene 1 and scene 2 swap places.
  await cell(page, 0).dragTo(cell(page, 1));
  await expect(cell(page, 0)).toHaveAccessibleName(/Scene 2/);
  await expect(cell(page, 1)).toHaveAccessibleName(/Scene 1/);
  await expect(bar(page)).toContainText('unsaved changes');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(RENDERS, 'control-center', 'layout.png'), fullPage: true });
  await bar(page).getByRole('button', { name: 'Save' }).click();
  await shows(page, 'riglight:6,0', { kind: 'tuner' });
  await shows(page, 'riglight:0,0', { kind: 'scene', n: 2 });
});

test('a block key keeps one block, picked by name', async ({ page }) => {
  await openLayout(page);
  await cell(page, 7).click();
  await page.getByLabel('Key', { exact: true }).selectOption({ label: 'Block' });
  await page.getByLabel('Or always').selectOption({ label: 'Delay 1' });
  await expect(cell(page, 7)).toHaveAccessibleName(/Delay 1/);
  await bar(page).getByRole('button', { name: 'Save' }).click();
  await shows(page, 'riglight:7,0', { kind: 'block', label: 'Delay 1' });
});

test('a new page gets the page key, and leaves again with Delete', async ({ page }) => {
  await openLayout(page);
  await page.getByRole('button', { name: '+ Add page' }).click();
  await expect(page.getByRole('tab', { name: 'Page 4' })).toHaveAttribute('aria-selected', 'true');
  await expect(cell(page, 31)).toHaveAccessibleName(/Page/);
  await page.getByRole('textbox', { name: 'Page name' }).fill('Solo');
  await expect(page.getByRole('tab', { name: 'Solo' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete page' }).click();
  await expect(page.getByRole('tab')).toHaveCount(4 + 3);
});

test('Reset goes back to the built-in layout', async ({ page }) => {
  await openLayout(page);
  await page.getByRole('button', { name: 'Reset the XL to the built-in layout' }).click();
  await expect(cell(page, 6)).toHaveAccessibleName(/Scene 7/);
  await bar(page).getByRole('button', { name: 'Save' }).click();
  await shows(page, 'riglight:6,0', { kind: 'scene', n: 7 });
  await shows(page, 'riglight:0,0', { kind: 'scene', n: 1 });
  await expect(
    page.getByRole('button', { name: 'Reset the XL to the built-in layout' }),
  ).toBeDisabled();
});

test('every model has its own layout: the Mini shows its pages', async ({ page }) => {
  await openLayout(page);
  await page.getByRole('tab', { name: 'Mini · 3 × 2' }).click();
  await expect(page.locator('.cell')).toHaveCount(6);
  await expect(page.getByRole('tab', { name: 'Scenes' })).toBeVisible();
});
