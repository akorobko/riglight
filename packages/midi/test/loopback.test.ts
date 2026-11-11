import { describe, expect, it } from 'vitest';
import { createLoopback, FakeClock, fromHex, hex, LOOPBACK_PORT } from '../src/index.ts';

describe('createLoopback', () => {
  it('carries messages both ways after the latency, never inside send()', () => {
    const clock = new FakeClock();
    const { host, device } = createLoopback({ clock, latencyMs: 2 });
    const atDevice: string[] = [];
    const atHost: string[] = [];
    device.onMessage((bytes) => atDevice.push(hex(bytes)));
    host.onMessage((m) => atHost.push(`${m.port}: ${hex(m.bytes)}`));
    host.open({ output: LOOPBACK_PORT, inputs: [LOOPBACK_PORT] });

    host.send(fromHex('F0 00 01 74 10 13 06 F7'));
    expect(atDevice).toEqual([]);
    clock.advance(2);
    expect(atDevice).toEqual(['F0 00 01 74 10 13 06 F7']);

    device.send(fromHex('F0 00 01 74 10 0C 00 79 F7'));
    clock.advance(1);
    expect(atHost).toEqual([]);
    clock.advance(1);
    expect(atHost).toEqual([`${LOOPBACK_PORT}: F0 00 01 74 10 0C 00 79 F7`]);
  });

  it('drops what is in flight when the host closes, and what the device sends while closed', () => {
    const clock = new FakeClock();
    const { host, device } = createLoopback({ clock });
    const atHost: Uint8Array[] = [];
    host.onMessage((m) => atHost.push(m.bytes));
    host.open({ output: LOOPBACK_PORT, inputs: [LOOPBACK_PORT] });
    device.send(fromHex('F0 00 01 74 10 10 F7'));
    host.close();
    host.open({ output: LOOPBACK_PORT, inputs: [LOOPBACK_PORT] });
    clock.advance(5);
    expect(atHost).toEqual([]);
    host.close();
    device.send(fromHex('F0 00 01 74 10 10 F7'));
    clock.advance(5);
    expect(atHost).toEqual([]);
    expect(() => {
      host.send(fromHex('F0 F7'));
    }).toThrow();
  });

  it('delivers to a second input by name, as a 5-pin interface', () => {
    const clock = new FakeClock();
    const ports = { inputs: [LOOPBACK_PORT, 'MIDI Interface'], outputs: [LOOPBACK_PORT] };
    const { host, device } = createLoopback({ clock, ports });
    const got: string[] = [];
    host.onMessage((m) => got.push(m.port));
    host.open({ output: LOOPBACK_PORT, inputs: [LOOPBACK_PORT, 'MIDI Interface'] });
    device.send(fromHex('F0 00 01 74 10 10 F7'), 'MIDI Interface');
    device.send(fromHex('F0 00 01 74 10 10 F7'), 'Not Open');
    clock.advance(1);
    expect(got).toEqual(['MIDI Interface']);
    expect(() => {
      host.open({ output: 'Nope', inputs: [] });
    }).toThrow(/no output/);
  });
});
