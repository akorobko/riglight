// Tests never open real MIDI ports (AGENTS.md). This only checks that the addon's JavaScript
// side loads from the package and that a transport starts closed.
import { describe, expect, it } from 'vitest';
import { createNativeTransport } from '../src/index.ts';

describe('createNativeTransport', () => {
  it('starts closed and refuses to send', () => {
    const transport = createNativeTransport();
    expect(transport.isOpen).toBe(false);
    expect(() => {
      transport.send(Uint8Array.of(0xf0, 0xf7));
    }).toThrow('not open');
    transport.close();
  });
});
