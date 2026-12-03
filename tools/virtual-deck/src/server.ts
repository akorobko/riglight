// The virtual deck: the deck runtime (packages/deck) on a web page instead of a Stream Deck,
// driven by the simulator in the same process. It shows one deck (an XL unless told otherwise)
// with two profiles: the bundled Riglight profile (a Riglight Slot on every key, as in the
// plugin) and "My page", a page of standalone actions as a user would build it, with Open
// Riglight on it. The browser gets key images through server-sent events and sends key presses
// back.
//
//   GET  /             the page
//   GET  /events       server-sent events: `state` (everything), `image`, `profile`, `alert`, `ok`,
//                      `open` (a link to the Control Center)
//   POST /api/key      {"id": "...", "action": "down" | "up"}
//   POST /api/profile  {"profile": "riglight" | "own"}
//   POST /api/unit     {"command": "..."}: a simulator command (`scene 3`, `unplug`, `editor on`),
//                      as typed into `npm run sim`; answers {"reply": "..."}
//   GET  /api/state    the profile shown, its keys and their images
//   GET  /api/views    what each key shows now, as view models (for tests)
//   GET  /api/control-center?section=…  {"url": a one-time link to the Control Center}
//   GET  /pi/index.html the Property Inspector page (packages/plugin/pi), for a key's settings
//   WebSocket /        the Stream Deck app's side of the Property Inspector protocol
//
// It also runs a Control Center (packages/control-center) for its keys, as the plugin does: a
// tap on the Status key sends an `open` event with a link, and settings saved there apply to
// the keys and the connection at once (they live as long as the server). Key settings work as
// in the Stream Deck app: the page shows the plugin's Property Inspector in a frame and
// connects it to this server, which answers like the plugin.

import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, type WebSocket } from 'ws';
import { ControlCenterServer, Diagnostics, type ControlCenterHost } from '@riglight/control-center';
import {
  blankImage,
  DeckRuntime,
  DEFAULT_SETTINGS,
  Inspectors,
  readGlobalSettings,
  RigConnection,
  SILENT,
  type ActionKind,
  type DeckGeometry,
  type DeckHost,
  type GlobalSettings,
  type JsonObject,
  type JsonValue,
  type Logger,
} from '@riglight/deck';
import { createLoopback, systemClock } from '@riglight/midi';
import { renderKey, svgDataUrl, type KeyView } from '@riglight/render';
import { DIN_PORT, loopbackLink, Simulator } from '@riglight/simulator';
import { runCommand } from '@riglight/simulator/commands';
import { buildUi } from '../../../packages/control-center/scripts/build-ui.ts';
import { buildPi } from '../../../packages/plugin/scripts/build-pi.ts';
import { page } from './page.ts';

export const DEVICE = 'virtual-deck';

/** The decks it can show, with the size of their keys on the device. */
export const DECKS = {
  xl: { name: 'Stream Deck XL', columns: 8, rows: 4, keySize: 96 },
  '15': { name: 'Stream Deck MK.2', columns: 5, rows: 3, keySize: 72 },
  mini: { name: 'Stream Deck Mini', columns: 3, rows: 2, keySize: 72 },
  neo: { name: 'Stream Deck Neo', columns: 4, rows: 2, keySize: 72 },
  plus: { name: 'Stream Deck +', columns: 4, rows: 2, keySize: 120 },
} as const satisfies Record<string, DeckGeometry & { name: string }>;

export type DeckName = keyof typeof DECKS;
export const DECK_NAMES = Object.keys(DECKS) as DeckName[];

export type ProfileName = 'riglight' | 'own';

interface KeyDef {
  readonly kind: ActionKind;
  readonly settings?: JsonObject;
}

/**
 * "My page": standalone actions and Open Riglight, as a user would put them on their own
 * profile. Keys outside the deck are left out, so a Mini shows the top left of it.
 */
const OWN_PAGE: Readonly<Record<string, KeyDef>> = {
  '0,0': { kind: 'preset-step', settings: { direction: 'down' } },
  '1,0': { kind: 'preset' },
  '2,0': { kind: 'preset-step', settings: { direction: 'up' } },
  '3,0': { kind: 'scene', settings: { scene: 1 } },
  '4,0': { kind: 'scene', settings: { scene: 2 } },
  '5,0': { kind: 'scene', settings: { scene: 3 } },
  '6,0': { kind: 'tempo' },
  '7,0': { kind: 'tuner' },
  '0,1': { kind: 'block', settings: { position: 1 } },
  '1,1': { kind: 'block', settings: { position: 2 } },
  '2,1': { kind: 'block', settings: { position: 3 } },
  '3,1': { kind: 'block-channel', settings: { position: 2 } },
  '0,2': { kind: 'looper', settings: { button: 'record' } },
  '1,2': { kind: 'looper', settings: { button: 'play' } },
  '3,2': { kind: 'preset', settings: { preset: 5 } },
  '0,3': { kind: 'status' },
  '7,3': { kind: 'open' },
};

/** The plugin's version, which the Control Center shows. */
const PLUGIN_VERSION = (
  JSON.parse(
    readFileSync(new URL('../../../packages/plugin/package.json', import.meta.url), 'utf8'),
  ) as { version: string }
).version;

/**
 * The keys of a profile. `replaced`: keys of the Riglight profile given other actions in the
 * app ("column,row"), which the plugin no longer sees.
 */
function keysOf(
  profile: ProfileName,
  deck: DeckGeometry,
  replaced: ReadonlySet<string> = new Set(),
): Map<string, KeyDef> {
  const keys = new Map<string, KeyDef>();
  for (let row = 0; row < deck.rows; row++) {
    for (let column = 0; column < deck.columns; column++) {
      const at = `${String(column)},${String(row)}`;
      if (profile === 'riglight' && replaced.has(at)) continue;
      const def = profile === 'riglight' ? { kind: 'slot' as const } : OWN_PAGE[at];
      if (def) keys.set(`${profile}:${at}`, def);
    }
  }
  // A deck too small for the launcher gets it in its last key.
  if (profile === 'own' && ![...keys.values()].some((k) => k.kind === 'open')) {
    keys.set(`own:${String(deck.columns - 1)},${String(deck.rows - 1)}`, { kind: 'open' });
  }
  return keys;
}

export interface VirtualDeckOptions {
  /** HTTP port (default 8080; 0: any free port). */
  readonly port?: number;
  /** Address to listen on (default 127.0.0.1). */
  readonly host?: string;
  /** The deck shown (default xl). */
  readonly deck?: DeckName;
  /** Profile shown first (default riglight). */
  readonly profile?: ProfileName;
  /**
   * Wire the unit's 5-pin Out to a MIDI interface, with Send Realtime SysEx on, so the tuner
   * and the beat show (default true).
   */
  readonly din?: boolean;
  readonly log?: Logger;
}

export class VirtualDeck {
  readonly diagnostics = new Diagnostics();
  readonly rig: RigConnection;
  readonly unit: Simulator;
  readonly deck: DeckGeometry & { readonly name: string };
  private readonly options: VirtualDeckOptions;
  private readonly log: Logger;
  private readonly server: Server;
  private readonly clients = new Set<ServerResponse>();
  private readonly images = new Map<string, string>();
  /** What each key shows (blank keys have none). */
  private readonly views = new Map<string, KeyView>();
  /** The view each key was last drawn from. */
  private readonly drawn = new Map<string, KeyView>();
  private readonly blank = blankImage();
  private runtime: DeckRuntime | undefined;
  private profile: ProfileName;
  private previous: ProfileName;
  private settings: GlobalSettings;
  private controlCenter: ControlCenterServer | undefined;
  private inspectors: Inspectors | undefined;
  /** The Property Inspector page's files. */
  private piFiles = new Map<string, string>();
  private readonly inspectorSockets = new WebSocketServer({ noServer: true });
  /** The open Property Inspector of each key. */
  private readonly piSockets = new Map<string, WebSocket>();
  /** Key settings changed in a Property Inspector, kept across profile switches. */
  private readonly keySettings = new Map<string, JsonObject>();
  /** Keys of the Riglight profile given other actions ("column,row"): POST /api/replaced. */
  private replaced = new Set<string>();

  constructor(options: VirtualDeckOptions = {}) {
    this.options = options;
    this.log = options.log ?? SILENT;
    this.deck = DECKS[options.deck ?? 'xl'];
    this.profile = options.profile ?? 'riglight';
    this.previous = this.profile === 'riglight' ? 'own' : 'riglight';
    const din = options.din !== false;
    const loop = createLoopback({ latencyMs: 1, ports: { inputs: [], outputs: [] } });
    this.unit = new Simulator(loopbackLink(loop), din ? { din: DIN_PORT } : {});
    if (din) this.unit.state.settings.sendRealtimeSysex = true;
    this.rig = new RigConnection({
      transport: loop.host,
      log: this.log,
    });
    this.diagnostics.attach(this.rig);
    // The interface shows as picked in the Control Center, as a user would set it.
    this.settings = din
      ? { ...DEFAULT_SETTINGS, connection: { ...DEFAULT_SETTINGS.connection, pushInput: DIN_PORT } }
      : DEFAULT_SETTINGS;
    this.server = createServer((req, res) => {
      this.handle(req, res).catch((error: unknown) => {
        this.log.error('request failed:', error);
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
    });
    this.server.on('upgrade', (req, socket, head) => {
      // Only this server's own page (its Property Inspector frame), not other web pages.
      const origin = req.headers.origin;
      if (origin !== undefined && new URL(origin).host !== req.headers.host) {
        socket.destroy();
        return;
      }
      this.inspectorSockets.handleUpgrade(req, socket, head, (ws) => {
        this.inspectorSocket(ws);
      });
    });
  }

  /** The page's address once started. */
  get url(): string {
    const a = this.server.address() as AddressInfo | null;
    return a ? `http://${a.address}:${String(a.port)}/` : '';
  }

  get shownProfile(): ProfileName {
    return this.profile;
  }

  /** A one-time link to the Control Center (after start()). */
  controlCenterLink(section?: string): string {
    if (!this.controlCenter) throw new Error('the virtual deck is not running');
    return this.controlCenter.link(section);
  }

  async start(): Promise<void> {
    const o = this.options;
    const host: DeckHost = {
      setImage: (id, image) => {
        this.images.set(id, image);
        const view = image === this.blank ? undefined : this.drawn.get(id);
        if (view) this.views.set(id, view);
        else this.views.delete(id);
        this.broadcast('image', { id, image });
      },
      showAlert: (id) => {
        this.broadcast('alert', { id });
      },
      showOk: (id) => {
        this.broadcast('ok', { id });
      },
      switchBack: () => {
        this.show(this.previous);
      },
      openRiglight: () => {
        this.show('riglight');
        return true;
      },
      // Settings live as long as the server.
      saveSettings: (settings) => {
        this.apply(readGlobalSettings(settings).settings);
      },
      openControlCenter: (section) => {
        this.broadcast('open', { url: this.controlCenterLink(section) });
      },
    };
    this.runtime = new DeckRuntime({
      rig: this.rig,
      host,
      clock: systemClock,
      settings: this.settings,
      log: this.log,
      render: (view, theme, size, keySize, id) => {
        this.drawn.set(id, view);
        return svgDataUrl(renderKey(view, theme, size, keySize));
      },
    });
    this.inspectors = new Inspectors(
      {
        view: (id) => this.runtime?.inspect(id),
        change: (id, key, value) => {
          const next = this.runtime?.changeSetting(id, key, value);
          if (next) this.keySettings.set(id, next);
          return next !== undefined;
        },
        send: (id, update) => {
          this.piSockets
            .get(id)
            ?.send(
              JSON.stringify({ event: 'sendToPropertyInspector', context: id, payload: update }),
            );
        },
        openControlCenter: (section) => {
          this.broadcast('open', { url: this.controlCenterLink(section) });
        },
      },
      systemClock,
    );
    this.piFiles = await buildPi();
    this.controlCenter = new ControlCenterServer({
      host: this.controlCenterHost(),
      files: await buildUi(),
      log: this.log,
    });
    await this.controlCenter.start();
    this.apply(this.settings);
    this.appearAll();
    await new Promise<void>((resolve) => {
      this.server.listen(o.port ?? 8080, o.host ?? '127.0.0.1', resolve);
    });
  }

  /** Settings in use from now on: the connection, the keys and the Control Center follow. */
  private apply(settings: GlobalSettings): void {
    this.settings = settings;
    this.rig.configure(settings.connection);
    this.runtime?.configure(settings);
    this.controlCenter?.settingsChanged();
  }

  private controlCenterHost(): ControlCenterHost {
    return {
      version: `${PLUGIN_VERSION} (virtual deck)`,
      rig: this.rig,
      diagnostics: this.diagnostics,
      clock: systemClock,
      settings: () => this.settings,
      preview: (layout, page, keySize) => this.runtime?.preview(layout, page, keySize) ?? [],
      previewBlocks: (ids, blocks) => this.runtime?.previewBlocks(ids, blocks, 96) ?? [],
      decks: () => this.runtime?.decks() ?? [],
      openRiglight: () => {
        this.show('riglight');
        return true;
      },
      saveSettings: (stored) => {
        const read = readGlobalSettings(stored);
        this.apply(read.settings);
        return read;
      },
    };
  }

  /** Runs a simulator command, as typed into `npm run sim`. */
  command(line: string): string {
    return runCommand(this.unit, line);
  }

  async stop(): Promise<void> {
    await this.controlCenter?.stop();
    this.inspectors?.dispose();
    for (const ws of this.inspectorSockets.clients) ws.terminate();
    this.inspectorSockets.close();
    this.diagnostics.detach();
    this.runtime?.dispose();
    for (const res of this.clients) res.end();
    this.clients.clear();
    await new Promise<void>((resolve) => {
      this.server.close(() => {
        resolve();
      });
    });
    this.rig.stop();
    this.unit.dispose();
  }

  /** Shows a profile: its keys appear, the other profile's keys go away. */
  show(profile: ProfileName): void {
    if (profile === this.profile || !this.runtime) return;
    this.hide();
    this.previous = this.profile;
    this.profile = profile;
    this.broadcast('profile', { profile });
    this.appearAll();
  }

  /** The shown profile's keys go away. */
  private hide(): void {
    for (const id of keysOf(this.profile, this.deck).keys()) {
      this.runtime?.disappear(id);
      this.broadcast('image', { id, image: this.blank });
      this.images.delete(id);
      this.views.delete(id);
      this.drawn.delete(id);
    }
  }

  /** Gives keys of the Riglight profile other actions ("column,row"), or slots again. */
  replace(keys: readonly string[]): void {
    this.hide();
    this.replaced = new Set(keys);
    this.appearAll();
  }

  private appearAll(): void {
    for (const [id, def] of keysOf(this.profile, this.deck, this.replaced)) {
      const at = id
        .slice(id.indexOf(':') + 1)
        .split(',')
        .map(Number);
      this.runtime?.appear({
        id,
        device: DEVICE,
        deck: this.deck,
        kind: def.kind,
        coordinates: { column: at[0] ?? 0, row: at[1] ?? 0 },
        settings: this.keySettings.get(id) ?? def.settings ?? {},
      });
    }
  }

  /** A Property Inspector page, connected the way the Stream Deck app connects it. */
  private inspectorSocket(ws: WebSocket): void {
    let key: string | undefined;
    ws.on('message', (data: Buffer) => {
      const m = JSON.parse(data.toString('utf8')) as {
        event?: unknown;
        uuid?: unknown;
        payload?: JsonValue;
      };
      if (m.event === 'registerPropertyInspector' && typeof m.uuid === 'string') {
        key = m.uuid;
        this.piSockets.set(key, ws);
        this.inspectors?.appear(key);
      } else if (m.event === 'sendToPlugin' && key !== undefined) {
        this.inspectors?.message(key, m.payload ?? null);
      }
    });
    ws.on('close', () => {
      if (key === undefined || this.piSockets.get(key) !== ws) return;
      this.piSockets.delete(key);
      this.inspectors?.disappear(key);
    });
  }

  private broadcast(event: string, data: unknown): void {
    const message = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of this.clients) res.write(message);
  }

  private state(): unknown {
    return {
      profile: this.profile,
      deck: this.deck.name,
      columns: this.deck.columns,
      rows: this.deck.rows,
      keys: [...keysOf(this.profile, this.deck).keys()],
      images: Object.fromEntries(this.images),
    };
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(page(this.deck));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/events') {
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      });
      res.write(`event: state\ndata: ${JSON.stringify(this.state())}\n\n`);
      this.clients.add(res);
      req.on('close', () => {
        this.clients.delete(res);
      });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/state') {
      json(res, 200, this.state());
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/views') {
      json(res, 200, Object.fromEntries(this.views));
      return;
    }
    const pi = /^\/pi\/([\w.]+)$/.exec(url.pathname);
    const piFile = pi?.[1] !== undefined ? this.piFiles.get(pi[1]) : undefined;
    if (req.method === 'GET' && piFile !== undefined) {
      const type = url.pathname.endsWith('.js')
        ? 'text/javascript'
        : url.pathname.endsWith('.css')
          ? 'text/css'
          : 'text/html';
      res.writeHead(200, { 'content-type': `${type}; charset=utf-8` });
      res.end(piFile);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/control-center') {
      json(res, 200, { url: this.controlCenterLink(url.searchParams.get('section') ?? undefined) });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/key') {
      const body = (await readJson(req)) as { id?: unknown; action?: unknown };
      if (typeof body.id !== 'string' || (body.action !== 'down' && body.action !== 'up')) {
        json(res, 400, { error: 'expected {"id", "action": "down" | "up"}' });
        return;
      }
      if (body.action === 'down') this.runtime?.down(body.id);
      else this.runtime?.up(body.id);
      json(res, 200, { ok: true });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/unit') {
      const body = (await readJson(req)) as { command?: unknown };
      if (typeof body.command !== 'string') {
        json(res, 400, { error: 'expected {"command": "..."}' });
        return;
      }
      json(res, 200, { reply: this.command(body.command) });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/replaced') {
      const body = (await readJson(req)) as { keys?: unknown };
      const keys = body.keys;
      if (!Array.isArray(keys) || !keys.every((k) => typeof k === 'string')) {
        json(res, 400, { error: 'expected {"keys": ["column,row", ...]}' });
        return;
      }
      this.replace(keys);
      json(res, 200, { ok: true });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/profile') {
      const body = (await readJson(req)) as { profile?: unknown };
      if (body.profile !== 'riglight' && body.profile !== 'own') {
        json(res, 400, { error: 'expected {"profile": "riglight" | "own"}' });
        return;
      }
      this.show(body.profile);
      json(res, 200, { ok: true });
      return;
    }
    res.writeHead(404);
    res.end();
  }
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    return {};
  }
}
