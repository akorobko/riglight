// Ready-made unit contents for `npm run sim` and tests. The names are our own; the block layout
// of "Big Rig" is the first capture's preset 1 (21 blocks, including ID 201, which the vendor
// document does not list), so the adaptor and the renderers see a realistically full preset.

import {
  block,
  createState,
  defaultSceneNames,
  SCENE_COUNT,
  type SimBlock,
  type SimPreset,
  type SimState,
  type StateOptions,
} from './state.ts';

/** A block whose bypass differs per scene: `pattern` has one character per scene, `x` bypassed. */
function scenes(
  id: number,
  pattern: string,
  options: { channels?: number; channel?: string } = {},
): SimBlock {
  const b = block(id, options.channels === undefined ? {} : { channels: options.channels });
  for (let i = 0; i < SCENE_COUNT; i++) {
    b.bypassed[i] = pattern.charAt(i) === 'x';
    const ch = options.channel?.charAt(i);
    if (ch !== undefined && ch !== '') b.channel[i] = 'ABCD'.indexOf(ch);
  }
  return b;
}

const names = (...given: string[]): string[] => {
  const out = defaultSceneNames();
  given.forEach((n, i) => {
    out[i] = n;
  });
  return out;
};

export const DEMO_PRESETS: ReadonlyMap<number, SimPreset> = new Map<number, SimPreset>([
  [
    0,
    {
      name: 'Studio Clean',
      sceneNames: names('Clean', 'Chorus', 'Edge', 'Edge Delay', 'Solo'),
      blocks: [
        block(37),
        scenes(46, '........'),
        scenes(58, '........', { channel: 'AABBC' }),
        block(62),
        scenes(78, 'x.xxx', {}),
        scenes(70, 'xx.x.', { channel: 'AAAAB' }),
        block(66),
        block(42),
      ],
      tempo: 120,
      startScene: 0,
    },
  ],
  [
    1,
    {
      name: 'Plexi Crunch',
      sceneNames: names('Rhythm', 'Lead', 'Lead + Delay', 'Clean Up'),
      blocks: [
        block(37),
        scenes(118, 'x..x'),
        scenes(58, '....', { channel: 'BCCA' }),
        block(62),
        scenes(70, 'xx.x'),
        block(66),
        block(42),
      ],
      tempo: 132,
      startScene: 0,
    },
  ],
  [
    2,
    {
      name: 'Ambient Swells',
      sceneNames: names('Pad', 'Shimmer', 'Freeze', 'Dry'),
      blocks: [
        block(37),
        block(102),
        scenes(110, 'x..x'),
        scenes(70, '...x'),
        scenes(74, 'x.xx'),
        scenes(66, '...x', { channel: 'ABCA' }),
        block(166, { channels: 1 }),
        block(42),
      ],
      tempo: 76,
      startScene: 0,
    },
  ],
  [
    3,
    {
      name: 'Big Rig (21 blocks)',
      sceneNames: names(
        'Rhythm',
        'More Gain',
        'Clean',
        'Less Gain',
        'Lead',
        'Chords',
        'Crank',
        'Alt Cab',
      ),
      // The first capture's status dump, in its order.
      blocks: [
        block(58, { channel: 1 }),
        block(59, { bypassed: true }),
        block(62),
        block(63, { bypassed: true }),
        block(46),
        block(71, { bypassed: true }),
        block(186, { channels: 1 }),
        block(182, { channels: 1 }),
        block(114, { bypassed: true }),
        block(118, { bypassed: true, channel: 1 }),
        block(120, { bypassed: true, channel: 1 }),
        block(50, { bypassed: true }),
        block(53),
        block(37),
        block(42),
        block(43),
        block(44),
        block(66),
        block(166, { channels: 1 }),
        block(201, { channels: 1 }),
        block(200, { channels: 1 }),
      ],
      tempo: 120,
      startScene: 1,
    },
  ],
]);

/** The demo rig: four presets with scenes that switch blocks and channels, preset 0 loaded. */
export function demoState(options: Partial<StateOptions> = {}): SimState {
  const presets = new Map<number, SimPreset>();
  for (const [n, p] of DEMO_PRESETS) presets.set(n, structuredClone(p));
  return createState({ presets, preset: 0, ...options });
}
