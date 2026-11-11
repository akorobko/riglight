// Which MidiTransport the plugin uses: the native addon (the real unit), or the dev bridge to
// the simulator (`npm run sim`) when the build put a `dev-bridge.json` next to bin/plugin.js
// (`npm run plugin:build -- --bridge`). A release build never has that file (scripts/pack.ts
// checks), so released plugins always talk to the unit.

import { readFileSync } from 'node:fs';
import { parseBridgeAddress, type BridgeAddress } from '@riglight/midi';

/** The file the build writes into bin/ for a dev build against the simulator. */
export const DEV_BRIDGE_FILE = 'dev-bridge.json';

export interface DevBridgeFile {
  /** host:port of the simulator's bridge. */
  readonly address: string;
  /**
   * The simulated MIDI interface wired to the unit's 5-pin Out (`npm run sim -- --din`): the
   * plugin uses it as the 5-pin input while the settings name none.
   */
  readonly din?: string;
}

export interface DevBridge extends BridgeAddress {
  readonly din?: string;
}

/** The bridge address from bin/dev-bridge.json, or undefined for a normal build. */
export function devBridge(binDir: URL): DevBridge | undefined {
  let text: string;
  try {
    text = readFileSync(new URL(DEV_BRIDGE_FILE, binDir), 'utf8');
  } catch {
    return undefined;
  }
  const file = JSON.parse(text) as Partial<DevBridgeFile>;
  const address = parseBridgeAddress(typeof file.address === 'string' ? file.address : '');
  return typeof file.din === 'string' ? { ...address, din: file.din } : address;
}
