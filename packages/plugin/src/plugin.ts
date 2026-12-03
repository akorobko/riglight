// Plugin entry point, run by the Stream Deck app (bin/plugin.js after the build). It is the only
// code that talks to the Stream Deck SDK: it reads the global settings, keeps the connection to
// the unit, passes key events to the deck runtime (packages/deck) and key images back to the
// app, answers the Property Inspector (pi/) and starts the Control Center when something opens
// it (src/control-center.ts). A dev build (`npm run plugin:build -- --bridge`) talks to the
// simulator instead of the unit (src/transport.ts).
//
// Test Images (M3, development builds only) shows the renderer's test pages on any deck
// (src/debug.ts); the bundled Render Test profile puts it on every key of an XL.

import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import streamDeck from '@elgato/streamdeck';
import { Diagnostics, type ControlCenterHost } from '@riglight/control-center';
import {
  DeckRuntime,
  DEFAULT_SETTINGS,
  Inspectors,
  keySizeOf,
  readGlobalSettings,
  RigConnection,
  toJson,
  type DeckHost,
  type GlobalSettings,
  type JsonObject,
  type JsonValue,
  type Logger,
  type ReadSettings,
} from '@riglight/deck';
import { createBridgeTransport, systemClock, type MidiTransport } from '@riglight/midi';
import { loadNativeTransports } from '@riglight/midi-native';
import { ControlCenter } from './control-center.ts';
import { TestImages } from './debug.ts';
import { actionUuid, kindOfAction, RIGLIGHT_PROFILE_BY_TYPE } from './ids.ts';
import { devBridge, type DevBridge } from './transport.ts';

streamDeck.logger.setLevel('info');
const log: Logger = streamDeck.logger;

const bridge: DevBridge | undefined = devBridge(new URL('.', import.meta.url));

/**
 * The unit's transport, and a maker of transports for other gear (MIDI message keys). The
 * native addon loads only when the unit is used: the plugin carries no Linux binary, so the
 * boot test (a build against the simulator) must never load it. A dev build sends MIDI message
 * keys to the simulator's port only.
 */
async function transports(): Promise<{
  readonly transport: MidiTransport;
  readonly outputs?: () => MidiTransport;
}> {
  if (!bridge) {
    const make = await loadNativeTransports();
    return { transport: make(), outputs: make };
  }
  log.warn(`Dev build: MIDI goes to the simulator at ${bridge.host}:${String(bridge.port)}`);
  return { transport: createBridgeTransport(bridge) };
}

const rig = new RigConnection({ ...(await transports()), log, defaultPushInput: bridge?.din });
// The MIDI log and the Setup Assistant's counters, from the start: the Control Center shows
// what happened before it was opened too.
const diagnostics = new Diagnostics();
diagnostics.attach(rig);
/** The global settings in use. */
let current: GlobalSettings = DEFAULT_SETTINGS;

/** Reports a request to the app that failed (the key went away meanwhile, usually). */
const report =
  (what: string) =>
  (error: unknown): void => {
    log.debug(`${what} failed:`, error);
  };

/** Device types by device id, from the keys that appeared on them. */
const deviceTypes = new Map<string, number>();

const host: DeckHost = {
  setImage: (id, image) => {
    const action = streamDeck.actions.getActionById(id);
    if (action?.isKey()) action.setImage(image).catch(report('setImage'));
  },
  showAlert: (id) => {
    const action = streamDeck.actions.getActionById(id);
    if (action?.isKey()) action.showAlert().catch(report('showAlert'));
  },
  showOk: (id) => {
    const action = streamDeck.actions.getActionById(id);
    if (action?.isKey()) action.showOk().catch(report('showOk'));
  },
  switchBack: (device) => {
    // Without a profile, the app goes back to the profile the device showed before.
    streamDeck.profiles.switchToProfile(device).catch(report('switchToProfile'));
  },
  openRiglight: (device) => {
    const type = deviceTypes.get(device);
    const profile = type === undefined ? undefined : RIGLIGHT_PROFILE_BY_TYPE[type];
    if (profile === undefined) return false;
    streamDeck.profiles.switchToProfile(device, profile).catch(report('switchToProfile'));
    return true;
  },
  saveSettings: (settings) => {
    current = readGlobalSettings(settings).settings;
    rig.configure(current.connection);
    controlCenter.settingsChanged();
    streamDeck.settings.setGlobalSettings(settings).catch(report('setGlobalSettings'));
  },
  openControlCenter: (section) => {
    void controlCenter.open(section);
  },
};

const controlCenterHost: ControlCenterHost = {
  get version() {
    return streamDeck.info.plugin.version;
  },
  rig,
  diagnostics,
  clock: systemClock,
  settings: () => current,
  preview: (layout, page, keySize) => deck.preview(layout, page, keySize),
  previewBlocks: (ids, blocks) => deck.previewBlocks(ids, blocks, 96),
  decks: () => deck.decks(),
  openRiglight: (device) => host.openRiglight(device),
  saveSettings: (stored): ReadSettings => {
    const read = readGlobalSettings(stored);
    for (const problem of read.problems) log.warn(`settings from the Control Center: ${problem}`);
    apply(read.settings);
    streamDeck.settings.setGlobalSettings(toJson(read.settings)).catch(report('setGlobalSettings'));
    return read;
  },
};

const controlCenter = new ControlCenter(controlCenterHost, log, (url) =>
  streamDeck.system.openUrl(url),
);

// The client stamps the tuner and the beat with the system clock: the runtime reads them on the
// same one.
const deck = new DeckRuntime({ rig, host, clock: systemClock, log });

// The Property Inspector of the selected key: the deck builds what it shows and applies what
// it changes; the app stores the action's settings.
const inspectors = new Inspectors(
  {
    view: (id) => deck.inspect(id),
    change: (id, key, value) => {
      const settings = deck.changeSetting(id, key, value);
      if (!settings) return false;
      streamDeck.actions.getActionById(id)?.setSettings(settings).catch(report('setSettings'));
      return true;
    },
    send: (id, update) => {
      // The app shows one inspector at a time, and the SDK sends to that one.
      if (streamDeck.ui.action?.id !== id) return;
      streamDeck.ui
        .sendToPropertyInspector(update as unknown as JsonObject)
        .catch(report('sendToPropertyInspector'));
    },
    openControlCenter: (section) => {
      void controlCenter.open(section);
    },
  },
  systemClock,
);

/** Settings in use from now on: the connection, the keys and the Control Center follow. */
function apply(settings: GlobalSettings): void {
  current = settings;
  rig.configure(settings.connection);
  deck.configure(settings);
  controlCenter.settingsChanged();
}

/** Global settings from the Stream Deck app (at start, or changed there). */
function applySettings(stored: unknown): void {
  const read = readGlobalSettings(stored);
  for (const problem of read.problems) log.warn(`settings: ${problem}`);
  if (read.newer) log.warn('settings were written by a newer version; not saving over them');
  if (read.changed) {
    streamDeck.settings.setGlobalSettings(toJson(read.settings)).catch(report('setGlobalSettings'));
  }
  apply(read.settings);
}

// --- Test Images (development builds) ------------------------------------------------------

const TEST_IMAGE = actionUuid('test-image');
// The build put the Test Images PNGs in debug/, next to bin/.
const testImages = new TestImages(join(fileURLToPath(new URL('..', import.meta.url)), 'debug'));
/** Test Images keys by action id, with their device and place. */
const testKeys = new Map<string, { device: string; column: number; row: number }>();

function drawTestImage(action: { setImage(image?: string): Promise<void> }, id: string): void {
  const place = testKeys.get(id);
  if (!place) return;
  action
    .setImage(testImages.image(place.device, place.column, place.row))
    .catch(report('setImage'));
}

function drawTestDevice(device: string): void {
  for (const [id, place] of testKeys) {
    if (place.device !== device) continue;
    const action = streamDeck.actions.getActionById(id);
    if (action?.isKey()) drawTestImage(action, id);
  }
}

// --- keys --------------------------------------------------------------------------------

streamDeck.actions.onWillAppear<JsonObject>((ev) => {
  if (!ev.action.isKey()) return;
  const device = ev.action.device;
  const keySize = keySizeOf(device.type);
  deviceTypes.set(device.id, device.type);
  if (ev.action.manifestId === TEST_IMAGE) {
    const at = ev.action.coordinates;
    if (!at) return;
    testImages.device(device.id, { ...device.size, keySize });
    testKeys.set(ev.action.id, { device: device.id, column: at.column, row: at.row });
    drawTestImage(ev.action, ev.action.id);
    return;
  }
  const kind = kindOfAction(ev.action.manifestId);
  if (!kind) return;
  deck.appear({
    id: ev.action.id,
    device: device.id,
    deck: { columns: device.size.columns, rows: device.size.rows, keySize },
    kind,
    coordinates: ev.action.coordinates,
    settings: ev.payload.settings,
  });
});

streamDeck.actions.onWillDisappear((ev) => {
  testKeys.delete(ev.action.id);
  deck.disappear(ev.action.id);
});

streamDeck.actions.onKeyDown((ev) => {
  if (ev.action.manifestId === TEST_IMAGE) {
    testImages.press(ev.action.device.id, ev.action.id, Date.now());
    return;
  }
  deck.down(ev.action.id);
});

streamDeck.actions.onKeyUp((ev) => {
  if (ev.action.manifestId === TEST_IMAGE) {
    const change = testImages.release(ev.action.device.id, ev.action.id, Date.now());
    if (!change) return;
    log.info(change.message);
    drawTestDevice(change.device);
    return;
  }
  deck.up(ev.action.id);
});

streamDeck.ui.onDidAppear((ev) => {
  inspectors.appear(ev.action.id);
});

streamDeck.ui.onDidDisappear((ev) => {
  inspectors.disappear(ev.action.id);
});

streamDeck.ui.onSendToPlugin<JsonValue>((ev) => {
  inspectors.message(ev.action.id, ev.payload);
});

streamDeck.settings.onDidReceiveSettings<JsonObject>((ev) => {
  deck.settingsChanged(ev.action.id, ev.payload.settings);
});

streamDeck.settings.onDidReceiveGlobalSettings<JsonObject>((ev) => {
  applySettings(ev.settings);
});

await streamDeck.connect();
log.info(`Riglight ${streamDeck.info.plugin.version} started`);
applySettings(await streamDeck.settings.getGlobalSettings<JsonObject>());
