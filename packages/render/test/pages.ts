// Whole deck pages for the contact sheet, drawn at each model's key size: a Perform page on
// an XL (8 x 4, 96 px keys), a 15-key deck (5 x 3, 72 px) and a 6-key deck (3 x 2, 72 px).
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
    title: 'Stream Deck 6 keys: Perform page (mockup)',
    columns: 3,
    keySize: 72,
    keys: [down, current, up, scene(1), scene(2), page(1, 6, 'Scenes')],
  },
];
