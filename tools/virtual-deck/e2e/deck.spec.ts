// The virtual deck in a browser: the Riglight profile, scenes, bypass, the block detail
// overlay, paging, a change on the unit's front panel, and "My page" with Open Riglight. One
// server for all tests, so they run in order and put back what they change.
import { expect, test } from '@playwright/test';
import { key, longPress, openDeck, shot, shows, unit } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

const SHOTS = 'virtual-deck';

test.beforeEach(async ({ page }) => {
  await openDeck(page);
});

test('shows the Perform page once the unit is live', async ({ page }) => {
  await expect(page.locator('.key[data-id^="riglight:"]')).toHaveCount(32);
  await shows(page, 'riglight:0,2', { kind: 'status', link: 'live' });
  await shows(page, 'riglight:0,0', { kind: 'scene', n: 1, name: 'Clean', active: true });
  await shows(page, 'riglight:1,1', { kind: 'block', label: 'Amp 1', hold: 'CHANNELS' });
  await shows(page, 'riglight:1,3', { kind: 'preset', name: 'Plexi Crunch' });
  await shot(page, SHOTS, 'perform');
});

test('a tap selects a scene; a tap on a block bypasses it, another engages it', async ({
  page,
}) => {
  await key(page, 'riglight:1,0').click();
  await shows(page, 'riglight:1,0', { active: true, pending: false });
  await key(page, 'riglight:3,1').click();
  await shows(page, 'riglight:3,1', { bypassed: true, pending: false });
  await key(page, 'riglight:3,1').click();
  await shows(page, 'riglight:3,1', { bypassed: false });
  await key(page, 'riglight:0,0').click();
  await shows(page, 'riglight:0,0', { active: true });
});

test('a hold on a block opens its channels, a channel key picks one', async ({ page }) => {
  await longPress(page, 'riglight:1,1');
  await shows(page, 'riglight:0,0', { kind: 'block', label: 'Amp 1' });
  await shows(page, 'riglight:7,3', { kind: 'page', name: 'Back', title: 'Amp 1' });
  await key(page, 'riglight:2,0').click();
  await shows(page, 'riglight:2,0', { select: 1, channel: 1, pending: false });
  await shot(page, SHOTS, 'block-detail');
  await key(page, 'riglight:1,0').click();
  await shows(page, 'riglight:1,0', { channel: 0 });
  await key(page, 'riglight:7,3').click();
  await shows(page, 'riglight:0,0', { kind: 'scene', n: 1 });
});

test('follows the unit: a scene picked on its front panel lights up here', async ({ page }) => {
  expect(await unit(page, 'scene 5')).toBe('scene 5 "Solo"');
  await shows(page, 'riglight:4,0', { active: true });
  await page.getByLabel('Unit').fill('scene 1');
  await page.getByLabel('Unit').press('Enter');
  await expect(page.locator('#unit output')).toHaveText('scene 1 "Clean"');
  await shows(page, 'riglight:0,0', { active: true });
});

test('the page key goes to the Blocks page and on', async ({ page }) => {
  await key(page, 'riglight:7,3').click();
  await shows(page, 'riglight:7,3', { kind: 'page' });
  await shot(page, SHOTS, 'blocks');
  // Round the pages back to Perform.
  for (let i = 0; i < 2; i++) await key(page, 'riglight:7,3').click();
  await shows(page, 'riglight:0,0', { kind: 'scene', n: 1 });
});

test('My page: standalone actions, and Open Riglight there', async ({ page }) => {
  await page.getByRole('button', { name: 'My page' }).click();
  await expect(page.locator('.key[data-id^="own:"]')).toHaveCount(17);
  await shows(page, 'own:3,0', { kind: 'scene', n: 1, name: 'Clean' });
  await shows(page, 'own:7,3', { kind: 'launcher' });
  await shot(page, SHOTS, 'my-page');
  await key(page, 'own:7,3').click();
  await expect(page.locator('.key[data-id^="riglight:"]')).toHaveCount(32);
  // A hold on the page key goes back to the profile before.
  await longPress(page, 'riglight:7,3');
  await expect(page.locator('.key[data-id^="own:"]')).toHaveCount(17);
  await page.getByRole('button', { name: 'Riglight' }).click();
});
