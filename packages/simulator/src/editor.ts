// Axe-Edit III's traffic as our input sees it while the editor shares the USB port (seen in the
// first capture, steps `editor-open` to `editor-close`): when the editor connects, the unit sends
// it `64`, the firmware reply `08` and `47`; then about 110 messages a second of the private
// function `01` (parameters and meters), mostly 87 and 23 bytes long. The messages below are
// copied from the capture. The adaptor must ignore all of it, except a firmware reply that
// happens to arrive while it is asking for the firmware itself.

import { fromHex } from '@riglight/midi';

/** The first message when the editor connects; the unit's firmware reply follows, then `47`. */
export const EDITOR_HELLO = fromHex('F0 00 01 74 10 64 00 00 71 F7');
export const EDITOR_47 = fromHex('F0 00 01 74 10 47 50 02 00 10 00 10 10 00 00 04 14 F7');
/** Gaps seen between them: 64, about 100 ms, 08, about 100 ms, 47. */
export const EDITOR_HELLO_GAP_MS = 100;

/** Function `01` replies meant for the editor, played in turn. */
export const EDITOR_STREAM: readonly Uint8Array[] = [
  fromHex(
    'F0 00 01 74 10 01 01 00 25 00 00 00 3A 00 00 00 00 00 00 38 00 12 40 00 00 00 28 00 00 00 12 2D 67 03 55 68 20 18 40 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 01 12 4E 10 0C 20 00 00 00 00 29 00 00 20 20 00 10 00 00 0E F7',
  ),
  fromHex('F0 00 01 74 10 01 04 01 3A 00 00 00 2F 03 00 00 00 00 00 00 00 07 F7'),
  fromHex(
    'F0 00 01 74 10 01 01 00 3A 01 00 00 3A 00 00 00 00 00 00 38 00 5D 00 00 00 00 18 00 00 00 14 4C 57 23 55 64 6E 10 0C 20 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 01 24 45 2A 00 00 00 00 00 00 1E 00 00 20 00 00 07 7E 00 2B F7',
  ),
  fromHex('F0 00 01 74 10 01 04 01 3B 00 00 00 1F 03 00 00 00 00 00 00 00 36 F7'),
];

/** About 110 messages a second (seen: 546 in 4.9 s during `editor-close`). */
export const EDITOR_INTERVAL_MS = 9;
