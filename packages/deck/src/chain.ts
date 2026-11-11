// The loaded preset's blocks in signal-chain order, for the Preset Blocks page and the Block
// keys that name a place in the chain.
//
// The public protocol has no grid layout: the status dump lists a preset's blocks, their
// bypass and channel, but not where they sit or how they are routed
// (docs/protocol/axe-fx-sysex.md, section 5). So the order is a typical guitar chain, by block
// type, then by block ID (Drive 1 before Drive 2). Blocks with nothing to switch on a deck
// (input and output, Control, Tuner, Preset FC, the MIDI block, IR Capture, RTA) and IDs the
// device profile does not know are left out. Reading the real layout from Axe-Edit's traffic is
// an open question (docs/design/README.md).

import { T, type BlockInfo, type DeviceProfile, type RigStore } from '@riglight/model';

/** Block types in chain order; a type not listed here is not shown. */
export const CHAIN_ORDER: readonly string[] = [
  // dynamics and filters a guitar usually meets first
  'compressor',
  'multibandComp',
  'gate',
  'wah',
  'formant',
  // gain
  'drive',
  'enhancer',
  'amp',
  'cab',
  'irPlayer',
  // tone
  'graphicEq',
  'parametricEq',
  'filter',
  'toneMatch',
  'crossover',
  // pitch and modulation
  'pitch',
  'synth',
  'vocoder',
  'resonator',
  'chorus',
  'flanger',
  'phaser',
  'rotary',
  'tremolo',
  'ringMod',
  // time
  'delay',
  'multitapDelay',
  'megatapDelay',
  'tenTapDelay',
  'plexDelay',
  'reverb',
  // utility
  'volumePan',
  'mixer',
  'multiplexer',
  'feedbackSend',
  'feedbackReturn',
  'looper',
];

const RANK = new Map(CHAIN_ORDER.map((type, i) => [type, i]));

/** IDs of the blocks the store lists for the loaded preset (from the status dump). */
export function presetBlockIds(store: RigStore): number[] {
  const ids: number[] = [];
  for (const entry of store.entries()) {
    const t = entry.target;
    if (t.scope === 'block' && t.field === 'bypassed') ids.push(t.block);
  }
  return ids;
}

/** The loaded preset's blocks a deck shows, in chain order. */
export function presetChain(store: RigStore, profile: DeviceProfile): BlockInfo[] {
  return presetBlockIds(store)
    .map((id) => profile.block(id))
    .filter((b) => RANK.has(b.type))
    .sort((a, b) => (RANK.get(a.type) ?? 0) - (RANK.get(b.type) ?? 0) || a.id - b.id);
}

/** Shorter names for keys, where the profile's name is long. */
const KEY_NAMES: Readonly<Record<string, string>> = {
  compressor: 'Comp',
  multibandComp: 'MB Comp',
  graphicEq: 'GEQ',
  parametricEq: 'PEQ',
  toneMatch: 'T-Match',
  multitapDelay: 'Multitap',
  megatapDelay: 'Megatap',
  tenTapDelay: 'Ten-Tap',
  plexDelay: 'Plex',
  volumePan: 'Vol/Pan',
  tremolo: 'Tremolo',
  ringMod: 'Ring Mod',
  irPlayer: 'IR',
  multiplexer: 'Mux',
  crossover: 'X-Over',
  feedbackSend: 'Send',
  feedbackReturn: 'Return',
};

/** What a key calls a block: "Amp 1", "Comp 2", "GEQ 4". */
export function blockLabel(b: BlockInfo): string {
  const name = KEY_NAMES[b.type];
  if (name === undefined) return b.label;
  return b.instance === undefined ? name : `${name} ${String(b.instance)}`;
}

/** True when the loaded preset has the block (its bypass state is in the store). */
export const hasBlock = (store: RigStore, id: number): boolean =>
  store.get(T.bypassed(id)) !== undefined;
