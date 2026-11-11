import { describe, expect, it } from 'vitest';
import { FakeClock, type Message } from '@riglight/midi';
import { PRIORITY, RequestQueue, type Command, type Request } from '../src/index.ts';

function setup(sendOk = true) {
  const clock = new FakeClock();
  const log: string[] = [];
  const queue = new RequestQueue(
    {
      sendRequest: (r: Request) => {
        log.push(`${String(clock.now())} ${r.type}`);
        return sendOk;
      },
      sendCommand: (c: Command) => {
        log.push(`${String(clock.now())} ${c.type}`);
        return sendOk;
      },
    },
    clock,
  );
  return { clock, log, queue };
}

const scene: Message = { kind: 'scene', scene: 2 };

describe('RequestQueue', () => {
  it('keeps one query in flight until its answer, then rests 10 ms', () => {
    const { clock, log, queue } = setup();
    const replies: (Message | undefined)[] = [];
    queue.query({ type: 'scene' }, PRIORITY.sync, { onReply: (m) => replies.push(m) });
    queue.query({ type: 'tempo' }, PRIORITY.sync);
    expect(log).toEqual(['0 scene']);
    clock.advance(2);
    expect(queue.receive({ kind: 'tempo', bpm: 1 })).toBe(false);
    expect(queue.receive(scene)).toBe(true);
    expect(replies).toEqual([scene]);
    clock.advance(9);
    expect(log).toEqual(['0 scene']);
    clock.advance(1);
    expect(log).toEqual(['0 scene', '12 tempo']);
  });

  it('times out an unanswered query after 250 ms and moves on', () => {
    const { clock, log, queue } = setup();
    const replies: (Message | undefined)[] = [];
    queue.query({ type: 'scene' }, PRIORITY.sync, { onReply: (m) => replies.push(m) });
    queue.query({ type: 'tempo' }, PRIORITY.sync);
    clock.advance(260);
    expect(replies).toEqual([undefined]);
    expect(log).toEqual(['0 scene', '260 tempo']);
    // A late reply finds nothing to answer.
    expect(queue.receive(scene)).toBe(false);
  });

  it('serves commands first, then confirmations, then polls, then background reads', () => {
    const { clock, log, queue } = setup();
    queue.query({ type: 'status' }, PRIORITY.sync); // goes out at once
    queue.query({ type: 'storedPresetName', preset: 5 }, PRIORITY.background);
    queue.query({ type: 'tempo' }, PRIORITY.sync);
    queue.query({ type: 'scene' }, PRIORITY.confirm);
    queue.command({ type: 'setScene', scene: 1 });
    clock.advance(1000);
    expect(log.map((l) => l.split(' ')[1])).toEqual([
      'status',
      'setScene',
      'scene',
      'tempo',
      'storedPresetName',
    ]);
  });

  it('does not queue a waiting query twice, and lets the latest command for a target win', () => {
    const { clock, log, queue } = setup();
    let calls = 0;
    queue.query({ type: 'status' }, PRIORITY.sync);
    queue.query({ type: 'scene' }, PRIORITY.sync, { onReply: () => calls++ });
    queue.query({ type: 'scene' }, PRIORITY.sync, { onReply: () => calls++ });
    expect(queue.has({ type: 'scene' })).toBe(true);
    const sent: boolean[] = [];
    queue.command({ type: 'setScene', scene: 1 }, (s) => sent.push(s));
    queue.command({ type: 'setScene', scene: 4 }, (s) => sent.push(s));
    queue.command({ type: 'tapTempo' });
    queue.command({ type: 'tapTempo' });
    clock.advance(1000);
    expect(log.map((l) => l.split(' ')[1])).toEqual([
      'status',
      'setScene',
      'tapTempo',
      'tapTempo',
      'scene',
    ]);
    expect(sent).toEqual([true, true]);
    expect(calls).toBe(2);
  });

  it('rests longer after a preset select', () => {
    const { clock, log, queue } = setup();
    queue.command({ type: 'selectPreset', preset: 3, midiChannel: 0 });
    queue.query({ type: 'preset' }, PRIORITY.confirm);
    clock.advance(100);
    expect(log).toEqual(['0 selectPreset', '50 preset']);
  });

  it('reports messages it could not send, and clears with callbacks', () => {
    const failing = setup(false);
    const replies: (Message | undefined)[] = [];
    const sent: boolean[] = [];
    failing.queue.query({ type: 'scene' }, PRIORITY.sync, { onReply: (m) => replies.push(m) });
    failing.queue.command({ type: 'tapTempo' }, (s) => sent.push(s));
    expect(replies).toEqual([undefined]);
    expect(sent).toEqual([false]);

    const { queue } = setup();
    queue.query({ type: 'scene' }, PRIORITY.sync, { onReply: (m) => replies.push(m) });
    queue.query({ type: 'tempo' }, PRIORITY.sync, { onReply: (m) => replies.push(m) });
    queue.command({ type: 'tapTempo' }, (s) => sent.push(s));
    queue.clear();
    expect(replies).toEqual([undefined, undefined, undefined]);
    expect(sent).toEqual([false, false]);
    expect(queue.size).toBe(0);
    expect(queue.inFlight).toBeUndefined();
  });
});
