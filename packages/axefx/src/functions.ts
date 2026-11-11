// The function table (docs/protocol/axe-fx-sysex.md, section 3): what the adaptor can ask and
// command, how each request is encoded, which reply answers it, and what that reply means for
// the store. Matching replies to the request in flight is how the adaptor ignores traffic meant
// for other clients (Axe-Edit shares the USB port) and late replies from the unit.

import {
  decodeFrame,
  checkedData,
  FN,
  from14,
  hex,
  looperBits,
  presetSelect,
  QUERY,
  requests,
  type LooperButton,
  type Message,
} from '@riglight/midi';
import { T, type Target, type Update } from '@riglight/model';

/** A query: one request, one reply. */
export type Request =
  | { readonly type: 'firmware' }
  /** The current preset's number and name (`0D 7F 7F`). */
  | { readonly type: 'preset' }
  /** A stored preset's name, by number (`0D nn nn`). */
  | { readonly type: 'storedPresetName'; readonly preset: number }
  | { readonly type: 'scene' }
  | { readonly type: 'sceneName'; readonly scene: number }
  /** The current scene's name (`0E 7F`). */
  | { readonly type: 'currentSceneName' }
  | { readonly type: 'status' }
  | { readonly type: 'bypass'; readonly block: number }
  | { readonly type: 'channel'; readonly block: number }
  | { readonly type: 'tempo' }
  | { readonly type: 'looper' };

/** A write. Whether the unit echoes set commands is open, so none waits for a reply. */
export type Command =
  | { readonly type: 'setScene'; readonly scene: number }
  | { readonly type: 'setBypass'; readonly block: number; readonly bypassed: boolean }
  | { readonly type: 'setChannel'; readonly block: number; readonly channel: number }
  | { readonly type: 'setTempo'; readonly bpm: number }
  /** Bank select CC 0 and a program change on the unit's MIDI channel (0 to 15). */
  | { readonly type: 'selectPreset'; readonly preset: number; readonly midiChannel: number }
  | { readonly type: 'tapTempo' }
  | { readonly type: 'setTuner'; readonly on: boolean }
  | { readonly type: 'looperPress'; readonly button: LooperButton };

export function encodeRequest(r: Request, model: number): Uint8Array {
  const q = requests(model);
  switch (r.type) {
    case 'firmware':
      return q.queryFirmware();
    case 'preset':
      return q.queryPresetName();
    case 'storedPresetName':
      return q.queryPresetName(r.preset);
    case 'scene':
      return q.queryScene();
    case 'sceneName':
      return q.querySceneName(r.scene);
    case 'currentSceneName':
      return q.querySceneName();
    case 'status':
      return q.queryStatus();
    case 'bypass':
      return q.queryBypass(r.block);
    case 'channel':
      return q.queryChannel(r.block);
    case 'tempo':
      return q.queryTempo();
    case 'looper':
      return q.queryLooper();
  }
}

export function encodeCommand(c: Command, model: number): Uint8Array {
  const q = requests(model);
  switch (c.type) {
    case 'setScene':
      return q.setScene(c.scene);
    case 'setBypass':
      return q.setBypass(c.block, c.bypassed);
    case 'setChannel':
      return q.setChannel(c.block, c.channel);
    case 'setTempo':
      return q.setTempo(c.bpm);
    case 'selectPreset':
      return presetSelect(c.preset, c.midiChannel);
    case 'tapTempo':
      return q.tapTempo();
    case 'setTuner':
      return q.setTuner(c.on);
    case 'looperPress':
      return q.looperPress(c.button);
  }
}

/** One string per distinct request, for de-duplicating the queue. */
export const requestKey = (r: Request): string => hex(encodeRequest(r, 0));

/**
 * Commands that replace a waiting one for the same thing (the latest scene wins); undefined for
 * commands where every press counts (tap tempo, looper buttons, tuner).
 */
export function commandKey(c: Command): string | undefined {
  switch (c.type) {
    case 'setScene':
      return 'scene';
    case 'setBypass':
      return `bypass/${String(c.block)}`;
    case 'setChannel':
      return `channel/${String(c.block)}`;
    case 'setTempo':
      return 'tempo';
    case 'selectPreset':
      return 'preset';
    case 'tapTempo':
    case 'setTuner':
    case 'looperPress':
      return undefined;
  }
}

/** True when `m` is the unit's answer to `r`. */
export function answers(r: Request, m: Message): boolean {
  switch (r.type) {
    case 'firmware':
      return m.kind === 'firmware';
    case 'preset':
      return m.kind === 'presetName';
    case 'storedPresetName':
      return m.kind === 'presetName' && m.preset === r.preset;
    case 'scene':
      return m.kind === 'scene';
    case 'sceneName':
      return m.kind === 'sceneName' && m.scene === r.scene;
    case 'currentSceneName':
      return m.kind === 'sceneName';
    case 'status':
      return m.kind === 'status';
    case 'bypass':
      return m.kind === 'bypass' && m.block === r.block;
    case 'channel':
      return m.kind === 'channel' && m.block === r.block;
    case 'tempo':
      return m.kind === 'tempo';
    case 'looper':
      return m.kind === 'looper';
  }
}

/** "33.01" from the firmware reply. */
export const firmwareText = (major: number, minor: number): string =>
  `${String(major)}.${String(minor).padStart(2, '0')}`;

/** What a reply to `r` means for the store. */
export function updatesFor(r: Request, m: Message): Update[] {
  switch (m.kind) {
    case 'presetName':
      return r.type === 'storedPresetName'
        ? [{ target: T.storedPresetName(m.preset), value: m.name }]
        : [
            { target: T.presetNumber, value: m.preset },
            { target: T.presetName, value: m.name },
            // The current preset's name doubles as its stored name for the browser.
            { target: T.storedPresetName(m.preset), value: m.name },
          ];
    case 'scene':
      return [{ target: T.scene, value: m.scene }];
    case 'sceneName':
      return [{ target: T.sceneName(m.scene), value: m.name }];
    case 'status':
      return m.blocks.flatMap((b) => [
        { target: T.bypassed(b.block), value: b.bypassed },
        { target: T.channel(b.block), value: b.channel },
        { target: T.channels(b.block), value: b.channels },
      ]);
    case 'bypass':
      return [{ target: T.bypassed(m.block), value: m.bypassed }];
    case 'channel':
      return [{ target: T.channel(m.block), value: m.channel }];
    case 'tempo':
      return [{ target: T.tempo, value: m.bpm }];
    case 'looper':
      return [{ target: T.looper, value: looperBits(m.state) }];
    case 'firmware':
      return [{ target: T.firmware, value: firmwareText(m.major, m.minor) }];
    default:
      return [];
  }
}

/** The request whose reply confirms a write to `target`. */
export function confirmRequestFor(target: Target): Request | undefined {
  switch (target.scope) {
    case 'preset':
      return { type: 'preset' };
    case 'scene':
      return { type: 'scene' };
    case 'block':
      return target.field === 'bypassed'
        ? { type: 'bypass', block: target.block }
        : target.field === 'channel'
          ? { type: 'channel', block: target.block }
          : undefined;
    case 'tempo':
      return { type: 'tempo' };
    default:
      return undefined;
  }
}

/**
 * The inverse of {@link encodeRequest} and {@link encodeCommand}: what a sent message asked for.
 * Used to read the requests in captures (and later the packet log). Undefined for anything else.
 */
export function parseOutgoing(bytes: Uint8Array): Request | Command | undefined {
  // Bank select + program change, as presetSelect() sends them.
  const s0 = bytes[0] ?? 0;
  if (
    bytes.length === 5 &&
    (s0 & 0xf0) === 0xb0 &&
    bytes[1] === 0 &&
    ((bytes[3] ?? 0) & 0xf0) === 0xc0 &&
    ((bytes[3] ?? 0) & 0x0f) === (s0 & 0x0f)
  ) {
    return {
      type: 'selectPreset',
      preset: from14(bytes[4] ?? 0, bytes[2] ?? 0),
      midiChannel: s0 & 0x0f,
    };
  }
  const frame = decodeFrame(bytes);
  if (!frame) return undefined;
  const checked = checkedData(frame);
  if (!checked?.ok) return undefined;
  const d = checked.data;
  const at = (i: number) => d[i] ?? 0;
  const block = () => from14(at(0), at(1));
  switch (frame.fn) {
    case FN.firmware:
      return d.length === 0 ? { type: 'firmware' } : undefined;
    case FN.presetName:
      if (d.length !== 2) return undefined;
      return at(0) === QUERY && at(1) === QUERY
        ? { type: 'preset' }
        : { type: 'storedPresetName', preset: block() };
    case FN.scene:
      if (d.length !== 1) return undefined;
      return at(0) === QUERY ? { type: 'scene' } : { type: 'setScene', scene: at(0) };
    case FN.sceneName:
      if (d.length !== 1) return undefined;
      return at(0) === QUERY ? { type: 'currentSceneName' } : { type: 'sceneName', scene: at(0) };
    case FN.status:
      return d.length === 0 ? { type: 'status' } : undefined;
    case FN.bypass:
      if (d.length !== 3) return undefined;
      return at(2) === QUERY
        ? { type: 'bypass', block: block() }
        : { type: 'setBypass', block: block(), bypassed: at(2) === 1 };
    case FN.channel:
      if (d.length !== 3) return undefined;
      return at(2) === QUERY
        ? { type: 'channel', block: block() }
        : { type: 'setChannel', block: block(), channel: at(2) };
    case FN.tempo:
      if (d.length !== 2) return undefined;
      return at(0) === QUERY && at(1) === QUERY
        ? { type: 'tempo' }
        : { type: 'setTempo', bpm: block() };
    case FN.looper: {
      if (d.length !== 1) return undefined;
      if (at(0) === QUERY) return { type: 'looper' };
      const buttons: LooperButton[] = ['record', 'play', 'undo', 'once', 'reverse', 'halfSpeed'];
      const button = buttons[at(0)];
      return button && { type: 'looperPress', button };
    }
    case FN.tempoTap:
      return d.length === 0 ? { type: 'tapTempo' } : undefined;
    case FN.tuner:
      return d.length === 1 && at(0) <= 1 ? { type: 'setTuner', on: at(0) === 1 } : undefined;
    default:
      return undefined;
  }
}

const REQUEST_TYPES: ReadonlySet<string> = new Set<Request['type']>([
  'firmware',
  'preset',
  'storedPresetName',
  'scene',
  'sceneName',
  'currentSceneName',
  'status',
  'bypass',
  'channel',
  'tempo',
  'looper',
]);

/** True for a parsed outgoing message that is a query. */
export const isRequest = (x: Request | Command): x is Request => REQUEST_TYPES.has(x.type);
