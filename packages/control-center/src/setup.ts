// The Setup Assistant: the unit's MIDI settings, checked one by one against what actually
// arrives (docs/design/03-ux.md, Settings). The unit cannot be asked how it is set up, so each
// check reads the traffic (diagnostics.ts): no port means no USB connection (or, on Windows,
// no driver), no answer means another app holds the port, a preset select the unit did not
// follow means another MIDI channel, and the 5-pin checks wait for the tempo beat (Send
// Realtime SysEx) and a program change (Send MIDI PC). The unit's menu names follow
// docs/design/01-capabilities.md and docs/protocol/axe-fx-sysex.md.

import type { ConnectionReport } from './diagnostics.ts';

/** skip: not needed for this setup (the 5-pin checks without a 5-pin input). */
export type CheckState = 'ok' | 'fail' | 'wait' | 'info' | 'skip';

export type CheckId = 'port' | 'reply' | 'sync' | 'select' | 'push' | 'beat' | 'pc';

export interface SetupCheck {
  readonly id: CheckId;
  readonly state: CheckState;
  readonly title: string;
  /** What was seen. */
  readonly detail: string;
  /** What to do on the unit (or here) when the check fails or waits. */
  readonly hint?: readonly string[] | undefined;
  /** A small tag after the title, e.g. "optional", "needs 5-pin". */
  readonly tag?: string | undefined;
  /** The check can be run from the page: the select check's "Try it". */
  readonly action?: 'trySelect' | undefined;
}

/** Probing this long without an answer is a failure, not a wait (3 s of quiet start first). */
/** The beat comes at least every 2.5 s (24 BPM, the slowest tempo): this long without one, it stopped. */
export const BEAT_STOPPED_AFTER_MS = 5000;

export const NO_REPLY_AFTER_MS = 6000;

const MENU = 'On the unit: Setup → MIDI/Remote →';

export function setupChecks(r: ConnectionReport): SetupCheck[] {
  const checks: SetupCheck[] = [];
  const unitPorts = r.ports.outputs.filter((p) => /axe-fx|fm3|fm9/i.test(p));

  if (r.open) {
    checks.push({
      id: 'port',
      state: 'ok',
      title: 'USB port found',
      detail:
        r.open.output === r.open.inputs[0]
          ? `${r.open.output}, in and out.`
          : `Out: ${r.open.output}, in: ${r.open.inputs[0] ?? '–'}.`,
    });
  } else if (r.output !== undefined && !r.ports.outputs.includes(r.output)) {
    checks.push({
      id: 'port',
      state: 'fail',
      title: `Port "${r.output}" not found`,
      detail: 'The port set here is not on this computer now.',
      hint: [
        'Connect and switch on the unit, or',
        'set the USB port here back to "Find the unit by name".',
      ],
    });
  } else {
    checks.push({
      id: 'port',
      state: 'fail',
      title: 'USB port found',
      detail:
        unitPorts.length > 0
          ? `${unitPorts.join(', ')} is there but could not be opened.`
          : 'No Axe-Fx, FM3 or FM9 port on this computer.',
      hint:
        unitPorts.length > 0
          ? ['Another app may hold the port: quit it, the plugin opens the port again by itself.']
          : [
              'Connect the unit by USB and switch it on.',
              "On Windows: install Fractal Audio's USB driver (it comes with Fractal-Bot).",
            ],
    });
  }

  const answering = r.link === 'live' || r.link === 'syncing';
  if (answering) {
    checks.push({
      id: 'reply',
      state: 'ok',
      title: 'The unit answers',
      detail: [
        r.model,
        r.firmware !== undefined ? `firmware ${r.firmware}` : undefined,
        r.reply !== undefined ? `in ${String(r.reply.median)} ms` : undefined,
      ]
        .filter((s) => s !== undefined)
        .join(', ')
        .concat('.'),
    });
  } else if (r.link === 'stale') {
    checks.push({
      id: 'reply',
      state: 'fail',
      title: 'The unit stopped answering',
      detail: 'It answered before. Is it still switched on?',
      hint: ['The plugin reconnects by itself when the unit answers again.'],
    });
  } else {
    checks.push({
      id: 'reply',
      state: r.open && r.linkForMs >= NO_REPLY_AFTER_MS ? 'fail' : 'wait',
      title: 'The unit answers',
      detail: r.open
        ? r.link === 'idle'
          ? 'Waiting 3 s after the port appeared, so a booting unit is not flooded.'
          : 'No answer yet.'
        : 'Waits for the USB port.',
      hint: r.open
        ? [
            'Is the unit still booting? It answers once its front panel is up.',
            'On Windows only one app can use the port: close Axe-Edit or Fractal-Bot.',
          ]
        : undefined,
    });
  }

  const p = r.preset;
  checks.push(
    r.link === 'live' && p
      ? {
          id: 'sync',
          state: 'ok',
          title: 'Preset read',
          detail: `${String(p.number).padStart(3, '0')} · ${p.name}: scene ${String((r.scene ?? 0) + 1)} of 8, ${String(r.blocks)} blocks.`,
        }
      : {
          id: 'sync',
          state: 'wait',
          title: 'Preset read',
          detail: r.link === 'syncing' ? 'Reading the preset…' : 'Waits for the unit to answer.',
        },
  );

  const s = r.selects;
  const channelHint = `${MENU} MIDI Channel: ${String(r.midiChannel)}, the channel set here (or set the channel here to the unit's).`;
  checks.push(
    s.last === 'ok'
      ? {
          id: 'select',
          state: 'ok',
          title: 'Preset select (Program Change)',
          detail: `The unit loaded the preset on channel ${String(r.midiChannel)}.`,
        }
      : s.last === 'failed'
        ? {
            id: 'select',
            state: 'fail',
            title: 'Preset select (Program Change)',
            detail: `The unit did not load the preset sent on channel ${String(r.midiChannel)}.`,
            hint: [channelHint],
            action: 'trySelect',
          }
        : {
            id: 'select',
            state: 'wait',
            title: 'Preset select (Program Change)',
            detail:
              r.link === 'live'
                ? s.sent > 0
                  ? 'Waiting for the unit to load the preset…'
                  : 'Tap a Preset key, or press Try it: the plugin loads the next preset and then this one again.'
                : 'Waits for the unit to answer.',
            hint: r.link === 'live' ? [`If the unit does not follow: ${channelHint}`] : undefined,
            action: r.link === 'live' && s.sent === 0 ? 'trySelect' : undefined,
          },
  );

  if (r.pushInput === undefined) {
    checks.push({
      id: 'push',
      state: 'info',
      tag: 'optional',
      title: '5-pin input',
      detail:
        'None set: the tuner and the beat flash are off, everything else works over USB. A MIDI interface wired to the unit’s MIDI Out adds them.',
    });
    for (const id of ['beat', 'pc'] as const) {
      checks.push({
        id,
        state: 'skip',
        tag: 'needs 5-pin',
        title: id === 'beat' ? 'Realtime SysEx arrives' : 'Preset changes arrive at once',
        detail:
          id === 'beat'
            ? 'The tempo beat and the tuner on the 5-pin input; Auto then switches to Real time.'
            : 'A Program Change on the 5-pin input when a preset loads on the unit.',
        hint: [id === 'beat' ? `${MENU} Send Realtime SysEx: On.` : `${MENU} Send MIDI PC: On.`],
      });
    }
    return checks;
  }

  checks.push(
    r.pushOpen
      ? { id: 'push', state: 'ok', title: '5-pin input', detail: `${r.pushInput} is open.` }
      : {
          id: 'push',
          state: r.ports.inputs.includes(r.pushInput) ? 'wait' : 'fail',
          title: '5-pin input',
          detail: r.ports.inputs.includes(r.pushInput)
            ? `${r.pushInput} opens with the USB port.`
            : `${r.pushInput} is not on this computer now.`,
          hint: r.ports.inputs.includes(r.pushInput)
            ? undefined
            : ['Connect the MIDI interface, or pick another input here.'],
        },
  );

  const beatAgo = r.push.lastBeatAgoMs;
  checks.push(
    r.push.beats > 0 && beatAgo !== undefined && beatAgo > BEAT_STOPPED_AFTER_MS
      ? {
          id: 'beat',
          state: 'fail',
          title: 'Realtime SysEx arrives',
          detail: `The beat stopped ${String(Math.round(beatAgo / 1000))} s ago. Updates: ${r.mode === 'realtime' ? 'Real time' : 'Polling'}.`,
          hint: [
            `${MENU} Send Realtime SysEx: On.`,
            "A cable from the unit's MIDI Out to the interface's MIDI In.",
          ],
        }
      : r.push.beats > 0
        ? {
            id: 'beat',
            state: 'ok',
            title: 'Realtime SysEx arrives',
            detail: `${String(r.push.beats)} beats so far${r.push.tuner > 0 ? `, ${String(r.push.tuner)} tuner readings` : ''}. Updates: ${r.mode === 'realtime' ? 'Real time' : 'Polling'}.`,
          }
        : {
            id: 'beat',
            state: 'wait',
            title: 'Realtime SysEx arrives',
            detail: r.pushOpen
              ? 'No tempo beat on the 5-pin input yet.'
              : 'Waits for the 5-pin input.',
            hint: [
              `${MENU} Send Realtime SysEx: On.`,
              "A cable from the unit's MIDI Out to the interface's MIDI In.",
            ],
          },
  );

  checks.push(
    r.push.programChanges > 0
      ? {
          id: 'pc',
          state: 'ok',
          title: 'Preset changes arrive at once',
          detail: `${String(r.push.programChanges)} program changes so far.`,
        }
      : {
          id: 'pc',
          state: 'wait',
          tag: 'optional',
          title: 'Preset changes arrive at once',
          detail: r.pushOpen
            ? 'Load a preset on the unit itself now.'
            : 'Waits for the 5-pin input.',
          hint: [
            `${MENU} Send MIDI PC: On. Without it, preset changes on the unit show at the next poll.`,
          ],
        },
  );
  return checks;
}
