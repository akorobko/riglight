// Writes the bundled profiles, each one page with the same action on every key: a Riglight
// profile per model (a Riglight Slot on each key; the plugin's layout for that deck size does the
// rest, docs/design/03-ux.md) and, in development builds, Render Test (Test Images on each key
// of an XL, for reviewing the renderer). On other decks, drag the action onto the keys by hand.
//
// A profile names the device model it is for. The model codes of the XL, the 15-key and the
// 6-key models are the ones the app writes in its own profiles; those of the Neo and the + are
// inferred from the same pattern and still to be checked against a profile the app exported, so
// those two profiles are not installed automatically.
//
// The .streamDeckProfile format is not documented. This follows the version 2.0 bundles the app
// itself ships and imports (its own XL default profile, other plugins' profiles): a ZIP with
// `<profile>.sdProfile/manifest.json` (device model, page list) and one
// `Profiles/<page folder>/manifest.json` per page whose Keypad controller maps "column,row" to
// actions. In 2.0 a page's folder is named by its encoded ID (pageFolder), not the plain UUID:
// with plain UUIDs the app finds no page and rejects the file as "content corrupted". As in the
// app's own profiles, `Pages.Default` names a separate empty page that `Pages.Pages` leaves out.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ACTIONS } from '@riglight/deck';
import { PLUGIN_UUID, RENDER_TEST_PROFILE, actionUuid, type ActionKind } from '../src/ids.ts';
import { PLUGIN_DIR } from './paths.ts';
import { zip, type ZipEntry } from './zip.ts';

/** Stream Deck XL, as the app writes it in profiles (DeviceType 2 in the plugin manifest). */
export const XL_MODEL = '20GAT9901';

/** A device model a profile is for. */
export interface ProfileDevice {
  /** The model code the app writes in a profile's manifest. */
  readonly model: string;
  /** DeviceType in the plugin manifest (the SDK's DeviceType). */
  readonly deviceType: number;
  readonly columns: number;
  readonly rows: number;
  /** The model code was seen in a profile the app wrote; false: inferred. */
  readonly seen: boolean;
}

export const XL: ProfileDevice = {
  model: XL_MODEL,
  deviceType: 2,
  columns: 8,
  rows: 4,
  seen: true,
};
/** The 15-key Stream Deck (the app opens profiles of the original model on the MK.2 too). */
export const FIFTEEN: ProfileDevice = {
  model: '20GAA9901',
  deviceType: 0,
  columns: 5,
  rows: 3,
  seen: true,
};
export const MINI: ProfileDevice = {
  model: '20GAI9901',
  deviceType: 1,
  columns: 3,
  rows: 2,
  seen: true,
};
export const NEO: ProfileDevice = {
  model: '20GBJ9901',
  deviceType: 9,
  columns: 4,
  rows: 2,
  seen: false,
};
export const PLUS: ProfileDevice = {
  model: '20GBD9901',
  deviceType: 7,
  columns: 4,
  rows: 2,
  seen: false,
};

/** A UUID derived from a name, so the profile is the same on every build. */
export function stableUuid(name: string): string {
  const h = createHash('sha1').update(`${PLUGIN_UUID}/${name}`).digest();
  h[6] = ((h[6] ?? 0) & 0x0f) | 0x50; // version 5 (name-based, SHA-1)
  h[8] = ((h[8] ?? 0) & 0x3f) | 0x80; // RFC 4122 variant
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

/** The alphabet of page folder names: base32hex with "U" left out and "W" added. */
const PAGE_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTVW';

/**
 * The folder a version 2.0 profile keeps a page in: the page UUID's 16 bytes, 5 bits at a time
 * from the first byte (the last group padded with zero bits), in PAGE_ALPHABET, then "Z".
 */
export function pageFolder(uuid: string): string {
  const bytes = Buffer.from(uuid.replaceAll('-', ''), 'hex');
  let out = '';
  let bits = 0;
  let value = 0;
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += PAGE_ALPHABET[(value >> bits) & 31] ?? '';
    }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += PAGE_ALPHABET[(value << (5 - bits)) & 31] ?? '';
  return `${out}Z`;
}

export interface BundledProfile {
  /** Path in the plugin folder without the extension, as the manifest names it. */
  readonly file: string;
  /** Name the app shows. */
  readonly name: string;
  /** The action on every key, and its name as the manifest has it. */
  readonly kind: ActionKind;
  readonly actionName: string;
  readonly device: ProfileDevice;
}

const actionName = (kind: ActionKind): string => ACTIONS.find((a) => a.kind === kind)?.name ?? kind;

const riglight = (file: string, name: string, device: ProfileDevice): BundledProfile => ({
  file: `profiles/${file}`,
  name,
  kind: 'slot',
  actionName: actionName('slot'),
  device,
});

/** The Riglight profiles, one per model, as the manifest names them. */
export const RIGLIGHT_PROFILES: readonly BundledProfile[] = [
  riglight('Riglight32', 'Riglight 32 keys', XL),
  riglight('Riglight15', 'Riglight 15 keys', FIFTEEN),
  riglight('Riglight6', 'Riglight 6 keys', MINI),
  riglight('Riglight8Neo', 'Riglight 8 keys', NEO),
  riglight('Riglight8Plus', 'Riglight 8 keys', PLUS),
];

export const PROFILES: readonly BundledProfile[] = [
  ...RIGLIGHT_PROFILES,
  {
    file: RENDER_TEST_PROFILE,
    name: 'Riglight Render Test',
    kind: 'test-image',
    actionName: actionName('test-image'),
    device: XL,
  },
];

/** The manifest's Profiles entries for the bundled profiles. */
export function manifestProfiles(): Record<string, unknown>[] {
  return PROFILES.map((p) => ({
    Name: p.file,
    DeviceType: p.device.deviceType,
    Readonly: false,
    DontAutoSwitchWhenInstalled: true,
    AutoInstall: p.device.seen,
  }));
}

function action(
  p: BundledProfile,
  column: number,
  row: number,
  version: string,
): Record<string, unknown> {
  return {
    ActionID: stableUuid(`${p.file}/key/${String(column)},${String(row)}`),
    LinkedTitle: true,
    Name: p.actionName,
    Plugin: { Name: 'Riglight', UUID: PLUGIN_UUID, Version: version },
    Resources: null,
    Settings: {},
    State: 0,
    States: [
      {
        FontFamily: '',
        FontSize: 12,
        FontStyle: '',
        FontUnderline: false,
        Image: '',
        OutlineThickness: 2,
        ShowTitle: false,
        Title: '',
        TitleAlignment: '',
        TitleColor: '#ffffff',
      },
    ],
    UUID: actionUuid(p.kind),
  };
}

const json = (value: unknown): Buffer => Buffer.from(`${JSON.stringify(value, null, 2)}\n`);

/** The files inside a profile archive. */
export function profileEntries(p: BundledProfile, version: string): ZipEntry[] {
  const profile = stableUuid(`${p.file}/profile`).toUpperCase();
  const page = stableUuid(`${p.file}/page/1`);
  const empty = stableUuid(`${p.file}/page/default`);
  const actions: Record<string, unknown> = {};
  for (let row = 0; row < p.device.rows; row++) {
    for (let column = 0; column < p.device.columns; column++) {
      actions[`${String(column)},${String(row)}`] = action(p, column, row, version);
    }
  }
  const root = `${profile}.sdProfile`;
  return [
    {
      name: `${root}/manifest.json`,
      data: json({
        Device: { Model: p.device.model, UUID: '' },
        Name: p.name,
        Pages: { Current: page, Default: empty, Pages: [page] },
        Version: '2.0',
      }),
    },
    {
      name: `${root}/Profiles/${pageFolder(page)}/manifest.json`,
      data: json({ Controllers: [{ Actions: actions, Type: 'Keypad' }], Icon: '', Name: '' }),
    },
    {
      name: `${root}/Profiles/${pageFolder(empty)}/manifest.json`,
      data: json({ Controllers: [{ Actions: {}, Type: 'Keypad' }], Icon: '', Name: '' }),
    },
  ];
}

/**
 * Writes the profiles that a plugin folder's manifest names into that folder; returns their
 * paths. A release manifest names fewer than the development one (scripts/release.ts).
 */
export function writeProfiles(pluginDir = PLUGIN_DIR): string[] {
  const manifest = JSON.parse(readFileSync(join(pluginDir, 'manifest.json'), 'utf8')) as {
    Version: string;
    Profiles?: { Name: string }[];
  };
  const named = new Set((manifest.Profiles ?? []).map((p) => p.Name));
  return PROFILES.filter((p) => named.has(p.file)).map((p) => {
    const file = join(pluginDir, `${p.file}.streamDeckProfile`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, zip(profileEntries(p, manifest.Version)));
    return file;
  });
}
