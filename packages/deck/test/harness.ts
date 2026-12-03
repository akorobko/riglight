// The deck runtime against the simulator, in process, on a fake clock: a RigConnection over a
// loopback to a simulated unit, and a host that records what each key shows. The runtime's
// renderer returns the view as JSON, so tests read back what a key shows.

import { createLoopback, FakeClock, type MidiTransport } from '@riglight/midi';
import type { KeyView } from '@riglight/render';
import { DIN_PORT, loopbackLink, Simulator, type SimulatorOptions } from '@riglight/simulator';
import {
  DeckRuntime,
  DEFAULT_SETTINGS,
  readGlobalSettings,
  RigConnection,
  type ActionKind,
  type DeckGeometry,
  type GlobalSettings,
  type JsonObject,
} from '../src/index.ts';

export const XL: DeckGeometry = { columns: 8, rows: 4, keySize: 96 };
export const MK2: DeckGeometry = { columns: 5, rows: 3, keySize: 72 };
export const NEO: DeckGeometry = { columns: 4, rows: 2, keySize: 72 };
export const MINI: DeckGeometry = { columns: 3, rows: 2, keySize: 72 };

export interface HarnessOptions {
  readonly sim?: SimulatorOptions;
  /** A 5-pin interface wired to the simulated unit, named in the settings. */
  readonly din?: boolean;
  readonly settings?: GlobalSettings;
  /** Transports for other gear (MIDI message keys). */
  readonly outputs?: () => MidiTransport;
}

export function harness(options: HarnessOptions = {}) {
  const clock = new FakeClock();
  const loop = createLoopback({ clock, latencyMs: 0, ports: { inputs: [], outputs: [] } });
  const unit = new Simulator(loopbackLink(loop), {
    clock,
    latency: 'quiet',
    ...(options.din === true && { din: DIN_PORT }),
    ...options.sim,
  });
  const rig = new RigConnection({ transport: loop.host, clock, outputs: options.outputs });
  let settings = options.settings ?? DEFAULT_SETTINGS;
  if (options.din === true) {
    settings = { ...settings, connection: { ...settings.connection, pushInput: DIN_PORT } };
  }
  const images = new Map<string, string>();
  const alerts: string[] = [];
  const oks: string[] = [];
  const saved: JsonObject[] = [];
  const switchedBack: string[] = [];
  const opened: string[] = [];
  const deck = new DeckRuntime({
    rig,
    clock,
    settings,
    host: {
      setImage: (id, image) => images.set(id, image),
      showAlert: (id) => alerts.push(id),
      showOk: (id) => oks.push(id),
      switchBack: (device) => switchedBack.push(device),
      openRiglight: (device) => {
        opened.push(device);
        return device !== 'no-profile';
      },
      saveSettings: (json) => {
        saved.push(json);
        rig.configure(readGlobalSettings(json).settings.connection);
      },
    },
    render: (view) => JSON.stringify(view),
  });
  rig.configure(settings.connection);

  /** Advances in small steps, so polls interleave with what the test does. */
  const run = (ms: number) => {
    for (let t = 0; t < ms; t += 10) clock.advance(Math.min(10, ms - t));
  };

  /** Puts a Riglight Slot on every key of a deck; ids are "device:column,row". */
  const fill = (device: string, deckSize: DeckGeometry) => {
    for (let row = 0; row < deckSize.rows; row++) {
      for (let column = 0; column < deckSize.columns; column++) {
        deck.appear({
          id: `${device}:${String(column)},${String(row)}`,
          device,
          deck: deckSize,
          kind: 'slot',
          coordinates: { column, row },
          settings: {},
        });
      }
    }
  };

  const place = (
    id: string,
    kind: ActionKind,
    settings: JsonObject = {},
    device = 'other',
    deckSize: DeckGeometry = MK2,
  ) => {
    deck.appear({
      id,
      device,
      deck: deckSize,
      kind,
      coordinates: { column: 0, row: 0 },
      settings,
    });
  };

  /** What a key shows now, as the last image sent; undefined: blank or not drawn. */
  const shown = (id: string): KeyView | undefined => {
    const image = images.get(id);
    return image?.startsWith('{') === true ? (JSON.parse(image) as KeyView) : undefined;
  };

  const at = (device: string, column: number, row: number) =>
    shown(`${device}:${String(column)},${String(row)}`);

  const key = (device: string, column: number, row: number) =>
    `${device}:${String(column)},${String(row)}`;

  const tap = (id: string) => {
    deck.down(id);
    run(30);
    deck.up(id);
    // A key gets at most 10 images a second: wait for the next one.
    run(150);
  };

  const hold = (id: string, ms: number) => {
    deck.down(id);
    run(ms);
    deck.up(id);
    run(150);
  };

  /** Waits out the quiet start and the sync. */
  const live = () => {
    run(6000);
  };

  return {
    clock,
    loop,
    unit,
    rig,
    deck,
    images,
    alerts,
    oks,
    saved,
    switchedBack,
    opened,
    run,
    fill,
    place,
    shown,
    at,
    key,
    tap,
    hold,
    live,
  };
}
