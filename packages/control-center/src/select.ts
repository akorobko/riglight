// The Setup Assistant's preset select check ("Try it"): loads the next preset with a program
// change on the MIDI channel set, and once the unit has loaded it, the preset it had before.
// Whether the unit followed shows in the diagnostics (a select it confirmed, or one rolled back).

import type { RigControl } from '@riglight/deck';
import type { Clock } from '@riglight/midi';
import { T } from '@riglight/model';

/** How long to wait for the unit to load the next preset before giving up. */
export const TRY_SELECT_TIMEOUT_MS = 3000;
/** Rest on the next preset before going back (the unit needs a moment to load it). */
export const TRY_SELECT_BACK_MS = 400;

/** Starts the check; false when nothing was sent (the unit is not live). */
export function trySelect(rig: RigControl, clock: Clock): boolean {
  const store = rig.store;
  const loaded = store.deviceValue(T.presetNumber);
  if (store.connection !== 'live' || typeof loaded !== 'number') return false;
  const next = (loaded + 1) % rig.profile.presetCount;
  if (!rig.selectPreset(next)) return false;
  const stop = (): void => {
    unsubscribe();
    clock.clearTimeout(timer);
  };
  const unsubscribe = store.subscribe(() => {
    if (store.deviceValue(T.presetNumber) !== next) return;
    stop();
    clock.setTimeout(() => {
      rig.selectPreset(loaded);
    }, TRY_SELECT_BACK_MS);
  });
  const timer = clock.setTimeout(stop, TRY_SELECT_TIMEOUT_MS);
  return true;
}
