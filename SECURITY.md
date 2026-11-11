# Security

## Reporting a vulnerability

Please report it privately, through [Help on the Riglight website](https://ratio32.com/riglight/#help),
and don't post it anywhere public.

Only the latest release gets security fixes.

## What Riglight exposes

Riglight runs inside the Stream Deck app on your computer and needs no account or internet
connection.

- **MIDI.** It opens the unit's USB MIDI port (and, when you choose one, a second MIDI input for
  a 5-pin cable) and sends only the unit's own SysEx messages and program changes. It opens no
  network port. Other apps on the computer that can use the same MIDI port can talk to the unit
  as well, as with any MIDI software.
- **Native code.** MIDI access uses the open-source `@julusian/midi` addon (RtMidi), whose
  prebuilt binaries ship inside the plugin for macOS and Windows.
- **Release builds** have no debugger port (`Nodejs.Debug`); development builds do.

Reports about any of these are welcome, as are reports about anything else that looks wrong.
