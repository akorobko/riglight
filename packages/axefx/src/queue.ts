// The paced request queue (docs/design/02-architecture.md, "Runtime decisions"): one message in
// flight at a time. A query waits for the reply that answers it, or for a timeout, then the
// queue rests `spacingMs` before the next message. A command (a write) goes out and the queue
// rests. The unit answers in 1 to 3 ms, so the default timeout is generous.
//
// While a query is in flight, only a message that answers it is taken; everything else is left
// to the caller (push data) or dropped (replies meant for Axe-Edit, late replies).
//
// Priorities, highest first: commands, confirmations, sync and polls, background reads.
// A query already waiting is not queued twice; a command replaces a waiting command for the
// same thing (commandKey), so the latest scene wins.

import type { Clock, Message } from '@riglight/midi';
import { answers, commandKey, requestKey, type Command, type Request } from './functions.ts';

export const PRIORITY = { command: 0, confirm: 1, sync: 2, background: 3 } as const;
export type Priority = (typeof PRIORITY)[keyof typeof PRIORITY];

export interface QueuePacing {
  /** Rest after each reply, timeout or command (default 10 ms). */
  readonly spacingMs: number;
  /** A query with no answer after this long counts as unanswered (default 250 ms: the first `watch` run on the unit saw a few replies take over 100 ms with Axe-Edit open). */
  readonly replyTimeoutMs: number;
  /**
   * Rest after a preset select (default 50 ms; inferred: how long the unit is busy loading a
   * preset is open, capture step `write-preset`).
   */
  readonly presetSelectRestMs: number;
}

export const DEFAULT_PACING: QueuePacing = {
  spacingMs: 10,
  replyTimeoutMs: 250,
  presetSelectRestMs: 50,
};

export interface QueryCallbacks {
  /** The query went out. */
  readonly onSent?: () => void;
  /** The answer, or undefined after a timeout or when it could not be sent. */
  readonly onReply?: (reply: Message | undefined) => void;
}

interface QueuedQuery {
  readonly kind: 'query';
  readonly request: Request;
  priority: Priority;
  readonly callbacks: QueryCallbacks[];
  readonly seq: number;
}

interface QueuedCommand {
  readonly kind: 'command';
  readonly command: Command;
  readonly priority: Priority;
  readonly callbacks: ((sent: boolean) => void)[];
  readonly seq: number;
}

type Queued = QueuedQuery | QueuedCommand;

export interface Sender {
  sendRequest(request: Request): boolean;
  sendCommand(command: Command): boolean;
}

export class RequestQueue {
  readonly pacing: QueuePacing;
  readonly #sender: Sender;
  readonly #clock: Clock;
  readonly #waiting = new Map<string, Queued>();
  #inFlight: QueuedQuery | undefined;
  #timer: unknown;
  #resting = false;
  #seq = 0;
  #anon = 0;

  constructor(sender: Sender, clock: Clock, pacing: Partial<QueuePacing> = {}) {
    this.#sender = sender;
    this.#clock = clock;
    this.pacing = { ...DEFAULT_PACING, ...pacing };
  }

  /** Messages waiting, not counting the one in flight. */
  get size(): number {
    return this.#waiting.size;
  }

  /** The query waiting for its answer, if any. */
  get inFlight(): Request | undefined {
    return this.#inFlight?.request;
  }

  /** True when the query is waiting or in flight. */
  has(request: Request): boolean {
    const key = requestKey(request);
    return (
      this.#waiting.has(`q:${key}`) ||
      (this.#inFlight !== undefined && requestKey(this.#inFlight.request) === key)
    );
  }

  /** Queues a query; joins the same query if it is already waiting (raising its priority). */
  query(request: Request, priority: Priority, callbacks: QueryCallbacks = {}): void {
    const key = `q:${requestKey(request)}`;
    const existing = this.#waiting.get(key);
    if (existing?.kind === 'query') {
      if (priority < existing.priority) existing.priority = priority;
      existing.callbacks.push(callbacks);
    } else {
      this.#waiting.set(key, {
        kind: 'query',
        request,
        priority,
        callbacks: [callbacks],
        seq: this.#seq++,
      });
    }
    this.#pump();
  }

  /** Queues a write, ahead of every query. */
  command(command: Command, onSent?: (sent: boolean) => void): void {
    const ck = commandKey(command);
    const key = ck === undefined ? `c:#${String(this.#anon++)}` : `c:${ck}`;
    const existing = this.#waiting.get(key);
    const callbacks = existing?.kind === 'command' ? existing.callbacks : [];
    if (onSent) callbacks.push(onSent);
    // A replaced command keeps its place in line.
    const seq = existing?.seq ?? this.#seq++;
    this.#waiting.delete(key);
    this.#waiting.set(key, {
      kind: 'command',
      command,
      priority: PRIORITY.command,
      callbacks,
      seq,
    });
    this.#pump();
  }

  /**
   * Offers a message from the unit. True when it answered the query in flight (its callbacks
   * have run); false when the queue has no use for it.
   */
  receive(message: Message): boolean {
    const q = this.#inFlight;
    if (!q || !answers(q.request, message)) return false;
    this.#finish(q, message);
    return true;
  }

  /** Drops everything: waiting queries get onReply(undefined), commands get false. */
  clear(): void {
    this.#clock.clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#resting = false;
    const dropped = [...this.#waiting.values()];
    const inFlight = this.#inFlight;
    this.#waiting.clear();
    this.#inFlight = undefined;
    if (inFlight) for (const cb of inFlight.callbacks) cb.onReply?.(undefined);
    for (const q of dropped) {
      if (q.kind === 'query') for (const cb of q.callbacks) cb.onReply?.(undefined);
      else for (const cb of q.callbacks) cb(false);
    }
  }

  #finish(q: QueuedQuery, reply: Message | undefined): void {
    this.#clock.clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#inFlight = undefined;
    this.#rest(this.pacing.spacingMs);
    for (const cb of q.callbacks) cb.onReply?.(reply);
  }

  #rest(ms: number): void {
    this.#resting = true;
    this.#timer = this.#clock.setTimeout(() => {
      this.#timer = undefined;
      this.#resting = false;
      this.#pump();
    }, ms);
  }

  #pump(): void {
    while (!this.#inFlight && !this.#resting && this.#waiting.size > 0) {
      const next = this.#takeNext();
      if (next.kind === 'command') {
        const sent = this.#sender.sendCommand(next.command);
        this.#rest(
          next.command.type === 'selectPreset'
            ? this.pacing.presetSelectRestMs
            : this.pacing.spacingMs,
        );
        for (const cb of next.callbacks) cb(sent);
        continue;
      }
      if (!this.#sender.sendRequest(next.request)) {
        for (const cb of next.callbacks) cb.onReply?.(undefined);
        continue;
      }
      this.#inFlight = next;
      this.#timer = this.#clock.setTimeout(() => {
        if (this.#inFlight === next) this.#finish(next, undefined);
      }, this.pacing.replyTimeoutMs);
      for (const cb of next.callbacks) cb.onSent?.();
    }
  }

  #takeNext(): Queued {
    let pick: [string, Queued] | undefined;
    for (const entry of this.#waiting) {
      const [, q] = entry;
      if (
        !pick ||
        q.priority < pick[1].priority ||
        (q.priority === pick[1].priority && q.seq < pick[1].seq)
      ) {
        pick = entry;
      }
    }
    if (!pick) throw new Error('queue is empty');
    this.#waiting.delete(pick[0]);
    return pick[1];
  }
}
