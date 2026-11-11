// Plugin entry point, run by the Stream Deck app (bin/plugin.js after the build). It is the only
// code that talks to the Stream Deck SDK. In M0 it runs the MIDI spike (src/spike.ts) and shows
// its snapshot on every Spike key; a tap asks the unit for its state again. Everything the
// spike sends and receives goes to the plugin log (logs/ in the plugin folder). A dev build
// (`npm run plugin:build -- --bridge`) talks to the simulator instead (src/transport.ts).
//
// Test Images (M3, development builds only) shows the renderer's test pages on any deck
// (src/debug.ts); the bundled Render Test profile puts it on every key of an XL.

import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import streamDeck from '@elgato/streamdeck';
import { createBridgeTransport, type MidiTransport } from '@riglight/midi';
import { createNativeTransport } from '@riglight/midi-native';
import { keySizeOf, TestImages } from './debug.ts';
import { actionUuid } from './ids.ts';
import { MidiSpike, spikeTitle } from './spike.ts';
import { devBridge } from './transport.ts';

streamDeck.logger.setLevel('info');
const log = streamDeck.logger;

const SPIKE = actionUuid('spike');
const TEST_IMAGE = actionUuid('test-image');
const keys = new Set<string>();

// The build put the Test Images PNGs in debug/, next to bin/.
const testImages = new TestImages(join(fileURLToPath(new URL('..', import.meta.url)), 'debug'));
/** Test Images keys by action id, with their device and place. */
const testKeys = new Map<string, { device: string; column: number; row: number }>();

function transport(): MidiTransport {
  const bridge = devBridge(new URL('.', import.meta.url));
  if (!bridge) return createNativeTransport();
  log.warn(`Dev build: MIDI goes to the simulator at ${bridge.host}:${String(bridge.port)}`);
  return createBridgeTransport(bridge);
}

const spike = new MidiSpike({ transport: transport(), log });

const report = (error: unknown): void => {
  log.warn('setTitle failed:', error);
};

function show(id: string): void {
  const action = streamDeck.actions.getActionById(id);
  if (action?.isKey()) action.setTitle(spikeTitle(spike.snapshot)).catch(report);
}

function drawTestImage(action: { setImage(image?: string): Promise<void> }, id: string): void {
  const place = testKeys.get(id);
  if (!place) return;
  const image = testImages.image(place.device, place.column, place.row);
  action.setImage(image).catch(report);
}

function drawTestDevice(device: string): void {
  for (const [id, place] of testKeys) {
    if (place.device !== device) continue;
    const action = streamDeck.actions.getActionById(id);
    if (action?.isKey()) drawTestImage(action, id);
  }
}

spike.onChange(() => {
  for (const id of keys) show(id);
});

streamDeck.actions.onWillAppear((ev) => {
  if (ev.action.manifestId === TEST_IMAGE && ev.action.isKey()) {
    const at = ev.action.coordinates;
    if (!at) return;
    const device = ev.action.device;
    testImages.device(device.id, {
      columns: device.size.columns,
      rows: device.size.rows,
      keySize: keySizeOf(device.type),
    });
    testKeys.set(ev.action.id, { device: device.id, column: at.column, row: at.row });
    drawTestImage(ev.action, ev.action.id);
    return;
  }
  if (ev.action.manifestId !== SPIKE) return;
  keys.add(ev.action.id);
  show(ev.action.id);
});

streamDeck.actions.onWillDisappear((ev) => {
  keys.delete(ev.action.id);
  testKeys.delete(ev.action.id);
});

streamDeck.actions.onKeyDown((ev) => {
  if (ev.action.manifestId === SPIKE) spike.refresh();
  if (ev.action.manifestId === TEST_IMAGE)
    testImages.press(ev.action.device.id, ev.action.id, Date.now());
});

streamDeck.actions.onKeyUp((ev) => {
  if (ev.action.manifestId !== TEST_IMAGE) return;
  const change = testImages.release(ev.action.device.id, ev.action.id, Date.now());
  if (!change) return;
  log.info(change.message);
  drawTestDevice(change.device);
});

spike.start();
await streamDeck.connect();
