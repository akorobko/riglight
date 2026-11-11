// The dev bridge's server end (the client and the wire format are in packages/midi/src/bridge.ts):
// a TCP server on localhost that is a DeviceLink, so the Simulator (or a replay) serves every
// connected host as if they shared the unit's USB port, like the plugin and Axe-Edit do.

import { createServer, type Server, type Socket } from 'node:net';
import {
  asClientMessage,
  BRIDGE_DEFAULT_HOST,
  BRIDGE_DEFAULT_PORT,
  fromHex,
  hex,
  jsonLines,
  type BridgeServerMessage,
  type MidiOpenOptions,
  type MidiPorts,
  type Unsubscribe,
} from '@riglight/midi';
import type { DeviceLink } from './sim.ts';

export interface BridgeServerOptions {
  readonly host?: string;
  /** 0 picks a free port (tests). Default 7357. */
  readonly port?: number;
}

export interface BridgeClientInfo {
  readonly id: number;
  readonly opened: MidiOpenOptions | undefined;
}

export class BridgeServer implements DeviceLink {
  readonly #server: Server;
  readonly #clients = new Map<Socket, { id: number; opened: MidiOpenOptions | undefined }>();
  readonly #listeners = new Set<(bytes: Uint8Array) => void>();
  readonly #options: BridgeServerOptions;
  #ports: MidiPorts = { inputs: [], outputs: [] };
  #nextId = 1;
  /** Called when a client connects, opens, closes or goes (for the CLI's status line). */
  onClients: ((clients: BridgeClientInfo[]) => void) | undefined;

  constructor(options: BridgeServerOptions = {}) {
    this.#options = options;
    this.#server = createServer((socket) => {
      this.#accept(socket);
    });
  }

  /** Starts listening; resolves with the port. */
  listen(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.#server.once('error', reject);
      this.#server.listen(
        this.#options.port ?? BRIDGE_DEFAULT_PORT,
        this.#options.host ?? BRIDGE_DEFAULT_HOST,
        () => {
          this.#server.off('error', reject);
          const address = this.#server.address();
          resolve(typeof address === 'object' && address ? address.port : 0);
        },
      );
    });
  }

  close(): Promise<void> {
    for (const socket of this.#clients.keys()) socket.destroy();
    this.#clients.clear();
    return new Promise((resolve) => {
      this.#server.close(() => {
        resolve();
      });
    });
  }

  get clients(): BridgeClientInfo[] {
    return [...this.#clients.values()].map((c) => ({ id: c.id, opened: c.opened }));
  }

  // --- DeviceLink -------------------------------------------------------------------------

  send(bytes: Uint8Array, port: string): void {
    const line = message({ t: 'midi', port, raw: hex(bytes) });
    for (const [socket, c] of this.#clients) {
      if (c.opened?.inputs.includes(port)) socket.write(line);
    }
  }

  onMessage(listener: (bytes: Uint8Array) => void): Unsubscribe {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  setPorts(ports: MidiPorts): void {
    this.#ports = { inputs: [...ports.inputs], outputs: [...ports.outputs] };
    const line = message({ t: 'ports', ...this.#ports });
    for (const socket of this.#clients.keys()) socket.write(line);
  }

  // --- internals ----------------------------------------------------------------------------

  #accept(socket: Socket): void {
    socket.setNoDelay(true);
    const client = { id: this.#nextId++, opened: undefined as MidiOpenOptions | undefined };
    this.#clients.set(socket, client);
    socket.write(message({ t: 'ports', ...this.#ports }));
    this.#changed();
    socket.on(
      'data',
      jsonLines((v) => {
        const m = asClientMessage(v);
        if (!m) return;
        if (m.t === 'open') {
          client.opened = { output: m.output, inputs: [...m.inputs] };
          this.#changed();
        } else if (m.t === 'close') {
          client.opened = undefined;
          this.#changed();
        } else if (client.opened && this.#ports.outputs.includes(client.opened.output)) {
          let bytes: Uint8Array;
          try {
            bytes = fromHex(m.raw);
          } catch {
            return;
          }
          for (const listener of this.#listeners) listener(bytes);
        }
      }),
    );
    socket.on('error', () => undefined);
    socket.on('close', () => {
      this.#clients.delete(socket);
      this.#changed();
    });
  }

  #changed(): void {
    this.onClients?.(this.clients);
  }
}

const message = (m: BridgeServerMessage): string => `${JSON.stringify(m)}\n`;
