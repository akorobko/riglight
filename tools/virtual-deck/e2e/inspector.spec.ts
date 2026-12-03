// Key settings in a browser: the plugin's Property Inspector page beside the deck, connected as
// the Stream Deck app connects it. Screenshots go to renders/property-inspector/. Each test puts
// back what it changed, since the server keeps key settings for the other tests.
import { expect, test, type Page } from '@playwright/test';
import { key, openDeck, shot, shows } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

test.use({ viewport: { width: 1260, height: 680 } });

const SHOTS = 'property-inspector';
const panel = (page: Page) => page.frameLocator('#inspector iframe');

async function inspect(page: Page, profile: 'riglight' | 'own', id: string): Promise<void> {
  await openDeck(page);
  await page.getByRole('button', { name: profile === 'own' ? 'My page' : 'Riglight' }).click();
  await page.getByRole('button', { name: 'Key settings' }).click();
  await key(page, id).click();
  await expect(panel(page).locator('body[data-ready="true"]')).toBeAttached();
}

test('a Scene key picks its scene by name, and the key follows', async ({ page }) => {
  await inspect(page, 'own', 'own:3,0');
  const pi = panel(page);
  await expect(pi.getByRole('heading')).toHaveText('Scene');
  await expect(pi.locator('.summary')).toHaveText('Selects scene 1 · Clean.');
  await expect(pi.getByRole('status')).toContainText('Axe-Fx III');
  const scene = pi.getByLabel('Scene');
  await expect(scene.locator('option')).toHaveCount(8);
  await shot(page, SHOTS, 'scene');
  await scene.selectOption({ label: '5 · Solo' });
  await expect(pi.locator('.summary')).toHaveText('Selects scene 5 · Solo.');
  await shows(page, 'own:3,0', { kind: 'scene', n: 5, name: 'Solo' });
  await scene.selectOption({ label: '1 · Clean' });
  await shows(page, 'own:3,0', { kind: 'scene', n: 1 });
});

test('a Block key follows a place in the chain, or keeps one block', async ({ page }) => {
  await inspect(page, 'own', 'own:1,1');
  const block = panel(page).getByLabel('Block');
  await expect(block.locator('optgroup')).toHaveCount(2);
  await expect(block.locator('optgroup').first()).toHaveAttribute('label', 'Follows the preset');
  await shot(page, SHOTS, 'block');
  await block.selectOption({ index: 2 });
  await shows(page, 'own:1,1', { kind: 'block', label: 'Cab 1' });
  await block.selectOption({ index: 1 });
  await shows(page, 'own:1,1', { kind: 'block', label: 'Amp 1' });
});

test('a Block key takes a name and a colour of its own', async ({ page }) => {
  await inspect(page, 'own', 'own:1,1');
  const pi = panel(page);
  const name = pi.getByRole('textbox', { name: 'Name' });
  await expect(name).toHaveAttribute('placeholder', 'Amp 1');
  await name.fill('Crunch');
  await name.press('Enter');
  await pi.getByRole('radio', { name: 'Red' }).click();
  await shows(page, 'own:1,1', { kind: 'block', label: 'Crunch', tint: '#ff5a4f' });
  await expect(pi.getByRole('radio', { name: 'Red' })).toHaveAttribute('aria-checked', 'true');
  await shot(page, SHOTS, 'block-custom');
  await name.fill('');
  await name.press('Enter');
  await pi.getByRole('radio', { name: 'Its own' }).click();
  await shows(page, 'own:1,1', { kind: 'block', label: 'Amp 1' });
});

test('the Status key sets Updates for every key', async ({ page }) => {
  await inspect(page, 'own', 'own:0,3');
  const updates = panel(page).getByLabel('Updates');
  await expect(updates.locator('option:checked')).toHaveText('Auto (now Real time)');
  await shot(page, SHOTS, 'status');
  await updates.selectOption({ label: 'Polling' });
  await shows(page, 'own:0,3', { updates: 'polling' });
  await updates.selectOption({ label: 'Auto' });
  // Auto, with the beat arriving on the 5-pin input: Real time.
  await shows(page, 'own:0,3', { updates: 'realtime' });
  await expect(updates.locator('option:checked')).toHaveText('Auto (now Real time)');
});

test('a Riglight Slot says what it shows, and opens the Control Center', async ({ page }) => {
  await inspect(page, 'riglight', 'riglight:1,1');
  const pi = panel(page);
  await expect(pi.locator('.summary')).toContainText('Amp 1');
  await expect(pi.locator('select')).toHaveCount(0);
  await shot(page, SHOTS, 'slot');
  await pi.getByRole('button', { name: 'Open Control Center' }).click();
  await expect(page.locator('#toast a')).toBeVisible();
});
