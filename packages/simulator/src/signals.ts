// Tuner scenarios: what the unit's tuner reads over time while it is on. The unit pushes the
// reading on the 5-pin MIDI Out (doc; not captured yet: the 5-pin cable is not wired), as
// `F0 00 01 74 10 11 nn ss cc F7`. How often it sends is not in the document; the simulator
// sends every 50 ms (inferred), so the 10 images per second cap is exercised.

export interface TunerReading {
  /** 0 to 11, 0 = C. */
  readonly note: number;
  /** 0 to 5, 0 = low E. */
  readonly string: number;
  /** -50 to +50. */
  readonly cents: number;
}

export const TUNER_SIGNALS = ['tuning', 'in-tune', 'sweep', 'none'] as const;
export type TunerSignal = (typeof TUNER_SIGNALS)[number];

/** Standard tuning, low E to high E: the note number of each string. */
const STANDARD = [4, 9, 2, 7, 11, 4] as const;

/** How long the `tuning` scenario stays on each string. */
export const STRING_MS = 3000;

/**
 * The reading at `ms` since the tuner was turned on, or undefined when the scenario has no
 * signal (no string plucked: the unit sends nothing, inferred).
 * - `tuning`: each string in turn, starting flat or sharp and settling into tune.
 * - `in-tune`: the A string within a cent.
 * - `sweep`: the A string from -50 to +50 cents and back, every 4 s.
 */
export function tunerReading(signal: TunerSignal, ms: number): TunerReading | undefined {
  switch (signal) {
    case 'none':
      return undefined;
    case 'in-tune':
      return { note: 9, string: 1, cents: Math.round(Math.sin(ms / 700)) };
    case 'sweep': {
      const phase = (ms % 4000) / 4000;
      const cents = Math.round(phase < 0.5 ? -50 + phase * 200 : 150 - phase * 200);
      return { note: 9, string: 1, cents };
    }
    case 'tuning': {
      const string = Math.floor(ms / STRING_MS) % STANDARD.length;
      const t = (ms % STRING_MS) / STRING_MS;
      // The first pluck is off by up to 40 cents, alternately flat and sharp.
      const start = (string % 2 === 0 ? -1 : 1) * (15 + ((string * 7) % 25));
      const cents = Math.round(start * Math.exp(-4 * t) + Math.sin(ms / 90) * 1.5);
      return { note: STANDARD[string] ?? 4, string, cents: Math.max(-50, Math.min(50, cents)) };
    }
  }
}
