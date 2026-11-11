// Number and name formatting for keys. Minus is U+2212, an unknown value is two en dashes.

export const MINUS = '−';
export const UNKNOWN = '––';

/** A preset number as the unit's front panel shows it: 0-based, three digits: "000", "1023". */
export function formatPreset(n: number | undefined): string {
  if (n === undefined || !Number.isInteger(n) || n < 0) return UNKNOWN;
  return String(n).padStart(3, '0');
}

/** BPM, whole: "120". The unit's tempo is whole BPM. */
export function formatBpm(bpm: number | undefined): string {
  if (bpm === undefined || !Number.isFinite(bpm) || bpm <= 0) return UNKNOWN;
  return String(Math.round(bpm));
}

/** Cents off the note: "+12", "−3", "0". */
export function formatCents(cents: number | undefined): string {
  if (cents === undefined || !Number.isFinite(cents)) return UNKNOWN;
  const c = Math.round(cents);
  if (c === 0) return '0';
  return `${c < 0 ? MINUS : '+'}${String(Math.abs(c))}`;
}

const NOTES = ['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B'] as const;
const SHARP = new Set([1, 3, 6, 8, 10]);

/**
 * A tuner note (0 = C, 11 = B) as its letter and whether it is sharp. The font has no ♯, so
 * keys draw the sharp sign as a path (icons.ts).
 */
export function noteName(note: number): { readonly letter: string; readonly sharp: boolean } {
  const n = ((Math.round(note) % 12) + 12) % 12;
  return { letter: NOTES[n] ?? '?', sharp: SHARP.has(n) };
}

/** Guitar strings as the tuner numbers them (0 = low E): "6th" for the low E. */
export function stringName(s: number): string {
  const n = 6 - Math.round(s);
  if (n < 1 || n > 6) return '';
  const suffix = n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th';
  return `${String(n)}${suffix}`;
}
