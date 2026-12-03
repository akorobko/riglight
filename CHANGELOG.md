# Changelog

Each `## x.y.z` section is the release notes of that version, word for word.

## 0.2.0

Fixes from the first beta testers, your own names and colours, and keys for other MIDI gear.
Settings saved by 0.1.0 carry over as they are.

New

- **MIDI Message** action, also in the layout builder: a key sends a program change or a control
  change to any MIDI output (a switcher, an amp, other gear) or to the unit, or toggles a control
  change between two values. It takes a name and a colour of its own.
- **Page** action for any key of the Riglight profile: next or previous page, Home, or a set
  page. Each layout has a Home page: the deck opens on it, and Home keys go to it.
- A name and a colour for any block (PEQ 2 as "Cut" in red), in the new **Blocks** section of the
  Control Center or from a block key's settings. Every key that shows the block uses them, on
  every page and in every preset. Pick a colour from a colour field, the system picker or a hex
  code; Reset brings back the block's own.
- Preset and scene keys take a name and a colour of their own.
- A **Colourful** theme: lit keys in their full colour, unlit keys with a tint of theirs, text
  readable on every one.

Better

- Long preset and scene names go on up to three lines, and names written without spaces
  (PlexiCrunchLead) break where a word starts.
- A hold on the page key goes back a page; on the first page it still leaves the Riglight
  profile.
- The layout builder marks keys of the Riglight profile that hold other actions (**Not in
  layout**) and explains how to put the slots back or restore the whole profile. It says what its
  reset does and which keys a layout reaches, has Previous page and Home keys and Clear page, and
  keeps keys no bigger than on the deck in a wide window.
- Brighter small labels on the dark theme, and a larger PRESET label on preset keys. The tuner
  key says TUNER, without the 5-pin cable note.

Fixed

- A held Preset Up/Down key can no longer keep scrolling when the app loses its key up.

## 0.1.0

The first release. Riglight is open source under the MIT licence.

- Presets and scenes by name, with the active one lit. Preset Up/Down scroll while held and load
  the preset you let go on.
- Blocks in their type's colour with the channel letter: a tap bypasses, a hold opens channels A
  to D. The Blocks page fills itself with the loaded preset's blocks in chain order.
- Tuner, Tap Tempo and Looper keys. The live tuner note and the beat flash need a 5-pin MIDI
  cable from the unit's MIDI Out.
- A Riglight profile for the Stream Deck XL, MK.2 (15 keys), Mini, Neo and +, with Perform,
  Blocks, Scenes and Presets pages, and Open Riglight to reach it from any profile. Every key is
  also a standalone action with its own settings.
- The Control Center in the browser, from the Status key: Connection with the Setup Assistant and
  a MIDI log, Behaviour, Appearance, a layout builder for every model, and Backup.
- Follows changes made on the unit and in Axe-Edit (Updates: Auto, Polling, Real time).
- Tested on macOS with an Axe-Fx III on firmware 33.01 and a Stream Deck XL. Windows, the other
  models and the 5-pin cable are tested against the simulator only so far.

## Development builds (not released)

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
- The plugin: Preset, Preset Up/Down, Scene, Block, Block Channel, Tuner, Tap Tempo, Looper and
  Status actions, and a profile for each Stream Deck model whose Riglight Slots follow a layout
  made for it: Perform, Blocks (the loaded preset's blocks, in chain order, in banks), Scenes and
  Presets pages, and a block detail overlay for picking channels. Hold Status to switch Updates
  between Auto, Polling and Real time. The MIDI Spike action is gone.

## 0.0.1

- Development build for the first hardware check: the MIDI Spike key finds the unit's USB MIDI
  port, shows the current preset and scene, and logs all MIDI traffic. Not for release.
