# Captures

JSON Lines recordings of real MIDI traffic with the unit, written by `tools/capture`
(format in tools/capture/README.md). They are the ground truth for docs/protocol/axe-fx-sysex.md
and, from M2, for the simulator's conformance test.

Files are named `<device>-fw<firmware>-<date>.jsonl`. Every file is masked when it is written:
computer names, user names and home folders become `X`. Check older files with
`npm run capture -- redact <file>` before committing them.
