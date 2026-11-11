# Simulator

A fake Axe-Fx III, so the adaptor, the plugin and the tools run without the unit. It answers
like the unit in our captures (`docs/protocol/axe-fx-sysex.md`), and a conformance test checks
that against every capture in `fixtures/captures/`.

## Run it

```sh
npm run sim                                  # the demo rig, behind the dev bridge on 127.0.0.1:7357
npm run sim -- --din --realtime --send-pc    # a 5-pin MIDI interface wired, tuner and beat on
npm run sim -- --editor --latency usb        # Axe-Edit open alongside, hardware reply times
npm run sim -- --state fixtures/captures/<file>.jsonl   # the unit's state at the end of a capture
npm run sim -- replay fixtures/captures/<file>.jsonl --steps editor-open-query
npm run sim -- --help                        # every option
```

Clients reach it through the **dev bridge**, a `MidiTransport` over a localhost TCP socket
(`packages/midi/src/bridge.ts`; no virtual MIDI driver, works on any OS):

- the tools: `RIGLIGHT_MIDI_BRIDGE=1 npm run capture -- watch` (or `check`, `ports`); `run`
  and `listen` refuse, so the simulator never ends up in a capture;
- the plugin: `npm run plugin:build -- --bridge`, then `streamdeck link` as usual. The build
  writes `bin/dev-bridge.json` and the plugin talks to the simulator instead of the native
  addon. A release build refuses the flag and `plugin:pack` checks the file is not there.

`RIGLIGHT_MIDI_BRIDGE` takes `1` (the default address), `port` or `host:port`; `--listen` on
the simulator takes the same. Several clients can connect at once and share the port, as the
plugin and Axe-Edit do on the real unit: each sees every reply. While the simulator is not
running, clients see no ports (an unplugged unit) and connect again on their own.

While it runs, type commands and press Enter (`help` lists them):

| Command                                        | Does                                                              |
| ---------------------------------------------- | ----------------------------------------------------------------- |
| `preset 2`, `scene 3`, `bypass 70`             | a front-panel change: nothing is sent over USB (as seen)          |
| `channel 58 B`, `tempo 140`, `tap`, `rename …` | more front-panel changes                                          |
| `tuner on`, `signal sweep`, `looper record`    | the tuner and its signal, the looper                              |
| `realtime on`, `send-pc on`                    | Send Realtime SysEx and Send MIDI PC (5-pin Out only)             |
| `unplug`, `plug`, `off`, `on`, `restart 2000`  | the USB cable and the power switch                                |
| `editor on`                                    | Axe-Edit III connects: its traffic arrives on our input           |
| `faults dropReplies=0.1 extraLatencyMs=50`     | faults: `dropRequests`, `dropReplies`, `extraLatencyMs`, `silent` |
| `status`, `exit`                               |                                                                   |

## Use it from tests

```ts
import { createLoopback, FakeClock } from '@riglight/midi';
import { AxeFxConnection } from '@riglight/axefx';
import { DIN_PORT, loopbackLink, Simulator } from '@riglight/simulator';

const clock = new FakeClock();
const loop = createLoopback({ clock, latencyMs: 0, ports: { inputs: [], outputs: [] } });
const sim = new Simulator(loopbackLink(loop), { clock, din: DIN_PORT });
const connection = new AxeFxConnection(loop.host, { clock, pushInput: DIN_PORT });
connection.start();
clock.advance(5000); // quiet start, probe, sync: live
sim.front.scene(2); // as if pressed on the unit
sim.editor(true); // Axe-Edit opens
sim.restart(2000); // power cycle
```

`test/adaptor.test.ts` runs `AxeFxConnection` against it: sync, front-panel changes within a
poll, writes with and without an echo, Axe-Edit with hardware reply times for a minute, lost
replies, unplug and replug, a power cycle (and the boot flood a client without the quiet start
would cause), a silent unit going stale, and the 5-pin scenarios: Auto switching to Real time
on the beat and back, the tuner, a program change starting the preset read at once.
`SimUnit.receive(bytes)` alone gives the unit's answer without timers or ports.

## What it does

As seen in the captures:

- Every documented query answers with one message on USB, byte for byte as the unit does:
  names padded with spaces and a NUL in the last byte, the firmware reply with its five unknown
  bytes and the build date, the status dump in the preset's block order with the documented
  bits. `0D 7F 7F` gives the loaded preset's number and name, `0D nn nn` a stored preset's;
  `0E 7F` gives the current scene's number and name.
- Front-panel changes send nothing over USB, and nothing is sent on its own (no heartbeat).
  Tuner, tempo beat and program changes go only to the 5-pin Out.
- With Axe-Edit connected our input gets `64`, the firmware reply, `47`, then about 110
  function `01` messages a second (copied from the capture).
- Reply times (`--latency usb`, the default): median 1.4 ms, 99th percentile 18 ms, slowest
  102 ms, as the M1 hardware check measured with Axe-Edit open; `quiet` is the capture's 1 to
  3 ms. Replies keep their order.

Inferred, because no capture tested it yet (the spec's section 7 lists the open questions):

- Writes are applied and not echoed (`--echo` answers them with the new value, the other
  reading). Out-of-range values, unknown functions, other model bytes, bad checksums and
  queries for blocks the preset doesn't have get no answer.
- Preset select is bank select CC 0 plus a program change on the unit's MIDI channel (or any
  channel with Omni). With Send MIDI PC on, every preset load sends CC 0 and the program change
  on the 5-pin Out.
- Scenes store each block's bypass and channel; a preset load drops unsaved edits and comes
  up on the preset's own start scene; tempo is per preset.
- The tuner sends a reading every 50 ms while on (`signal`: `tuning` walks the six strings and
  settles into tune, `in-tune`, `sweep`, `none`); the beat comes on every beat of the tempo.
  Both need Send Realtime SysEx on and an interface wired (`--din`).
- After power on the port appears at once and the unit answers nothing for 2 s (`--boot`).
  More than 10 messages in that time reset its MIDI settings (the forum-reported boot-flood
  quirk); the adaptor's 3 s quiet start avoids it.
- Tap tempo takes the time between the last two taps; the looper follows the manual's
  record, play, overdub cycle.
- FM3 and FM9 (`--model`) differ only in the model byte and port name; the Axe-Edit traffic is
  the Axe-Fx III's.

Not modelled: Fractal's private editor protocol (function `01`) beyond replaying its traffic,
block parameters, the unit's global settings other than the three above.

## Conformance test

`test/conformance.test.ts` replays every capture in `fixtures/captures/`:

- Every message the tools sent goes to a simulated unit in the state the capture shows at that
  moment (`stateFromCapture`: each fact from the reply nearest in time, since front-panel
  changes are not announced). Its USB output must equal what the unit sent for us in that
  window, byte for byte, leaving out Axe-Edit's traffic.
- Steps where the unit sent nothing (idle, front-panel changes, the `listen` captures with
  Send MIDI PC and Send Realtime SysEx on) run on the simulator with the same kind of changes
  and every 5-pin option on; it must send nothing over USB either.
- With Axe-Edit, the simulator's traffic must start like the capture's, with the same firmware
  reply, at about the same rate.

When a new capture disagrees, the simulator is wrong (or the capture shows something new): fix
this package and `docs/protocol/axe-fx-sysex.md`, not the test.
