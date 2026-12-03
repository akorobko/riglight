// The action registry: every action the plugin offers in the Stream Deck app's action list.
// packages/plugin's manifest.json declares one action per entry (a test keeps them in step);
// the runtime decides what each one does from its kind.

export type ActionKind =
  | 'slot'
  | 'preset'
  | 'preset-step'
  | 'scene'
  | 'block'
  | 'block-channel'
  | 'tuner'
  | 'tempo'
  | 'looper'
  | 'status'
  | 'open'
  | 'page'
  | 'midi'
  | 'test-image';

export interface ActionInfo {
  readonly kind: ActionKind;
  /** Name in the action list. */
  readonly name: string;
  readonly tooltip: string;
  /** A development aid: left out of release builds. */
  readonly debug?: boolean;
}

export const ACTIONS: readonly ActionInfo[] = [
  {
    kind: 'slot',
    name: 'Riglight Slot',
    tooltip:
      'One key of the Riglight layout for this deck: what it shows follows the page, the banks and the block detail overlay.',
  },
  {
    kind: 'preset',
    name: 'Preset',
    tooltip: 'Loads a preset and shows its name; without a preset number, shows the loaded one.',
  },
  {
    kind: 'preset-step',
    name: 'Preset Up / Down',
    tooltip: 'Loads the next or the previous preset; hold to step further, release to load.',
  },
  { kind: 'scene', name: 'Scene', tooltip: 'Selects a scene and shows its name.' },
  {
    kind: 'block',
    name: 'Block',
    tooltip:
      'Bypasses or engages a block of the loaded preset and shows its channel. Hold for the next channel.',
  },
  {
    kind: 'block-channel',
    name: 'Block Channel',
    tooltip: "Picks a block's channel (A to D), or steps through them.",
  },
  {
    kind: 'tuner',
    name: 'Tuner',
    tooltip: 'Turns the tuner on and off; shows the note with a 5-pin MIDI input.',
  },
  {
    kind: 'tempo',
    name: 'Tap Tempo',
    tooltip: 'Tap to set the tempo; shows the BPM, and the beat with a 5-pin MIDI input.',
  },
  {
    kind: 'looper',
    name: 'Looper',
    tooltip: 'One looper button: record, play, undo, once, reverse or half speed.',
  },
  {
    kind: 'status',
    name: 'Status',
    tooltip:
      'Connection to the unit. Tap opens the Control Center (connection, Setup Assistant, MIDI log); hold switches Updates between Auto, Polling and Real time.',
  },
  {
    kind: 'open',
    name: 'Open Riglight',
    tooltip:
      'Put it on any profile: tap to open the Riglight profile for this deck. Hold the page key there to come back.',
  },
  {
    kind: 'page',
    name: 'Page',
    tooltip:
      'Flips the pages of the Riglight profile: next, previous, Home or a page you pick. Put it on any key of the Riglight profile.',
  },
  {
    kind: 'midi',
    name: 'MIDI Message',
    tooltip:
      'Sends a program change or a control change to any MIDI output (a switcher, an amp, other gear), or toggles a control change between two values.',
  },
  {
    kind: 'test-image',
    name: 'Test Images',
    tooltip:
      "Development aid: shows the renderer's test images on this deck. Tap for the next page, hold to switch between the SVG and the reference PNG.",
    debug: true,
  },
];

export const ACTION_KINDS: readonly ActionKind[] = ACTIONS.map((a) => a.kind);

export function isActionKind(s: string): s is ActionKind {
  return (ACTION_KINDS as readonly string[]).includes(s);
}
