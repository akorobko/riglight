// The block detail overlay (docs/design/03-ux.md): a long press on a block key of a Riglight
// layout turns the whole deck into that block's keys: the block itself (tap to bypass or
// engage), one key per channel (A to D, as many as the block has) and Back on the bottom-right
// key, where the page key is on every page. It closes after `detail.timeoutSec` without a
// press, when Back is tapped, and when the loaded preset no longer has the block.

import type { Coordinates } from './layout.ts';
import { EMPTY, type KeySpec } from './specs.ts';

/** The overlay's key at some coordinates of a deck with this many columns and rows. */
export function detailKeyAt(
  columns: number,
  rows: number,
  at: Coordinates | undefined,
  channels: number,
): KeySpec {
  if (!at || at.column >= columns || at.row >= rows) return EMPTY;
  const size = columns * rows;
  const i = at.row * columns + at.column;
  if (i === size - 1) return { type: 'detail', control: 'back' };
  if (i === 0) return { type: 'detail', control: 'block' };
  const channel = i - 1;
  if (channel < Math.max(1, Math.min(4, channels))) {
    return { type: 'detail', control: 'channel', channel };
  }
  return EMPTY;
}
