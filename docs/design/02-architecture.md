# 02 — Architecture

Faderlight's layout, with the device side rebuilt for MIDI and one new seam: a MIDI transport
interface, so only one small package ever touches native code.

## Packages

| Package | Role | From Faderlight | Milestone |
|---|---|---|---|
| `packages/midi` | SysEx codec (framing, checksum, 14-bit values, messages, an encoder for what the unit sends), port matching, the `MidiTransport` interface, an in-process fake, a loopback cable, and the dev-bridge client (a `MidiTransport` over a localhost socket) | replaces `osc` | M0, M1, M2 |
| `packages/midi-native` | `MidiTransport` over `@julusian/midi`; ports by name (hot-plug is handled by `AxeFxConnection` in `packages/axefx`) | new, the only native import | M0 |
| `packages/axefx` | Adaptor: function table, connection state machine (`idle → probing → syncing → live → stale`), paced request queue, preset-change resync, stale-reply filter | replaces `totalmix` | M1 |
| `packages/model` | Store with confirmed/pending entries; device profiles for Axe-Fx III, FM3, FM9 | adapt | M1 |
| `packages/simulator` | Fake unit answering like the captures; tuner and tempo push scenarios; Axe-Edit traffic; faults; replay; conformance test; the dev-bridge server and `npm run sim` | pattern | M2 |
| `packages/render` | Key renderer; kinds preset, scene, block, tuner, tempo, looper, status; every model's key size | copy the engine | M3 |
| `packages/deck` | Gestures, FrameScheduler, settings, runtime, a layout per model, the Preset Blocks chain order, block detail overlay, `RigConnection` | copy, adapt | M4 |
| `packages/control-center` | Settings web app: connection and ports, Setup Assistant, packet log, layout builder, backup | copy the server, adapt | M5 |
| `packages/plugin` | The only SDK importer; the build copies the addon and its macOS/Windows prebuilds into the plugin folder and writes a profile per model | copy, extend the build | M0 (spike), M4 |
| `tools/capture` | Guided capture against the real unit, with masking | pattern | M0 |
| `tools/virtual-deck` | The XL in a browser against the simulator, Playwright | copy | M5 (moved from M4: the boot test and `renders/layouts.png` cover M4) |

ESLint enforces the two seams: `@elgato/*` only in `packages/plugin`, `@julusian/midi` only in
`packages/midi-native`.

## MIDI access

- `packages/plugin/scripts/build.ts` bundles the plugin with Rollup but leaves
  `@julusian/midi` as an import. `scripts/native.ts` copies the addon's JavaScript, its loader
  (`pkg-prebuilds`), `tslib` and the prebuilds for darwin-arm64, darwin-x64, win32-x64 and
  win32-arm64 into `bin/node_modules/`. Node finds them next to `bin/plugin.js`.
- RtMidi drops SysEx by default; the transport turns it on and keeps timing clock and active
  sensing off.
- The transport opens ports by name (indexes change when devices come and go), with one output
  and one or more inputs (USB, plus a 5-pin interface for push data).

## Runtime decisions

- **The tuner is this project's meter.** Its data lives beside the store (no change events) and
  goes through the FrameScheduler at the 10 images/s per key cap. The tempo beat flash too: at
  200 BPM a beat is 3.3/s.
- **A preset change is a sync boundary.** Pending writes roll back, the store clears block
  states, and the adaptor reads name, scene, scene names, blocks, tempo and looper again as one
  paced batch.
- **Quiet start.** Nothing is sent for 3 s after a port appears (the boot-flood quirk).
- **One request at a time**, paced, duplicates not queued twice; replies that don't match the
  latest request are dropped (stale preset replies).
- **Updates: Auto, Polling or Real time** (a Control Center setting, default Auto). The
  capture showed that USB carries no pushed state, even with Send MIDI PC and Send Realtime
  SysEx on (`docs/protocol/axe-fx-sysex.md`). Real-time data exists only on the 5-pin MIDI Out:
  the tempo beat, the tuner, and a Program Change on every preset load when Send MIDI PC is on.
  Nothing is pushed anywhere for scene, channel or bypass changes.
  - **Polling**: `0D 7F 7F`, `0C 7F` and `13` every 250 ms while live, `14` and `0F` every
    second. Works with USB alone.
  - **Real time**: needs a 5-pin input. Tuner and beat come from it. A Program Change on it
    starts the preset sync at once instead of waiting for the next poll. `0C` and `13` are still
    polled, every second instead of every 250 ms, because nothing else reports scene or bypass
    changes from the front panel; so is `0D`, which keeps the liveness check and catches preset
    changes when Send MIDI PC is off.
  - **Auto**: starts in Polling. It switches to Real time when a 5-pin input is set and the beat
    arrives on it; the beat comes on every downbeat while Send Realtime SysEx is on, so it doubles
    as a heartbeat. With no beat for 3 s (slower than 20 BPM) it drops back to Polling. The Status
    key and the Control Center show the current mode, and the Setup Assistant tells the user
    which two unit settings to turn on.
- **Injected clock** everywhere a timer exists, so tests run on a fake clock.

## The adaptor as built (M1)

`packages/axefx` is the code for the decisions above; the numbers are its defaults.

- **States**: `idle` until the ports open and 3 s have passed; `probing` sends `0D 7F 7F` once
  a second; the first answer starts `syncing`, which reads `08` (once per connection), `0D`,
  `0C`, `0E` for all eight scenes, `13`, `14` and `0F` as one paced batch. When the preset query
  in that batch was answered it is `live`; otherwise back to probing. Three unanswered preset
  polls in a row turn `live` into `stale` (values kept, tuner cleared), which probes again.
- **Queue**: one query in flight; it ends with the reply that answers it or after 250 ms (a few replies took over 100 ms with Axe-Edit open), then
  10 ms of rest. Commands come first, then confirmations, then sync and polls, then background
  reads (stored preset names). A waiting query is not queued twice; a waiting command is
  replaced by a newer one for the same thing. 50 ms of rest after a preset select (inferred).
- **Stale-reply filter**: a message is used only when it answers the query in flight (same
  function, and the same block, scene or preset number where the request names one), or when
  it is push data. Everything else is dropped: Axe-Edit's traffic and late replies.
- **Writes** show as pending in the store at once. 50 ms after the command went out (250 ms for
  a preset select), the matching query goes out; its answer confirms the value or corrects it.
  No settling answer within 1 s after that query rolls the value back (`commandFailed`).
- **Preset change**: when a reply shows another preset number or name, the writes in flight
  roll back, the store drops the block states, and scene, scene names, blocks, tempo and looper
  are read again ahead of the polls.
- **Blocks**: every status dump is the full list for the current preset, so blocks it no longer
  lists leave the store (and writes to them fail with "no such block").
- **Connection**: `AxeFxConnection` looks for the ports once a second, opens them when they
  appear (each open starts the quiet period again), and closes them when they go away.
- **Store** (`packages/model`): one entry per target (preset number and name, scene, scene
  names, each block's bypass, channel and channel count, tempo, looper bits, firmware, stored
  preset names), each confirmed or pending, one change event per batch. Tuner and beat live
  beside it in `live`, without events.

## The plugin as built (M4)

- `packages/plugin/src/plugin.ts` passes the app's key events to `DeckRuntime` and its images
  back; everything else is in `packages/deck`. `RigConnection` follows the connection settings
  (ports, 5-pin input, MIDI channel, Updates) and keeps one `AxeFxConnection`.
- Every key is a 144 px SVG laid out for its device's key size (`keySizeOf`); the frame
  scheduler sends at most 10 images a second per key and 120 in all. Tuner and Tap Tempo keys
  are drawn at that rate only while a 5-pin input is open.
- The native addon is imported on first use (`loadNativeTransport`), so a `--bridge` build
  starts on a computer the plugin carries no binary for: the boot test runs the built plugin
  against the simulator on Linux, behind a fake Stream Deck app.
- Front-panel changes reach the keys on the next poll: 250 ms in Polling, one second in Real
  time for scene and bypass (docs: "Updates" above), plus the reply time and at most one frame.

## Testing without hardware

| Layer | Tool |
|---|---|
| SysEx codec | Vitest, property tests (round trip), byte vectors |
| Adaptor | table tests from captured JSONL |
| Store, controllers | Vitest with a fake clock and the fake transport |
| Renderers | resvg PNG goldens, contact sheet |
| Adaptor end to end | `AxeFxConnection` against the simulator on a fake clock (`packages/simulator/test/adaptor.test.ts`) |
| Deck runtime | `DeckRuntime` + `RigConnection` against the simulator on a fake clock (`packages/deck/test`) |
| Plugin end to end | the built plugin against the simulator's bridge and a fake Stream Deck app (`packages/plugin/test/boot.test.ts`) |
| Layouts | `npm run deck:layouts`: every page of every model into `renders/layouts.png` |
| By hand | `npm run sim`, then `RIGLIGHT_MIDI_BRIDGE=1 npm run capture -- watch` or a plugin built with `--bridge` |
| Plugin package | `streamdeck validate` and `pack` on Linux, a test that the file carries the macOS and Windows binaries |
| Real hardware | the maintainer's 10-minute checkpoints on the Mac |

## The simulator and the dev bridge (M2)

`packages/simulator` is a fake unit in three layers: `SimUnit` (what the unit answers, no
timers), `Simulator` (reply times, ports, the 5-pin Out, Axe-Edit, faults, power) and a link it
plugs into: the loopback's device end in tests, or `BridgeServer` behind `npm run sim`. Its
README lists what is seen and what is inferred.

The dev bridge carries MIDI over JSON Lines on a localhost TCP socket
(`packages/midi/src/bridge.ts`), so the real plugin and the tools run against the simulator on
any OS without a virtual MIDI driver. It is a `MidiTransport` like the native one: while the
simulator is away it lists no ports, which the adaptor handles as an unplugged unit. The tools
use it when `RIGLIGHT_MIDI_BRIDGE` is set; the plugin when the build wrote
`bin/dev-bridge.json` (`npm run plugin:build -- --bridge`), which release builds never have.

CI is two workflows on `ubuntu-latest` only.
