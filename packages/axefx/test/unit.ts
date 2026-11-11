// A small fake unit for the adaptor's tests: it plugs into the loopback's device end and answers
// queries the way the first capture shows (fixtures/captures/axe-fx-iii-fw33.01-2026-11-11.jsonl).
// Writes change its state silently: no echo, as the safest reading of the open echo question.
// The full, capture-conformant fake is packages/simulator, which depends on this package; it
// runs the adaptor end to end in packages/simulator/test/adaptor.test.ts. This small one stays
// so the adaptor's unit tests don't depend on the simulator.

import {
  createLoopback,
  encodeMessage,
  FakeClock,
  type BlockStatus,
  type Loopback,
  type Message,
} from '@riglight/midi';
import { RigStore } from '@riglight/model';
import {
  AxeFxClient,
  isRequest,
  parseOutgoing,
  type ClientOptions,
  type Request,
} from '../src/index.ts';

export interface UnitState {
  preset: number;
  presetNames: Map<number, string>;
  scene: number;
  sceneNames: string[];
  /** Blocks per preset; presets not listed have just an amp. */
  blocks: Map<number, BlockStatus[]>;
  tempo: number;
}

/** The first capture's preset 1, trimmed. */
export function capturedState(): UnitState {
  return {
    preset: 1,
    presetNames: new Map([
      [0, 'Clean'],
      [1, 'Twd Champ* -CX2'],
      [2, 'Lead'],
    ]),
    scene: 0,
    sceneNames: ['Clean', 'Crunch', 'Lead', 'Scene 4', 'Scene 5', 'Scene 6', 'Scene 7', 'Ambient'],
    blocks: new Map([
      [
        1,
        [
          { block: 58, bypassed: false, channel: 1, channels: 4 },
          { block: 62, bypassed: false, channel: 0, channels: 4 },
          { block: 71, bypassed: true, channel: 0, channels: 4 },
          { block: 201, bypassed: false, channel: 0, channels: 1 },
        ],
      ],
    ]),
    tempo: 120,
  };
}

export class TestUnit {
  readonly state: UnitState;
  /** Stop answering, as a unit switched off with the port still there. */
  silent = false;
  /** Answer queries but leave writes undone, as a unit that refuses a value. */
  ignoreWrites = false;
  /** Queries left unanswered. */
  unanswered: (r: Request) => boolean = () => false;
  /** Everything received, decoded. */
  readonly received: ReturnType<typeof parseOutgoing>[] = [];
  readonly #loop: Loopback;

  constructor(loop: Loopback, state: UnitState = capturedState()) {
    this.#loop = loop;
    this.state = state;
    loop.device.onMessage((bytes) => {
      this.#handle(bytes);
    });
  }

  blocks(): BlockStatus[] {
    return (
      this.state.blocks.get(this.state.preset) ?? [
        { block: 58, bypassed: false, channel: 0, channels: 4 },
      ]
    );
  }

  /** Sends a message as the unit would, on the USB input or a named one. */
  push(m: Message, port?: string): void {
    this.#loop.device.send(encodeMessage(m), port);
  }

  #reply(m: Message): void {
    if (!this.silent) this.#loop.device.send(encodeMessage(m));
  }

  #handle(bytes: Uint8Array): void {
    const x = parseOutgoing(bytes);
    this.received.push(x);
    if (!x) return;
    const s = this.state;
    if (!isRequest(x)) {
      if (this.silent || this.ignoreWrites) return;
      switch (x.type) {
        case 'setScene':
          s.scene = x.scene;
          break;
        case 'selectPreset':
          s.preset = x.preset;
          s.scene = 0;
          break;
        case 'setBypass':
        case 'setChannel': {
          const b = this.blocks().find((e) => e.block === x.block);
          if (!b) break;
          const next =
            x.type === 'setBypass' ? { ...b, bypassed: x.bypassed } : { ...b, channel: x.channel };
          s.blocks.set(
            s.preset,
            this.blocks().map((e) => (e === b ? next : e)),
          );
          break;
        }
        case 'setTempo':
          s.tempo = x.bpm;
          break;
        default:
          break;
      }
      return;
    }
    if (this.unanswered(x)) return;
    const nameOf = (n: number) => s.presetNames.get(n) ?? `Preset ${String(n)}`;
    switch (x.type) {
      case 'firmware':
        this.#reply({
          kind: 'firmware',
          major: 33,
          minor: 1,
          build: 'Oct 31 2026 05:57:22',
          unknown: [0x10, 0x01, 0x11, 0x00, 0x00],
        });
        break;
      case 'preset':
        this.#reply({ kind: 'presetName', preset: s.preset, name: nameOf(s.preset) });
        break;
      case 'storedPresetName':
        this.#reply({ kind: 'presetName', preset: x.preset, name: nameOf(x.preset) });
        break;
      case 'scene':
        this.#reply({ kind: 'scene', scene: s.scene });
        break;
      case 'sceneName':
        this.#reply({ kind: 'sceneName', scene: x.scene, name: s.sceneNames[x.scene] ?? '' });
        break;
      case 'status':
        this.#reply({ kind: 'status', blocks: this.blocks() });
        break;
      case 'bypass':
      case 'channel': {
        const b = this.blocks().find((e) => e.block === x.block);
        if (!b) break;
        this.#reply(
          x.type === 'bypass'
            ? { kind: 'bypass', block: b.block, bypassed: b.bypassed }
            : { kind: 'channel', block: b.block, channel: b.channel },
        );
        break;
      }
      case 'tempo':
        this.#reply({ kind: 'tempo', bpm: s.tempo });
        break;
      case 'looper':
        this.#reply({
          kind: 'looper',
          state: {
            record: false,
            play: false,
            overdub: false,
            once: false,
            reverse: false,
            halfSpeed: false,
          },
        });
        break;
    }
  }
}

/** A client wired to a test unit through the loopback, on a fake clock, ports open. */
export function rig(
  options: Partial<ClientOptions> = {},
  ports?: { inputs: string[]; outputs: string[] },
) {
  const clock = new FakeClock();
  const loop = createLoopback({ clock, ...(ports && { ports }) });
  const unit = new TestUnit(loop);
  const store = new RigStore();
  const client = new AxeFxClient(
    {
      send: (bytes) => {
        loop.host.send(bytes);
        return true;
      },
    },
    store,
    { clock, ...options },
  );
  loop.host.onMessage((m) => {
    client.receive(m.bytes, m.port);
  });
  const inputs = ports?.inputs ?? ['Axe-Fx III'];
  loop.host.open({ output: 'Axe-Fx III', inputs });
  const states: string[] = [];
  client.on('state', (s) => states.push(s));
  /** Runs the quiet start and the first sync. */
  const toLive = () => {
    client.start();
    clock.advance(3000);
    clock.advance(1000);
  };
  return { clock, loop, unit, store, client, states, toLive };
}
