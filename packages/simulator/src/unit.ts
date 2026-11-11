// The simulated unit's protocol logic, with no timers and no ports: `receive()` takes what a
// host sent and returns what the unit sends back, and the front-panel methods make the changes
// a player makes on the unit. The Simulator (sim.ts) adds time, ports, push streams and faults.
//
// As seen in the captures (docs/protocol/axe-fx-sysex.md):
// - Every documented query answers with one message on USB, in the format of section 3.
// - `0D 7F 7F` answers with the loaded preset's number and name; `0D nn nn` with a stored
//   preset's (the loaded preset's name for its own number).
// - `0E 7F` answers with the current scene's number and name.
// - Front-panel changes send nothing over USB, and nothing is sent on its own.
// Inferred (no capture step has tested it yet; the spec's section 7 has the questions):
// - Writes are applied and not echoed (`echoWrites` turns an echo on, to test the other reading).
// - Messages with another model byte or a wrong checksum, unknown functions, and queries for a
//   block the preset doesn't have get no answer. Out-of-range values are ignored.
// - Scenes store each block's bypass and channel; a preset load drops unsaved edits.
// - A preset select is bank select CC 0 plus a program change on the unit's MIDI channel.
// - With Send MIDI PC on, every preset load sends CC 0 and a program change on the 5-pin Out.

import {
  checkedData,
  decodeFrame,
  encodeMessage,
  from14,
  looperBits,
  type LooperButton,
  type Message,
} from '@riglight/midi';
import { isRequest, parseOutgoing, type Command, type Request } from '@riglight/axefx';
import {
  blockStatus,
  findBlock,
  loadPreset,
  SCENE_COUNT,
  storedPreset,
  type SimState,
} from './state.ts';

/** Which of the unit's outputs a message leaves on. */
export type Jack = 'usb' | 'din';

export interface Emission {
  readonly bytes: Uint8Array;
  readonly jack: Jack;
}

export interface UnitOptions {
  /** Answer set commands with the new value (default false: the safest reading, inferred). */
  readonly echoWrites?: boolean;
}

/** Tempo range of the unit (doc: 24 to 250 BPM). */
export const TEMPO_MIN = 24;
export const TEMPO_MAX = 250;

/** What the simulated unit did with one received message, for logs and tests. */
export type Handled =
  | { readonly kind: 'request'; readonly request: Request }
  | { readonly kind: 'command'; readonly command: Command }
  | { readonly kind: 'ignored'; readonly why: string };

export class SimUnit {
  readonly state: SimState;
  readonly options: UnitOptions;
  /** Bank select received, waiting for its program change, per MIDI channel. */
  readonly #bank = new Map<number, number>();
  #lastTap: number | undefined;

  constructor(state: SimState, options: UnitOptions = {}) {
    this.state = state;
    this.options = options;
  }

  /** What the unit sends back for one message from a host, and what it made of it. */
  receive(bytes: Uint8Array, now = 0): { out: Emission[]; handled: Handled } {
    if (bytes[0] !== 0xf0) return this.#channelMessages(bytes);
    const frame = decodeFrame(bytes);
    if (!frame) return ignored('not Fractal SysEx');
    if (frame.model !== this.state.model) return ignored('another model');
    if (!checkedData(frame)?.ok) return ignored('bad checksum');
    const x = parseOutgoing(bytes);
    if (!x) return ignored(`unknown function ${frame.fn.toString(16).padStart(2, '0')}`);
    if (isRequest(x)) {
      const reply = this.answer(x);
      return {
        out: reply ? [this.#usb(reply)] : [],
        handled: reply ? { kind: 'request', request: x } : { kind: 'ignored', why: 'no answer' },
      };
    }
    const done = this.apply(x, now);
    if (done === undefined) return ignored('value refused');
    const echo = this.options.echoWrites === true ? done.message : undefined;
    return {
      out: echo ? [this.#usb(echo), ...done.din] : done.din,
      handled: { kind: 'command', command: x },
    };
  }

  /** The reply to a query, or undefined when the unit gives none. */
  answer(r: Request): Message | undefined {
    const s = this.state;
    switch (r.type) {
      case 'firmware':
        return { kind: 'firmware', ...s.firmware };
      case 'preset':
        return { kind: 'presetName', preset: s.preset, name: s.loaded.name };
      case 'storedPresetName':
        if (r.preset >= s.presetCount) return undefined;
        return {
          kind: 'presetName',
          preset: r.preset,
          name: r.preset === s.preset ? s.loaded.name : storedPreset(s, r.preset).name,
        };
      case 'scene':
        return { kind: 'scene', scene: s.scene };
      case 'currentSceneName':
        return { kind: 'sceneName', scene: s.scene, name: s.loaded.sceneNames[s.scene] ?? '' };
      case 'sceneName':
        if (r.scene >= SCENE_COUNT) return undefined;
        return { kind: 'sceneName', scene: r.scene, name: s.loaded.sceneNames[r.scene] ?? '' };
      case 'status':
        return { kind: 'status', blocks: blockStatus(s) };
      case 'bypass': {
        const b = findBlock(s, r.block);
        return b && { kind: 'bypass', block: b.block, bypassed: b.bypassed[s.scene] ?? false };
      }
      case 'channel': {
        const b = findBlock(s, r.block);
        return b && { kind: 'channel', block: b.block, channel: b.channel[s.scene] ?? 0 };
      }
      case 'tempo':
        return { kind: 'tempo', bpm: s.loaded.tempo };
      case 'looper':
        return { kind: 'looper', state: looperFromBits(s.looper) };
    }
  }

  /**
   * Applies a write. Returns undefined when the unit refuses it, else the message an echo would
   * be (undefined `message` for writes with nothing to echo) and what goes out on the 5-pin Out.
   */
  apply(c: Command, now = 0): { message: Message | undefined; din: Emission[] } | undefined {
    const s = this.state;
    const done = (message: Message | undefined, din: Emission[] = []) => ({ message, din });
    switch (c.type) {
      case 'setScene':
        if (c.scene >= SCENE_COUNT) return undefined;
        s.scene = c.scene;
        return done({ kind: 'scene', scene: s.scene });
      case 'setBypass': {
        const b = findBlock(s, c.block);
        if (!b) return undefined;
        b.bypassed[s.scene] = c.bypassed;
        return done({ kind: 'bypass', block: b.block, bypassed: c.bypassed });
      }
      case 'setChannel': {
        const b = findBlock(s, c.block);
        if (!b || c.channel >= b.channels) return undefined;
        b.channel[s.scene] = c.channel;
        return done({ kind: 'channel', block: b.block, channel: c.channel });
      }
      case 'setTempo':
        if (c.bpm < TEMPO_MIN || c.bpm > TEMPO_MAX) return undefined;
        s.loaded.tempo = c.bpm;
        return done({ kind: 'tempo', bpm: c.bpm });
      case 'selectPreset':
        if (c.preset >= s.presetCount) return undefined;
        return done(undefined, this.front.loadPreset(c.preset));
      case 'tapTempo':
        this.#tap(now);
        return done(undefined);
      case 'setTuner':
        s.tuner = c.on;
        return done(undefined);
      case 'looperPress':
        s.looper = pressLooper(s.looper, c.button);
        return done({ kind: 'looper', state: looperFromBits(s.looper) });
    }
  }

  /** Changes made on the unit itself. Each returns what goes out on the 5-pin Out (USB: nothing). */
  readonly front = {
    loadPreset: (preset: number): Emission[] => {
      loadPreset(this.state, preset);
      return this.#programChangeOut();
    },
    scene: (scene: number): Emission[] => {
      if (scene >= 0 && scene < SCENE_COUNT) this.state.scene = scene;
      return [];
    },
    /** Toggles a block's bypass in the current scene. */
    bypass: (id: number, bypassed?: boolean): Emission[] => {
      const b = findBlock(this.state, id);
      if (b) b.bypassed[this.state.scene] = bypassed ?? !b.bypassed[this.state.scene];
      return [];
    },
    channel: (id: number, channel: number): Emission[] => {
      const b = findBlock(this.state, id);
      if (b && channel >= 0 && channel < b.channels) b.channel[this.state.scene] = channel;
      return [];
    },
    tempo: (bpm: number): Emission[] => {
      this.state.loaded.tempo = Math.round(Math.min(TEMPO_MAX, Math.max(TEMPO_MIN, bpm)));
      return [];
    },
    tap: (now: number): Emission[] => {
      this.#tap(now);
      return [];
    },
    tuner: (on: boolean): Emission[] => {
      this.state.tuner = on;
      return [];
    },
    looper: (button: LooperButton): Emission[] => {
      this.state.looper = pressLooper(this.state.looper, button);
      return [];
    },
    renamePreset: (name: string): Emission[] => {
      this.state.loaded.name = name;
      return [];
    },
  };

  #usb(m: Message): Emission {
    return { bytes: encodeMessage(m, this.state.model), jack: 'usb' };
  }

  #programChangeOut(): Emission[] {
    const { settings, preset } = this.state;
    if (!settings.sendMidiPc) return [];
    const ch = settings.midiChannel === 'omni' ? 0 : settings.midiChannel;
    return [
      { bytes: Uint8Array.of(0xb0 | ch, 0x00, preset >> 7), jack: 'din' },
      { bytes: Uint8Array.of(0xc0 | ch, preset & 0x7f), jack: 'din' },
    ];
  }

  #tap(now: number): void {
    const last = this.#lastTap;
    this.#lastTap = now;
    if (last === undefined) return;
    const bpm = Math.round(60000 / (now - last));
    if (bpm >= TEMPO_MIN && bpm <= TEMPO_MAX) this.state.loaded.tempo = bpm;
  }

  /** Bank select and program change, in one message or several, on any channel. */
  #channelMessages(bytes: Uint8Array): { out: Emission[]; handled: Handled } {
    const out: Emission[] = [];
    let handled: Handled = { kind: 'ignored', why: 'not for this unit' };
    const { midiChannel } = this.state.settings;
    for (let i = 0; i < bytes.length;) {
      const status = bytes[i] ?? 0;
      const ch = status & 0x0f;
      const ours = midiChannel === 'omni' || midiChannel === ch;
      if ((status & 0xf0) === 0xb0) {
        if (ours && bytes[i + 1] === 0) this.#bank.set(ch, bytes[i + 2] ?? 0);
        i += 3;
      } else if ((status & 0xf0) === 0xc0) {
        if (ours) {
          const preset = from14(bytes[i + 1] ?? 0, this.#bank.get(ch) ?? 0);
          if (preset < this.state.presetCount) {
            out.push(...this.front.loadPreset(preset));
            handled = {
              kind: 'command',
              command: { type: 'selectPreset', preset, midiChannel: ch },
            };
          }
        }
        i += 2;
      } else {
        break;
      }
    }
    return { out, handled };
  }
}

function ignored(why: string): { out: Emission[]; handled: Handled } {
  return { out: [], handled: { kind: 'ignored', why } };
}

export function looperFromBits(bits: number) {
  return {
    record: (bits & 0x01) !== 0,
    play: (bits & 0x02) !== 0,
    overdub: (bits & 0x04) !== 0,
    once: (bits & 0x08) !== 0,
    reverse: (bits & 0x10) !== 0,
    halfSpeed: (bits & 0x20) !== 0,
  };
}

/**
 * A looper button press (inferred from the unit's manual, not captured): record starts a
 * recording, then plays it back, then overdubs on top; play stops everything or starts playback;
 * once, reverse and half speed toggle; undo changes no state bits.
 */
export function pressLooper(bits: number, button: LooperButton): number {
  const s = looperFromBits(bits);
  switch (button) {
    case 'record':
      if (s.record) return looperBits({ ...s, record: false, play: true });
      if (s.overdub) return looperBits({ ...s, overdub: false });
      if (s.play) return looperBits({ ...s, overdub: true });
      return looperBits({ ...s, record: true });
    case 'play':
      return s.play || s.record || s.overdub
        ? looperBits({ ...s, play: false, record: false, overdub: false })
        : looperBits({ ...s, play: true });
    case 'undo':
      return bits;
    case 'once':
      return looperBits({ ...s, once: !s.once });
    case 'reverse':
      return looperBits({ ...s, reverse: !s.reverse });
    case 'halfSpeed':
      return looperBits({ ...s, halfSpeed: !s.halfSpeed });
  }
}
