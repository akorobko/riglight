// The Control Center in a browser, opened as a person would: a tap on the Status key offers a
// link, and the link opens the Connection page. Screenshots go to renders/control-center/.
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { key, openDeck, RENDERS, shows, unit } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

test.use({ viewport: { width: 1280, height: 900 } });

/** A one-time link, as the Status key would give one. */
async function link(page: Page, section?: string): Promise<string> {
  const query = section === undefined ? '' : `?section=${section}`;
  const r = await page.request.get(`/api/control-center${query}`);
  return ((await r.json()) as { url: string }).url;
}

async function open(page: Page, section?: string): Promise<void> {
  await page.goto(await link(page, section));
  await expect(page.getByTestId('unit-status')).toContainText('Live');
}

/** The whole page, or one part of it. */
async function shot(page: Page, name: string, what = 'page'): Promise<void> {
  // Let the once-a-second connection report arrive.
  await page.waitForTimeout(1200);
  const path = join(RENDERS, 'control-center', `${name}.png`);
  await (what === 'page'
    ? page.screenshot({ path, fullPage: true })
    : page.locator(what).screenshot({ path }));
}

const check = (page: Page, id: string) => page.locator(`[data-check="${id}"]`);

test('a tap on the Status key offers a link that opens the Connection page', async ({
  page,
  context,
}) => {
  await openDeck(page);
  await shows(page, 'riglight:0,2', { kind: 'status', link: 'live' });
  await key(page, 'riglight:0,2').click();
  const offer = page.locator('#toast a');
  await expect(offer).toBeVisible();
  const [cc] = await Promise.all([context.waitForEvent('page'), offer.click()]);
  await expect(cc.getByRole('heading', { level: 1 })).toHaveText('Connection');
  await expect(cc.getByTestId('unit-status')).toContainText('Live');
  // The token is gone from the address bar; the section is kept.
  expect(new URL(cc.url()).search).toBe('');
  expect(new URL(cc.url()).hash).toBe('#connection');
});

test('the Setup Assistant goes green with the 5-pin cable, after Try it', async ({ page }) => {
  await open(page, 'connection');
  await expect(check(page, 'port')).toHaveClass(/check-ok/);
  await expect(check(page, 'reply')).toHaveClass(/check-ok/);
  await expect(check(page, 'sync')).toHaveClass(/check-ok/);
  await expect(check(page, 'push')).toHaveClass(/check-ok/);
  await expect(check(page, 'beat')).toHaveClass(/check-ok/);
  await expect(check(page, 'beat')).toContainText('Real time');
  await check(page, 'select').getByRole('button', { name: 'Try it' }).click();
  await expect(check(page, 'select')).toHaveClass(/check-ok/, { timeout: 10_000 });
  await expect(page.getByTestId('facts')).toContainText('Axe-Fx III');
  await shot(page, 'connection');
});

test('says what to set on the unit when Send Realtime SysEx is off', async ({ page }) => {
  expect(await unit(page, 'realtime off')).toBe('Send Realtime SysEx off');
  // Nothing more on the 5-pin input: the beat check fails a few seconds later.
  await page.goto(await link(page, 'connection'));
  await expect(check(page, 'beat')).toHaveClass(/check-fail/, { timeout: 15_000 });
  await expect(check(page, 'beat')).toContainText('The beat stopped');
  await expect(check(page, 'beat')).toContainText('Send Realtime SysEx: On');
  await shot(page, 'setup-realtime-off', '#setup');
  await unit(page, 'realtime on');
  await expect(check(page, 'beat')).toHaveClass(/check-ok/, { timeout: 15_000 });
});

test('the MIDI log shows what goes to the unit and back, filtered', async ({ page }) => {
  await open(page, 'connection');
  const rows = page.locator('#packets tbody tr');
  await page.getByRole('button', { name: 'Read the unit again' }).click();
  await expect(rows.first()).toBeVisible();
  await page.getByRole('textbox', { name: 'Filter' }).fill('scene');
  await expect(rows.first().locator('.address')).toContainText('Scene');
  await page.getByLabel('To the unit').uncheck();
  await expect(page.locator('#packets tr.out')).toHaveCount(0);
  await page.getByLabel('To the unit').check();
  await page.getByRole('textbox', { name: 'Filter' }).fill('');
  await shot(page, 'midi-log', '#packets');
});

test("counts Axe-Edit's traffic as ignored, shown only when asked", async ({ page }) => {
  await unit(page, 'editor on');
  await open(page, 'connection');
  await expect(page.locator('#packets tr.ignored')).toHaveCount(0);
  await page.getByLabel('Ignored').check();
  await expect(page.locator('#packets tr.ignored').first()).toBeVisible({ timeout: 10_000 });
  await unit(page, 'editor off');
});

test('an Updates change shows the save bar, Discard takes it back', async ({ page }) => {
  await open(page, 'connection');
  const updates = page.getByRole('radiogroup', { name: 'Updates' });
  await updates.getByRole('radio', { name: 'Polling' }).click();
  const bar = page.getByRole('region', { name: 'Unsaved changes' });
  await expect(bar).toContainText('unsaved changes');
  await bar.getByRole('button', { name: 'Discard' }).click();
  await expect(bar).toBeHidden();
});

test('a link works once: another browser gets a refusal', async ({ page, browser }) => {
  const url = await link(page);
  await page.goto(url);
  await expect(page.getByTestId('unit-status')).toBeVisible();
  const other = await browser.newContext();
  const stranger = await other.newPage();
  const response = await stranger.goto(url);
  expect(response?.status()).toBe(403);
  await other.close();
});
