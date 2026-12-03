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
  // Keys stay key-sized: three columns don't stretch across a wide window.
  const box = await page.locator('.cell-key').first().boundingBox();
  expect(box?.width).toBeLessThanOrEqual(140);
  await page.screenshot({
    path: join(RENDERS, 'control-center', 'layout-mini.png'),
    clip: { x: 0, y: 0, width: 1440, height: 700 },
  });
});

test('keys given other actions in the app are marked, with the ways back', async ({ page }) => {
  await page.request.post('/api/replaced', { data: { keys: ['6,0', '7,0', '7,1'] } });
  try {
    await openLayout(page);
    const note = page.getByRole('region', { name: 'Keys not in the layout' });
    await expect(note).toContainText('3 keys on the XL hold other actions');
    await expect(cell(page, 6)).toHaveAccessibleName(/not in layout/);
    await expect(cell(page, 0)).not.toHaveAccessibleName(/not in layout/);
    await note.getByRole('button', { name: 'Restore the whole profile…' }).click();
    await expect(note).toContainText('delete the Riglight profile of this deck');
    await page.screenshot({
      path: join(RENDERS, 'control-center', 'layout-not-in-layout.png'),
      clip: { x: 0, y: 0, width: 1440, height: 760 },
    });
    await note.getByRole('button', { name: 'Add the Riglight profile' }).click();
    await expect(note).toContainText('Sent to the Stream Deck app.');
    // Slots back on those keys: the note goes.
    await page.request.post('/api/replaced', { data: { keys: [] } });
    await expect(note).toBeHidden();
  } finally {
    await page.request.post('/api/replaced', { data: { keys: [] } });
  }
});

test('Home, Clear page and the Home key', async ({ page }) => {
  await openLayout(page);
  await page.getByRole('tab', { name: 'Blocks' }).click();
  await page.getByRole('checkbox', { name: 'This is the Home page' }).check();
  await expect(page.getByRole('tab', { name: '⌂ Blocks' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear page' }).click();
  await expect(cell(page, 0)).toHaveAccessibleName(/Empty|: $/);
  // A Home key on the first page.
  await page.getByRole('tab', { name: 'Perform' }).click();
  await cell(page, 6).click();
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(cell(page, 6)).toHaveAccessibleName(/Home/);
  await page.screenshot({
    path: join(RENDERS, 'control-center', 'layout-home.png'),
    clip: { x: 0, y: 0, width: 1440, height: 1000 },
  });
  await bar(page).getByRole('button', { name: 'Save' }).click();
  await shows(page, 'riglight:6,0', { kind: 'page', title: 'TO HOME' });
  // Back to the built-in layout for the other tests.
  await page.getByRole('button', { name: 'Reset the XL to the built-in layout' }).click();
  await bar(page).getByRole('button', { name: 'Save' }).click();
  await shows(page, 'riglight:6,0', { kind: 'scene', n: 7 });
});

test('a key with a name and a colour of its own', async ({ page }) => {
  await openLayout(page);
  await cell(page, 6).click();
  await page.getByRole('textbox', { name: 'Key name' }).fill('Big solo');
  await page.getByRole('button', { name: 'Key colour' }).click();
  await page.getByRole('textbox', { name: 'Hex colour' }).fill('#ff9f43');
  await expect(page.getByRole('radio', { name: '#ff9f43' })).toHaveCount(0);
  await expect(cell(page, 6)).toHaveAccessibleName(/Scene 7: “Big solo”/);
  await page.screenshot({
    path: join(RENDERS, 'control-center', 'layout-custom-key.png'),
    clip: { x: 0, y: 0, width: 1440, height: 1000 },
  });
  await bar(page).getByRole('button', { name: 'Save' }).click();
  await shows(page, 'riglight:6,0', {
    kind: 'scene',
    n: 7,
    name: 'Big solo',
    tint: '#ff9f43',
  });
  await expect(bar(page)).toBeHidden();
  // Its own name and colour again.
  await page.getByRole('textbox', { name: 'Key name' }).fill('');
  await page.getByRole('button', { name: 'Key colour' }).click();
  await page.getByRole('button', { name: 'Its own colour' }).click();
  await expect(cell(page, 6)).toHaveAccessibleName(/Scene 7$/);
  await bar(page).getByRole('button', { name: 'Save' }).click();
  await shows(page, 'riglight:6,0', { kind: 'scene', n: 7 });
});

test('Blocks: a name and a colour for a block, on every key that shows it', async ({ page }) => {
  const r = await page.request.get('/api/control-center?section=blocks');
  await page.goto(((await r.json()) as { url: string }).url);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Blocks');
  const amp = page.locator('.block-row[data-block="58"]').first();
  await expect(amp.locator('img')).toBeVisible();
  await amp.getByRole('textbox', { name: 'Name of Amp 1' }).fill('Plexi');
  await amp.getByRole('button', { name: 'Colour of Amp 1' }).click();
  // A click in the colour field picks that colour (an orange, a third of the way down).
  await page.getByRole('slider', { name: 'Colour field' }).click({ position: { x: 30, y: 75 } });
  await expect(page.getByRole('textbox', { name: 'Hex colour' })).toHaveValue(/^#f[0-9a-f]{5}$/);
  await page.screenshot({
    path: join(RENDERS, 'control-center', 'blocks-palette.png'),
    clip: { x: 0, y: 0, width: 1440, height: 760 },
  });
  // Every block, by type, found by name.
  await page.getByRole('searchbox', { name: 'Find a block' }).fill('peq 2');
  const peq = page.locator('.block-type[open] .block-row[data-block="55"]');
  await peq.getByRole('textbox', { name: 'Name of PEQ 2' }).fill('Cut');
  await page.getByRole('searchbox', { name: 'Find a block' }).fill('');
  await page.keyboard.press('Escape');
  await page.screenshot({ path: join(RENDERS, 'control-center', 'blocks.png'), fullPage: true });
  await bar(page).getByRole('button', { name: 'Save' }).click();
  await expect(bar(page)).toBeHidden();
  await shows(page, 'riglight:1,1', { kind: 'block', label: 'Plexi' });
  // Reset all: every block has its own name and colour again.
  await page.getByRole('button', { name: 'Reset all blocks' }).click();
  await bar(page).getByRole('button', { name: 'Save' }).click();
  await shows(page, 'riglight:1,1', { kind: 'block', label: 'Amp 1' });
});

test('a MIDI message key: a control change that toggles, with a name', async ({ page }) => {
  await openLayout(page);
  await cell(page, 6).click();
  await page.getByRole('button', { name: 'MIDI message', exact: true }).click();
  await page.getByRole('combobox', { name: 'Message' }).selectOption('toggle');
  await page.getByRole('combobox', { name: 'Controller' }).selectOption('64');
  await expect(page.getByRole('combobox', { name: 'Off value' })).toHaveValue('0');
  await page.getByRole('textbox', { name: 'Key name' }).fill('Wah');
  await expect(cell(page, 6)).toHaveAccessibleName(/CC 64 toggle, ch 1: “Wah”/);
  await page.screenshot({
    path: join(RENDERS, 'control-center', 'layout-midi.png'),
    clip: { x: 0, y: 0, width: 1440, height: 1000 },
  });
  await bar(page).getByRole('button', { name: 'Save' }).click();
  await shows(page, 'riglight:6,0', {
    kind: 'midi',
    name: 'Wah',
    message: 'CC 64',
    target: 'AXE-FX III · CH 1',
    on: false,
  });
  await expect(bar(page)).toBeHidden();
  await page.getByRole('button', { name: 'Reset the XL to the built-in layout' }).click();
  await bar(page).getByRole('button', { name: 'Save' }).click();
  await shows(page, 'riglight:6,0', { kind: 'scene', n: 7 });
});
