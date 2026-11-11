// The dev bridge over a real localhost socket: the adaptor finds the simulated unit, syncs and
// writes through it, two clients share the port like the plugin and Axe-Edit, and a simulator
// restart looks like an unplugged unit.

import {
  bridgeFromEnv,
  createBridgeTransport,
  decodeMessage,
  parseBridgeAddress,
  requests,
  type BridgeTransport,
} from '@riglight/midi';
import { AxeFxConnection } from '@riglight/axefx';
import { T } from '@riglight/model';
import { afterEach, describe, expect, it } from 'vitest';
import { BridgeServer, Simulator } from '../src/index.ts';

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

async function serve() {
  const server = new BridgeServer({ port: 0 });
  const port = await server.listen();
  const sim = new Simulator(server, { latency: 'quiet' });
  cleanup.push(
    () => server.close(),
    () => {
      sim.dispose();
    },
  );
  return { server, port, sim };
}

function client(port: number): BridgeTransport {
  const t = createBridgeTransport({ port, retryMs: 50 });
  cleanup.push(() => {
    t.dispose();
  });
  return t;
}

const until = async (check: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe('bridge addresses', () => {
  it('parses host:port, :port and the defaults', () => {
    expect(parseBridgeAddress('1')).toEqual({ host: '127.0.0.1', port: 7357 });
    expect(parseBridgeAddress('9000')).toEqual({ host: '127.0.0.1', port: 9000 });
    expect(parseBridgeAddress('localhost:9000')).toEqual({ host: 'localhost', port: 9000 });
    expect(parseBridgeAddress('[::1]:9000')).toEqual({ host: '::1', port: 9000 });
    expect(() => parseBridgeAddress('nope')).toThrow();
    expect(bridgeFromEnv({})).toBeUndefined();
    expect(bridgeFromEnv({ RIGLIGHT_MIDI_BRIDGE: ':8000' })).toEqual({
      host: '127.0.0.1',
      port: 8000,
    });
  });
});

describe('the dev bridge', () => {
  it('lists the simulated ports and answers requests', async () => {
    const { port } = await serve();
    const t = client(port);
    await t.ready();
    expect(t.listPorts()).toEqual({ inputs: ['Axe-Fx III'], outputs: ['Axe-Fx III'] });
    const got: string[] = [];
    t.onMessage((m) => got.push(decodeMessage(m.bytes)?.kind ?? '?'));
    t.open({ output: 'Axe-Fx III', inputs: ['Axe-Fx III'] });
    t.send(requests().queryPresetName());
    await until(() => got.length > 0);
    expect(got).toEqual(['presetName']);
    expect(() => {
      t.open({ output: 'Nope', inputs: [] });
    }).toThrow(/no output port/);
  });

  it('runs the adaptor end to end, with a second client sharing the port', async () => {
    const { port, sim } = await serve();
    const t = client(port);
    const other = client(port);
    await Promise.all([t.ready(), other.ready()]);
    const connection = new AxeFxConnection(t, { quietStartMs: 0, scanMs: 50 });
    cleanup.push(() => {
      connection.stop();
    });
    connection.start();
    await until(() => connection.store.connection === 'live');
    expect(connection.store.value(T.presetName)).toBe('Studio Clean');

    // The other client sees the replies meant for the adaptor, as Axe-Edit does.
    let seen = 0;
    other.onMessage(() => seen++);
    other.open({ output: 'Axe-Fx III', inputs: ['Axe-Fx III'] });
    connection.client?.setScene(2);
    await until(() => connection.store.get(T.scene)?.state === 'confirmed' && seen > 0);
    expect(sim.state.scene).toBe(2);
    expect(connection.store.value(T.scene)).toBe(2);
  });

  it('looks like an unplugged unit while the simulator is away, and reconnects', async () => {
    const server = new BridgeServer({ port: 0 });
    const port = await server.listen();
    const sim = new Simulator(server, { latency: 'quiet' });
    const t = client(port);
    await t.ready();
    expect(t.connected).toBe(true);
    sim.dispose();
    await server.close();
    await until(() => !t.connected);
    expect(t.listPorts()).toEqual({ inputs: [], outputs: [] });
    expect(() => {
      t.send(Uint8Array.of(0xf0, 0xf7));
    }).toThrow();

    const again = new BridgeServer({ port });
    await again.listen();
    const sim2 = new Simulator(again, { latency: 'quiet' });
    cleanup.push(
      () => again.close(),
      () => {
        sim2.dispose();
      },
    );
    await until(() => t.listPorts().outputs.length > 0);
    expect(t.connected).toBe(true);
  });

  it('tells clients when the unit is unplugged', async () => {
    const { port, sim } = await serve();
    const t = client(port);
    await t.ready();
    sim.unplug();
    await until(() => t.listPorts().outputs.length === 0);
    sim.plug();
    await until(() => t.listPorts().outputs.length === 1);
  });
});
