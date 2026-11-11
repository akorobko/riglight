// A fake Axe-Fx III for the capture tool's tests: answers the documented queries over a fake
// transport. The simulator (M2) replaces it with one checked against real captures.

import {
  encodeName,
  createFakeTransport,
  decodeFrame,
  encodeFrame,
  FN,
  MODEL,
  to14,
  type FakeTransport,
} from '@riglight/midi';

export const UNIT = 'Axe-Fx III';

const name = encodeName;

export interface UnitState {
  preset: number;
  scene: number;
  tempo: number;
  bypass: Map<number, boolean>;
}

export function fakeUnit(): { transport: FakeTransport; state: UnitState } {
  const transport = createFakeTransport({ inputs: [UNIT], outputs: [UNIT] });
  const state: UnitState = {
    preset: 7,
    scene: 1,
    tempo: 120,
    bypass: new Map([
      [58, false],
      [62, false],
      [70, false],
    ]),
  };
  const reply = (fn: number, data: readonly number[]) => [encodeFrame(MODEL.axeFx3, fn, data)];
  transport.respond = (bytes) => {
    if (bytes[0] === 0xc0) {
      state.preset = (bytes[1] ?? 0) + 128 * 0;
      return [];
    }
    const frame = decodeFrame(bytes);
    if (!frame) return [];
    const d = [...frame.payload.subarray(0, -1)];
    switch (frame.fn) {
      case FN.presetName: {
        const preset = d[0] === 0x7f ? state.preset : (d[0] ?? 0) | ((d[1] ?? 0) << 7);
        return reply(FN.presetName, [...to14(preset), ...name(`Preset ${String(preset)}`)]);
      }
      case FN.scene:
        if (d[0] !== 0x7f) state.scene = d[0] ?? 0;
        return reply(FN.scene, [state.scene]);
      case FN.sceneName: {
        const scene = d[0] === 0x7f ? state.scene : (d[0] ?? 0);
        return reply(FN.sceneName, [scene, ...name(`Scene ${String(scene + 1)}`)]);
      }
      case FN.tempo:
        if (d[0] !== 0x7f) state.tempo = (d[0] ?? 0) | ((d[1] ?? 0) << 7);
        return reply(FN.tempo, to14(state.tempo));
      case FN.status:
        return reply(
          FN.status,
          [...state.bypass].flatMap(([block, bypassed]) => [
            ...to14(block),
            0x40 | (bypassed ? 1 : 0),
          ]),
        );
      case FN.bypass: {
        const block = (d[0] ?? 0) | ((d[1] ?? 0) << 7);
        if (d[2] !== 0x7f) state.bypass.set(block, d[2] === 1);
        return reply(FN.bypass, [...to14(block), state.bypass.get(block) ? 1 : 0]);
      }
      case FN.channel:
        return reply(FN.channel, [d[0] ?? 0, d[1] ?? 0, 0]);
      case FN.looper:
        return reply(FN.looper, [0]);
      default:
        return [];
    }
  };
  return { transport, state };
}
