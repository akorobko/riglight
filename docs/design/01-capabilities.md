# 01 — Capabilities and research

## The unit's public protocol

Fractal publishes "Axe-Fx III MIDI for 3rd Party Devices" (revision 1.4, firmware 1.13 or
later). Our own spec derived from it is docs/protocol/axe-fx-sysex.md. In short:

| Area | Read | Write | Pushed by the unit |
|---|---|---|---|
| Preset number and name | yes (`0D`, any preset by number) | PC + CC 0 (standard MIDI) | no, over USB (seen) |
| Scene and scene names | yes (`0C`, `0E`) | yes (`0C`) | no, over USB (seen) |
| Block bypass and channel | yes (`0A`, `0B`, and all blocks at once with `13`) | yes (`0A`, `0B`) | no, over USB (seen) |
| Tempo | yes (`14`) | set (`14`), tap (`10`) | beat on every downbeat, 5-pin only |
| Tuner | no | on/off (`11`) | note, string and cents, 5-pin only |
| Looper | yes (`0F`) | buttons (`0F`) | not captured yet |
| Block parameters, amp and cab models | no | no | no |
| Firmware | yes (`08`, not documented; seen) | — | — |

**What this means**

- State readback works: on connect or preset change, `0D` + `0C` + `0E` + `13` + `14` + `0F`
  fill every key.
- Preset names can be listed with `0D` by number, so a preset browser is possible (a paced
  sweep; timing from the capture).
- Push data needs the 5-pin cable: the document says tuner and tempo data "ONLY streams over
  the MIDI Out jack". Over USB alone there is no live tuner and tempo is polled.
- The unit needs **Send Realtime SysEx** on (Setup, MIDI/Remote) for push data. The Setup
  Assistant checks it by what arrives.
- Front-panel changes are not announced over USB, and there is no heartbeat (first capture,
  firmware 33.01). The adaptor polls `0D`, `0C` and `13` while live; replies take 1 to 3 ms.
- With Axe-Edit open, the plugin's input also receives the unit's replies to the editor, so the
  adaptor ignores what it didn't ask for.
- Known quirks (forum reports): stale preset replies when scrolling fast; a global reset when
  the unit is flooded with MIDI while it boots.

## USB, drivers and sharing

- USB MIDI is class compliant on macOS; Windows needs Fractal's USB driver (installed with
  Fractal-Bot). 5-pin works through any MIDI interface.
- The unit handles MIDI on a separate USB processor, so traffic costs no DSP.
- The plugin may use two ports at once: USB for requests and replies, and a 5-pin input for the
  push data. The transport takes one output and one or more inputs.
- Sharing with Axe-Edit III works on macOS (first capture). Classic Windows MIDI is single-client
  (Windows MIDI Services on Windows 11 adds multi-client ports): still to check on Windows.

## MIDI access from the plugin

Node has no MIDI. The Stream Deck app runs plugins in its own Node 24.

| Option | Verdict |
|---|---|
| `@julusian/midi` (RtMidi, Node-API v7, MIT) | **Chosen.** Version 3.8.1 ships `prebuilds/` for darwin-arm64, darwin-x64, win32-x64, win32-arm64, win32-ia32 and Linux inside the npm package, so `npm ci` on Linux already has every binary. Node-API means no rebuild for the app's Node. SysEx is opt-in. |
| Web MIDI in a browser page | Works only while a page is open. Not for the plugin. |
| Own native addon or helper binary | More work for no gain. |

Checked in M0: the addon loads inside the Stream Deck app's Node on macOS (the spike). Still
open: quarantine when the plugin file comes from a download rather than a local build, Windows,
and whether the Marketplace review accepts native binaries.

## Competition

No Stream Deck plugin for Fractal units turned up in search. Users today use generic MIDI
plugins that send PC/CC without feedback, or dedicated foot controllers. Riglight's
difference: names, live block states, tuner and tempo on the keys, a plugin-managed layout, a
settings app, and open source with a simulator.
