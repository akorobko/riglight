# Deck

The deck runtime without the Stream Deck SDK: what each key is, what it shows and what a press
does (docs/design/02-architecture.md, docs/design/03-ux.md). `packages/plugin` connects it to the
Stream Deck app; tests connect it to the simulator. The gestures, the frame scheduler, the
settings pattern and the runtime's shape come from Faderlight.

| File                 | Contents                                                                      |
| -------------------- | ----------------------------------------------------------------------------- |
| `src/settings.ts`    | Global settings: schema, defaults, migrations, clamping                       |
| `src/actions.ts`     | The action registry the plugin manifest is checked against                    |
| `src/specs.ts`       | Key specs (what a key is) and the spec of a standalone action's settings      |
| `src/rig.ts`         | `RigControl` (what keys need from the unit) and `RigConnection`, the real one |
| `src/chain.ts`       | The loaded preset's blocks in chain order, and their key labels               |
| `src/controllers.ts` | One controller per spec type: unit state to view, gestures to commands        |
| `src/gestures.ts`    | Tap, long press, double tap and auto-repeat from key down and up              |
| `src/scheduler.ts`   | FrameScheduler: image budget, 10 images/s per key, static before live frames  |
| `src/layout.ts`      | The layout of each model: pages, bank rows, what each Riglight Slot is        |
| `src/detail.ts`      | The block detail overlay's keys                                               |
| `src/runtime.ts`     | DeckRuntime: keys appear, get pressed and are drawn through a DeckHost        |
| `src/inspector.ts`   | What a key's Property Inspector shows, and the changes it may make            |

## Standalone actions

Each action dropped onto any page of any profile reads its own settings; missing or unusable
values fall back to the defaults below, so a freshly dropped action does something. The
Property Inspector sets them (below).

| Action         | Settings (default)                                         | Tap                                     | Hold                              |
| -------------- | ---------------------------------------------------------- | --------------------------------------- | --------------------------------- |
| Riglight Slot  | none: the layout decides                                   | (what the slot is)                      | (what the slot is)                |
| Preset         | `preset` 0-1023 (none: the loaded preset)                  | load                                    | loaded one: Presets page          |
| Preset Up/Down | `direction` up or down (up)                                | load the next                           | step on, load on release          |
| Scene          | `scene` 1-8 (1)                                            | select                                  |                                   |
| Block          | `block` a block ID, or `position` 1-based in the chain (1) | bypass / engage                         | detail overlay, else next channel |
| Block Channel  | as Block, and `channel` A-D (none: the next channel)       | pick / step channel                     |                                   |
| Tuner          |                                                            | on / off                                |                                   |
| Tap Tempo      |                                                            | tap                                     |                                   |
| Looper         | `button` record, play, undo, once, reverse, half (record)  | press                                   |                                   |
| Status         | (global) `updates`: Auto, Polling, Real time               | open the Control Center                 | Updates: Auto, Polling, Real time |
| Open Riglight  |                                                            | open the Riglight profile for this deck |                                   |

A held Preset Up/Down key moves the preset it shows (once, then every 100 ms after 400 ms) and
loads only that one on release, so scrolling through a bank does not load every preset on the
way.

The Status key's long press steps the Updates setting (docs/design/02-architecture.md) and
stores it in the global settings; its Property Inspector and the Control Center set it too. A tuner reading or
a beat needs a 5-pin input (`connection.pushInput` in the global settings, or the simulator's
interface in a `--bridge` build); without one the Tuner key says so and Tap Tempo shows the BPM
without a flash.

## Property Inspector

The plugin builds what a key's Property Inspector shows (`inspectorView`, `src/inspector.ts`)
and the page (`packages/plugin/pi`) only draws it, so the page has no rules of its own. Every
choice is a list: presets as "000 · name" in banks of 128 (names show for the loaded preset and
for presets a key has shown), scenes by name, a block either as a place in the chain ("Follows
the preset") or as one block ID ("This block always"), a channel or the next one, a looper
button. The Status key's Updates is a global setting: changing it stores the global settings.
A Riglight Slot only says what it is now and links to the Control Center. `Inspectors` keeps
the open inspectors up to date (twice a second, only when the view changed), so the lists follow
the unit while one is open.

## Layouts

The bundled profile of each model puts a Riglight Slot on every key; each slot asks the layout
for its deck size what it is on the page its device shows now. Page and bank keys change that
instantly, without switching profiles; each device keeps its own page and banks.
`npm run deck:layouts` draws every page of every model against the simulator into
`renders/layouts.png`.

| Model (grid)         | Pages                             |
| -------------------- | --------------------------------- |
| XL (8 x 4)           | Perform, Blocks, Presets          |
| 15 keys (5 x 3)      | Perform, Blocks, Scenes, Presets  |
| Neo and + (4 x 2)    | Perform, Blocks, Scenes, Presets  |
| Mini, 6 keys (3 x 2) | Perform, Blocks, Scenes, Presets  |
| any other grid       | the same four, built for its size |

- The page key is the bottom-right key on every page. Tap: next page. Hold: leave the Riglight
  profile for the one the deck showed before.
- A bank row (presets, the loaded preset's blocks, scenes) has numbered slots and a bank key
  after them. Tap: next bank; hold: previous bank; both wrap around. When everything fits on
  the slots and the bank key, the bank key shows the last item instead. The presets bank starts
  on the bank that holds the loaded preset; the blocks bank starts again on every preset change.
- **Blocks** (the Preset Blocks page) fills its keys with the loaded preset's blocks in a
  typical chain order (`src/chain.ts`): dynamics and wah, drive, amp, cab, EQ and filters,
  pitch and modulation, delay, reverb, utility, looper; by ID within a type. Input, output,
  Control, Tuner, Preset FC, the MIDI block, IR Capture, RTA and unknown IDs are left out. The
  public protocol has no grid layout, so this is not the preset's own order.

### Stored layouts

The Control Center's layout builder stores a layout per grid in the global settings
(`layouts`, keyed `"8x4"`, `"3x2"` and so on); a deck of that size shows it instead of the
built-in one, and every other size keeps its built-in layout. `readLayout` checks a stored
layout and `tidyLayout` keeps it sound: the bottom-right key is the page key, bank slots are
numbered in reading order, a page key that goes to a page that does not exist goes to the next
page, page names are cut to 20 characters, and there are at most 12 pages. A key that is not a
key (an open or detail key, or anything unknown) is empty, with a problem reported.
`runtime.preview(layout, page, size)` draws a page of a layout that is not saved.

## The block detail overlay

A long press on a block key of a Riglight layout turns the whole deck into that block's keys:
the block itself (tap to bypass), one key per channel it has (lit while current) and Back on
the bottom-right key. It closes on Back, after `detail.timeoutSec` (20 s) without a press, and
when the loaded preset no longer has the block. A Block action on another profile has no
overlay: its long press steps to the next channel.

## Tests

`test/harness.ts` runs a `RigConnection` against the simulator through a loopback on a fake
clock, so runtime tests control every reply and timer. The runtime takes a `render` function:
tests pass one that returns the view as JSON and read back what each key shows.
