# Riglight — design pack

A Stream Deck plugin (XL first) that controls and mirrors Fractal Audio Axe-Fx III units over
MIDI (USB and 5-pin), with FM3 and FM9 as later device profiles. Approved by the maintainer as
the M0 plan.

| Doc | Contents |
|---|---|
| [01-capabilities.md](01-capabilities.md) | What the unit's public protocol can and can't do, USB vs 5-pin, MIDI access from the plugin, competition |
| [02-architecture.md](02-architecture.md) | Packages, the MIDI transport seam, runtime decisions, what is reused from Faderlight |
| [03-ux.md](03-ux.md) | Actions, gestures, the bundled XL layout |
| [04-naming.md](04-naming.md) | The name and the alternatives considered |
| [05-milestones.md](05-milestones.md) | M0 to M6 with tasks, gates and the maintainer's hardware steps |

## Key decisions

1. **TypeScript + Node 24 + Stream Deck SDK v3** (Stream Deck 7.1+), macOS and Windows.
2. **Fractal's public third-party SysEx protocol** only (docs/protocol/axe-fx-sysex.md). This
   makes Riglight a performance surface (presets, scenes, blocks, tuner, tempo, looper), not an
   editor: the public protocol has no block parameters.
3. **MIDI through `@julusian/midi`** (RtMidi, Node-API, MIT). Its npm package carries prebuilt
   binaries for macOS and Windows, so one plugin file packed on Linux works on both.
4. **One native seam**: only `packages/midi-native` loads native code; everything else talks to
   the `MidiTransport` interface, so tests, the simulator and the virtual deck need no hardware.
5. **Two setups**: USB only (no live tuner, tempo polled), or USB plus a 5-pin cable from the
   unit's MIDI Out to any MIDI interface (live tuner and beat flash).
6. **Faderlight's patterns carry over**: plugin-managed layout, Control Center, captures as
   ground truth, goldens, virtual deck, Linux-only CI.

## Open questions

- Is a 5-pin MIDI cable and interface available for the tuner and tempo checks? (Not yet: M0
  works over USB; the tuner waits for the cable.)
- FM3/FM9 as profiles from the start, or Axe-Fx III only? (Assumed: III first, stubs for the others.)
- A Windows machine for the M0 checks, or macOS only at first? (Assumed: macOS first.)
- The preset's grid layout (block positions and routing) is not in the public protocol, so the
  Preset Blocks page orders blocks by a typical chain. Later, maybe: work out how Axe-Edit reads
  the layout from its traffic (the capture tool already sees the editor's replies).
- A trademark search (EUIPO, USPTO) for "Riglight" before the Marketplace listing.
