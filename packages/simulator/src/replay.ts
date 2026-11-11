// Replay: plays a capture's received messages back to a host with their original timing, byte
// for byte, on the capture's port names (or one given port). Requests are not answered: this
// is a recording, not a unit (use the Simulator for that). Handy for the Axe-Edit flood and for
// checking a renderer or the packet log against real traffic.

import { systemClock, type Clock } from '@riglight/midi';
import type { Capture, CapturedMessage } from './capture.ts';
import type { DeviceLink } from './sim.ts';

export interface ReplayOptions {
  readonly clock?: Clock;
  /** Playback speed: 2 plays twice as fast (default 1). */
  readonly speed?: number;
  /** Only messages received during these capture steps (default: all). */
  readonly steps?: readonly string[];
  /** Send everything on this port instead of the recorded one. */
  readonly port?: string;
}

/** The messages a replay sends, in order. */
export function replayedMessages(
  capture: Capture,
  options: Pick<ReplayOptions, 'steps'> = {},
): CapturedMessage[] {
  const steps = options.steps ? new Set(options.steps) : undefined;
  return capture.messages.filter(
    (m) => m.dir === 'rx' && (steps === undefined || (m.step !== undefined && steps.has(m.step))),
  );
}

export interface Replay {
  readonly length: number;
  /** Messages sent so far. */
  readonly sent: number;
  /** Resolves when everything was sent or stop() was called. */
  readonly done: Promise<void>;
  stop(): void;
}

/** Starts a replay onto the link; the ports the capture used are listed while it runs. */
export function replay(link: DeviceLink, capture: Capture, options: ReplayOptions = {}): Replay {
  const speed = options.speed ?? 1;
  if (!(speed > 0)) throw new RangeError('speed must be above 0');
  const clock = options.clock ?? systemClock;
  const messages = replayedMessages(capture, options);
  const names = [...new Set(messages.map((m) => options.port ?? m.port))];
  link.setPorts({ inputs: names, outputs: names });
  let sent = 0;
  let timer: unknown;
  let finish: () => void = () => undefined;
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const first = messages[0]?.t ?? 0;
  const start = clock.now();
  const step = () => {
    for (;;) {
      const m = messages[sent];
      if (!m) {
        finish();
        return;
      }
      const due = start + (m.t - first) / speed;
      if (due > clock.now()) {
        timer = clock.setTimeout(step, due - clock.now());
        return;
      }
      link.send(m.bytes, options.port ?? m.port);
      sent++;
    }
  };
  step();
  return {
    length: messages.length,
    get sent() {
      return sent;
    },
    done,
    stop() {
      clock.clearTimeout(timer);
      finish();
    },
  };
}
