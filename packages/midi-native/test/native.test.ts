// Tests never open real MIDI ports (AGENTS.md). This only checks that the addon's JavaScript
// side loads from the package and that a transport starts closed.
import { describe, expect, it } from 'vitest';
import { presetSelect } from '@riglight/midi';
import { createNativeTransport, loadNativeTransport } from '../src/index.ts';

describe('loadNativeTransport', () => {
  it('starts closed and refuses to send', async () => {
    const transport = await loadNativeTransport();
    expect(transport.isOpen).toBe(false);
    expect(() => {
      transport.send(Uint8Array.of(0xf0, 0xf7));
    }).toThrow('not open');
    transport.close();
  });
});

describe('createNativeTransport', () => {
  it('sends one message per call, as the library needs (preset select is a CC and a PC)', () => {
    const sent: number[][] = [];
    const calls: string[] = [];
    class Output {
      openPortByName(name: string): void {
        calls.push(`open ${name}`);
      }
      sendMessage(bytes: Buffer): void {
        sent.push([...bytes]);
      }
      closePort(): void {
        calls.push('close');
      }
      destroy(): void {
        calls.push('destroy');
      }
    }
    const midi = { Output, Input: Output } as unknown as Parameters<
      typeof createNativeTransport
    >[0];
    const transport = createNativeTransport(midi);
    transport.open({ output: 'Axe-Fx III', inputs: [] });
    transport.send(presetSelect(130));
    transport.send(Uint8Array.of(0xf0, 0x00, 0x01, 0x74, 0x10, 0x0c, 0x7f, 0x18, 0xf7));
    expect(sent).toEqual([
      [0xb0, 0x00, 0x01],
      [0xc0, 0x02],
      [0xf0, 0x00, 0x01, 0x74, 0x10, 0x0c, 0x7f, 0x18, 0xf7],
    ]);
    transport.close();
  });
});
