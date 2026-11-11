// Plugin entry point, run by the Stream Deck app (bin/plugin.js after the build). It is the only
// code that talks to the Stream Deck SDK. In M0 it runs the MIDI spike (src/spike.ts) and shows
// its snapshot on every Spike key; a tap asks the unit for its state again. Everything the
// spike sends and receives goes to the plugin log (logs/ in the plugin folder).

import streamDeck from '@elgato/streamdeck';
import { createNativeTransport } from '@riglight/midi-native';
import { actionUuid } from './ids.ts';
import { MidiSpike, spikeTitle } from './spike.ts';

streamDeck.logger.setLevel('info');
const log = streamDeck.logger;

const SPIKE = actionUuid('spike');
const keys = new Set<string>();

const spike = new MidiSpike({ transport: createNativeTransport(), log });

const report = (error: unknown): void => {
  log.warn('setTitle failed:', error);
};

function show(id: string): void {
  const action = streamDeck.actions.getActionById(id);
  if (action?.isKey()) action.setTitle(spikeTitle(spike.snapshot)).catch(report);
}

spike.onChange(() => {
  for (const id of keys) show(id);
});

streamDeck.actions.onWillAppear((ev) => {
  if (ev.action.manifestId !== SPIKE) return;
  keys.add(ev.action.id);
  show(ev.action.id);
});

streamDeck.actions.onWillDisappear((ev) => {
  keys.delete(ev.action.id);
});

streamDeck.actions.onKeyDown((ev) => {
  if (ev.action.manifestId === SPIKE) spike.refresh();
});

spike.start();
await streamDeck.connect();
