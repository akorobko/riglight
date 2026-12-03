// What a key's Property Inspector shows (docs/design/03-ux.md, Settings). The plugin builds it
// here, from the action's settings and the unit's state, and the inspector page
// (packages/plugin/pi) only draws it: so the page has no rules of its own, and lists such as
// the preset names or the loaded preset's blocks follow the unit while the inspector is open.
// Every choice is a list to pick from. The pattern comes from Faderlight.

import type { Clock } from '@riglight/midi';
import { T, type DeviceProfile, type RigStore } from '@riglight/model';
import { ACTIONS, type ActionKind } from './actions.ts';
import { blockLabel, presetChain } from './chain.ts';
import type { RigControl } from './rig.ts';
import {
  blockLook,
  withBlockLook,
  type GlobalSettings,
  type JsonObject,
  type JsonValue,
  type UpdatesSetting,
} from './settings.ts';
import {
  cleanColor,
  cleanLabel,
  LABEL_MAX,
  LOOPER_BUTTONS,
  specFromAction,
  type MidiSend,
  type BlockRef,
  type Custom,
  type KeySpec,
} from './specs.ts';

/** The colours a key can take besides its own, as the Control Center offers them too. */
export const KEY_COLORS: readonly (readonly [string, string])[] = [
  ['#ff5a4f', 'Red'],
  ['#ff9f43', 'Orange'],
  ['#f5d547', 'Yellow'],
  ['#3ddc84', 'Green'],
  ['#2ccfd3', 'Teal'],
  ['#4ea1ff', 'Blue'],
  ['#a77bff', 'Purple'],
  ['#ff6fae', 'Pink'],
  ['#9aa4b1', 'Grey'],
];

/** A setting's value; null: not set, the action's default applies. */
export type InspectorValue = string | number | null;

export interface InspectorOption {
  readonly value: InspectorValue;
  readonly label: string;
  /** Options with a group are shown under its heading. */
  readonly group?: string;
}

export interface InspectorField {
  /** The setting it changes. */
  readonly key: string;
  readonly label: string;
  readonly value: InspectorValue;
  readonly options: readonly InspectorOption[];
  readonly help?: string;
  /** A text box instead of a list (options empty): its longest text and its placeholder. */
  readonly text?: { readonly max: number; readonly placeholder: string };
  /** The options are colours ("#rrggbb", null: the key's own): shown as swatches. */
  readonly colors?: boolean;
}

export type InspectorStatusState = 'ok' | 'busy' | 'fail' | 'off';

export interface InspectorView {
  /** The action's name. */
  readonly title: string;
  /** What the key does now, in a sentence. */
  readonly summary: string;
  /** More about the action, when it needs saying. */
  readonly note?: string;
  readonly fields: readonly InspectorField[];
  /** The connection to the unit. */
  readonly status: { readonly state: InspectorStatusState; readonly text: string };
  /** The Control Center section the inspector's button opens. */
  readonly section: string;
}

/** What the inspector needs to know about a key, besides its action and settings. */
export interface InspectorInput {
  readonly kind: ActionKind;
  readonly settings: JsonObject;
  readonly rig: RigControl;
  readonly global: GlobalSettings;
  /** What a Riglight Slot is now (the runtime knows the page and the banks). */
  readonly slot?: KeySpec | undefined;
  /** The names of the Riglight pages of the key's deck (a Page key picks one). */
  readonly pages?: readonly string[] | undefined;
}

// --- messages between the inspector page and the plugin -----------------------------------

/** From the inspector page (in a `sendToPlugin` payload). */
export type InspectorRequest =
  | { readonly event: 'hello' }
  | { readonly event: 'set'; readonly key: string; readonly value: InspectorValue }
  | { readonly event: 'openControlCenter' };

/** To the inspector page (in a `sendToPropertyInspector` payload). */
export interface InspectorUpdate {
  readonly event: 'view';
  readonly view: InspectorView;
}

export function readInspectorRequest(payload: JsonValue): InspectorRequest | undefined {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return undefined;
  switch (payload.event) {
    case 'hello':
    case 'openControlCenter':
      return { event: payload.event };
    case 'set': {
      const { key, value } = payload;
      if (typeof key !== 'string') return undefined;
      if (value !== null && typeof value !== 'string' && typeof value !== 'number')
        return undefined;
      return { event: 'set', key, value };
    }
    default:
      return undefined;
  }
}

// --- the view -------------------------------------------------------------------------------

const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/** "000", "123": as the unit's front panel shows a preset number. */
const presetNumber = (n: number): string => String(n).padStart(3, '0');

function presetName(store: RigStore, n: number): string | undefined {
  if (n === num(store.deviceValue(T.presetNumber))) {
    const name = str(store.deviceValue(T.presetName));
    if (name !== undefined) return name;
  }
  return str(store.value(T.storedPresetName(n)));
}

function presetText(store: RigStore, n: number): string {
  const name = presetName(store, n);
  return name === undefined || name.trim() === ''
    ? presetNumber(n)
    : `${presetNumber(n)} · ${name.trim()}`;
}

function sceneText(store: RigStore, n: number): string {
  const name = str(store.value(T.sceneName(n - 1)))?.trim();
  return name === undefined || name === '' ? `Scene ${String(n)}` : `${String(n)} · ${name}`;
}

const BANK = 128;

function presetField(store: RigStore, profile: DeviceProfile, preset: number | undefined) {
  const loaded = num(store.deviceValue(T.presetNumber));
  const options: InspectorOption[] = [
    {
      value: null,
      label:
        loaded === undefined
          ? 'The loaded preset'
          : `The loaded preset (${presetText(store, loaded)})`,
    },
  ];
  for (let n = 0; n < profile.presetCount; n++) {
    const first = Math.floor(n / BANK) * BANK;
    options.push({
      value: n,
      label: presetText(store, n),
      group: `${presetNumber(first)}–${presetNumber(Math.min(first + BANK, profile.presetCount) - 1)}`,
    });
  }
  return {
    key: 'preset',
    label: 'Preset',
    value: preset ?? null,
    options,
    help: 'Names show for the loaded preset and for presets a key has shown.',
  };
}

/** The value of a block choice: "p3" for the third place in the chain, or a block ID. */
const blockValue = (ref: BlockRef): InspectorValue =>
  'id' in ref ? ref.id : `p${String(ref.chain + 1)}`;

/** Places offered in the chain: at least 12, and every block the loaded preset has. */
const MIN_PLACES = 12;

function blockField(rig: RigControl, ref: BlockRef): InspectorField {
  const chain = presetChain(rig.store, rig.profile);
  const options: InspectorOption[] = [];
  const places = Math.max(MIN_PLACES, chain.length, 'chain' in ref ? ref.chain + 1 : 0);
  for (let i = 0; i < places; i++) {
    const b = chain[i];
    options.push({
      value: `p${String(i + 1)}`,
      label: b ? `Place ${String(i + 1)} (now ${blockLabel(b)})` : `Place ${String(i + 1)}`,
      group: 'Follows the preset',
    });
  }
  for (const b of chain) {
    options.push({ value: b.id, label: blockLabel(b), group: 'This block always' });
  }
  if ('id' in ref && !chain.some((b) => b.id === ref.id)) {
    options.push({
      value: ref.id,
      label: `${blockLabel(rig.profile.block(ref.id))} (not in this preset)`,
      group: 'This block always',
    });
  }
  return {
    key: 'block',
    label: 'Block',
    value: blockValue(ref),
    options,
    help:
      chain.length === 0
        ? 'The blocks list fills once the unit is connected.'
        : "A place takes whatever block is there in each preset (the Blocks page's order); a block stays that block.",
  };
}

const LOOPER_WORD: Readonly<Record<string, string>> = {
  record: 'Record',
  play: 'Play',
  undo: 'Undo',
  once: 'Once',
  reverse: 'Reverse',
  half: 'Half speed',
};

const UPDATES_WORD: Readonly<Record<UpdatesSetting, string>> = {
  auto: 'Auto',
  polling: 'Polling',
  realtime: 'Real time',
};

const choice = (
  key: string,
  label: string,
  value: InspectorValue,
  options: readonly (readonly [InspectorValue, string])[],
  help?: string,
): InspectorField => ({
  key,
  label,
  value,
  options: options.map(([v, l]) => ({ value: v, label: l })),
  ...(help === undefined ? {} : { help }),
});

/**
 * The Name and Colour fields: `own` is what the key shows without them; `help` says whose they
 * are (a block's apply on every key that shows it).
 */
function customFields(c: Custom, own: string, help: string): InspectorField[] {
  const colors: (readonly [InspectorValue, string])[] = [[null, 'Its own'], ...KEY_COLORS];
  if (c.color !== undefined && !KEY_COLORS.some(([v]) => v === c.color)) {
    colors.push([c.color, c.color]);
  }
  return [
    {
      key: 'label',
      label: 'Name',
      value: c.label ?? null,
      options: [],
      text: { max: LABEL_MAX, placeholder: own },
      help,
    },
    { ...choice('color', 'Colour', c.color ?? null, colors), colors: true },
  ];
}

/** The block a block key shows now: its ID, or undefined for an empty place in the chain. */
export function shownBlock(rig: RigControl, ref: BlockRef): number | undefined {
  return 'id' in ref ? ref.id : presetChain(rig.store, rig.profile)[ref.chain]?.id;
}

function fieldsOf(input: InspectorInput): InspectorField[] {
  const spec = specFromAction(input.kind, input.settings);
  const fields = actionFields(input, spec);
  const own = 'Shown on the key instead. Leave empty for its own name.';
  switch (spec.type) {
    case 'preset':
      return [
        ...fields,
        ...customFields(
          spec,
          spec.preset === undefined
            ? 'The loaded preset'
            : (presetName(input.rig.store, spec.preset) ?? presetNumber(spec.preset)),
          own,
        ),
      ];
    case 'scene': {
      const name = str(input.rig.store.value(T.sceneName(spec.n - 1)))?.trim() ?? '';
      return [
        ...fields,
        ...customFields(spec, name === '' ? `Scene ${String(spec.n)}` : name, own),
      ];
    }
    case 'midi':
      return [
        ...fields,
        ...customFields(spec, midiMessageWords(spec), 'Shown on the key above the message.'),
      ];
    case 'block':
    case 'blockChannel': {
      const id = shownBlock(input.rig, spec.block);
      if (id === undefined) return fields;
      const name = blockLabel(input.rig.profile.block(id));
      return [
        ...fields,
        ...customFields(
          blockLook(input.global, id),
          name,
          `For ${name} on every key that shows it. Every block is in the Control Center, Blocks.`,
        ),
      ];
    }
    default:
      return fields;
  }
}

/** 0 to 127, as a list. */
const sevenBit = (): (readonly [InspectorValue, string])[] =>
  Array.from({ length: 128 }, (_, i) => [i, String(i)]);

/** "PC 5", "CC 64" in words for a placeholder. */
const midiMessageWords = (m: MidiSend): string =>
  `${m.message === 'pc' ? 'PC' : 'CC'} ${String(m.number)}`;

/**
 * The port, channel and message of a MIDI message key. Ports are the system's outputs now, and
 * the key's own when it is not there (unplugged).
 */
export function midiFields(rig: RigControl, m: MidiSend): InspectorField[] {
  const ports: (readonly [InspectorValue, string])[] = [
    [null, `The ${rig.profile.model} (its own port)`],
    ...rig.outputPorts().map((p): readonly [InspectorValue, string] => [p, p]),
  ];
  if (m.port !== undefined && !ports.some(([v]) => v === m.port)) {
    ports.push([m.port, `${m.port} (not connected)`]);
  }
  const fields: InspectorField[] = [
    choice('port', 'Port', m.port ?? null, ports, 'Any MIDI output this computer has.'),
    choice(
      'channel',
      'Channel',
      m.channel,
      Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)]),
    ),
    choice('message', 'Message', m.message, [
      ['pc', 'Program change'],
      ['cc', 'Control change'],
      ['toggle', 'Control change, on and off'],
    ]),
    choice(
      'number',
      m.message === 'pc' ? 'Program' : 'Controller',
      m.number,
      sevenBit(),
      m.message === 'pc'
        ? 'As it goes out: 0 to 127. Gear that counts from 1 shows one more.'
        : undefined,
    ),
  ];
  if (m.message === 'cc') fields.push(choice('value', 'Value', m.value, sevenBit()));
  if (m.message === 'toggle') {
    fields.push(
      choice('value', 'On value', m.value, sevenBit()),
      choice('off', 'Off value', m.off, sevenBit()),
    );
  }
  return fields;
}

function actionFields(input: InspectorInput, spec: KeySpec): InspectorField[] {
  const { rig } = input;
  const store = rig.store;
  switch (spec.type) {
    case 'preset':
      return [presetField(store, rig.profile, spec.preset)];
    case 'presetStep':
      return [
        choice('direction', 'Direction', spec.direction, [
          ['up', 'Up: the next preset'],
          ['down', 'Down: the previous preset'],
        ]),
      ];
    case 'scene':
      return [
        choice(
          'scene',
          'Scene',
          spec.n,
          Array.from({ length: rig.profile.sceneCount }, (_, i) => [
            i + 1,
            sceneText(store, i + 1),
          ]),
          'Names come from the loaded preset.',
        ),
      ];
    case 'block':
      return [blockField(rig, spec.block)];
    case 'midi':
      return midiFields(rig, spec);
    case 'blockChannel':
      return [
        blockField(rig, spec.block),
        choice(
          'channel',
          'Channel',
          spec.channel === undefined ? null : (['A', 'B', 'C', 'D'][spec.channel] ?? null),
          [
            [null, 'The next one on each tap'],
            ['A', 'A'],
            ['B', 'B'],
            ['C', 'C'],
            ['D', 'D'],
          ],
        ),
      ];
    case 'looper':
      return [
        choice(
          'button',
          'Button',
          spec.button,
          LOOPER_BUTTONS.map((b) => [b, LOOPER_WORD[b] ?? b]),
        ),
      ];
    case 'status': {
      const mode = rig.mode;
      const updates = input.global.connection.updates;
      return [
        choice(
          'updates',
          'Updates',
          updates,
          (['auto', 'polling', 'realtime'] as const).map((u) => [
            u,
            u === updates && mode !== undefined && u === 'auto'
              ? `Auto (now ${mode === 'realtime' ? 'Real time' : 'Polling'})`
              : UPDATES_WORD[u],
          ]),
          rig.push
            ? 'For every key: Auto switches to Real time while the beat arrives on the 5-pin input.'
            : 'For every key. Real time needs a 5-pin input: set one in the Control Center.',
        ),
      ];
    }
    case 'page': {
      const pages = input.pages ?? [];
      const to = spec.to;
      const value = to === undefined ? 'next' : typeof to === 'string' ? to : to + 1;
      const options: [InspectorValue, string][] = [
        ['next', 'The next page'],
        ['previous', 'The previous page'],
        ['home', 'Home'],
        ...pages.map((name, i): [InspectorValue, string] => [i + 1, `${String(i + 1)} · ${name}`]),
      ];
      if (typeof to === 'number' && to >= pages.length) {
        options.push([to + 1, `Page ${String(to + 1)}`]);
      }
      return [
        choice(
          'go',
          'Goes to',
          value,
          options,
          'Riglight pages exist on the Riglight profile: put this key there.',
        ),
      ];
    }
    default:
      return [];
  }
}

function blockText(rig: RigControl, ref: BlockRef): string {
  if ('id' in ref) return blockLabel(rig.profile.block(ref.id));
  const b = presetChain(rig.store, rig.profile)[ref.chain];
  return b
    ? `Place ${String(ref.chain + 1)} in the chain, now ${blockLabel(b)}`
    : `Place ${String(ref.chain + 1)} in the chain`;
}

/** What a key spec does, in a sentence. */
export function describeSpec(spec: KeySpec, input: InspectorInput): string {
  const { rig } = input;
  const store = rig.store;
  switch (spec.type) {
    case 'empty':
      return 'Nothing: an empty key.';
    case 'preset':
      return spec.preset === undefined
        ? 'Shows the loaded preset; a tap opens the Presets page of the Riglight profile.'
        : `Loads ${presetText(store, spec.preset)}.`;
    case 'presetStep':
      return `Loads the ${spec.direction === 'up' ? 'next' : 'previous'} preset; hold to scroll, release to load.`;
    case 'scene':
      return `Selects scene ${sceneText(store, spec.n).replace(/^Scene /, '')}.`;
    case 'block':
      return `${blockText(rig, spec.block)}: a tap bypasses or engages it, a hold opens its channels (on another profile: the next channel).`;
    case 'blockChannel':
      return spec.channel === undefined
        ? `${blockText(rig, spec.block)}: each tap steps to the next channel.`
        : `${blockText(rig, spec.block)}: picks channel ${['A', 'B', 'C', 'D'][spec.channel] ?? '?'}.`;
    case 'tuner':
      return rig.push
        ? 'Turns the tuner on and off, and shows the note.'
        : 'Turns the tuner on and off. The note needs a 5-pin input (Control Center).';
    case 'tempo':
      return rig.push
        ? 'Tap to set the tempo; shows the BPM and the beat.'
        : 'Tap to set the tempo; shows the BPM. The beat flash needs a 5-pin input.';
    case 'looper':
      return `The looper's ${(LOOPER_WORD[spec.button] ?? spec.button).toLowerCase()} button.`;
    case 'status':
      return 'The connection to the unit. A tap opens the Control Center, a hold switches Updates.';
    case 'open':
      return 'Opens the Riglight profile for this deck.';
    case 'midi':
      return describeMidi(spec, rig);
    case 'slot':
      return `A ${spec.row === 'presets' ? 'preset' : spec.row === 'blocks' ? 'block' : 'scene'} of the page's bank.`;
    case 'bank':
      return `Moves the ${spec.row} bank on; a hold moves it back.`;
    case 'page':
      if (spec.to === 'home') return 'Goes to the Home page.';
      if (spec.to === 'previous') return 'Goes to the previous page.';
      if (spec.to !== undefined) {
        const name = input.pages?.[spec.to];
        return `Goes to page ${String(spec.to + 1)}${name === undefined ? '' : ` (${name})`}.`;
      }
      return input.kind === 'page'
        ? 'Goes to the next page.'
        : 'Goes to the next page; a hold goes back a page, or leaves the Riglight profile from the first page.';
    case 'detail':
      return spec.control === 'back'
        ? 'Closes the block detail overlay.'
        : 'A key of the block detail overlay.';
  }
}

/** What a MIDI message key sends, in a sentence. */
export function describeMidi(m: MidiSend, rig: RigControl): string {
  const where = `to ${m.port ?? `the ${rig.profile.model}`} on channel ${String(m.channel)}`;
  if (m.message === 'pc') return `Sends program change ${String(m.number)} ${where}.`;
  if (m.message === 'cc') {
    return `Sends control change ${String(m.number)}, value ${String(m.value)}, ${where}.`;
  }
  return `Toggles control change ${String(m.number)} ${where}: ${String(m.value)} on, ${String(m.off)} off.`;
}

function summaryOf(input: InspectorInput): string {
  const { kind } = input;
  if (kind === 'slot')
    return `Now: ${input.slot ? describeSpec(input.slot, input) : 'nothing yet.'}`;
  if (kind === 'test-image') return 'Shows the renderer’s test images (a development aid).';
  return describeSpec(specFromAction(kind, input.settings), input);
}

function statusOf(rig: RigControl): InspectorView['status'] {
  const store = rig.store;
  switch (store.connection) {
    case 'live':
      return {
        state: 'ok',
        text: `Live · ${rig.profile.model}${rig.mode === 'realtime' ? ' · Real time' : ''}`,
      };
    case 'syncing':
      return { state: 'busy', text: 'Reading the unit' };
    case 'probing':
      return { state: 'busy', text: 'Waiting for the unit to answer' };
    case 'stale':
      return { state: 'fail', text: 'The unit stopped answering' };
    case 'idle':
      return {
        state: rig.problem === undefined ? 'off' : 'fail',
        text: rig.problem ?? 'Not connected',
      };
  }
}

const SLOT_NOTE =
  'A key of the Riglight layout: what it shows follows the page, the banks and the block detail overlay.';

export function inspectorView(input: InspectorInput): InspectorView {
  return {
    title: ACTIONS.find((a) => a.kind === input.kind)?.name ?? input.kind,
    summary: summaryOf(input),
    ...(input.kind === 'slot' ? { note: SLOT_NOTE } : {}),
    fields: fieldsOf(input),
    status: statusOf(input.rig),
    section: 'connection',
  };
}

// --- changes --------------------------------------------------------------------------------

/** The action settings each action's inspector may change. */
const KEYS: Readonly<Record<ActionKind, readonly string[]>> = {
  slot: [],
  preset: ['preset', 'label', 'color'],
  'preset-step': ['direction'],
  scene: ['scene', 'label', 'color'],
  block: ['block'],
  'block-channel': ['block', 'channel'],
  tuner: [],
  tempo: [],
  looper: ['button'],
  status: [],
  open: [],
  page: ['go'],
  midi: ['port', 'channel', 'message', 'number', 'value', 'off', 'label', 'color'],
  'test-image': [],
};

/** Settings an inspector changes for every key: the global settings, not the action's. */
export const GLOBAL_KEYS: Readonly<Partial<Record<ActionKind, readonly string[]>>> = {
  status: ['updates'],
};

/**
 * The action's settings after one change from its inspector, or undefined when it may not
 * make it. Null removes the setting, so its default applies. A block choice is a place in the
 * chain ("p3", stored as `position`) or a block ID (stored as `block`).
 */
export function changeSetting(
  kind: ActionKind,
  settings: JsonObject,
  key: string,
  value: InspectorValue,
): JsonObject | undefined {
  if (!KEYS[kind].includes(key)) return undefined;
  if (key === 'label' || key === 'color') {
    const clean = key === 'label' ? cleanLabel(value ?? undefined) : cleanColor(value ?? undefined);
    if (value !== null && value !== '' && clean === undefined && key === 'color') return undefined;
    const rest = Object.fromEntries(Object.entries(settings).filter(([k]) => k !== key)) as Record<
      string,
      JsonValue
    >;
    if (clean !== undefined) rest[key] = clean;
    return rest;
  }
  if (key === 'block') {
    const rest = Object.fromEntries(
      Object.entries(settings).filter(([k]) => k !== 'block' && k !== 'position'),
    ) as Record<string, JsonValue>;
    if (typeof value === 'string' && /^p\d+$/.test(value))
      return { ...rest, position: Number(value.slice(1)) };
    if (typeof value === 'number' && Number.isInteger(value)) return { ...rest, block: value };
    return undefined;
  }
  const next = Object.fromEntries(Object.entries(settings).filter(([k]) => k !== key)) as Record<
    string,
    JsonValue
  >;
  if (value !== null) next[key] = value;
  return next;
}

/**
 * The global settings after a block key's inspector changed the name or colour of the block it
 * shows (blocks keep theirs in the global settings), or undefined for any other change.
 */
export function changeBlockLook(
  kind: ActionKind,
  settings: JsonObject,
  rig: RigControl,
  global: GlobalSettings,
  key: string,
  value: InspectorValue,
): GlobalSettings | undefined {
  if (kind !== 'block' && kind !== 'block-channel') return undefined;
  if (key !== 'label' && key !== 'color') return undefined;
  const spec = specFromAction(kind, settings);
  if (spec.type !== 'block' && spec.type !== 'blockChannel') return undefined;
  const id = shownBlock(rig, spec.block);
  if (id === undefined) return undefined;
  const text = typeof value === 'string' ? value : undefined;
  if (key === 'color' && text !== undefined && text !== '' && cleanColor(text) === undefined) {
    return undefined;
  }
  return withBlockLook(global, id, { ...blockLook(global, id), [key]: text });
}

/** The global settings after an inspector's change to one of GLOBAL_KEYS, or undefined. */
export function changeGlobal(
  kind: ActionKind,
  global: GlobalSettings,
  key: string,
  value: InspectorValue,
): GlobalSettings | undefined {
  if (!(GLOBAL_KEYS[kind] ?? []).includes(key)) return undefined;
  if (key === 'updates' && (value === 'auto' || value === 'polling' || value === 'realtime')) {
    return { ...global, connection: { ...global.connection, updates: value } };
  }
  return undefined;
}

// --- sessions -------------------------------------------------------------------------------

/** What the inspectors need from the deck runtime and the host. */
export interface InspectorHost {
  /** The view of a key's inspector, or undefined when the key is gone. */
  view(id: string): InspectorView | undefined;
  /** Applies one change to a key's settings and stores them; false when it was refused. */
  change(id: string, key: string, value: InspectorValue): boolean;
  /** Sends a message to the inspector of a key. */
  send(id: string, update: InspectorUpdate): void;
  openControlCenter?(section: string): void;
}

/** How often an open inspector looks for changes (a preset loaded, the unit answering). */
export const INSPECTOR_REFRESH_MS = 500;

/**
 * The open inspectors (the Stream Deck app shows one at a time). Each gets its view when it
 * says hello and again whenever the view changes, so the lists and the status line stay live.
 */
export class Inspectors {
  private readonly host: InspectorHost;
  private readonly clock: Clock;
  private readonly open = new Map<string, string | undefined>();
  private timer: unknown;

  constructor(host: InspectorHost, clock: Clock) {
    this.host = host;
    this.clock = clock;
  }

  /** The inspector of a key became visible. */
  appear(id: string): void {
    this.open.set(id, undefined);
    this.refresh(id);
    this.schedule();
  }

  disappear(id: string): void {
    this.open.delete(id);
    if (this.open.size === 0) {
      this.clock.clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  /** A message from a key's inspector page. */
  message(id: string, payload: JsonValue): void {
    const request = readInspectorRequest(payload);
    if (!request) return;
    switch (request.event) {
      case 'hello':
        if (!this.open.has(id)) this.appear(id);
        else this.refresh(id, true);
        return;
      case 'set':
        this.host.change(id, request.key, request.value);
        // Sent even when nothing changed, so the page shows the value in use again.
        this.refresh(id, true);
        return;
      case 'openControlCenter': {
        const view = this.host.view(id);
        this.host.openControlCenter?.(view?.section ?? 'connection');
        return;
      }
    }
  }

  dispose(): void {
    this.open.clear();
    this.clock.clearTimeout(this.timer);
    this.timer = undefined;
  }

  private refresh(id: string, always = false): void {
    const view = this.host.view(id);
    if (!view) return;
    const text = JSON.stringify(view);
    if (!always && this.open.get(id) === text) return;
    this.open.set(id, text);
    this.host.send(id, { event: 'view', view });
  }

  private schedule(): void {
    if (this.timer !== undefined) return;
    this.timer = this.clock.setTimeout(() => {
      this.timer = undefined;
      for (const id of this.open.keys()) this.refresh(id);
      if (this.open.size > 0) this.schedule();
    }, INSPECTOR_REFRESH_MS);
  }
}
