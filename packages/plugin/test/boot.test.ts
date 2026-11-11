// The built plugin, end to end without the Stream Deck app or the unit: build it against the dev
// bridge into a temporary folder, validate it with the Elgato CLI, start it against a fake app
// and the simulator behind the bridge, and check that it completes its settings, connects, fills
// an XL's Riglight Slots and sends a tap to the unit.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, SETTINGS_VERSION } from '@riglight/deck';
import { renderKey, svgDataUrl } from '@riglight/render';
import { BridgeServer, demoState, Simulator } from '@riglight/simulator';
import { buildPlugin } from '../scripts/build.ts';
import { actionUuid, PLUGIN_UUID } from '../src/ids.ts';
import { FakeStreamDeck, MINI, svgOf, XL, type Json } from './fake-app.ts';

const require = createRequire(import.meta.url);

let tmp: string;
let dir: string;
let server: BridgeServer;
let sim: Simulator;
let app: FakeStreamDeck;

const SLOT = actionUuid('slot');

/** Puts a Riglight Slot on every key of a device; contexts are "<prefix>c,r". */
function fill(prefix: string, device: typeof XL): void {
  for (let row = 0; row < device.size.rows; row++) {
    for (let column = 0; column < device.size.columns; column++) {
      app.appear(`${prefix}${String(column)},${String(row)}`, SLOT, { column, row }, {}, device.id);
    }
  }
}

/** The last image of a key as SVG text. */
const lastSvg = (context: string): string => svgOf(app.images(context).at(-1) ?? '');

/** Waits until the last image sent to a key passes `test`. */
async function until(test: () => boolean, timeoutMs = 10_000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!test()) {
    if (Date.now() > end) throw new Error(`timed out\n${app.output}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

beforeAll(async () => {
  server = new BridgeServer({ port: 0 });
  const port = await server.listen();
  sim = new Simulator(server, { state: demoState(), latency: 'quiet' });
  // The CLI wants the folder to be named after the plugin UUID.
  tmp = mkdtempSync(join(tmpdir(), 'riglight-plugin-'));
  dir = join(tmp, `${PLUGIN_UUID}.sdPlugin`);
  await buildPlugin({ outDir: dir, bridge: `127.0.0.1:${String(port)}` });
  app = new FakeStreamDeck();
  await app.start();
  await app.launch(dir, [XL, MINI]);
}, 90_000);

afterAll(async () => {
  await app.stop();
  sim.removeAllListeners();
  await server.close();
  rmSync(tmp, { recursive: true, force: true });
});

describe('the built plugin', () => {
  it('passes the Elgato CLI validation', () => {
    const cli = require.resolve('@elgato/cli/bin/streamdeck.mjs');
    const out = execFileSync(process.execPath, [cli, 'validate', dir, '--no-update-check'], {
      encoding: 'utf8',
      stdio: 'pipe',
    });
    expect(out).not.toMatch(/error/i);
  }, 30_000);

  it('completes its global settings', async () => {
    const set = await app.waitFor((m) => m.event === 'setGlobalSettings');
    const settings = set.payload as Json;
    expect(settings.version).toBe(SETTINGS_VERSION);
    expect(settings.connection).toEqual(DEFAULT_SETTINGS.connection);
  });

  it("connects to the simulator and fills an XL's Riglight Slots", async () => {
    fill('xl', XL);
    // The quiet start (3 s), then the sync: the Status key (third row, first key) shows the
    // unit live, exactly as the renderer draws it for a 96 px key.
    const live = svgDataUrl(
      renderKey(
        {
          kind: 'status',
          link: 'live',
          device: 'Axe-Fx III',
          firmware: '33.01',
          updates: 'polling',
          hold: 'UPDATES',
        },
        undefined,
        144,
        96,
      ),
    );
    await until(() => app.images('xl0,2').at(-1) === live, 15_000);
    const scene = svgDataUrl(
      renderKey({ kind: 'scene', n: 1, name: 'Clean', active: true }, undefined, 144, 96),
    );
    await until(() => app.images('xl0,0').at(-1) === scene);
    expect(lastSvg('xl7,3')).toContain('<svg');
  }, 30_000);

  it('bypasses a block on a tap', async () => {
    // Studio Clean's Delay 1 (ID 70) is the fifth block of the chain, bypassed in scene 1.
    const delay = () => sim.state.loaded.blocks.find((b) => b.block === 70)?.bypassed[0];
    expect(delay()).toBe(true);
    app.key('keyDown', 'xl4,1', SLOT);
    app.key('keyUp', 'xl4,1', SLOT);
    await until(() => delay() === false);
  });

  it('pages a Mini with its own layout', async () => {
    fill('mini', MINI);
    await until(() => app.images('mini2,1').length > 0);
    const before = app.images('mini0,0').length;
    app.key('keyDown', 'mini2,1', SLOT, MINI.id);
    app.key('keyUp', 'mini2,1', SLOT, MINI.id);
    await until(() => app.images('mini0,0').length > before);
  });
});
