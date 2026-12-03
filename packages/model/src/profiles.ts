// Device profiles: what the protocol doesn't say about a unit. The model byte, how many presets
// and scenes it has, and the names of its block IDs (docs/protocol/axe-fx-sysex.md, section 5).
//
// The unit itself says which blocks a preset uses (the status dump) and how many channels each
// has, so those always come from the unit, not from here. The Axe-Fx III profile is the only
// one checked against a capture; FM3 and FM9 are stubs until someone captures one.

/** One block type: its ID range and labels. */
export interface BlockType {
  /** Stable id for renderers and icons, e.g. "amp". */
  readonly type: string;
  /** Display name, e.g. "Amp". */
  readonly name: string;
  /** Up to 4 letters for small keys, e.g. "AMP". */
  readonly short: string;
  readonly first: number;
  readonly count: number;
}

/** What a block ID means on a unit. */
export interface BlockInfo {
  readonly id: number;
  readonly type: string;
  /** "Amp 2", or "Block 201" when the ID is not in the profile. */
  readonly label: string;
  /** "AMP2" for small keys; "201" when unknown. */
  readonly short: string;
  /** 1-based instance within the type, or undefined for single-instance and unknown blocks. */
  readonly instance: number | undefined;
}

export interface DeviceProfile {
  readonly id: string;
  /** Model name for the Status key and logs. */
  readonly model: string;
  /** The model byte in SysEx frames (`10`, `11`, `12`). */
  readonly modelByte: number;
  readonly presetCount: number;
  readonly sceneCount: number;
  /** Where each fact comes from: "seen" (a capture), "doc" or "inferred". */
  readonly source: 'seen' | 'doc' | 'inferred';
  /** The block types and their ID ranges (a Control Center list of every block). */
  readonly blockTypes: readonly BlockType[];
  block(id: number): BlockInfo;
}

const b = (type: string, name: string, short: string, first: number, count = 4): BlockType => ({
  type,
  name,
  short,
  first,
  count,
});

/**
 * Block IDs from the vendor document's appendix (revision 1.4). ID 201 was seen in the first
 * capture's status dump and is not in the document; it stays unknown until a capture names it.
 */
export const AXE_FX_III_BLOCKS: readonly BlockType[] = [
  b('control', 'Control', 'CTRL', 2, 1),
  b('tuner', 'Tuner', 'TUNR', 35, 1),
  b('irCapture', 'IR Capture', 'IRC', 36, 1),
  b('input', 'Input', 'IN', 37, 5),
  b('output', 'Output', 'OUT', 42),
  b('compressor', 'Compressor', 'CMP', 46),
  b('graphicEq', 'Graphic EQ', 'GEQ', 50),
  b('parametricEq', 'Parametric EQ', 'PEQ', 54),
  b('amp', 'Amp', 'AMP', 58),
  b('cab', 'Cab', 'CAB', 62),
  b('reverb', 'Reverb', 'REV', 66),
  b('delay', 'Delay', 'DLY', 70),
  b('multitapDelay', 'Multitap Delay', 'MTD', 74),
  b('chorus', 'Chorus', 'CHO', 78),
  b('flanger', 'Flanger', 'FLG', 82),
  b('rotary', 'Rotary', 'ROT', 86),
  b('phaser', 'Phaser', 'PHA', 90),
  b('wah', 'Wah', 'WAH', 94),
  b('formant', 'Formant', 'FRM', 98),
  b('volumePan', 'Volume/Pan', 'VOL', 102),
  b('tremolo', 'Tremolo/Panner', 'TRM', 106),
  b('pitch', 'Pitch', 'PIT', 110),
  b('filter', 'Filter', 'FIL', 114),
  b('drive', 'Drive', 'DRV', 118),
  b('enhancer', 'Enhancer', 'ENH', 122),
  b('mixer', 'Mixer', 'MIX', 126),
  b('synth', 'Synth', 'SYN', 130),
  b('vocoder', 'Vocoder', 'VOC', 134),
  b('megatapDelay', 'Megatap Delay', 'MGT', 138),
  b('crossover', 'Crossover', 'XO', 142),
  b('gate', 'Gate', 'GTE', 146),
  b('ringMod', 'Ring Modulator', 'RNG', 150),
  b('multibandComp', 'Multiband Comp', 'MBC', 154),
  b('tenTapDelay', 'Ten-Tap Delay', 'TTD', 158),
  b('resonator', 'Resonator', 'RES', 162),
  b('looper', 'Looper', 'LPR', 166),
  b('toneMatch', 'Tone Match', 'TMA', 170),
  b('rta', 'RTA', 'RTA', 174),
  b('plexDelay', 'Plex Delay', 'PLX', 178),
  b('feedbackSend', 'Feedback Send', 'SND', 182),
  b('feedbackReturn', 'Feedback Return', 'RTN', 186),
  b('midiBlock', 'MIDI Block', 'MIDI', 190, 1),
  b('multiplexer', 'Multiplexer', 'MUX', 191),
  b('irPlayer', 'IR Player', 'IRP', 195),
  b('footController', 'Foot Controller', 'FC', 199, 1),
  b('presetFc', 'Preset FC', 'PFC', 200, 1),
];

function blockLookup(types: readonly BlockType[]): (id: number) => BlockInfo {
  const byId = new Map<number, BlockInfo>();
  for (const t of types) {
    for (let i = 0; i < t.count; i++) {
      const instance = t.count > 1 ? i + 1 : undefined;
      const n = instance === undefined ? '' : String(instance);
      byId.set(t.first + i, {
        id: t.first + i,
        type: t.type,
        label: instance === undefined ? t.name : `${t.name} ${n}`,
        short: `${t.short}${n}`,
        instance,
      });
    }
  }
  return (id) =>
    byId.get(id) ?? {
      id,
      type: 'unknown',
      label: `Block ${String(id)}`,
      short: String(id),
      instance: undefined,
    };
}

const axeBlocks = blockLookup(AXE_FX_III_BLOCKS);

/** Axe-Fx III (Mark I and II): 1024 presets, 8 scenes. Firmware 33.01 captured. */
export const AXE_FX_III: DeviceProfile = {
  id: 'axe-fx-iii',
  model: 'Axe-Fx III',
  modelByte: 0x10,
  presetCount: 1024,
  sceneCount: 8,
  source: 'seen',
  blockTypes: AXE_FX_III_BLOCKS,
  block: axeBlocks,
};

/**
 * FM3: stub. Model byte from community code, 512 presets from the product page; it has fewer
 * blocks of each type, which a status dump will show. Uses the Axe-Fx III block names.
 */
export const FM3: DeviceProfile = {
  id: 'fm3',
  model: 'FM3',
  modelByte: 0x11,
  presetCount: 512,
  sceneCount: 8,
  source: 'inferred',
  blockTypes: AXE_FX_III_BLOCKS,
  block: axeBlocks,
};

/** FM9: stub, as FM3. */
export const FM9: DeviceProfile = {
  id: 'fm9',
  model: 'FM9',
  modelByte: 0x12,
  presetCount: 512,
  sceneCount: 8,
  source: 'inferred',
  blockTypes: AXE_FX_III_BLOCKS,
  block: axeBlocks,
};

export const PROFILES: readonly DeviceProfile[] = [AXE_FX_III, FM3, FM9];

/** The profile for a model byte; the Axe-Fx III's for anything unknown. */
export function profileForModel(modelByte: number): DeviceProfile {
  return PROFILES.find((p) => p.modelByte === modelByte) ?? AXE_FX_III;
}
