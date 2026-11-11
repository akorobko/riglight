// Whole deck pages for the contact sheet, drawn at each model's key size: a Perform page and a
// Preset Blocks page (the keys fill themselves with the loaded preset's blocks) on an XL
// (8 x 4, 96 px keys), a 15-key deck (5 x 3, 72 px) and a 6-key deck (3 x 2, 72 px).
// Mockups of what M4's layouts could put on each model; the real layouts come with M4.

import type { BlockKey, KeyView, SceneKey } from '../src/index.ts';
import type { DeckPage } from './contact-sheet.ts';

const SCENES = ['Clean', 'Rhythm', 'Lead', 'Solo', 'Ambient', 'Crunch', 'Scene 7', 'Scene 8'];
const scene = (n: number): SceneKey => ({
  kind: 'scene',
  n,
  name: SCENES[n - 1],
  active: n === 2,
});

const block = (
  type: string,
  label: string,
  bypassed: boolean,
  channel = 0,
  channels = 4,
): BlockKey => ({
  kind: 'block',
  type,
  label,
  bypassed,
  channel,
  channels,
});

const BLOCKS: readonly BlockKey[] = [
  block('amp', 'Amp 1', false, 1),
  block('cab', 'Cab 1', false, 0),
  block('drive', 'Drive 1', true, 0, 2),
  block('delay', 'Delay 1', false, 2),
  block('reverb', 'Reverb 1', false, 0),
  block('chorus', 'Chorus 1', true, 0, 2),
  block('pitch', 'Pitch 1', true, 0, 1),
  block('compressor', 'Comp 1', false, 0, 1),
];

const PRESET_NAMES = [
  'Init Clean',
  'Plexi Crunch',
  'Clean Machine',
  'Big Rhythm',
  'Lead Boost',
  'Ambient Swells',
  'Acoustic Sim',
];

const current: KeyView = { kind: 'preset', number: 1, name: 'Plexi Crunch', current: true };
const down: KeyView = { kind: 'presetStep', direction: 'down', next: 0, nextName: 'Init Clean' };
const up: KeyView = { kind: 'presetStep', direction: 'up', next: 2, nextName: 'Clean Machine' };
const tuner: KeyView = { kind: 'tuner', on: false, push: false };
const tempo: KeyView = { kind: 'tempo', bpm: 120, push: false };
const status: KeyView = {
  kind: 'status',
  link: 'live',
  device: 'Axe-Fx III',
  firmware: '33.01',
  updates: 'polling',
};
const page = (index: number, count: number, name: string): KeyView => ({
  kind: 'page',
  direction: 'next',
  name,
  index,
  count,
});

// The blocks of the preset in the first capture (status dump, docs/protocol/axe-fx-sysex.md
// section 5), without the I/O blocks, Preset FC and the unknown ID 201, in chain order (by
// category: dynamics, drive, amp, cab, EQ, delay, reverb, utility, looper), then by ID.
const PRESET_BLOCKS: readonly BlockKey[] = [
  block('compressor', 'Comp 1', false, 0, 2),
  block('drive', 'Drive 1', false, 1),
  block('drive', 'Drive 3', true, 0),
  block('amp', 'Amp 1', false, 0),
  block('amp', 'Amp 2', true, 2),
  block('cab', 'Cab 1', false, 0),
  block('cab', 'Cab 2', true, 0),
  block('graphicEq', 'GEQ 1', false, 0, 2),
  block('graphicEq', 'GEQ 4', true, 0, 2),
  block('filter', 'Filter 1', true, 0, 2),
  block('delay', 'Delay 2', false, 1),
  block('reverb', 'Reverb 1', false, 0),
  block('feedbackSend', 'Send 1', false, 0, 1),
  block('feedbackReturn', 'Return 1', false, 0, 1),
  block('looper', 'Looper', false, 0, 1),
];

const blank = undefined;

export const DECK_PAGES: readonly DeckPage[] = [
  {
    title: 'Stream Deck XL: Perform page (mockup)',
    columns: 8,
    keySize: 96,
    keys: [
      ...Array.from({ length: 8 }, (_, i) => scene(i + 1)),
      ...BLOCKS,
      status,
      current,
      down,
      up,
      tuner,
      tempo,
      { kind: 'looper', button: 'record', state: undefined },
      page(1, 3, 'Looper'),
      ...PRESET_NAMES.map((name, i): KeyView => ({
        kind: 'preset',
        number: i,
        name,
        active: i === 1,
      })),
      { kind: 'bank', direction: 'next', row: 'Presets', first: 0, last: 6, total: 1024 },
    ],
  },
  {
    title: 'Stream Deck XL: Preset Blocks page, filled from the loaded preset (mockup)',
    columns: 8,
    keySize: 96,
    keys: [
      down,
      current,
      up,
      tuner,
      tempo,
      blank,
      blank,
      page(2, 3, 'Perform'),
      ...PRESET_BLOCKS,
      ...Array.from({ length: 24 - PRESET_BLOCKS.length }, () => blank),
    ],
  },
  {
    title: 'Stream Deck 15 keys: Perform page (mockup)',
    columns: 5,
    keySize: 72,
    keys: [
      down,
      current,
      up,
      tuner,
      tempo,
      ...BLOCKS.slice(0, 5),
      scene(1),
      scene(2),
      scene(3),
      scene(4),
      page(1, 4, 'Blocks'),
    ],
  },
  {
    title: 'Stream Deck 15 keys: Preset Blocks page, first bank of 12 (mockup)',
    columns: 5,
    keySize: 72,
    keys: [
      current,
      ...PRESET_BLOCKS.slice(0, 3),
      page(2, 4, 'Perform'),
      ...PRESET_BLOCKS.slice(3, 12),
      { kind: 'bank', direction: 'next', row: 'Blocks', first: 1, last: 12, total: 15 },
    ],
  },
  {
    title: 'Stream Deck 6 keys: Perform page (mockup)',
    columns: 3,
    keySize: 72,
    keys: [down, current, up, scene(1), scene(2), page(1, 6, 'Scenes')],
  },
  {
    title: 'Stream Deck 6 keys: Preset Blocks page, first bank of 4 (mockup)',
    columns: 3,
    keySize: 72,
    keys: [
      current,
      ...PRESET_BLOCKS.slice(0, 2),
      ...PRESET_BLOCKS.slice(2, 4),
      { kind: 'bank', direction: 'next', row: 'Blocks', first: 1, last: 4, total: 15 },
    ],
  },
];
