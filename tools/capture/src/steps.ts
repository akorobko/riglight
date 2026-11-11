// The guided capture script (docs/design/05-milestones.md, M0.5). Every step names the
// question it answers in `why`; new hardware questions become new steps here. Three kinds:
//
//   request  sends messages and records until the replies stop
//   manual   asks the person to do something on the unit and records meanwhile
//   write    changes one thing for a moment and puts it back; only harmless changes, never a
//            level going up, never anything that loses edits without asking first
//
// Context collected along the way (the current scene, the blocks of the status dump, the
// tempo) lets later steps build their messages and restore what they changed.

import {
  encodeFrame,
  MODEL,
  presetSelect,
  requests,
  type BlockStatus,
  type Message,
} from '@riglight/midi';

const axe = requests();

/** What earlier steps found out. */
export interface Context {
  preset?: number;
  scene?: number;
  tempo?: number;
  blocks?: readonly BlockStatus[];
}

interface StepBase {
  /** Stable id, unique within the script (kebab-case). Fixtures and the spec refer to it. */
  readonly id: string;
  readonly title: string;
  /** The protocol question this step answers (recorded in the capture file). */
  readonly why: string;
}

export interface ListenStep extends StepBase {
  readonly kind: 'listen';
  readonly ms: number;
}

export interface RequestStep extends StepBase {
  readonly kind: 'request';
  /** The messages, or a reason (string) to skip the step. */
  readonly send: (ctx: Context) => readonly Uint8Array[] | string;
  /** Delay between the messages (default 50 ms). */
  readonly spacingMs?: number;
  /** Replies are over after this much silence (default 600 ms). */
  readonly settleMs?: number;
}

export interface ManualStep extends StepBase {
  readonly kind: 'manual';
  readonly text: readonly string[];
}

export interface WriteStep extends StepBase {
  readonly kind: 'write';
  /** What changes, shown in the list the person confirms once. */
  readonly summary: string;
  /** Asked before this step only (y/N), for changes with a cost, like leaving the preset. */
  readonly confirm?: string;
  /** The change and the restore, or a reason (string) to skip. */
  readonly plan: (
    ctx: Context,
  ) => { readonly change: readonly Uint8Array[]; readonly restore: readonly Uint8Array[] } | string;
  /** Sent after the change and after the restore to read the value back. */
  readonly verify?: (ctx: Context) => Uint8Array | undefined;
  /** How long the change is kept (default 1500 ms). */
  readonly holdMs?: number;
}

export type Step = ListenStep | RequestStep | ManualStep | WriteStep;

export interface Script {
  readonly id: string;
  readonly title: string;
  readonly steps: readonly Step[];
}

/** Updates the context from a received message. */
export function learn(ctx: Context, m: Message): void {
  switch (m.kind) {
    case 'presetName':
      // Replies to a by-number query carry that number, not the current preset's.
      ctx.preset ??= m.preset;
      break;
    case 'scene':
      ctx.scene = m.scene;
      break;
    case 'tempo':
      ctx.tempo = m.bpm;
      break;
    case 'status':
      ctx.blocks = m.blocks;
      break;
    default:
  }
}

/** Time-based effects (reverb, delay, multitap, chorus, flanger, rotary, phaser: IDs 66 to 93). */
const isTimeBased = (block: number) => block >= 66 && block <= 93;

/** A block that is safe to bypass for a moment: engaged and time-based. */
export function bypassCandidate(blocks: readonly BlockStatus[] | undefined): number | undefined {
  return blocks?.find((b) => !b.bypassed && isTimeBased(b.block))?.block;
}

/** A block with more than one channel, for the channel steps. */
export function channelCandidate(
  blocks: readonly BlockStatus[] | undefined,
): BlockStatus | undefined {
  return blocks?.find((b) => b.channels > 1);
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

export const AXE_FX_III_USB: Script = {
  id: 'axe-fx-iii-usb',
  title: 'Axe-Fx III over USB: state readback, front-panel changes, writes, sharing',
  steps: [
    {
      kind: 'listen',
      id: 'idle',
      title: 'Listening while nothing happens',
      why: 'Does the unit send anything on its own while idle (a heartbeat, active sensing)?',
      ms: 5000,
    },
    {
      kind: 'request',
      id: 'preset-name',
      title: 'Current preset name (0D 7F 7F)',
      why: 'Does 0D answer over USB, with the preset number and a 32-character name?',
      send: () => [axe.queryPresetName()],
    },
    {
      kind: 'request',
      id: 'firmware',
      title: 'Firmware query (08, not in the vendor document)',
      why: 'Is there a firmware or model query? The Axe-Fx II used function 08; the III document lists none.',
      send: () => [encodeFrame(MODEL.axeFx3, 0x08)],
    },
    {
      kind: 'request',
      id: 'scene',
      title: 'Current scene (0C 7F) and its name (0E 7F)',
      why: 'Do 0C and 0E answer over USB, and is the scene number 0-based?',
      send: () => [axe.queryScene(), axe.querySceneName()],
    },
    {
      kind: 'request',
      id: 'scene-names',
      title: 'All eight scene names (0E 00 to 07)',
      why: 'Can every scene name be read without switching scenes?',
      send: () => range(8).map((s) => axe.querySceneName(s)),
    },
    {
      kind: 'request',
      id: 'status-dump',
      title: 'Status dump (13)',
      why: 'What does 13 return for a real preset: how many blocks, which IDs, bypass/channel bits as documented?',
      send: () => [axe.queryStatus()],
      settleMs: 1000,
    },
    {
      kind: 'request',
      id: 'block-queries',
      title: 'Bypass and channel of one block (0A, 0B with 7F)',
      why: 'Do per-block queries agree with the status dump?',
      send: (ctx) => {
        const block = channelCandidate(ctx.blocks) ?? ctx.blocks?.[0];
        return block
          ? [axe.queryBypass(block.block), axe.queryChannel(block.block)]
          : 'no blocks in the status dump';
      },
    },
    {
      kind: 'request',
      id: 'tempo',
      title: 'Tempo (14 7F 7F)',
      why: 'Does 14 answer over USB, as BPM in two 7-bit bytes?',
      send: () => [axe.queryTempo()],
    },
    {
      kind: 'request',
      id: 'looper',
      title: 'Looper state (0F 7F)',
      why: 'Does 0F answer, and what are the state bits when the looper is idle?',
      send: () => [axe.queryLooper()],
    },
    {
      kind: 'request',
      id: 'stored-preset-names',
      title: 'Names of presets 0 to 9 by number (0D nn nn)',
      why: 'Can stored presets be listed by name, and how fast does the unit answer a paced burst?',
      send: () => range(10).map((p) => axe.queryPresetName(p)),
      spacingMs: 20,
      settleMs: 1000,
    },
    {
      kind: 'manual',
      id: 'front-preset',
      title: 'Change the preset on the unit',
      why: 'Does the unit announce a front-panel preset change over USB, or must the plugin poll?',
      text: [
        'On the unit, turn the Value knob one step to load the next preset.',
        'Wait two seconds, then turn it back to the preset you started on.',
        'Press Enter when done.',
      ],
    },
    {
      kind: 'manual',
      id: 'front-scene',
      title: 'Change the scene on the unit',
      why: 'Does the unit announce a front-panel scene change?',
      text: [
        'On the unit, switch to another scene (front panel or footswitch).',
        'Wait two seconds, then switch back.',
        'Press Enter when done.',
      ],
    },
    {
      kind: 'manual',
      id: 'front-bypass',
      title: 'Bypass a block on the unit',
      why: 'Does the unit announce a block bypass or channel change made on the unit?',
      text: [
        'On the unit, bypass one block (for example a delay) and engage it again.',
        "Then change one block's channel and change it back.",
        'Press Enter when done.',
      ],
    },
    {
      kind: 'manual',
      id: 'front-tempo',
      title: 'Tap tempo on the unit',
      why: 'Is a tempo change announced over USB? (The document says the beat push goes only to the 5-pin MIDI Out.)',
      text: [
        'On the unit, tap the Tempo button six times at a new speed.',
        'Press Enter when done.',
      ],
    },
    {
      kind: 'manual',
      id: 'front-tuner',
      title: 'Open the tuner on the unit',
      why: 'Does any tuner data reach USB? (The document says no: 5-pin MIDI Out only.)',
      text: [
        'On the unit, open the tuner and play a string for five seconds.',
        'Close the tuner. Press Enter when done.',
      ],
    },
    {
      kind: 'request',
      id: 'after-front',
      title: 'State after the front-panel steps',
      why: 'Fence: the state the unit reports after the manual changes.',
      send: () => [axe.queryPresetName(), axe.queryScene(), axe.queryTempo(), axe.queryStatus()],
    },
    {
      kind: 'write',
      id: 'write-scene',
      title: 'Switch scene by SysEx (0C) and back',
      summary: 'switches to the next scene for 1.5 s, then back',
      why: 'Does a scene set answer (echo), and does the unit report it afterwards?',
      plan: (ctx) =>
        ctx.scene === undefined
          ? 'the current scene is not known'
          : { change: [axe.setScene((ctx.scene + 1) % 8)], restore: [axe.setScene(ctx.scene)] },
      verify: () => axe.queryScene(),
    },
    {
      kind: 'write',
      id: 'write-bypass',
      title: 'Bypass a time-based block by SysEx (0A) and engage it again',
      summary: 'bypasses one engaged reverb, delay or modulation block for 1.5 s',
      why: 'Does a bypass set answer (echo)?',
      plan: (ctx) => {
        const block = bypassCandidate(ctx.blocks);
        return block === undefined
          ? 'no engaged reverb, delay or modulation block in this preset'
          : { change: [axe.setBypass(block, true)], restore: [axe.setBypass(block, false)] };
      },
      verify: (ctx) => {
        const block = bypassCandidate(ctx.blocks);
        return block === undefined ? undefined : axe.queryBypass(block);
      },
    },
    {
      kind: 'write',
      id: 'write-tempo',
      title: 'Set the tempo by SysEx (14) one BPM up and back',
      summary: 'sets the tempo one BPM up for 1.5 s, then back',
      why: 'Does a tempo set answer (echo)?',
      plan: (ctx) =>
        ctx.tempo === undefined
          ? 'the tempo is not known'
          : { change: [axe.setTempo(ctx.tempo + 1)], restore: [axe.setTempo(ctx.tempo)] },
      verify: () => axe.queryTempo(),
    },
    {
      kind: 'write',
      id: 'write-tuner',
      title: 'Tuner on by SysEx (11) for two seconds',
      summary: 'turns the tuner on for 2 s (the output is muted meanwhile), then off',
      why: 'Does tuner on/off answer, and does any tuner data reach USB?',
      plan: () => ({ change: [axe.setTuner(true)], restore: [axe.setTuner(false)] }),
      holdMs: 2000,
    },
    {
      kind: 'write',
      id: 'write-preset',
      title: 'Load the next preset by MIDI (bank select + program change) and come back',
      summary: 'loads the next preset for 1.5 s, then the current one again',
      confirm:
        'This loads another preset and comes back. Unsaved edits to the current preset are lost. Go ahead?',
      why: 'Does PC + CC 0 select presets over USB, and what does the unit send after a preset change?',
      plan: (ctx) => {
        if (ctx.preset === undefined) return 'the current preset is not known';
        const next = (ctx.preset + 1) % 1024;
        return { change: [presetSelect(next)], restore: [presetSelect(ctx.preset)] };
      },
      verify: () => axe.queryPresetName(),
      holdMs: 1500,
    },
    {
      kind: 'manual',
      id: 'editor-open',
      title: 'Open the editor while recording',
      why: "Can the plugin's port stay open and working while Fractal's editor uses the same USB port?",
      text: [
        'Open Axe-Edit III now and wait until it shows "Connected" (or skip with s).',
        'Press Enter when it is connected; the next step asks the unit again.',
      ],
    },
    {
      kind: 'request',
      id: 'editor-open-query',
      title: 'Ask the unit while the editor is open',
      why: "Do replies still arrive with the editor connected, and does the editor's traffic show up on our input?",
      send: () => [axe.queryPresetName(), axe.queryScene()],
      settleMs: 3000,
    },
    {
      kind: 'manual',
      id: 'editor-close',
      title: 'Close the editor',
      why: 'Does anything change on our port when the editor disconnects?',
      text: ['Quit Axe-Edit III, then press Enter.'],
    },
    {
      kind: 'listen',
      id: 'end',
      title: 'Listening for late messages',
      why: 'Anything still arriving after the last change?',
      ms: 3000,
    },
  ],
};

export const SCRIPTS: readonly Script[] = [AXE_FX_III_USB];
