// The virtual deck's HTTP API against its own simulator, without a browser (the browser tests
// are in e2e/ and run with npm run e2e).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { InspectorView } from '@riglight/deck';
import { VirtualDeck } from '../src/server.ts';

let deck: VirtualDeck;

beforeAll(async () => {
  deck = new VirtualDeck({ port: 0 });
  await deck.start();
});

afterAll(async () => {
  await deck.stop();
});

const get = async (path: string): Promise<unknown> => (await fetch(new URL(path, deck.url))).json();

const post = (path: string, body: unknown) =>
  fetch(new URL(path, deck.url), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

type Views = Record<string, Record<string, unknown> | undefined>;

async function until(test: () => Promise<boolean>, timeoutMs = 5000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!(await test())) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

const view = async (id: string) => ((await get('/api/views')) as Views)[id];

describe('the virtual deck server', () => {
  it('serves the page and the Riglight profile', async () => {
    const html = await (await fetch(deck.url)).text();
    expect(html).toContain('<div id="deck"');
    expect(html).toContain('aria-label="Stream Deck XL"');
    const state = (await get('/api/state')) as { profile: string; keys: string[] };
    expect(state.profile).toBe('riglight');
    expect(state.keys).toHaveLength(32);
  });

  it('passes key presses to the deck runtime', async () => {
    await until(async () => (await view('riglight:0,2'))?.link === 'live');
    // Scene 2, the second key of the top row.
    await post('/api/key', { id: 'riglight:1,0', action: 'down' });
    await post('/api/key', { id: 'riglight:1,0', action: 'up' });
    await until(async () => (await view('riglight:1,0'))?.active === true);
    expect(deck.unit.state.scene).toBe(1);
  });

  it('takes a change made on the unit, and the keys follow it', async () => {
    const r = await post('/api/unit', { command: 'scene 3' });
    expect(await r.json()).toEqual({ reply: 'scene 3 "Edge"' });
    await until(async () => (await view('riglight:2,0'))?.active === true);
    expect((await post('/api/unit', { line: 7 })).status).toBe(400);
  });

  it('switches profiles', async () => {
    await post('/api/profile', { profile: 'own' });
    expect(deck.shownProfile).toBe('own');
    const state = (await get('/api/state')) as { keys: string[] };
    expect(state.keys).toContain('own:7,3');
    await post('/api/profile', { profile: 'riglight' });
  });

  it('hands out Control Center links, and sends one when the Status key is tapped', async () => {
    const { url } = (await get('/api/control-center?section=connection')) as { url: string };
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/\?t=[\w-]+#connection$/);
    const opened = await fetch(url, { redirect: 'manual' });
    expect(opened.status).toBe(303);
    expect(opened.headers.get('set-cookie')).toMatch(/HttpOnly; SameSite=Strict/);

    const events = new AbortController();
    const stream = await fetch(new URL('/events', deck.url), { signal: events.signal });
    const reader = stream.body?.pipeThrough(new TextDecoderStream()).getReader();
    if (!reader) throw new Error('no event stream');
    await post('/api/key', { id: 'riglight:0,2', action: 'down' });
    await post('/api/key', { id: 'riglight:0,2', action: 'up' });
    let text = '';
    let open: RegExpExecArray | null = null;
    while (!open) {
      const { done, value } = await reader.read();
      if (done) throw new Error('the event stream ended');
      text += value;
      open = /event: open\ndata: (.*)\n\n/.exec(text);
    }
    events.abort();
    expect(JSON.parse(open[1] ?? '')).toEqual({
      url: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/\?t=[\w-]+#connection$/) as string,
    });
  });

  it('answers a Property Inspector like the plugin, and the key follows its changes', async () => {
    const page = await fetch(new URL('/pi/index.html', deck.url));
    expect(await page.text()).toContain('<script src="pi.js"></script>');
    await post('/api/profile', { profile: 'own' });
    const ws = new WebSocket(deck.url.replace('http', 'ws'));
    const views: InspectorView[] = [];
    ws.on('message', (data: Buffer) => {
      const m = JSON.parse(data.toString('utf8')) as { payload: { view: InspectorView } };
      views.push(m.payload.view);
    });
    await new Promise((resolve) => {
      ws.once('open', resolve);
    });
    ws.send(JSON.stringify({ event: 'registerPropertyInspector', uuid: 'own:3,0' }));
    await until(async () => Promise.resolve(views.length > 0));
    expect(views[0]?.summary).toMatch(/^Selects scene 1\b.*Clean/);
    ws.send(
      JSON.stringify({
        event: 'sendToPlugin',
        context: 'own:3,0',
        payload: { event: 'set', key: 'scene', value: 4 },
      }),
    );
    await until(async () =>
      Promise.resolve(/^Selects scene 4\b/.test(views.at(-1)?.summary ?? '')),
    );
    ws.close();
    // Kept across a profile switch, as the app keeps an action's settings.
    await post('/api/profile', { profile: 'riglight' });
    await post('/api/profile', { profile: 'own' });
    await until(async () => (await view('own:3,0'))?.n === 4);
    await post('/api/profile', { profile: 'riglight' });
  });

  it('opens the Riglight profile from My page, and goes back with the page key held', async () => {
    await post('/api/profile', { profile: 'own' });
    await post('/api/key', { id: 'own:7,3', action: 'down' });
    await post('/api/key', { id: 'own:7,3', action: 'up' });
    await until(async () => Promise.resolve(deck.shownProfile === 'riglight'));
    await post('/api/key', { id: 'riglight:7,3', action: 'down' });
    await new Promise((resolve) => setTimeout(resolve, 700));
    await post('/api/key', { id: 'riglight:7,3', action: 'up' });
    await until(async () => Promise.resolve(deck.shownProfile === 'own'));
    await post('/api/profile', { profile: 'riglight' });
  });

  it('shows other decks: a Mini gets its own layout and the launcher on My page', async () => {
    const mini = new VirtualDeck({ port: 0, deck: 'mini', profile: 'own' });
    await mini.start();
    try {
      const state = (await (await fetch(new URL('/api/state', mini.url))).json()) as {
        keys: string[];
        columns: number;
        rows: number;
      };
      expect([state.columns, state.rows]).toEqual([3, 2]);
      expect(state.keys).toContain('own:2,1');
    } finally {
      await mini.stop();
    }
  });

  it('refuses a Property Inspector socket from another web page', async () => {
    const ws = new WebSocket(deck.url.replace('http', 'ws'), { origin: 'http://example.com' });
    await expect(
      new Promise((resolve, reject) => {
        ws.once('open', resolve);
        ws.once('error', reject);
      }),
    ).rejects.toThrow();
  });

  it('refuses requests it does not understand', async () => {
    expect((await post('/api/key', { id: 'x', action: 'hold' })).status).toBe(400);
    expect((await post('/api/profile', { profile: 'other' })).status).toBe(400);
    expect((await fetch(new URL('/nothing', deck.url))).status).toBe(404);
  });
});
