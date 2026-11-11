# Capture tool

Records the MIDI traffic between this computer and the Axe-Fx III into a JSON Lines file in
`fixtures/captures/`. Captures are the ground truth for the protocol spec
(`docs/protocol/axe-fx-sysex.md`) and, from M2, for the simulator. It runs from TypeScript
source on Node 24 and opens the unit's port through the same native addon as the plugin.

## Before you start

1. Connect the unit by USB and switch it on. Wait until it has finished starting.
2. Quit Axe-Edit III and any other app that uses the unit's MIDI port.
3. On the unit: **Setup → MIDI/Remote → General**: note the **MIDI Channel** (the tool assumes
   channel 1 or Omni) and turn **Send Realtime SysEx** on.
4. Read the firmware version: **Setup → Firmware** (or the start screen). You type it in below.
5. Load a preset you don't mind leaving for a moment, with at least one reverb, delay or
   modulation block engaged. Save any edits first.
6. In a terminal, in the repository folder:

   ```sh
   nvm use    # or any Node 24
   npm ci
   ```

## Check (5 seconds)

```sh
npm run capture -- check
```

It finds the unit's port, waits 3 seconds after opening the port, asks for the preset name and prints
the answer. `npm run capture -- ports` shows every MIDI port with the unit's marked.

## Run (about 5 minutes)

```sh
npm run capture -- run --firmware 32.02
```

Use your firmware version. The tool first lists the few changes it makes for a moment (scene,
a block's bypass, tempo, tuner, the next preset) and asks once. Then it walks through the
steps: automatic ones run on their own; manual ones ask you to do something on the unit and
press **Enter** (`s` skips a step, `q` stops). Loading the next preset asks again, because
unsaved edits are lost.

Ctrl+C stops at once: a change in progress is put back first, and what was recorded is kept in
a file whose name ends in `-interrupted`.

To check the editor question, have Axe-Edit III installed: two steps ask you to open and quit
it while recording.

## Watch (the adaptor on the real unit)

```sh
npm run capture -- watch
```

Runs Riglight's adaptor (`packages/axefx`) against the unit and prints the state as it
changes: the connection, then every value the store holds, then each change. Nothing is
recorded and nothing is written unless you type a command: `scene 3`, `bypass 58` (toggles the
block with that ID), `channel 58 B`, `preset 5`, `tempo 120`, `tap`, `names 0 20` (reads stored
preset names), `resync`. `q` or Ctrl+C stops and prints how many messages were used or
ignored and how long replies took.

`--push-input <port>` adds a 5-pin MIDI interface for the tuner and the tempo beat;
`--updates auto|polling|realtime` picks the Updates setting (default auto).

## Without the unit

`ports`, `check` and `watch` work against the simulator too: start it with `npm run sim` (see
packages/simulator/README.md), then set `RIGLIGHT_MIDI_BRIDGE=1` (or `host:port`):

```sh
RIGLIGHT_MIDI_BRIDGE=1 npm run capture -- watch --push-input "USB MIDI Interface"
```

`run` and `listen` refuse while it is set: captures record the real unit only.

## Hand over

1. Read the masking lines the tool printed at the end: your computer's name, your user name
   and your home folder are replaced by `X` before anything is written.
2. `npm run capture -- summary fixtures/captures/<file>.jsonl` shows what the file holds.
3. Commit the file on a new branch and push, or put it in the project's Library.

## Other commands

| Command                                                     | What it does                                                               |
| ----------------------------------------------------------- | -------------------------------------------------------------------------- |
| `listen --seconds 30 [--send "F0 00 01 74 10 0C 7F 0F F7"]` | records for a while, optionally sending messages first                     |
| `summary <file> [--json]`                                   | per step: what was sent, what came back, and what the unit sent on its own |
| `redact <file> [--mask <text>]`                             | masks an older file in place                                               |
| `scripts`                                                   | the steps of each script with the question each answers                    |
| `watch [--push-input <port>] [--updates auto]`              | runs the adaptor and prints the unit's state live (see Watch)              |

`--output <port>` and `--input <port>` (repeatable) pick ports by name, for example a 5-pin MIDI
interface next to USB for the tuner and tempo push data; `--quiet <ms>` changes the silence
after opening (3000 ms); `--note <text>` adds a note; `--mask <text>` masks more text.

## File format (version 1)

One JSON object per line, `k` says which kind; `t` is milliseconds since the start.

| `k`    | Fields                                                                                        |
| ------ | --------------------------------------------------------------------------------------------- |
| `meta` | first line: tool, command, script, Node, OS, the MIDI port list, ports opened, firmware, note |
| `step` | `id`, `phase` (`begin`/`end`); begin has `kind`, `title`, `why`; end has `result`             |
| `tx`   | `port`, `raw` (hex), `text`, `step`                                                           |
| `rx`   | `port`, `raw` (hex), `msg` (decoded, when it is Fractal SysEx), `text`, `step`                |
| `note` | `text`, `step`                                                                                |

New hardware questions become new steps in `src/steps.ts`, each with a `why`.
