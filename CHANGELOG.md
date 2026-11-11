# Changelog

Each `## x.y.z` section is the release notes of that version, word for word.

## Unreleased

- Protocol core: the adaptor keeps a live picture of the unit (preset, scenes, blocks, tempo,
  looper, firmware) over USB by polling, ignores traffic meant for Axe-Edit, and writes scenes,
  bypass, channels, tempo and presets with pending/confirmed feedback.
- `npm run capture -- watch` shows that picture on the real unit.

## 0.0.1

- Development build for the first hardware check: the MIDI Spike key finds the unit's USB MIDI
  port, shows the current preset and scene, and logs all MIDI traffic. Not for release.
