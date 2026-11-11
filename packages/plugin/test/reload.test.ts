// deck:reload against a fake macOS: the order of the steps, the waits, and the messages when a
// step fails. The real commands are pgrep, pkill, open and the Elgato CLI.

import { describe, expect, it } from 'vitest';
import { APP_NAME, reload, type Shell } from '../scripts/reload.ts';
import { PLUGIN_UUID } from '../src/ids.ts';

interface Mac {
  linked: boolean;
  /** Polls until a quit app has gone. */
  quitPolls: number;
  /** Polls until a started app runs. */
  startPolls: number;
  /** Profile opens refused before one is taken (error -600). */
  refusals: number;
  running: boolean;
}

function fakeMac(state: Partial<Mac> = {}): { shell: Shell; calls: string[]; mac: Mac } {
  const mac: Mac = {
    linked: true,
    quitPolls: 2,
    startPolls: 3,
    refusals: 2,
    running: true,
    ...state,
  };
  const calls: string[] = [];
  let quitting = -1;
  let starting = -1;
  const shell: Shell = {
    run(command, args) {
      const cli = args[0]?.endsWith('streamdeck.mjs') === true;
      const call = cli ? `streamdeck ${args[1] ?? ''}` : `${command} ${args.join(' ')}`;
      if (command !== 'pgrep') calls.push(call);
      if (cli && args[1] === 'list') {
        return { status: 0, output: mac.linked ? `${PLUGIN_UUID} → /x` : 'other.plugin → /y' };
      }
      if (cli) return { status: 0, output: '' };
      if (command === 'pgrep') {
        if (quitting >= 0 && quitting-- === 0) mac.running = false;
        if (starting >= 0 && starting-- === 0) mac.running = true;
        return { status: mac.running ? 0 : 1, output: '' };
      }
      if (command === 'pkill') {
        quitting = mac.quitPolls;
        return { status: 0, output: '' };
      }
      if (command === 'open' && args[0] === '-a') {
        starting = mac.startPolls;
        return { status: 0, output: '' };
      }
      if (command === 'open') {
        if (!mac.running || mac.refusals-- > 0) {
          return { status: 1, output: 'LSOpenURLsWithCompletionHandler() failed with error -600' };
        }
        return { status: 0, output: '' };
      }
      throw new Error(`unexpected ${call}`);
    },
    sleep: () => Promise.resolve(),
    log: () => undefined,
  };
  return { shell, calls, mac };
}

const OPTIONS = {
  pluginDir: '/p',
  cli: '/cli/streamdeck.mjs',
  profile: '/p/Riglight32.streamDeckProfile',
};

describe('deck:reload', () => {
  it('quits the app, waits until it has gone, starts it, waits, then imports the profile', async () => {
    const { shell, calls, mac } = fakeMac();
    await reload(shell, OPTIONS);
    expect(calls).toEqual([
      'streamdeck list',
      'pkill -f Elgato Stream Deck.app',
      `open -a ${APP_NAME}`,
      'open /p/Riglight32.streamDeckProfile',
      'open /p/Riglight32.streamDeckProfile',
      'open /p/Riglight32.streamDeckProfile',
    ]);
    expect(mac.running).toBe(true);
  });

  it('links the plugin when the CLI does not list it', async () => {
    const { shell, calls } = fakeMac({ linked: false });
    await reload(shell, { ...OPTIONS, profile: undefined });
    expect(calls.slice(0, 3)).toEqual(['streamdeck list', 'streamdeck dev', 'streamdeck link']);
  });

  it('starts the app without quitting it when it is not running', async () => {
    const { shell, calls } = fakeMac({ running: false });
    await reload(shell, { ...OPTIONS, profile: undefined });
    expect(calls).toEqual(['streamdeck list', `open -a ${APP_NAME}`]);
  });

  it('says which step timed out', async () => {
    const { shell } = fakeMac({ refusals: 1000 });
    await expect(reload(shell, { ...OPTIONS, timeoutMs: 5000 })).rejects.toThrow(
      /to take the profile:\nLSOpenURLsWithCompletionHandler\(\) failed with error -600/,
    );
  });
});
