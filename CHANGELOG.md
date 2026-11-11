# Changelog

Each `## x.y.z` section is the release notes of that version, word for word.

## Unreleased

- Protocol core: the adaptor keeps a live picture of the unit (preset, scenes, blocks, tempo,
  looper, firmware) over USB by polling, ignores traffic meant for Axe-Edit, and writes scenes,
  bypass, channels, tempo and presets with pending/confirmed feedback.
- `npm run capture -- watch` shows that picture on the real unit.
- Simulator: a fake Axe-Fx III that answers like the captures, with the tuner and tempo beat on
  a 5-pin input, Axe-Edit's traffic, unplugging, power cycles and slow or lost replies. `npm run
sim` serves it to the tools and to a development build of the plugin.
- Key renderer: preset, preset up/down, scene, block (with block-type icons), block channel,
  tuner, tap tempo, looper, status and navigation keys, drawn for every Stream Deck size (72 px
  keys get larger small text). A development build's Test Images action shows them on any deck.

## 0.0.1

- Development build for the first hardware check: the MIDI Spike key finds the unit's USB MIDI
  port, shows the current preset and scene, and logs all MIDI traffic. Not for release.
