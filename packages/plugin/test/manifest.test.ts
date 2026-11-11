// The committed manifest agrees with the action ids and the design rules.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLUGIN_DIR } from '../scripts/paths.ts';
import { pluginVersion, manifestVersion } from '../scripts/release.ts';
import { ACTION_KINDS, actionUuid, PLUGIN_UUID } from '../src/ids.ts';

interface Manifest {
  UUID: string;
  Name: string;
  Author: string;
  Version: string;
  SDKVersion: number;
  Software: { MinimumVersion: string };
  OS: { Platform: string }[];
  Nodejs: { Version: string };
  CodePath: string;
  Icon: string;
  CategoryIcon: string;
  Actions: { UUID: string; Icon: string; States: { Image: string }[]; Controllers: string[] }[];
}

const manifest = JSON.parse(readFileSync(join(PLUGIN_DIR, 'manifest.json'), 'utf8')) as Manifest;

/** An image path in the manifest is written without its extension. */
const imageExists = (path: string, extensions: readonly string[]) =>
  extensions.some((ext) => existsSync(join(PLUGIN_DIR, `${path}${ext}`)));

describe('manifest.json', () => {
  it('targets SDK 3 on Stream Deck 7.1 or later, on macOS and Windows, with Node 24', () => {
    expect(manifest.UUID).toBe(PLUGIN_UUID);
    expect(manifest.SDKVersion).toBe(3);
    expect(manifest.Software.MinimumVersion).toBe('7.1');
    expect(manifest.Nodejs.Version).toBe('24');
    expect(manifest.OS.map((o) => o.Platform).sort()).toEqual(['mac', 'windows']);
    expect(manifest.CodePath).toBe('bin/plugin.js');
  });

  it('is published by the Marketplace organisation and carries no third-party names', () => {
    expect(manifest.Author).toBe('ratio32.com');
    expect(manifest.Name).toBe('Riglight');
    expect(PLUGIN_UUID).not.toMatch(/fractal|axe|elgato|stream ?deck/i);
  });

  it('has the version of packages/plugin/package.json', () => {
    expect(manifest.Version).toBe(manifestVersion(pluginVersion()));
  });

  it('declares exactly the actions the plugin knows, with their icons', () => {
    expect(manifest.Actions.map((a) => a.UUID)).toEqual(ACTION_KINDS.map(actionUuid));
    for (const action of manifest.Actions) {
      expect(action.Controllers).toEqual(['Keypad']);
      expect(imageExists(action.Icon, ['.svg', '.png'])).toBe(true);
      for (const state of action.States)
        expect(imageExists(state.Image, ['.svg', '.png'])).toBe(true);
    }
    expect(imageExists(manifest.Icon, ['.png'])).toBe(true);
    expect(imageExists(manifest.CategoryIcon, ['.svg', '.png'])).toBe(true);
  });
});
