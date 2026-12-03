// The golden cases: every key kind in each state worth looking at. Each case is rendered at
// 72, 96 and 144 px into test/goldens/ and laid out on renders/contact-sheet.png.

import {
  HIGH_CONTRAST,
  type BlockKey,
  type KeyView,
  type LooperState,
  type Theme,
} from '../src/index.ts';

export interface Case {
  /** File name stem: test/goldens/<name>@<size>.png. */
  readonly name: string;
  /** Caption on the contact sheet. */
  readonly title: string;
  readonly group: string;
  readonly view: KeyView;
  readonly theme?: Theme;
}

/** 72: 15-key, 6-key and Neo; 96: XL; 144: high resolution. */
export const SIZES = [72, 96, 144] as const;

const PRESETS = 'Preset keys';
const SCENES = 'Scene keys';
const BLOCKS = 'Block keys';
const ICONS = 'Block types: one engaged block of each icon';
const TUNER = 'Tuner key';
const TEMPO = 'Tap tempo key';
const LOOPER = 'Looper keys';
const STATUS = 'Status key';
const NAV = 'Navigation keys';
const MIDI = 'MIDI message keys';

const amp: BlockKey = {
  kind: 'block',
  type: 'amp',
  label: 'Amp 1',
  bypassed: false,
  channel: 0,
  channels: 4,
};

const idle: LooperState = {
  record: false,
  play: false,
  overdub: false,
  once: false,
  reverse: false,
  half: false,
};

/** One engaged block per icon, labelled like a preset's blocks. */
const ICON_BLOCKS: readonly [string, string][] = [
  ['amp', 'Amp 1'],
  ['cab', 'Cab 1'],
  ['drive', 'Drive 1'],
  ['delay', 'Delay 1'],
  ['reverb', 'Reverb 1'],
  ['chorus', 'Chorus 1'],
  ['pitch', 'Pitch 1'],
  ['wah', 'Wah 1'],
  ['compressor', 'Comp 1'],
  ['gate', 'Gate 1'],
  ['graphicEq', 'GEQ 1'],
  ['parametricEq', 'PEQ 1'],
  ['filter', 'Filter 1'],
  ['volumePan', 'Vol 1'],
  ['looper', 'Looper'],
  ['input', 'Input 1'],
  ['output', 'Output 1'],
  ['mixer', 'Mixer 1'],
  ['synth', 'Synth 1'],
  ['formant', 'Formant 1'],
  ['enhancer', 'Enhancer 1'],
  ['ringMod', 'Ring Mod 1'],
  ['crossover', 'Crossover 1'],
  ['feedbackSend', 'Send 1'],
  ['unknown', 'Block 201'],
];

export const CASES: readonly Case[] = [
  // --- presets ---
  {
    name: 'preset-active',
    title: 'Loaded preset',
    group: PRESETS,
    view: { kind: 'preset', number: 12, name: 'Plexi Crunch', active: true },
  },
  {
    name: 'preset-idle',
    title: 'Another preset',
    group: PRESETS,
    view: { kind: 'preset', number: 13, name: 'Clean Machine' },
  },
  {
    name: 'preset-long',
    title: 'Long name, two lines',
    group: PRESETS,
    view: { kind: 'preset', number: 245, name: 'Big Rhythm Stack Lead Boost' },
  },
  {
    name: 'preset-camel',
    title: 'Name without spaces',
    group: PRESETS,
    view: { kind: 'preset', number: 246, name: 'PlexiCrunchLead' },
  },
  {
    name: 'preset-camel-long',
    title: 'Long name without spaces',
    group: PRESETS,
    view: { kind: 'preset', number: 247, name: 'VoxAC30TopBoostDirty', active: true },
  },
  {
    name: 'preset-loading',
    title: 'Selected, loading',
    group: PRESETS,
    view: { kind: 'preset', number: 14, name: 'Ambient Swells', pending: true },
  },
  {
    name: 'preset-noname',
    title: 'Name not read yet',
    group: PRESETS,
    view: { kind: 'preset', number: 1023 },
  },
  {
    name: 'preset-current',
    title: 'Current preset',
    group: PRESETS,
    view: { kind: 'preset', number: 12, name: 'Plexi Crunch', current: true },
  },
  {
    name: 'preset-up',
    title: 'Preset up',
    group: PRESETS,
    view: { kind: 'presetStep', direction: 'up', next: 13, nextName: 'Clean Machine' },
  },
  {
    name: 'preset-down-held',
    title: 'Preset down, held',
    group: PRESETS,
    view: { kind: 'presetStep', direction: 'down', next: 11, held: true },
  },
  {
    name: 'preset-offline',
    title: 'Offline',
    group: PRESETS,
    view: { kind: 'preset', number: 12, name: 'Plexi Crunch', offline: true },
  },
  // --- scenes ---
  {
    name: 'scene-active',
    title: 'Active scene',
    group: SCENES,
    view: { kind: 'scene', n: 2, name: 'Rhythm', active: true },
  },
  {
    name: 'scene-custom',
    title: 'Own name and colour',
    group: SCENES,
    view: { kind: 'scene', n: 5, name: 'Solo', active: true, tint: '#ff9f43' },
  },
  {
    name: 'scene-custom-idle',
    title: 'Own colour, another scene',
    group: SCENES,
    view: { kind: 'scene', n: 6, name: 'Big solo', tint: '#ff9f43' },
  },
  {
    name: 'scene-idle',
    title: 'Another scene',
    group: SCENES,
    view: { kind: 'scene', n: 3, name: 'Lead' },
  },
  {
    name: 'scene-long',
    title: 'Long name',
    group: SCENES,
    view: { kind: 'scene', n: 4, name: 'Solo with Delay' },
  },
  {
    name: 'scene-camel',
    title: 'Name without spaces',
    group: SCENES,
    view: { kind: 'scene', n: 6, name: 'SoloWithDelay' },
  },
  {
    name: 'scene-default',
    title: 'Default name',
    group: SCENES,
    view: { kind: 'scene', n: 5, name: 'Scene 5' },
  },
  {
    name: 'scene-pending',
    title: 'Selected, pending',
    group: SCENES,
    view: { kind: 'scene', n: 6, name: 'Ambient', pending: true },
  },
  {
    name: 'scene-offline',
    title: 'Offline',
    group: SCENES,
    view: { kind: 'scene', n: 1, name: 'Clean', offline: true },
  },
  // --- blocks ---
  { name: 'block-engaged', title: 'Engaged, channel A', group: BLOCKS, view: amp },
  {
    name: 'block-bypassed',
    title: 'Bypassed, channel B',
    group: BLOCKS,
    view: { ...amp, bypassed: true, channel: 1 },
  },
  {
    name: 'block-delay',
    title: 'Two channels',
    group: BLOCKS,
    view: {
      kind: 'block',
      type: 'delay',
      label: 'Delay 1',
      bypassed: false,
      channel: 1,
      channels: 2,
    },
  },
  {
    name: 'block-one-channel',
    title: 'One channel',
    group: BLOCKS,
    view: { kind: 'block', type: 'volumePan', label: 'Vol 1', bypassed: false, channels: 1 },
  },
  {
    name: 'block-one-channel-bypassed',
    title: 'One channel, bypassed',
    group: BLOCKS,
    view: { kind: 'block', type: 'drive', label: 'Drive 2', bypassed: true, channels: 1 },
  },
  {
    name: 'block-custom',
    title: 'Own name and colour',
    group: BLOCKS,
    view: {
      kind: 'block',
      type: 'parametricEq',
      label: 'Cut',
      tint: '#ff5a4f',
      bypassed: false,
      channels: 1,
    },
  },
  {
    name: 'block-custom-bypassed',
    title: 'Own name and colour, bypassed',
    group: BLOCKS,
    view: {
      kind: 'block',
      type: 'parametricEq',
      label: 'Scoop',
      tint: '#a77bff',
      bypassed: true,
      channels: 1,
    },
  },
  {
    name: 'block-pending',
    title: 'Toggled, pending',
    group: BLOCKS,
    view: {
      kind: 'block',
      type: 'reverb',
      label: 'Reverb 1',
      bypassed: false,
      channel: 2,
      channels: 4,
      pending: true,
    },
  },
  {
    name: 'block-unknown',
    title: 'State not read yet',
    group: BLOCKS,
    view: { kind: 'block', type: 'chorus', label: 'Chorus 1', bypassed: undefined },
  },
  {
    name: 'block-missing',
    title: 'Not in this preset',
    group: BLOCKS,
    view: { kind: 'block', type: 'pitch', label: 'Pitch 1', bypassed: undefined, missing: true },
  },
  {
    name: 'block-offline',
    title: 'Offline',
    group: BLOCKS,
    view: { ...amp, offline: true },
  },
  {
    name: 'block-channel',
    title: 'Block channel key',
    group: BLOCKS,
    view: { kind: 'blockChannel', type: 'amp', label: 'Amp 1', channel: 2, channels: 4 },
  },
  {
    name: 'block-channel-pending',
    title: 'Channel, pending',
    group: BLOCKS,
    view: {
      kind: 'blockChannel',
      type: 'cab',
      label: 'Cab 1',
      channel: 1,
      channels: 2,
      pending: true,
    },
  },
  {
    name: 'block-channel-select',
    title: 'Pick channel, current',
    group: BLOCKS,
    view: { kind: 'blockChannel', type: 'amp', label: 'Amp 1', channel: 1, channels: 4, select: 1 },
  },
  {
    name: 'block-channel-select-other',
    title: 'Pick channel, other',
    group: BLOCKS,
    view: { kind: 'blockChannel', type: 'amp', label: 'Amp 1', channel: 1, channels: 4, select: 3 },
  },
  ...ICON_BLOCKS.map(([type, label]): Case => ({
    name: `icon-${type}`,
    title: type,
    group: ICONS,
    view: { kind: 'block', type, label, bypassed: false, channel: 0, channels: 1 },
  })),
  // --- tuner ---
  {
    name: 'tuner-in-tune',
    title: 'In tune',
    group: TUNER,
    view: { kind: 'tuner', on: true, push: true, reading: { note: 9, string: 1, cents: 1 } },
  },
  {
    name: 'tuner-close',
    title: 'Close: 9 cents flat',
    group: TUNER,
    view: { kind: 'tuner', on: true, push: true, reading: { note: 4, string: 0, cents: -9 } },
  },
  {
    name: 'tuner-far-sharp',
    title: 'Far off, a sharp note',
    group: TUNER,
    view: { kind: 'tuner', on: true, push: true, reading: { note: 6, string: 3, cents: 32 } },
  },
  {
    name: 'tuner-no-signal',
    title: 'On, no signal',
    group: TUNER,
    view: { kind: 'tuner', on: true, push: true },
  },
  {
    name: 'tuner-off',
    title: 'Off',
    group: TUNER,
    view: { kind: 'tuner', on: false, push: true },
  },
  {
    name: 'tuner-usb-off',
    title: 'USB only, off',
    group: TUNER,
    view: { kind: 'tuner', on: false, push: false },
  },
  {
    name: 'tuner-usb-on',
    title: 'USB only, on',
    group: TUNER,
    view: { kind: 'tuner', on: true, push: false },
  },
  {
    name: 'tuner-offline',
    title: 'Offline',
    group: TUNER,
    view: { kind: 'tuner', on: false, push: true, offline: true },
  },
  // --- tempo ---
  {
    name: 'tempo-beat',
    title: 'On the beat',
    group: TEMPO,
    view: { kind: 'tempo', bpm: 120, push: true, beat: true },
  },
  {
    name: 'tempo-between',
    title: 'Between beats',
    group: TEMPO,
    view: { kind: 'tempo', bpm: 120, push: true, beat: false },
  },
  {
    name: 'tempo-usb',
    title: 'USB only, no flash',
    group: TEMPO,
    view: { kind: 'tempo', bpm: 96, push: false },
  },
  {
    name: 'tempo-pending',
    title: 'Tapped, pending',
    group: TEMPO,
    view: { kind: 'tempo', bpm: 142, push: false, pending: true },
  },
  {
    name: 'tempo-offline',
    title: 'Offline',
    group: TEMPO,
    view: { kind: 'tempo', bpm: 120, push: false, offline: true },
  },
  // --- looper ---
  {
    name: 'looper-record',
    title: 'Record, stopped',
    group: LOOPER,
    view: { kind: 'looper', button: 'record', state: idle },
  },
  {
    name: 'looper-recording',
    title: 'Recording',
    group: LOOPER,
    view: { kind: 'looper', button: 'record', state: { ...idle, record: true } },
  },
  {
    name: 'looper-overdub',
    title: 'Overdubbing',
    group: LOOPER,
    view: { kind: 'looper', button: 'record', state: { ...idle, play: true, overdub: true } },
  },
  {
    name: 'looper-play',
    title: 'Play, stopped',
    group: LOOPER,
    view: { kind: 'looper', button: 'play', state: idle },
  },
  {
    name: 'looper-playing',
    title: 'Playing',
    group: LOOPER,
    view: { kind: 'looper', button: 'play', state: { ...idle, play: true } },
  },
  {
    name: 'looper-undo',
    title: 'Undo',
    group: LOOPER,
    view: { kind: 'looper', button: 'undo', state: { ...idle, play: true } },
  },
  {
    name: 'looper-once',
    title: 'Once, on',
    group: LOOPER,
    view: { kind: 'looper', button: 'once', state: { ...idle, play: true, once: true } },
  },
  {
    name: 'looper-reverse',
    title: 'Reverse, off',
    group: LOOPER,
    view: { kind: 'looper', button: 'reverse', state: { ...idle, play: true } },
  },
  {
    name: 'looper-half',
    title: 'Half speed, on',
    group: LOOPER,
    view: { kind: 'looper', button: 'half', state: { ...idle, play: true, half: true } },
  },
  {
    name: 'looper-offline',
    title: 'Offline',
    group: LOOPER,
    view: { kind: 'looper', button: 'play', state: undefined, offline: true },
  },
  // --- hold strip ---
  {
    name: 'hold-page',
    title: 'Page key, hold to exit',
    group: STATUS,
    view: { kind: 'page', direction: 'next', name: 'Blocks', index: 1, count: 3, hold: 'EXIT' },
  },
  {
    name: 'hold-bank',
    title: 'Bank key, hold for the previous bank',
    group: STATUS,
    view: {
      kind: 'bank',
      direction: 'next',
      row: 'Presets',
      first: 6,
      last: 11,
      total: 1024,
      hold: 'PREVIOUS',
    },
  },
  {
    name: 'hold-preset-step',
    title: 'Preset up, hold to scroll',
    group: STATUS,
    view: {
      kind: 'presetStep',
      direction: 'up',
      next: 4,
      nextName: 'Plexi Crunch',
      hold: 'SCROLL',
    },
  },
  {
    name: 'hold-status',
    title: 'Status, hold for Updates',
    group: STATUS,
    view: {
      kind: 'status',
      link: 'live',
      device: 'Axe-Fx III',
      firmware: '33.01',
      updates: 'polling',
      hold: 'UPDATES',
    },
  },
  {
    name: 'hold-block',
    title: 'Block on a Riglight page, hold for its channels',
    group: STATUS,
    view: {
      kind: 'block',
      type: 'amp',
      label: 'Amp 1',
      bypassed: false,
      channel: 1,
      channels: 4,
      hold: 'CHANNELS',
    },
  },
  {
    name: 'hold-block-bypassed',
    title: 'Block on another profile, bypassed, hold for the next channel',
    group: STATUS,
    view: {
      kind: 'block',
      type: 'delay',
      label: 'Delay 1',
      bypassed: true,
      channel: 0,
      channels: 2,
      hold: 'NEXT CH',
    },
  },
  {
    name: 'hold-status-idle',
    title: 'Status not connected, hold for Updates',
    group: STATUS,
    view: { kind: 'status', link: 'idle', message: 'No Axe-Fx port', hold: 'UPDATES' },
  },
  // --- launcher ---
  {
    name: 'launcher-live',
    title: 'Open Riglight',
    group: STATUS,
    view: { kind: 'launcher', device: 'Axe-Fx III' },
  },
  {
    name: 'launcher',
    title: 'Open Riglight, unit not answering',
    group: STATUS,
    view: { kind: 'launcher' },
  },
  // --- status ---
  {
    name: 'status-live',
    title: 'Live, polling',
    group: STATUS,
    view: {
      kind: 'status',
      link: 'live',
      device: 'Axe-Fx III',
      firmware: '33.01',
      updates: 'polling',
      beat: true,
    },
  },
  {
    name: 'status-realtime',
    title: 'Live, real time',
    group: STATUS,
    view: {
      kind: 'status',
      link: 'live',
      device: 'Axe-Fx III',
      firmware: '33.01',
      updates: 'realtime',
      beat: false,
    },
  },
  {
    name: 'status-syncing',
    title: 'Syncing',
    group: STATUS,
    view: {
      kind: 'status',
      link: 'syncing',
      device: 'Axe-Fx III',
      firmware: '33.01',
      updates: 'polling',
    },
  },
  {
    name: 'status-probing',
    title: 'Connecting',
    group: STATUS,
    view: { kind: 'status', link: 'probing', device: 'Axe-Fx III' },
  },
  {
    name: 'status-stale',
    title: 'No reply',
    group: STATUS,
    view: { kind: 'status', link: 'stale', device: 'Axe-Fx III' },
  },
  {
    name: 'status-idle',
    title: 'No port',
    group: STATUS,
    view: { kind: 'status', link: 'idle', message: 'No USB port found' },
  },
  // --- navigation ---
  {
    name: 'page-next',
    title: 'Page',
    group: NAV,
    view: { kind: 'page', direction: 'next', name: 'Blocks', index: 1, count: 3 },
  },
  {
    name: 'page-back',
    title: 'Back (block detail)',
    group: NAV,
    view: { kind: 'page', direction: 'prev', name: 'Back', title: 'Amp 1', index: 1, count: 1 },
  },
  {
    name: 'bank-next',
    title: 'Preset bank',
    group: NAV,
    view: { kind: 'bank', direction: 'next', row: 'Presets', first: 8, last: 15, total: 1024 },
  },
  {
    name: 'bank-prev-end',
    title: 'At the first bank',
    group: NAV,
    view: {
      kind: 'bank',
      direction: 'prev',
      row: 'Presets',
      first: 0,
      last: 7,
      total: 1024,
      atEnd: true,
    },
  },
  // --- MIDI message ---
  {
    name: 'midi-pc',
    title: 'Program change, no name',
    group: MIDI,
    view: { kind: 'midi', message: 'PC 5', target: 'ZMACS · CH 2' },
  },
  {
    name: 'midi-named',
    title: 'Program change with a name',
    group: MIDI,
    view: { kind: 'midi', name: 'Lead Rig', message: 'PC 12', target: 'ZMACS · CH 2' },
  },
  {
    name: 'midi-sent',
    title: 'Control change, just sent',
    group: MIDI,
    view: {
      kind: 'midi',
      name: 'Delay Tails',
      message: 'CC 64',
      target: 'MIDI OUT · CH 1',
      sent: true,
    },
  },
  {
    name: 'midi-toggle-off',
    title: 'Toggle, off',
    group: MIDI,
    view: { kind: 'midi', name: 'Wah', message: 'CC 11', target: 'MIDI OUT · CH 1', on: false },
  },
  {
    name: 'midi-toggle-on',
    title: 'Toggle, on, own colour',
    group: MIDI,
    view: {
      kind: 'midi',
      name: 'Wah',
      message: 'CC 11',
      target: 'MIDI OUT · CH 1',
      on: true,
      tint: '#ff9f43',
    },
  },
  {
    name: 'midi-no-port',
    title: 'Port not connected',
    group: MIDI,
    view: {
      kind: 'midi',
      name: 'Lead Rig',
      message: 'PC 12',
      target: 'ZMACS · CH 2',
      noPort: true,
    },
  },
  // --- high contrast ---
  {
    name: 'hc-block-engaged',
    title: 'High contrast: engaged',
    group: BLOCKS,
    view: amp,
    theme: HIGH_CONTRAST,
  },
  {
    name: 'hc-scene-active',
    title: 'High contrast: scene',
    group: SCENES,
    view: { kind: 'scene', n: 2, name: 'Rhythm', active: true },
    theme: HIGH_CONTRAST,
  },
];
