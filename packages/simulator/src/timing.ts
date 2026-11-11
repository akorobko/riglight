// Reply timing and faults. The `usb` latency is what the M1 hardware check measured with
// Axe-Edit open alongside (`npm run capture -- watch`, firmware 33.01, macOS): median 1.4 ms,
// 99th percentile 18 ms, slowest 102 ms. Without the editor the capture saw 1 to 3 ms.

/** A seeded random source, so faults and latency repeat in tests (mulberry32). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Points on the reply-time distribution: [share of replies, ms], sorted by share. */
export type LatencyQuantiles = readonly (readonly [number, number])[];

export const LATENCY = {
  /** Measured on hardware with Axe-Edit open: median 1.4 ms, p99 18 ms, max 102 ms. */
  usb: [
    [0, 1],
    [0.5, 1.4],
    [0.9, 2.5],
    [0.99, 18],
    [1, 102],
  ],
  /** The first capture, editor closed: 1 to 3 ms. */
  quiet: [
    [0, 1],
    [0.5, 1.4],
    [1, 3],
  ],
  /** No delay at all, for tests that count messages, not time. */
  none: [
    [0, 0],
    [1, 0],
  ],
} as const satisfies Record<string, LatencyQuantiles>;

export type LatencyName = keyof typeof LATENCY;

/** A reply time drawn from the distribution (inverse CDF, linear between the points). */
export function sampleLatency(q: LatencyQuantiles, u: number): number {
  const first = q[0];
  if (!first) return 0;
  let prev = first;
  for (const point of q) {
    if (u <= point[0]) {
      const span = point[0] - prev[0];
      return span <= 0 ? point[1] : prev[1] + ((u - prev[0]) / span) * (point[1] - prev[1]);
    }
    prev = point;
  }
  return prev[1];
}

export interface Faults {
  /** Share of received messages the unit never sees, 0 to 1. */
  dropRequests: number;
  /** Share of replies that never arrive, 0 to 1. */
  dropReplies: number;
  /** Extra delay on every reply, ms. */
  extraLatencyMs: number;
  /** Port there, but the unit answers nothing (hung, or busy). */
  silent: boolean;
}

export const NO_FAULTS: Faults = {
  dropRequests: 0,
  dropReplies: 0,
  extraLatencyMs: 0,
  silent: false,
};

export function checkFaults(f: Faults): Faults {
  for (const key of ['dropRequests', 'dropReplies'] as const) {
    if (!(f[key] >= 0 && f[key] <= 1)) throw new RangeError(`${key} must be between 0 and 1`);
  }
  if (!(f.extraLatencyMs >= 0 && Number.isFinite(f.extraLatencyMs))) {
    throw new RangeError('extraLatencyMs must be 0 or more');
  }
  return f;
}
