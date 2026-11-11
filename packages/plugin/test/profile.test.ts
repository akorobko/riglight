// The bundled profiles: a Riglight Slot on every key of each model, Render Test (Test Images on
// every key of an XL), the same bytes every build.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { layoutFor } from '@riglight/deck';
import { PLUGIN_DIR } from '../scripts/paths.ts';
import {
  manifestProfiles,
  pageFolder,
  PROFILES,
  profileEntries,
  RIGLIGHT_PROFILES,
  stableUuid,
  XL,
  XL_MODEL,
} from '../scripts/profile.ts';
import { unzip, zip } from '../scripts/zip.ts';
import { actionUuid, PLUGIN_UUID, RIGLIGHT_PROFILE_BY_TYPE } from '../src/ids.ts';

interface PageManifest {
  Controllers: {
    Type: string;
    Actions: Record<string, { UUID: string; Plugin: { UUID: string } }>;
  }[];
}

const renderTest = PROFILES.find((p) => p.kind === 'test-image') ?? {
  file: 'missing',
  name: 'missing',
  kind: 'test-image',
  actionName: 'missing',
  device: XL,
};

const filesOf = (p: (typeof PROFILES)[number]) =>
  new Map(
    profileEntries(p, '0.1.0.0').map((e) => [
      e.name,
      JSON.parse(Buffer.from(e.data).toString('utf8')) as unknown,
    ]),
  );

describe('the Riglight profiles', () => {
  it.each(RIGLIGHT_PROFILES.map((p) => [p.file, p] as const))(
    '%s puts a Riglight Slot on every key of its model',
    (_, p) => {
      const files = filesOf(p);
      const [root, page] = [...files.keys()];
      expect(files.get(root ?? '')).toMatchObject({ Device: { Model: p.device.model } });
      const actions = (files.get(page ?? '') as PageManifest).Controllers[0]?.Actions ?? {};
      expect(Object.keys(actions)).toHaveLength(p.device.columns * p.device.rows);
      for (const action of Object.values(actions)) expect(action.UUID).toBe(actionUuid('slot'));
      // The plugin has a layout made for that grid.
      expect(layoutFor(p.device.columns, p.device.rows).pages.length).toBeGreaterThan(1);
    },
  );

  it('are all in the manifest, installed automatically where the model code was seen', () => {
    const manifest = JSON.parse(readFileSync(join(PLUGIN_DIR, 'manifest.json'), 'utf8')) as {
      Profiles: unknown[];
    };
    expect(manifest.Profiles).toEqual(manifestProfiles());
    const auto = manifestProfiles()
      .filter((p) => p.AutoInstall === true)
      .map((p) => p.Name);
    expect(auto).toEqual([
      'profiles/Riglight-XL',
      'profiles/Riglight-15',
      'profiles/Riglight-Mini',
      'profiles/RenderTest',
    ]);
  });

  it('are the ones Open Riglight switches each device type to', () => {
    expect(RIGLIGHT_PROFILE_BY_TYPE).toEqual(
      Object.fromEntries(RIGLIGHT_PROFILES.map((p) => [p.device.deviceType, p.file])),
    );
  });
});

describe('the bundled profiles', () => {
  const entries = profileEntries(renderTest, '0.1.0.0');
  const files = new Map(
    entries.map((e) => [e.name, JSON.parse(Buffer.from(e.data).toString('utf8')) as unknown]),
  );

  it('is one XL page with Test Images on each of the 32 keys', () => {
    const [root, page] = [...files.keys()];
    expect(root).toMatch(/^[0-9A-F-]{36}\.sdProfile\/manifest\.json$/);
    const manifest = files.get(root ?? '') as {
      Pages: { Current: string; Default: string; Pages: string[] };
      Version: string;
    };
    expect(manifest).toMatchObject({ Device: { Model: XL_MODEL }, Version: '2.0' });
    expect(manifest.Pages.Pages).toEqual([manifest.Pages.Current]);
    // The page lives in the folder named by its encoded ID, as in the app's own 2.0 bundles.
    expect(page).toBe(
      `${(root ?? '').split('/')[0] ?? ''}/Profiles/${pageFolder(manifest.Pages.Current)}/manifest.json`,
    );
    const actions = (files.get(page ?? '') as PageManifest).Controllers[0]?.Actions ?? {};
    const keys = Object.keys(actions);
    expect(keys).toHaveLength(32);
    expect(keys).toContain('7,3');
    expect(keys).not.toContain('3,7');
    for (const action of Object.values(actions)) {
      expect(action.UUID).toBe(actionUuid('test-image'));
      expect(action.Plugin.UUID).toBe(PLUGIN_UUID);
    }
  });

  it('has an empty default page that the page list leaves out, as the app writes it', () => {
    const [root, , empty] = [...files.keys()];
    const manifest = files.get(root ?? '') as { Pages: { Default: string; Pages: string[] } };
    expect(manifest.Pages.Pages).not.toContain(manifest.Pages.Default);
    expect(empty).toBe(
      `${(root ?? '').split('/')[0] ?? ''}/Profiles/${pageFolder(manifest.Pages.Default)}/manifest.json`,
    );
    expect(files.get(empty ?? '')).toEqual({
      Controllers: [{ Actions: {}, Type: 'Keypad' }],
      Icon: '',
      Name: '',
    });
  });

  it('names page folders like the app: base32hex without U, then Z', () => {
    // Page IDs from bundles the app ships or imports, and the folders it keeps them in.
    expect(pageFolder('44bbdee2-49c7-4fa1-9946-d47f3bd6e582')).toBe('8ITTTOI9OT7Q36A6QHWJNLN5G8Z');
    expect(pageFolder('4501671e-39a0-4771-bcfc-efb7bbf72204')).toBe('8K0ME7HPK13N3F7STVRRNTP20GZ');
    expect(pageFolder('61d1eb3b-6084-425d-8886-8cf121c1b061')).toBe('C78VMER0GH15R246HJOI3GDGC4Z');
    expect(pageFolder('F5BAC9C2-470D-53FB-9A68-99BC95DE96D5')).toBe('VMTCJGI71L9WN6J8J6V9BNKMQKZ');
  });

  it('is the same archive on every build, and reads back', () => {
    const a = zip(entries);
    expect(zip(profileEntries(renderTest, '0.1.0.0')).equals(a)).toBe(true);
    expect(unzip(a).map((e) => [e.name, Buffer.from(e.data).toString('utf8')])).toEqual(
      entries.map((e) => [e.name, Buffer.from(e.data).toString('utf8')]),
    );
  });

  it('derives UUIDs from names', () => {
    expect(stableUuid('x')).toBe(stableUuid('x'));
    expect(stableUuid('x')).not.toBe(stableUuid('y'));
    expect(stableUuid('x')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});
