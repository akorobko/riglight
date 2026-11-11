// Puts a fresh build on the deck on macOS in one command:
//
//   npm run deck:reload [-- --bridge] [-- --profile Riglight15] [-- --no-profile]
//
// 1. builds the plugin (scripts/build.ts; --bridge for the simulator),
// 2. links it with the Elgato CLI if `streamdeck list` does not show it yet,
// 3. quits the Stream Deck app and waits until it has gone (the app reads a plugin's action list
//    only when it starts, so `streamdeck restart` misses new actions, and an AppleScript quit
//    can be cancelled by the app),
// 4. starts the app again and waits until it is running,
// 5. imports a bundled profile (Riglight32 for the XL by default) by opening it, retrying until
//    the app takes it: a freshly started app refuses the file for a while (error -600).
//
// Every step prints what it does; any failure stops with a message that says which step failed.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { BRIDGE_ENV } from '@riglight/midi';
import { buildPlugin } from './build.ts';
import { PLUGIN_DIR } from './paths.ts';
import { PLUGIN_UUID } from '../src/ids.ts';

/** The app's name, as AppleScript and `open -a` know it. */
export const APP_NAME = 'Elgato Stream Deck';
/** Matches the app's processes (and the plugins it started) by their path. */
const APP_PATTERN = `${APP_NAME}.app`;

/** What the reload needs from the system; tests pass a fake. */
export interface Shell {
  /** Runs a command; status 0 is success. */
  run(command: string, args: readonly string[]): { status: number; output: string };
  sleep(ms: number): Promise<void>;
  log(line: string): void;
}

export interface ReloadOptions {
  /** The plugin folder, already built. */
  readonly pluginDir: string;
  /** The Elgato CLI's entry script. */
  readonly cli: string;
  /** The profile file to import; undefined: none. */
  readonly profile?: string | undefined;
  /** How long to wait for the app to stop, to start and to take the profile. */
  readonly timeoutMs?: number;
}

const POLL_MS = 500;

const running = (shell: Shell): boolean => shell.run('pgrep', ['-f', APP_PATTERN]).status === 0;

async function waitFor(
  shell: Shell,
  test: () => boolean,
  timeoutMs: number,
  what: () => string,
): Promise<void> {
  for (let waited = 0; !test(); waited += POLL_MS) {
    if (waited >= timeoutMs) {
      throw new Error(`timed out after ${String(timeoutMs / 1000)} s ${what()}`);
    }
    await shell.sleep(POLL_MS);
  }
}

/** Steps 2 to 5 above. */
export async function reload(shell: Shell, options: ReloadOptions): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 60_000;
  const cli = (...args: string[]) => shell.run(process.execPath, [options.cli, ...args]);

  const list = cli('list');
  if (list.status !== 0) throw new Error(`streamdeck list failed:\n${list.output}`);
  if (list.output.includes(PLUGIN_UUID)) {
    shell.log(`Linked: ${PLUGIN_UUID}`);
  } else {
    shell.log(`Linking ${options.pluginDir}`);
    const dev = cli('dev');
    if (dev.status !== 0) throw new Error(`streamdeck dev failed:\n${dev.output}`);
    const link = cli('link', options.pluginDir);
    if (link.status !== 0) throw new Error(`streamdeck link failed:\n${link.output}`);
  }

  if (running(shell)) {
    shell.log(`Quitting ${APP_NAME}`);
    shell.run('pkill', ['-f', APP_PATTERN]);
    await waitFor(
      shell,
      () => !running(shell),
      timeoutMs,
      () => `waiting for ${APP_NAME} to quit`,
    );
  }

  shell.log(`Starting ${APP_NAME}`);
  const open = shell.run('open', ['-a', APP_NAME]);
  if (open.status !== 0) throw new Error(`open -a "${APP_NAME}" failed:\n${open.output}`);
  await waitFor(
    shell,
    () => running(shell),
    timeoutMs,
    () => `waiting for ${APP_NAME} to start`,
  );

  if (options.profile === undefined) return;
  shell.log(`Importing ${options.profile}`);
  let last = '';
  await waitFor(
    shell,
    () => {
      const r = shell.run('open', [options.profile ?? '']);
      last = r.output;
      return r.status === 0;
    },
    timeoutMs,
    () => `waiting for ${APP_NAME} to take the profile:\n${last}`,
  );
  shell.log(
    'Done. Confirm the import in the Stream Deck app if it asks, then select the profile on the deck.',
  );
}

/** The real system. */
export const SYSTEM_SHELL: Shell = {
  run(command, args) {
    const r = spawnSync(command, args, { encoding: 'utf8' });
    return { status: r.status ?? 1, output: `${r.stdout}${r.stderr}`.trim() };
  },
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log: (line) => {
    console.log(line);
  },
};

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      bridge: { type: 'boolean', default: false },
      profile: { type: 'string', default: 'Riglight32' },
      'no-profile': { type: 'boolean', default: false },
    },
  });
  if (process.platform !== 'darwin') {
    console.error('deck:reload runs on macOS only.');
    process.exit(1);
  }
  try {
    const bridge = values.bridge ? (process.env[BRIDGE_ENV] ?? '1') : undefined;
    const dir = await buildPlugin(bridge === undefined ? {} : { bridge });
    console.log(`Built ${dir}`);
    const profile = values['no-profile']
      ? undefined
      : join(PLUGIN_DIR, 'profiles', `${values.profile}.streamDeckProfile`);
    if (profile !== undefined && !existsSync(profile)) {
      throw new Error(`no profile ${profile}`);
    }
    const cli = createRequire(import.meta.url).resolve('@elgato/cli/bin/streamdeck.mjs');
    await reload(SYSTEM_SHELL, { pluginDir: PLUGIN_DIR, cli, profile });
  } catch (e) {
    console.error(`deck:reload stopped: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}
