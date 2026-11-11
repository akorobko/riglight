// The 15-key picture in docs/images/: the Perform page on a Stream Deck MK.2, to show that
// every model gets its own layout. Run with `npm run screenshots`.
import { test } from '@playwright/test';
import { openDeck, shows } from '../e2e/helpers.ts';
import { deck } from './shots.ts';

test('the Perform page on a 15-key deck', async ({ page }) => {
  await openDeck(page);
  await shows(page, 'riglight:0,2', { kind: 'scene', n: 1, name: 'Clean', active: true });
  await deck(page, 'perform-15');
});
