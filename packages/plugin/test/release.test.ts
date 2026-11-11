// The release package: what the release manifest changes, the version, and the packed file.

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { PREBUILD_PLATFORMS } from '../scripts/native.ts';
import { pack } from '../scripts/pack.ts';
import { PLUGIN_DIR, ROOT_DIR } from '../scripts/paths.ts';
import {
  manifestVersion,
  packageName,
  pluginVersion,
  releaseManifest,
  releaseNotes,
} from '../scripts/release.ts';
import { unzip } from '../scripts/zip.ts';
import { RIGLIGHT_PROFILES } from '../scripts/profile.ts';
import { ACTION_KINDS, actionUuid, PLUGIN_UUID, RENDER_TEST_PROFILE } from '../src/ids.ts';

const committed = JSON.parse(readFileSync(join(PLUGIN_DIR, 'manifest.json'), 'utf8')) as {
  Version: string;
  Nodejs: Record<string, unknown>;
  Actions: { UUID: string }[];
  Profiles: { Name: string }[];
};

describe('the release manifest', () => {
  const out = releaseManifest(committed, '1.2.3');

  it('drops the debugger port and carries the four-part version', () => {
    expect(out.Nodejs).not.toHaveProperty('Debug');
    expect(out.Nodejs).toHaveProperty('Version', '24');
    expect(out.Version).toBe('1.2.3.0');
    expect(committed.Nodejs).toHaveProperty('Debug');
  });

  it('drops the Test Images action and the Render Test profile', () => {
    expect(committed.Actions.map((a) => a.UUID)).toContain(actionUuid('test-image'));
    expect(committed.Profiles.map((p) => p.Name)).toContain(RENDER_TEST_PROFILE);
    expect(out.Actions?.map((a) => a.UUID)).toEqual(
      ACTION_KINDS.filter((k) => k !== 'test-image').map(actionUuid),
    );
    expect(out.Profiles?.map((p) => p.Name)).toEqual(RIGLIGHT_PROFILES.map((p) => p.file));
  });

  it('refuses versions the Stream Deck app cannot compare', () => {
    expect(() => manifestVersion('0.2.0-beta.1')).toThrow(/MAJOR.MINOR.PATCH/);
    expect(() => manifestVersion('1.0')).toThrow();
  });
});

describe('releaseNotes', () => {
  const changelog = [
    '# Changelog',
    '',
    '## 0.2.0',
    '',
    '- Second.',
    '',
    '## 0.1.0 - first',
    '',
    '- First.',
    '',
  ].join('\n');

  it('takes the section of one version, without its heading', () => {
    expect(releaseNotes(changelog, '0.2.0')).toBe('- Second.');
    expect(releaseNotes(changelog, '0.1.0')).toBe('- First.');
  });

  it('finds no section for another version, nor for a prefix of one', () => {
    expect(releaseNotes(changelog, '0.3.0')).toBeUndefined();
    expect(releaseNotes(changelog, '0.1')).toBeUndefined();
  });

  it("has a section for the package's version in the repository's CHANGELOG.md", () => {
    const text = readFileSync(join(ROOT_DIR, 'CHANGELOG.md'), 'utf8');
    expect(releaseNotes(text, pluginVersion())).toBeTruthy();
  });
});

describe('pack', () => {
  const dist = mkdtempSync(join(tmpdir(), 'riglight-pack-'));
  afterAll(() => {
    rmSync(dist, { recursive: true, force: true });
  });

  it('writes one validated .streamDeckPlugin with the MIDI addon for macOS and Windows', async () => {
    const out = await pack(dist);
    expect(out.file).toBe(join(dist, packageName(pluginVersion())));
    expect(out.sha256).toMatch(/^[0-9a-f]{64}$/);

    const entries = unzip(readFileSync(out.file));
    const names = entries.map((e) => e.name);
    const root = `${PLUGIN_UUID}.sdPlugin/`;
    for (const file of [
      'manifest.json',
      'bin/plugin.js',
      'bin/package.json',
      'bin/node_modules/@julusian/midi/package.json',
      'bin/node_modules/@julusian/midi/load-native.js',
      'bin/node_modules/pkg-prebuilds/bindings.js',
      'bin/node_modules/tslib/tslib.js',
      'LICENSE',
      'THIRD-PARTY-NOTICES.txt',
      'imgs/plugin/icon.png',
      'fonts/FiraSansCondensed-Bold.ttf',
      'fonts/FiraSansCondensed-SemiBold.ttf',
      'fonts/OFL.txt',
      // The Control Center page and the Property Inspector, built from source.
      'control-center/index.html',
      'pi/index.html',
      'pi/pi.js',
      'pi/pi.css',
    ]) {
      expect(names, file).toContain(root + file);
    }
    // No debug aids: no Test Images PNGs, no Render Test profile.
    expect(names.filter((n) => n.startsWith(`${root}debug/`))).toEqual([]);
    expect(names).not.toContain(`${root}${RENDER_TEST_PROFILE}.streamDeckProfile`);
    const prebuilds = names
      .filter((n) => n.endsWith('.node'))
      .map((n) => /prebuilds\/midi-([^/]+)\//.exec(n)?.[1])
      .sort();
    expect(prebuilds).toEqual([...PREBUILD_PLATFORMS].sort());
    expect(names.filter((n) => n.includes('/logs/'))).toEqual([]);

    const manifest = entries.find((e) => e.name === `${root}manifest.json`);
    const parsed = JSON.parse(Buffer.from(manifest?.data ?? []).toString('utf8')) as {
      Version: string;
      Nodejs: Record<string, unknown>;
    };
    expect(parsed.Version).toBe(manifestVersion(pluginVersion()));
    expect(parsed.Nodejs).not.toHaveProperty('Debug');

    // MIT asks every copy to keep the notices: the bundled SDK and the copied addon.
    const notices = entries.find((e) => e.name === `${root}THIRD-PARTY-NOTICES.txt`);
    const text = Buffer.from(notices?.data ?? []).toString('utf8');
    for (const name of ['@elgato/streamdeck', '@julusian/midi', 'pkg-prebuilds', 'ws']) {
      expect(text, name).toMatch(new RegExp(`^${name} \\d+\\.\\d+\\.\\d+ \\(MIT\\)$`, 'm'));
    }
    expect(text).toMatch(/^tslib \d+\.\d+\.\d+ \(0BSD\)$/m);
  }, 120_000);
});
