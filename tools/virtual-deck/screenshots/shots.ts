// What the screenshot specs share: the deck alone as a picture, in docs/images/.
import { join } from 'node:path';
import type { Page } from '@playwright/test';

export const OUT = join(import.meta.dirname, '../../../docs/images');

/** The deck alone, without the virtual deck's toolbar and settings. */
export async function deck(page: Page, name: string): Promise<void> {
  // Let the last frames arrive.
  await page.waitForTimeout(800);
  await page.locator('#deck').screenshot({ path: join(OUT, `${name}.png`) });
}
