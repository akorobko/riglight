// Runs a capture script against a MidiTransport and writes records. No real time, terminal or
// file in here: the CLI passes those in, tests pass fakes (a virtual clock whose sleep moves
// time on, canned answers for the person).

import { decodeMessage, hex, type MidiTransport } from '@riglight/midi';
import { describeBytes, type CaptureRecord } from './records.ts';
import { learn, type Context, type Script, type Step, type WriteStep } from './steps.ts';

export type Answer = 'enter' | 'skip' | 'quit';

export interface Io {
  print(line: string): void;
  /** Waits for the person: Enter, s (skip) or q (quit). */
  ask(prompt: string): Promise<Answer>;
  /** y/N question. */
  confirm(question: string): Promise<boolean>;
}

export interface RunnerOptions {
  readonly transport: MidiTransport;
  readonly io: Io;
  readonly write: (record: CaptureRecord) => void;
  readonly sleep: (ms: number) => Promise<void>;
  /** Milliseconds since some fixed point. */
  readonly now: () => number;
  /** Aborts between steps and while waiting; a write in progress is restored first. */
  readonly signal?: AbortSignal;
}

/** Records every message sent and received, attributed to the step in progress. */
export class Recorder {
  readonly #transport: MidiTransport;
  readonly #write: (record: CaptureRecord) => void;
  readonly #now: () => number;
  readonly #start: number;
  readonly #unsubscribe: () => void;
  step: string | undefined;
  /** Time of the last message received, relative to the start. */
  lastRx = -Infinity;
  rxCount = 0;
  readonly ctx: Context = {};

  constructor(transport: MidiTransport, write: (record: CaptureRecord) => void, now: () => number) {
    this.#transport = transport;
    this.#write = write;
    this.#now = now;
    this.#start = now();
    this.#unsubscribe = transport.onMessage(({ bytes, port }) => {
      const t = this.t();
      this.lastRx = t;
      this.rxCount++;
      const m = decodeMessage(bytes);
      if (m) learn(this.ctx, m);
      this.#write({
        k: 'rx',
        t,
        port,
        raw: hex(bytes),
        ...describeBytes(bytes),
        ...(this.step !== undefined && { step: this.step }),
      });
    });
  }

  /** Milliseconds since the recording started. */
  t(): number {
    return this.#now() - this.#start;
  }

  send(bytes: Uint8Array, port: string): void {
    this.#transport.send(bytes);
    this.#write({
      k: 'tx',
      t: this.t(),
      port,
      raw: hex(bytes),
      text: describeBytes(bytes).text,
      ...(this.step !== undefined && { step: this.step }),
    });
  }

  record(record: CaptureRecord): void {
    this.#write(record);
  }

  note(text: string): void {
    this.#write({
      k: 'note',
      t: this.t(),
      text,
      ...(this.step !== undefined && { step: this.step }),
    });
  }

  stop(): void {
    this.#unsubscribe();
  }
}

const DEFAULT_SPACING_MS = 50;
const DEFAULT_SETTLE_MS = 600;
const MAX_WAIT_MS = 5000;
const POLL_MS = 25;

export type RunResult = 'done' | 'stopped' | 'interrupted';

class Stopped extends Error {}

export class Runner {
  readonly #o: RunnerOptions;
  readonly #rec: Recorder;
  readonly #output: string;

  constructor(options: RunnerOptions, recorder: Recorder, output: string) {
    this.#o = options;
    this.#rec = recorder;
    this.#output = output;
  }

  #check(): void {
    if (this.#o.signal?.aborted) throw new Stopped('interrupted');
  }

  async #sleep(ms: number): Promise<void> {
    await this.#o.sleep(ms);
    this.#check();
  }

  /** Waits until no message has arrived for `settleMs`, at most MAX_WAIT_MS. */
  async #settle(settleMs: number): Promise<void> {
    const start = this.#rec.t();
    for (;;) {
      await this.#sleep(POLL_MS);
      const now = this.#rec.t();
      const quietSince = Math.max(start, this.#rec.lastRx);
      if (now - quietSince >= settleMs || now - start >= MAX_WAIT_MS) return;
    }
  }

  async #sendAll(messages: readonly Uint8Array[], spacingMs: number): Promise<void> {
    for (const [i, bytes] of messages.entries()) {
      if (i > 0) await this.#sleep(spacingMs);
      this.#rec.send(bytes, this.#output);
    }
  }

  async #write(step: WriteStep, allowed: boolean): Promise<string> {
    if (!allowed) return 'skipped: writes not confirmed';
    const plan = step.plan(this.#rec.ctx);
    if (typeof plan === 'string') return `skipped: ${plan}`;
    if (step.confirm !== undefined && !(await this.#o.io.confirm(step.confirm))) {
      return 'skipped: not confirmed';
    }
    const verify = () => {
      const bytes = step.verify?.(this.#rec.ctx);
      if (bytes) this.#rec.send(bytes, this.#output);
    };
    let restored = false;
    try {
      await this.#sendAll(plan.change, DEFAULT_SPACING_MS);
      await this.#settle(300);
      verify();
      await this.#sleep(step.holdMs ?? 1500);
    } finally {
      // Ctrl+C or an error mid-step still puts the value back.
      try {
        for (const bytes of plan.restore) this.#rec.send(bytes, this.#output);
        restored = true;
      } catch (error) {
        this.#rec.note(`restore failed: ${String(error)}`);
        this.#o.io.print(`Could not restore "${step.title}": put it back on the unit by hand.`);
      }
    }
    await this.#settle(DEFAULT_SETTLE_MS);
    verify();
    await this.#settle(DEFAULT_SETTLE_MS);
    return restored ? 'done' : 'restore failed';
  }

  async #step(step: Step, writesAllowed: boolean): Promise<string> {
    switch (step.kind) {
      case 'listen':
        await this.#sleep(step.ms);
        return 'done';
      case 'request': {
        const messages = step.send(this.#rec.ctx);
        if (typeof messages === 'string') return `skipped: ${messages}`;
        const before = this.#rec.rxCount;
        await this.#sendAll(messages, step.spacingMs ?? DEFAULT_SPACING_MS);
        await this.#settle(step.settleMs ?? DEFAULT_SETTLE_MS);
        return this.#rec.rxCount === before ? 'no reply' : 'done';
      }
      case 'manual': {
        for (const line of step.text) this.#o.io.print(`  ${line}`);
        const answer = await this.#o.io.ask('  [Enter] done, [s] skip, [q] stop > ');
        this.#check();
        if (answer === 'quit') throw new Stopped('stopped');
        await this.#settle(DEFAULT_SETTLE_MS);
        return answer === 'skip' ? 'skipped' : 'done';
      }
      case 'write':
        return this.#write(step, writesAllowed);
    }
  }

  /** Runs every step; records a begin/end pair for each. */
  async run(script: Script, options: { readonly quietMs: number }): Promise<RunResult> {
    const { io } = this.#o;
    const writes = script.steps.filter((s): s is WriteStep => s.kind === 'write');
    let writesAllowed = false;
    if (writes.length > 0) {
      io.print('These steps change something on the unit for a moment and put it back:');
      for (const w of writes) io.print(`  - ${w.summary}`);
      writesAllowed = await io.confirm('Run them?');
      this.#rec.note(`writes ${writesAllowed ? 'confirmed' : 'declined'}`);
    }
    try {
      // Stay quiet after the port opens: a reported boot-time flood resets the unit.
      await this.#sleep(options.quietMs);
      for (const [i, step] of script.steps.entries()) {
        io.print(`\n[${String(i + 1)}/${String(script.steps.length)}] ${step.title}`);
        this.#rec.step = step.id;
        this.#rec.record({
          k: 'step',
          t: this.#rec.t(),
          id: step.id,
          phase: 'begin',
          kind: step.kind,
          title: step.title,
          why: step.why,
        });
        let result: string;
        try {
          result = await this.#step(step, writesAllowed);
        } catch (error) {
          if (error instanceof Stopped) {
            this.#rec.record({
              k: 'step',
              t: this.#rec.t(),
              id: step.id,
              phase: 'end',
              result: error.message,
            });
            return error.message === 'stopped' ? 'stopped' : 'interrupted';
          }
          result = `failed: ${error instanceof Error ? error.message : String(error)}`;
        }
        this.#rec.record({ k: 'step', t: this.#rec.t(), id: step.id, phase: 'end', result });
        io.print(`  -> ${result}`);
        this.#rec.step = undefined;
      }
      return 'done';
    } catch (error) {
      if (error instanceof Stopped) return 'interrupted';
      throw error;
    }
  }
}
