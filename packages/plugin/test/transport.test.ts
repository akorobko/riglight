import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildPlugin } from '../scripts/build.ts';
import { DEV_BRIDGE_FILE, devBridge } from '../src/transport.ts';

const dir = () => mkdtempSync(join(tmpdir(), 'riglight-bridge-'));
const url = (d: string) => pathToFileURL(`${d}/`);

describe('the dev bridge switch', () => {
  it('uses the native addon unless the build left a dev-bridge.json', () => {
    expect(devBridge(url(dir()))).toBeUndefined();
  });

  it('reads the simulator address from dev-bridge.json', () => {
    const d = dir();
    writeFileSync(join(d, DEV_BRIDGE_FILE), JSON.stringify({ address: '127.0.0.1:7400' }));
    expect(devBridge(url(d))).toEqual({ host: '127.0.0.1', port: 7400 });
  });

  it("reads the simulator's 5-pin interface from dev-bridge.json", () => {
    const d = dir();
    writeFileSync(
      join(d, DEV_BRIDGE_FILE),
      JSON.stringify({ address: '127.0.0.1:7400', din: 'USB MIDI Interface' }),
    );
    expect(devBridge(url(d))).toEqual({ host: '127.0.0.1', port: 7400, din: 'USB MIDI Interface' });
  });

  it('never goes into a release build', async () => {
    await expect(buildPlugin({ outDir: dir(), release: true, bridge: '1' })).rejects.toThrow(
      /never to the simulator/,
    );
  });
});
