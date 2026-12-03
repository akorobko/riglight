import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@riglight/deck';
import { T } from '@riglight/model';
import type { PacketEntry } from '../src/diagnostics.ts';
import type { BlockListResult, Notifications } from '../src/protocol.ts';
import { ControlCenterServer, type UiFiles } from '../src/server.ts';
import { get, login, RpcClient, TestHost } from './helpers.ts';

const FILES: UiFiles = new Map([
  ['/index.html', { type: 'text/html; charset=utf-8', body: '<!doctype html><p>page</p>' }],
  ['/app.js', { type: 'text/javascript; charset=utf-8', body: 'console.log(1)' }],
]);

let host: TestHost;
let server: ControlCenterServer;
let wall: number;
const clients: RpcClient[] = [];

beforeEach(async () => {
  host = new TestHost();
  wall = 1_000_000;
  server = new ControlCenterServer({ host, files: FILES, clock: () => wall });
  await server.start();
});

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server.stop();
});

async function connect(): Promise<RpcClient> {
  const cookie = await login(server.link());
  const c = await RpcClient.open(`ws://127.0.0.1:${String(server.port)}/rpc`, {
    cookie,
    origin: server.origin,
  });
  clients.push(c);
  return c;
}

describe('the Control Center server', () => {
  it('listens on 127.0.0.1 only, on a port of its own', () => {
    expect(server.port).toBeGreaterThan(0);
    expect(server.origin).toBe(`http://127.0.0.1:${String(server.port)}`);
  });

  it('refuses the page without a link', async () => {
    const reply = await get(`${server.origin}/`);
    expect(reply.status).toBe(403);
    expect(reply.body).toMatch(/Status key/);
    expect((await get(`${server.origin}/app.js`)).status).toBe(403);
  });

  it('swaps a link for a session cookie, once, and serves the page with it', async () => {
    const link = server.link('backup');
    expect(link).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/\?t=[\w-]{32}#backup$/);
    const first = await get(link);
    expect(first.status).toBe(303);
    expect(first.headers.location).toBe('/');
    const cookie = first.headers['set-cookie']?.[0] ?? '';
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);

    // The token is used up: without the cookie the link is refused.
    expect((await get(link)).status).toBe(403);

    const session = cookie.split(';')[0] ?? '';
    const page = await get(`${server.origin}/`, { cookie: session });
    expect(page.status).toBe(200);
    expect(page.body).toContain('page');
    expect(page.headers['content-security-policy']).toMatch(/default-src 'self'/);
    expect(page.headers['cache-control']).toBe('no-store');
    expect((await get(`${server.origin}/app.js`, { cookie: session })).body).toBe('console.log(1)');
    expect((await get(`${server.origin}/missing.js`, { cookie: session })).status).toBe(404);
    // The same link opened again in that browser just shows the page.
    expect((await get(link, { cookie: session })).status).toBe(303);
  });

  it('lets a link expire after two minutes', async () => {
    const link = server.link();
    wall += 120_001;
    expect((await get(link)).status).toBe(403);
  });

  it('answers only to its own address in the Host header', async () => {
    const cookie = await login(server.link());
    const reply = await get(`${server.origin}/`, {
      cookie,
      host: `evil.example:${String(server.port)}`,
    });
    expect(reply.status).toBe(421);
    const local = await get(`${server.origin}/`, {
      cookie,
      host: `localhost:${String(server.port)}`,
    });
    expect(local.status).toBe(200);
  });

  it('opens the WebSocket only for the page itself, with a session', async () => {
    const url = `ws://127.0.0.1:${String(server.port)}/rpc`;
    const cookie = await login(server.link());
    await expect(RpcClient.open(url, { origin: server.origin })).rejects.toThrow(/403/);
    await expect(RpcClient.open(url, { cookie, origin: 'http://evil.example' })).rejects.toThrow(
      /403/,
    );
    await expect(
      RpcClient.open(`ws://127.0.0.1:${String(server.port)}/other`, {
        cookie,
        origin: server.origin,
      }),
    ).rejects.toThrow(/403/);
    const ok = await RpcClient.open(url, { cookie, origin: server.origin });
    clients.push(ok);
    const hello = await ok.call('hello');
    expect(hello.result).toMatchObject({
      version: '0.1.0',
      settings: DEFAULT_SETTINGS,
      defaults: DEFAULT_SETTINGS,
    });
  });

  it('answers bad requests with JSON-RPC errors', async () => {
    const c = await connect();
    expect((await c.raw('not json')).error?.code).toBe(-32700);
    expect((await c.raw('{"jsonrpc":"2.0","method":"hello"}')).error?.code).toBe(-32600);
    expect((await c.call('nope')).error?.code).toBe(-32601);
    expect((await c.call('subscribe', { topics: ['weather'] })).error?.code).toBe(-32602);
    expect((await c.call('settings.save', {})).error?.code).toBe(-32602);
  });

  it('saves settings through the host, clamped, and tells every page', async () => {
    const a = await connect();
    const b = await connect();
    const told = b.waitFor(
      (n) =>
        n.method === 'settings' &&
        (n.params as Notifications['settings']).gestures.longPressMs === 200,
    );
    await b.call('subscribe', { topics: ['settings'] });
    const reply = await a.call('settings.save', {
      settings: { ...DEFAULT_SETTINGS, gestures: { ...DEFAULT_SETTINGS.gestures, longPressMs: 5 } },
    });
    expect(reply.result).toMatchObject({
      settings: { gestures: { longPressMs: 200 } },
      problems: ['gestures.longPressMs: 5 is below 200'],
    });
    expect(host.saved).toHaveLength(1);
    await told;
  });

  it('checks settings without saving them (an imported file)', async () => {
    const c = await connect();
    const reply = await c.call('settings.check', {
      settings: { ...DEFAULT_SETTINGS, theme: 'neon' },
    });
    expect(reply.result).toMatchObject({
      settings: { theme: 'dark' },
      problems: ['theme: expected one of dark, high-contrast, colourful'],
    });
    expect(host.saved).toEqual([]);
  });

  it('streams the store itself: everything first, then what changed', async () => {
    host.rig.store.applyDevice([{ target: T.scene, value: 2 }]);
    const c = await connect();
    const first = c.waitFor((n) => n.method === 'store');
    await c.call('subscribe', { topics: ['store'] });
    expect((await first).params).toEqual({
      reset: true,
      set: [{ key: 'scene', target: T.scene, value: 2, state: 'confirmed' }],
      removed: [],
    });

    const changed = c.waitFor((n) => n.method === 'store');
    host.rig.store.setPending(T.scene, 4);
    expect((await changed).params).toMatchObject({
      reset: false,
      set: [{ key: 'scene', value: 4, state: 'pending' }],
    });

    const removed = c.waitFor((n) => n.method === 'store');
    host.rig.store.clear();
    expect((await removed).params).toMatchObject({ removed: ['scene'] });
  });

  it('streams the MIDI log, and clears it', async () => {
    const entry: Omit<PacketEntry, 'n'> = {
      at: 1,
      dir: 'in',
      name: 'Scene',
      bytes: 'F0 00 01 74 10 0C 02 19 F7',
      note: 'scene 3',
      push: false,
      poll: false,
      ignored: false,
    };
    host.diagnostics.log.add(entry);
    const c = await connect();
    const first = c.waitFor((n) => n.method === 'packets');
    await c.call('subscribe', { topics: ['packets'] });
    expect((await first).params).toMatchObject({
      reset: true,
      entries: [{ n: 1, name: 'Scene' }],
    });

    const more = c.waitFor((n) => n.method === 'packets');
    host.diagnostics.log.add({ ...entry, at: 2, dir: 'out' });
    expect((await more).params).toMatchObject({ reset: false, entries: [{ n: 2, dir: 'out' }] });

    const cleared = c.waitFor((n) => n.method === 'packets');
    await c.call('packets.clear');
    expect((await cleared).params).toMatchObject({ reset: true, entries: [] });
  });

  it('streams the connection report with the Setup Assistant checks', async () => {
    const c = await connect();
    const first = c.waitFor((n) => n.method === 'connection');
    await c.call('subscribe', { topics: ['connection'] });
    const params = (await first).params as Notifications['connection'];
    expect(params.report.link).toBe('idle');
    expect(params.checks.map((k) => k.id)).toEqual([
      'port',
      'reply',
      'sync',
      'select',
      'push',
      'beat',
      'pc',
    ]);
  });

  it('reads the unit again, and tries a preset select, when asked', async () => {
    const c = await connect();
    expect((await c.call('unit.resync')).result).toBeNull();
    // Not connected: nothing is sent.
    expect((await c.call('setup.trySelect')).result).toEqual({ sent: false });
  });

  it('hands out the built-in layouts, and draws a page of a draft through the host', async () => {
    const drawn: { page: number; keySize: number; first: unknown }[] = [];
    host.preview = (layout, page, keySize) => {
      drawn.push({ page, keySize, first: layout.pages[page]?.keys[0] });
      return layout.pages[page]?.keys.map((k) => k.type) ?? [];
    };
    const c = await connect();
    const hello = (await c.call('hello')).result as {
      builtInLayouts: Record<string, { pages: { name: string }[] }>;
    };
    expect(Object.keys(hello.builtInLayouts)).toEqual(['8x4', '5x3', '4x2', '3x2']);
    expect(hello.builtInLayouts['8x4']?.pages.map((p) => p.name)).toEqual([
      'Perform',
      'Blocks',
      'Presets',
    ]);
    const mini = {
      columns: 3,
      rows: 2,
      pages: [{ name: 'One', keys: [{ type: 'tuner' }, { type: 'detail', control: 'back' }] }],
    };
    const reply = await c.call('layout.preview', { layout: mini, page: 0 });
    // Tidied as the settings would be: a key that is not a key is empty, the page key is added.
    expect(reply.result).toEqual({
      images: ['tuner', 'empty', 'empty', 'empty', 'empty', 'page'],
    });
    expect(drawn).toEqual([{ page: 0, keySize: 72, first: { type: 'tuner' } }]);
    expect(
      (await c.call('layout.preview', { layout: { columns: 99 }, page: 0 })).error,
    ).toMatchObject({ code: -32602 });
    expect((await c.call('layout.blocks')).result).toEqual({ blocks: [] });
  });

  it('lists every block for the Blocks section, and draws them with a draft’s names', async () => {
    const asked: { ids: readonly number[]; blocks: unknown }[] = [];
    host.previewBlocks = (ids, blocks) => {
      asked.push({ ids, blocks });
      return ids.map(String);
    };
    const c = await connect();
    const list = (await c.call('blocks.list')).result as BlockListResult;
    expect(list.loaded).toEqual([]);
    const amp = list.types.find((t) => t.name === 'Amp');
    expect(amp?.blocks).toEqual([
      { id: 58, label: 'Amp 1' },
      { id: 59, label: 'Amp 2' },
      { id: 60, label: 'Amp 3' },
      { id: 61, label: 'Amp 4' },
    ]);
    // Blocks no key turns on or off are left out.
    expect(list.types.some((t) => t.name === 'Input' || t.name === 'Tuner')).toBe(false);
    const reply = await c.call('blocks.preview', {
      ids: [58],
      blocks: { '58': { label: ' Crunch ', color: 'not a colour' } },
    });
    expect(reply.result).toEqual({ images: ['58'] });
    // Checked as a save would check them.
    expect(asked).toEqual([{ ids: [58], blocks: { '58': { label: 'Crunch' } } }]);
  });
});
