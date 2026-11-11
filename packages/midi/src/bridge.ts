// The dev bridge: a MidiTransport over a local TCP socket, so the real plugin and the tools can
// run against the simulator (`npm run sim`) on any computer, with no MIDI hardware and no
// virtual MIDI driver. The simulator is the server; this file is the client and the wire format
// both sides share. It is plain Node (node:net), no native code.
//
// Wire format: JSON Lines, one object per line.
//
//   server -> client   {"t":"ports","inputs":[...],"outputs":[...]}   on connect and on every change
//                      {"t":"midi","port":"Axe-Fx III","raw":"F0 ..."} a message on an input port
//   client -> server   {"t":"open","output":"...","inputs":[...]}
//                      {"t":"close"}
//                      {"t":"midi","raw":"F0 ..."}                    a message to the open output
//
// The server delivers a message only to clients that opened its input port, and takes messages
// only from clients that opened an output it has, like a real port that several apps share.
// While the server is away the client reports no ports, so the adaptor sees an unplugged unit,
// and it connects again on its own.

import { createConnection, type Socket } from 'node:net';
import { fromHex, hex } from './sysex.ts';
import type {
  MidiInputMessage,
  MidiOpenOptions,
  MidiPorts,
  MidiTransport,
  Unsubscribe,
} from './transport.ts';

export const BRIDGE_DEFAULT_HOST = '127.0.0.1';
export const BRIDGE_DEFAULT_PORT = 7357;

/** The environment variable that switches the tools (and a dev plugin build) to the bridge. */
export const BRIDGE_ENV = 'RIGLIGHT_MIDI_BRIDGE';

export type BridgeServerMessage =
  | { readonly t: 'ports'; readonly inputs: readonly string[]; readonly outputs: readonly string[] }
  | { readonly t: 'midi'; readonly port: string; readonly raw: string };

export type BridgeClientMessage =
  | { readonly t: 'open'; readonly output: string; readonly inputs: readonly string[] }
  | { readonly t: 'close' }
  | { readonly t: 'midi'; readonly raw: string };

export interface BridgeAddress {
  readonly host: string;
  readonly port: number;
}

/**
 * "host:port", ":port", "port" or "1" (the defaults) as an address. Throws on anything else, so
 * a typo is not silently a connection to nowhere.
 */
export function parseBridgeAddress(text: string): BridgeAddress {
  const t = text.trim();
  if (t === '' || t === '1' || t === 'true') {
    return { host: BRIDGE_DEFAULT_HOST, port: BRIDGE_DEFAULT_PORT };
  }
  const m = /^(?:(\[[^\]]+\]|[^:]*):)?(\d{1,5})$/.exec(t);
  const port = Number(m?.[2]);
  if (!m || !(port > 0 && port < 65536)) {
    throw new Error(`not a bridge address (host:port): ${text}`);
  }
  const host = (m[1] ?? '').replace(/^\[|\]$/g, '');
  return { host: host === '' ? BRIDGE_DEFAULT_HOST : host, port };
}

/** The bridge address from the environment, or undefined when the variable is not set. */
export function bridgeFromEnv(env: Record<string, string | undefined>): BridgeAddress | undefined {
  const value = env[BRIDGE_ENV];
  return value === undefined || value === '' ? undefined : parseBridgeAddress(value);
}

/**
 * Splits a byte stream into lines and parses each as JSON; a line that is not JSON is passed to
 * `bad`. Shared by both ends.
 */
export function jsonLines(
  onValue: (value: unknown) => void,
  bad: (line: string) => void = () => undefined,
): (chunk: Buffer | string) => void {
  let rest = '';
  return (chunk) => {
    rest += chunk.toString();
    let nl = rest.indexOf('\n');
    while (nl >= 0) {
      const line = rest.slice(0, nl).trim();
      rest = rest.slice(nl + 1);
      if (line !== '') {
        let value: unknown;
        let ok = true;
        try {
          value = JSON.parse(line);
        } catch {
          ok = false;
        }
        if (ok) onValue(value);
        else bad(line);
      }
      nl = rest.indexOf('\n');
    }
  };
}

const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === 'string');

/** Checks a parsed line from the server; undefined when it is not one. */
export function asServerMessage(v: unknown): BridgeServerMessage | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const o = v as Record<string, unknown>;
  if (o.t === 'ports' && isStringArray(o.inputs) && isStringArray(o.outputs)) {
    return { t: 'ports', inputs: o.inputs, outputs: o.outputs };
  }
  if (o.t === 'midi' && typeof o.port === 'string' && typeof o.raw === 'string') {
    return { t: 'midi', port: o.port, raw: o.raw };
  }
  return undefined;
}

/** Checks a parsed line from a client; undefined when it is not one. */
export function asClientMessage(v: unknown): BridgeClientMessage | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const o = v as Record<string, unknown>;
  if (o.t === 'open' && typeof o.output === 'string' && isStringArray(o.inputs)) {
    return { t: 'open', output: o.output, inputs: o.inputs };
  }
  if (o.t === 'close') return { t: 'close' };
  if (o.t === 'midi' && typeof o.raw === 'string') return { t: 'midi', raw: o.raw };
  return undefined;
}

export interface BridgeTransportOptions extends Partial<BridgeAddress> {
  /** Wait between connection attempts while the server is away (default 1000 ms). */
  readonly retryMs?: number;
}

export interface BridgeTransport extends MidiTransport {
  /** True while the socket to the simulator is up. */
  readonly connected: boolean;
  /** Resolves on the next ports list from the server (for tools and tests). */
  ready(): Promise<void>;
  /** Closes the socket and stops reconnecting. */
  dispose(): void;
}

/** A MidiTransport that talks to the simulator's bridge server. Connects at once. */
export function createBridgeTransport(options: BridgeTransportOptions = {}): BridgeTransport {
  const host = options.host ?? BRIDGE_DEFAULT_HOST;
  const port = options.port ?? BRIDGE_DEFAULT_PORT;
  const retryMs = options.retryMs ?? 1000;
  const listeners = new Set<(message: MidiInputMessage) => void>();
  let waiting: (() => void)[] = [];
  let ports: MidiPorts = { inputs: [], outputs: [] };
  let opened: MidiOpenOptions | undefined;
  let socket: Socket | undefined;
  let connected = false;
  let disposed = false;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const write = (m: BridgeClientMessage) => {
    if (connected) socket?.write(`${JSON.stringify(m)}\n`);
  };

  const onServer = (v: unknown) => {
    const m = asServerMessage(v);
    if (!m) return;
    if (m.t === 'ports') {
      ports = { inputs: [...m.inputs], outputs: [...m.outputs] };
      const w = waiting;
      waiting = [];
      for (const resolve of w) resolve();
      return;
    }
    if (!opened?.inputs.includes(m.port)) return;
    let bytes: Uint8Array;
    try {
      bytes = fromHex(m.raw);
    } catch {
      return;
    }
    for (const listener of listeners) listener({ bytes, port: m.port });
  };

  const connect = () => {
    if (disposed) return;
    const s = createConnection({ host, port });
    socket = s;
    s.setNoDelay(true);
    s.on('connect', () => {
      connected = true;
      // A reconnect while the adaptor still holds the ports open: open them again on the server.
      if (opened) write({ t: 'open', output: opened.output, inputs: opened.inputs });
    });
    s.on('data', jsonLines(onServer));
    s.on('error', () => undefined);
    s.on('close', () => {
      connected = false;
      ports = { inputs: [], outputs: [] };
      if (socket === s) socket = undefined;
      if (!disposed) {
        retry = setTimeout(connect, retryMs);
        retry.unref();
      }
    });
    s.unref();
  };
  connect();

  return {
    get connected() {
      return connected;
    },
    get isOpen() {
      return opened !== undefined;
    },
    listPorts() {
      return { inputs: [...ports.inputs], outputs: [...ports.outputs] };
    },
    open(o) {
      if (!ports.outputs.includes(o.output)) throw new Error(`no output port named "${o.output}"`);
      for (const name of o.inputs) {
        if (!ports.inputs.includes(name)) throw new Error(`no input port named "${name}"`);
      }
      opened = { output: o.output, inputs: [...o.inputs] };
      write({ t: 'open', output: o.output, inputs: o.inputs });
    },
    send(bytes) {
      if (!opened) throw new Error('MIDI output is not open');
      if (!connected) throw new Error('the MIDI bridge is not connected');
      write({ t: 'midi', raw: hex(bytes) });
    },
    onMessage(listener): Unsubscribe {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close() {
      if (opened) write({ t: 'close' });
      opened = undefined;
    },
    ready() {
      return new Promise<void>((resolve) => {
        waiting.push(resolve);
      });
    },
    dispose() {
      disposed = true;
      clearTimeout(retry);
      opened = undefined;
      socket?.destroy();
      socket = undefined;
      connected = false;
      ports = { inputs: [], outputs: [] };
    },
  };
}
