// Reads capture files (fixtures/captures, format in tools/capture/README.md) for the conformance
// test, `npm run sim -- --state <file>` and replay: what the tools sent, what the unit answered,
// and the unit's state at any moment of the recording.

import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import {
  decodeFrame,
  decodeMessage,
  fromHex,
  MODEL,
  type BlockStatus,
  type Message,
} from '@riglight/midi';
import { answers, isRequest, parseOutgoing, type Command, type Request } from '@riglight/axefx';
import {
  block,
  createState,
  defaultSceneNames,
  FIRMWARE_33_01,
  SCENE_COUNT,
  type SimFirmware,
  type SimPreset,
  type SimState,
} from './state.ts';

/** One message in a capture. */
export interface CapturedMessage {
  readonly t: number;
  readonly dir: 'rx' | 'tx';
  readonly port: string;
  readonly bytes: Uint8Array;
  readonly raw: string;
  readonly step: string | undefined;
  /** Line in the file, 1-based. */
  readonly line: number;
}

export interface CaptureStep {
  readonly id: string;
  readonly kind: string | undefined;
  readonly begin: number;
  readonly end: number;
  readonly result: string | undefined;
}

/** A message the tools sent, what it asked for, and the unit's answer, if any. */
export interface Exchange {
  readonly tx: CapturedMessage;
  readonly parsed: Request | Command | undefined;
  /** For a query: the first message after it that answers it, before the next request. */
  readonly reply: CapturedMessage | undefined;
  /** Every message received until the next request (or the end of the step). */
  readonly window: readonly CapturedMessage[];
}

export interface Capture {
  readonly file: string;
  readonly meta: Readonly<Record<string, unknown>>;
  readonly messages: readonly CapturedMessage[];
  readonly steps: readonly CaptureStep[];
  readonly exchanges: readonly Exchange[];
  /** The model byte of the unit's replies (Axe-Fx III when there are none). */
  readonly model: number;
}

interface RawRecord {
  readonly k?: string;
  readonly t?: number;
  readonly raw?: string;
  readonly port?: string;
  readonly step?: string;
  readonly id?: string;
  readonly kind?: string;
  readonly phase?: string;
  readonly result?: string;
}

export function parseCaptureText(text: string, file = 'capture.jsonl'): Capture {
  let meta: Record<string, unknown> = {};
  const messages: CapturedMessage[] = [];
  const begins = new Map<string, { t: number; kind: string | undefined }>();
  const steps: CaptureStep[] = [];
  text.split(/\r?\n/).forEach((lineText, i) => {
    if (lineText.trim() === '') return;
    const r = JSON.parse(lineText) as RawRecord & Record<string, unknown>;
    const t = r.t ?? 0;
    if (r.k === 'meta') meta = r;
    else if ((r.k === 'rx' || r.k === 'tx') && r.raw !== undefined) {
      messages.push({
        t,
        dir: r.k,
        port: r.port ?? '',
        bytes: fromHex(r.raw),
        raw: r.raw,
        step: r.step,
        line: i + 1,
      });
    } else if (r.k === 'step' && r.id !== undefined) {
      if (r.phase === 'begin') begins.set(r.id, { t, kind: r.kind });
      else {
        const b = begins.get(r.id);
        steps.push({ id: r.id, kind: b?.kind, begin: b?.t ?? t, end: t, result: r.result });
      }
    }
  });
  messages.sort((a, b) => a.t - b.t);
  const firstReply = messages.find((m) => m.dir === 'rx' && decodeFrame(m.bytes));
  const model = (firstReply && decodeFrame(firstReply.bytes)?.model) ?? MODEL.axeFx3;
  return { file, meta, messages, steps, exchanges: exchangesOf(messages, steps), model };
}

export function readCapture(path: string): Capture {
  return parseCaptureText(readFileSync(path, 'utf8'), basename(path));
}

function exchangesOf(
  messages: readonly CapturedMessage[],
  steps: readonly CaptureStep[],
): Exchange[] {
  const out: Exchange[] = [];
  messages.forEach((tx, i) => {
    if (tx.dir !== 'tx') return;
    const next = messages.slice(i + 1).find((m) => m.dir === 'tx');
    const stepEnd = steps.find((s) => s.id === tx.step)?.end ?? Infinity;
    const until = Math.min(next?.t ?? Infinity, stepEnd);
    const window = messages.filter((m) => m.dir === 'rx' && m.t > tx.t && m.t <= until);
    const parsed = parseOutgoing(tx.bytes);
    const reply =
      parsed && isRequest(parsed)
        ? window.find((m) => {
            const d = decodeMessage(m.bytes);
            return d !== undefined && answers(parsed, d);
          })
        : undefined;
    out.push({ tx, parsed, reply, window });
  });
  return out;
}

/** A fact the capture shows about the unit, at the time of the reply that showed it. */
type Fact =
  | { readonly key: 'preset'; readonly preset: number; readonly name: string }
  | { readonly key: `name/${string}`; readonly name: string }
  | { readonly key: 'scene'; readonly scene: number }
  | { readonly key: `sceneName/${string}`; readonly name: string }
  | { readonly key: 'status'; readonly blocks: readonly BlockStatus[] }
  | { readonly key: 'tempo'; readonly bpm: number }
  | { readonly key: 'looper'; readonly bits: number }
  | { readonly key: 'firmware'; readonly firmware: SimFirmware };

function factsOf(r: Request, m: Message): Fact[] {
  switch (m.kind) {
    case 'presetName':
      return r.type === 'preset'
        ? [
            { key: 'preset', preset: m.preset, name: m.name },
            { key: `name/${String(m.preset)}`, name: m.name },
          ]
        : [{ key: `name/${String(m.preset)}`, name: m.name }];
    case 'scene':
      return [{ key: 'scene', scene: m.scene }];
    case 'sceneName':
      return r.type === 'currentSceneName'
        ? [
            { key: 'scene', scene: m.scene },
            { key: `sceneName/${String(m.scene)}`, name: m.name },
          ]
        : [{ key: `sceneName/${String(m.scene)}`, name: m.name }];
    case 'status':
      return [{ key: 'status', blocks: m.blocks }];
    case 'tempo':
      return [{ key: 'tempo', bpm: m.bpm }];
    case 'looper': {
      const s = m.state;
      const bits =
        (s.record ? 1 : 0) |
        (s.play ? 2 : 0) |
        (s.overdub ? 4 : 0) |
        (s.once ? 8 : 0) |
        (s.reverse ? 16 : 0) |
        (s.halfSpeed ? 32 : 0);
      return [{ key: 'looper', bits }];
    }
    case 'firmware':
      return [
        {
          key: 'firmware',
          firmware: { major: m.major, minor: m.minor, unknown: m.unknown, build: m.build },
        },
      ];
    default:
      return [];
  }
}

/**
 * The unit's state at time `t` of the capture: every fact the capture shows (preset, stored
 * names, scene, scene names, blocks, tempo, looper, firmware), each taken from the reply nearest
 * to `t` (the earlier one on a tie). Front-panel changes are not announced over USB, so the
 * state between two replies is whatever the nearest reply says. Block bypass and channel come
 * from status dumps and are the same in every scene (the capture shows only the current one).
 * Facts the capture never shows get the simulator's defaults.
 */
export function stateFromCapture(capture: Capture, t = Infinity): SimState {
  const nearest = new Map<string, { at: number; fact: Fact }>();
  for (const ex of capture.exchanges) {
    if (!ex.parsed || !isRequest(ex.parsed) || !ex.reply) continue;
    const m = decodeMessage(ex.reply.bytes);
    if (!m) continue;
    for (const fact of factsOf(ex.parsed, m)) {
      const at = ex.reply.t;
      const best = nearest.get(fact.key);
      if (!best || Math.abs(at - t) < Math.abs(best.at - t)) nearest.set(fact.key, { at, fact });
    }
  }
  const get = <K extends Fact['key']>(key: K) =>
    nearest.get(key)?.fact as Extract<Fact, { key: K }> | undefined;

  const current = get('preset');
  const number = current?.preset ?? 0;
  const presets = new Map<number, SimPreset>();
  for (const [key, { fact }] of nearest) {
    if (!key.startsWith('name/') || fact.key === 'preset' || !('name' in fact)) continue;
    const n = Number(key.slice(5));
    presets.set(n, {
      name: fact.name,
      sceneNames: defaultSceneNames(),
      blocks: [],
      tempo: 120,
      startScene: 0,
    });
  }
  const sceneNames = defaultSceneNames();
  for (let i = 0; i < SCENE_COUNT; i++) {
    const f = nearest.get(`sceneName/${String(i)}`)?.fact;
    if (f && 'name' in f) sceneNames[i] = f.name;
  }
  const status = get('status');
  const blocks = status
    ? status.blocks.map((b) =>
        block(b.block, { bypassed: b.bypassed, channel: b.channel, channels: b.channels }),
      )
    : [block(37), block(42)];
  presets.set(number, {
    name: current?.name ?? presets.get(number)?.name ?? `Preset ${String(number)}`,
    sceneNames,
    blocks,
    tempo: get('tempo')?.bpm ?? 120,
    startScene: get('scene')?.scene ?? 0,
  });
  const state = createState({
    model: capture.model,
    firmware: get('firmware')?.firmware ?? FIRMWARE_33_01,
    presets,
    preset: number,
  });
  state.looper = get('looper')?.bits ?? 0;
  return state;
}

/** Function bytes of the editor's traffic that our input sees (seen: `01`, `47`, `64`). */
export const EDITOR_FUNCTIONS: ReadonlySet<number> = new Set([0x01, 0x47, 0x64]);

/** The function byte of a Fractal SysEx message, or undefined. */
export const fnOf = (bytes: Uint8Array): number | undefined => decodeFrame(bytes)?.fn;
