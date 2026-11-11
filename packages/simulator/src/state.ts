// What the simulated unit holds: stored presets, the loaded preset (a working copy that writes
// and front-panel changes edit until another preset loads), the current scene, the looper, the
// tuner and the MIDI settings that decide what goes out on the 5-pin MIDI Out.
//
// Scenes store each block's bypass and channel, so a scene change changes blocks: that is how
// the unit works, but no capture has shown it yet (inferred; a capture with `write-scene` will).

import { MODEL, type BlockStatus } from '@riglight/midi';

export const SCENE_COUNT = 8;

/** One block of a preset: its channel count and its bypass and channel in each scene. */
export interface SimBlock {
  readonly block: number;
  /** 1 to 4 (status dump bits 4 to 6). */
  readonly channels: number;
  /** Per scene, index 0 to 7. */
  readonly bypassed: boolean[];
  /** Per scene, 0 = A. */
  readonly channel: number[];
}

export interface SimPreset {
  name: string;
  /** Eight names, index 0 = Scene 1. */
  readonly sceneNames: string[];
  /** In the order the status dump lists them. */
  readonly blocks: SimBlock[];
  /** BPM; the unit stores tempo per preset (doc). */
  tempo: number;
  /** The scene the preset starts on (inferred: the unit has a per-preset default scene). */
  readonly startScene: number;
}

/** The firmware reply's fields (function 08). */
export interface SimFirmware {
  readonly major: number;
  readonly minor: number;
  /** The five bytes not yet understood. */
  readonly unknown: readonly number[];
  readonly build: string;
}

/** Setup → MIDI/Remote settings that change what the unit sends. */
export interface SimSettings {
  /** 0 to 15, or 'omni'; preset select listens on it. */
  midiChannel: number | 'omni';
  /** Program Change on the 5-pin MIDI Out on every preset load. */
  sendMidiPc: boolean;
  /** Tuner and tempo beat on the 5-pin MIDI Out. */
  sendRealtimeSysex: boolean;
}

export interface SimState {
  readonly model: number;
  firmware: SimFirmware;
  /** Stored presets by number; numbers not listed are an empty preset named after its number. */
  readonly presets: Map<number, SimPreset>;
  readonly presetCount: number;
  /** The loaded preset's number. */
  preset: number;
  /** The loaded preset's working copy. */
  loaded: SimPreset;
  scene: number;
  /** Looper state bits (function 0F). */
  looper: number;
  tuner: boolean;
  settings: SimSettings;
}

/** Firmware 33.01 as the first capture reports it. */
export const FIRMWARE_33_01: SimFirmware = {
  major: 33,
  minor: 1,
  unknown: [0x10, 0x01, 0x11, 0x00, 0x00],
  build: 'Oct 31 2026 05:57:22',
};

export const DEFAULT_SETTINGS: SimSettings = {
  midiChannel: 0,
  sendMidiPc: false,
  sendRealtimeSysex: false,
};

/** A block the same in every scene. */
export function block(
  id: number,
  options: { bypassed?: boolean; channel?: number; channels?: number } = {},
): SimBlock {
  return {
    block: id,
    channels: options.channels ?? 4,
    bypassed: Array.from({ length: SCENE_COUNT }, () => options.bypassed ?? false),
    channel: Array.from({ length: SCENE_COUNT }, () => options.channel ?? 0),
  };
}

export function clonePreset(p: SimPreset): SimPreset {
  return {
    name: p.name,
    sceneNames: [...p.sceneNames],
    blocks: p.blocks.map((b) => ({ ...b, bypassed: [...b.bypassed], channel: [...b.channel] })),
    tempo: p.tempo,
    startScene: p.startScene,
  };
}

/** Scene names the unit gives a new preset (inferred). */
export const defaultSceneNames = (): string[] =>
  Array.from({ length: SCENE_COUNT }, (_, i) => `Scene ${String(i + 1)}`);

/** What an unused preset slot holds (inferred: a name and the input and output blocks). */
export function emptyPreset(number: number): SimPreset {
  return {
    name: `Preset ${String(number)}`,
    sceneNames: defaultSceneNames(),
    blocks: [block(37), block(42)],
    tempo: 120,
    startScene: 0,
  };
}

export function storedPreset(state: SimState, number: number): SimPreset {
  return state.presets.get(number) ?? emptyPreset(number);
}

export interface StateOptions {
  readonly model?: number;
  readonly firmware?: SimFirmware;
  readonly presets: Map<number, SimPreset>;
  readonly presetCount?: number;
  /** The preset loaded at power on (default the lowest stored one). */
  readonly preset?: number;
  readonly scene?: number;
  readonly settings?: Partial<SimSettings>;
}

export function createState(o: StateOptions): SimState {
  const preset = o.preset ?? Math.min(...o.presets.keys(), 0);
  const state: SimState = {
    model: o.model ?? MODEL.axeFx3,
    firmware: o.firmware ?? FIRMWARE_33_01,
    presets: o.presets,
    presetCount: o.presetCount ?? 1024,
    preset,
    loaded: emptyPreset(preset),
    scene: 0,
    looper: 0,
    tuner: false,
    settings: { ...DEFAULT_SETTINGS, ...o.settings },
  };
  loadPreset(state, preset);
  if (o.scene !== undefined) state.scene = o.scene;
  return state;
}

/** Loads a stored preset: edits to the loaded one are lost, the start scene comes up. */
export function loadPreset(state: SimState, number: number): void {
  state.preset = number;
  state.loaded = clonePreset(storedPreset(state, number));
  state.scene = state.loaded.startScene;
}

/** The status dump of the loaded preset in the current scene. */
export function blockStatus(state: SimState): BlockStatus[] {
  return state.loaded.blocks.map((b) => ({
    block: b.block,
    bypassed: b.bypassed[state.scene] ?? false,
    channel: b.channel[state.scene] ?? 0,
    channels: b.channels,
  }));
}

export function findBlock(state: SimState, id: number): SimBlock | undefined {
  return state.loaded.blocks.find((b) => b.block === id);
}
