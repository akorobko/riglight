// The M0 MIDI spike (docs/design/05-milestones.md, M0.4): finds the unit's USB MIDI port, opens
// it through the native addon, asks for the current state and logs every message in both
// directions. It answers the first hardware questions: does the addon load in the Stream Deck
// app's Node, what are the ports called, does the unit answer, and what does it send on its
// own. It is SDK-free so tests can drive it with a fake transport and a fake clock; the plugin
// shows its snapshot on the Spike key.
//
// The real connection (state machine, paced queue, store) is M1's packages/axefx.

import {
  decodeMessage,
  describeMessage,
  findUnitPorts,
  hex,
  requests,
  systemClock,
  type Clock,
  type MidiTransport,
} from '@riglight/midi';

export interface Log {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

export type SpikeState =
  /** The native addon failed to load or to list ports. */
  | 'no-addon'
  /** No port looks like the unit. */
  | 'no-unit'
  /** Port open; staying quiet before the first request (the boot-flood quirk). */
  | 'quiet'
  /** Requests sent; replies arrive. */
  | 'live';

export interface SpikeSnapshot {
  readonly state: SpikeState;
  readonly port?: string | undefined;
  readonly error?: string | undefined;
  readonly preset?: number;
  readonly presetName?: string;
  readonly scene?: number;
  readonly sceneName?: string;
  readonly tempo?: number;
  readonly blocks?: number;
  readonly received: number;
}

export interface SpikeOptions {
  readonly transport: MidiTransport;
  readonly log: Log;
  readonly clock?: Clock;
  /** How often to look for the port (ms). */
  readonly pollMs?: number;
  /** Silence after the port opens, before the first request (ms). */
  readonly quietMs?: number;
  /** Gap between two requests (ms). */
  readonly paceMs?: number;
}

const axe = requests();

/** What the spike asks for on connect and on a tap. */
const SYNC_REQUESTS: readonly (readonly [string, Uint8Array])[] = [
  ['preset name', axe.queryPresetName()],
  ['scene', axe.queryScene()],
  ['scene name', axe.querySceneName()],
  ['tempo', axe.queryTempo()],
  ['status dump', axe.queryStatus()],
  ['looper', axe.queryLooper()],
];

export class MidiSpike {
  readonly #transport: MidiTransport;
  readonly #log: Log;
  readonly #clock: Clock;
  readonly #pollMs: number;
  readonly #quietMs: number;
  readonly #paceMs: number;
  readonly #listeners = new Set<(snapshot: SpikeSnapshot) => void>();
  #snapshot: SpikeSnapshot = { state: 'no-unit', received: 0 };
  #timer: unknown;
  #queue: (readonly [string, Uint8Array])[] = [];
  #sending: unknown;
  #stopped = false;

  constructor(options: SpikeOptions) {
    this.#transport = options.transport;
    this.#log = options.log;
    this.#clock = options.clock ?? systemClock;
    this.#pollMs = options.pollMs ?? 2000;
    this.#quietMs = options.quietMs ?? 3000;
    this.#paceMs = options.paceMs ?? 30;
    this.#transport.onMessage(({ bytes, port }) => {
      this.#receive(bytes, port);
    });
  }

  get snapshot(): SpikeSnapshot {
    return this.#snapshot;
  }

  onChange(listener: (snapshot: SpikeSnapshot) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  start(): void {
    this.#log.info(
      `Riglight MIDI spike on ${process.platform}-${process.arch}, Node ${process.version}`,
    );
    this.#poll();
  }

  stop(): void {
    this.#stopped = true;
    this.#clock.clearTimeout(this.#timer);
    this.#clock.clearTimeout(this.#sending);
    this.#transport.close();
  }

  /** Asks for the state again (a tap on the Spike key). */
  refresh(): void {
    if (this.#snapshot.state === 'live') this.#enqueueSync();
    else if (this.#snapshot.state !== 'quiet') this.#poll();
  }

  #set(changes: Partial<SpikeSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...changes };
    for (const listener of this.#listeners) listener(this.#snapshot);
  }

  #schedule(fn: () => void, ms: number): void {
    this.#clock.clearTimeout(this.#timer);
    if (!this.#stopped) this.#timer = this.#clock.setTimeout(fn, ms);
  }

  #poll(): void {
    let ports;
    try {
      ports = this.#transport.listPorts();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.#log.error('The MIDI addon failed:', error);
      this.#set({ state: 'no-addon', error: message });
      return;
    }
    const { input, output } = findUnitPorts(ports);
    const open = this.#snapshot.port;

    if (open !== undefined && (input !== open || output !== open)) {
      this.#log.warn(`Port "${open}" went away`);
      this.#transport.close();
      this.#queue = [];
      this.#set({ state: 'no-unit', port: undefined });
    }

    if (this.#snapshot.port === undefined) {
      if (input !== undefined && output !== undefined) {
        this.#log.info(
          `MIDI ports: inputs [${ports.inputs.join(', ')}], outputs [${ports.outputs.join(', ')}]`,
        );
        try {
          this.#transport.open({ output, inputs: [input] });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.#log.error(`Could not open "${output}":`, error);
          this.#set({ state: 'no-unit', error: message });
          this.#schedule(() => {
            this.#poll();
          }, this.#pollMs);
          return;
        }
        this.#log.info(`Opened "${output}"; quiet for ${String(this.#quietMs)} ms`);
        this.#set({ state: 'quiet', port: output, error: undefined });
        this.#schedule(() => {
          this.#set({ state: 'live' });
          this.#enqueueSync();
          this.#schedule(() => {
            this.#poll();
          }, this.#pollMs);
        }, this.#quietMs);
        return;
      }
      if (this.#snapshot.state !== 'no-unit' || this.#snapshot.error !== undefined) {
        this.#set({ state: 'no-unit', error: undefined });
      }
    }
    this.#schedule(() => {
      this.#poll();
    }, this.#pollMs);
  }

  #enqueueSync(): void {
    const idle = this.#queue.length === 0;
    for (const request of SYNC_REQUESTS) {
      if (!this.#queue.some(([name]) => name === request[0])) this.#queue.push(request);
    }
    if (idle) this.#sendNext();
  }

  #sendNext(): void {
    const next = this.#queue.shift();
    if (!next || this.#stopped || !this.#transport.isOpen) {
      this.#queue = [];
      return;
    }
    const [name, bytes] = next;
    try {
      this.#transport.send(bytes);
      this.#log.info(`out ${hex(bytes)}  ${name}`);
    } catch (error) {
      this.#log.error(`Sending ${name} failed:`, error);
    }
    if (this.#queue.length > 0) {
      this.#sending = this.#clock.setTimeout(() => {
        this.#sendNext();
      }, this.#paceMs);
    }
  }

  #receive(bytes: Uint8Array, port: string): void {
    const message = decodeMessage(bytes);
    this.#log.info(
      `in  ${hex(bytes)}  ${message ? describeMessage(message) : 'not Fractal SysEx'} [${port}]`,
    );
    const received = this.#snapshot.received + 1;
    switch (message?.kind) {
      case 'presetName':
        this.#set({ received, preset: message.preset, presetName: message.name });
        break;
      case 'scene':
        this.#set({ received, scene: message.scene });
        break;
      case 'sceneName':
        this.#set({ received, scene: message.scene, sceneName: message.name });
        break;
      case 'tempo':
        this.#set({ received, tempo: message.bpm });
        break;
      case 'status':
        this.#set({ received, blocks: message.blocks.length });
        break;
      default:
        this.#set({ received });
    }
  }
}

/** The Spike key's title: four short lines. */
export function spikeTitle(s: SpikeSnapshot): string {
  switch (s.state) {
    case 'no-addon':
      return 'MIDI\naddon\nfailed\nsee log';
    case 'no-unit':
      return 'Riglight\nno unit\nfound';
    case 'quiet':
      return 'Riglight\nconnecting';
    case 'live': {
      const preset = s.preset === undefined ? 'P ---' : `P ${String(s.preset).padStart(3, '0')}`;
      const name = (s.presetName ?? '').slice(0, 10);
      const scene = s.scene === undefined ? '' : `Scene ${String(s.scene + 1)}`;
      return [preset, name, scene, `${String(s.received)} msgs`].join('\n');
    }
  }
}
