# Riglight

Control your Fractal Audio Axe-Fx III from a Stream Deck. Presets and scenes by name, block
bypass and channels, the tuner, tap tempo and the looper, with a ready-made layout for every
Stream Deck model. Change something on the unit or in Axe-Edit and the keys follow.

Riglight is free and open source under the [MIT licence](LICENSE).

![The Perform page on a Stream Deck XL](docs/images/perform.png)

**[Download the latest release](https://github.com/akorobko/riglight/releases/latest)** ·
[Website](https://ratio32.com/riglight/) · [Setup guide](docs/setup.md) ·
[Changelog](CHANGELOG.md)

## What it does

- **Presets and scenes.** Names and numbers read from the unit, the active one lit. Preset up
  and down scroll while held and load only the preset you let go on.
- **Blocks.** Each block of the loaded preset in its type's colour, with its channel letter. A
  tap bypasses it; a hold opens its channels A to D on the whole deck. The Blocks page fills
  itself with the loaded preset's blocks in chain order, like a foot controller.
- **Tuner, tempo and looper.** Tap tempo with the BPM, the looper's record, play, overdub and
  undo, and the tuner. The live tuner note and the beat flash need a 5-pin MIDI cable as well as
  USB (see [the 5-pin cable](#optional-the-5-pin-midi-cable)).
- **Every Stream Deck.** A Riglight profile for each model, with pages made for its size.
  Every key is also an action you can put on your own profiles.
- **The Control Center.** Settings in your browser, opened from the Status key: a Setup
  Assistant that checks the unit's MIDI settings by what actually arrives, a MIDI log, a layout
  builder and a settings backup. It runs inside the plugin and needs no account or internet
  connection.

| The block detail of Amp 1                                       | Perform on a 15-key Stream Deck                                         |
| --------------------------------------------------------------- | ----------------------------------------------------------------------- |
| ![Amp 1 with its channels A to D](docs/images/block-detail.png) | ![The Perform page on a 15-key Stream Deck](docs/images/perform-15.png) |

## Requirements

| What            | Version                                                                                                     |
| --------------- | ----------------------------------------------------------------------------------------------------------- |
| Unit            | An Axe-Fx III, connected by USB. Tested with firmware 33.01. The FM3 and FM9 are not supported yet.         |
| Stream Deck     | Any model with keys (see [Supported Stream Decks](#supported-stream-decks)).                                |
| Stream Deck app | 7.1 or later                                                                                                |
| Computer        | macOS 13 or later. Windows 10 or later should work (with Fractal Audio's USB driver) but is not tested yet. |
| Optional        | A 5-pin MIDI cable and a MIDI interface, for the live tuner note and the tempo beat.                        |

## Install

1. Install the [Stream Deck app](https://www.elgato.com/downloads) 7.1 or later, if you don't
   have it.
2. Download `Riglight-<version>.streamDeckPlugin` from the
   [latest release](https://github.com/akorobko/riglight/releases/latest) (under **Assets**).
3. Double-click the downloaded file. The Stream Deck app asks to install Riglight; confirm it.
   It installs the plugin and the **Riglight** profile for your deck (on a Neo or a +, the
   profile is added the first time you press **Open Riglight**; see [Use it](#use-it)).

To update, install a newer release the same way: it replaces the old version and keeps your
settings.

## Connect the Axe-Fx III

1. Connect the Axe-Fx III's USB port to the computer that runs the Stream Deck app. On Windows,
   install Fractal Audio's USB driver first; macOS needs none.
2. On the unit, check **Setup → MIDI/Remote → MIDI Channel**. Riglight sends preset changes on
   channel 1, the unit's default. If you use another channel, set the same one on the Control
   Center's Connection page.
3. On macOS, Axe-Edit can stay open: Riglight and Axe-Edit share the port. On Windows only one
   app can use the port at a time, so close Axe-Edit and Fractal-Bot while Riglight runs.

### Optional: the 5-pin MIDI cable

Over USB the unit sends nothing by itself, so Riglight asks it a few times a second and changes
show within a moment. The tuner note and the tempo beat only come out of the unit's 5-pin
**MIDI Out**. To get them, connect MIDI Out to a MIDI interface on the computer, turn on
**Setup → MIDI/Remote → Send Realtime SysEx** on the unit, and pick that interface as the
**5-pin MIDI input** on the Control Center's Connection page. The
[setup guide](docs/setup.md#the-5-pin-cable-tuner-and-tempo-beat) has the details.

## Use it

1. In the Stream Deck app, switch the deck to the **Riglight** profile. Or drag Riglight's
   **Open Riglight** action onto a key of any profile and press it: it opens (and, the first
   time, adds) the Riglight profile made for that deck.
2. The **Status** key shows **Axe-Fx III** with a green **LIVE** when the unit answers. Tap it
   to open the Control Center in your browser.
3. The page key (bottom right) steps through the pages: **Perform**, **Blocks**, **Scenes** and
   **Presets**. A hold on it goes back a page; on the first page, a hold goes back to the profile you
   came from.
4. Tap a block key to bypass the block; hold it to pick channel A to D. Tap a scene or a preset
   to load it.

To build your own pages, drag any Riglight action from the action list onto a key and set it up
in the panel below the deck, or rearrange the bundled pages with the Control Center's layout
builder. You can also put your own actions on keys of the Riglight profile: such a key keeps its
action on every page, and the layout builder marks it **Not in layout**, with how to put the
Riglight Slot back or restore the whole profile. The **Page** action flips the Riglight pages from
any key of the profile: the next or previous page, Home, or a page you pick. In the layout
builder, mark a page as **Home** (the deck opens on it) or empty a page with **Clear page**.

| Setup Assistant                                                                | Layout builder                                                              |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| ![The Setup Assistant with every check green](docs/images/setup-assistant.png) | ![The layout builder in the Control Center](docs/images/layout-builder.png) |

## Supported Stream Decks

| Model                        | Keys        | Riglight profile |
| ---------------------------- | ----------- | ---------------- |
| Stream Deck XL               | 32          | Yes (tested)     |
| Stream Deck MK.2 / original  | 15          | Yes              |
| Stream Deck Mini             | 6           | Yes              |
| Stream Deck Neo              | 8           | Yes              |
| Stream Deck +                | 8 and dials | Yes (keys only)  |
| Stream Deck Mobile and Pedal | —           | Not yet          |

All models are tested against the built-in simulator; the XL is also tested with a real unit.

## Troubleshooting

| What you see                                     | What to change                                                                                                                      |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| The Status key says offline                      | Check the USB cable and that the unit is on. A booting unit answers once its front panel is up; Riglight waits a few seconds first. |
| Preset keys do nothing; scenes and blocks work   | The unit listens on another MIDI channel: set **MIDI Channel** on the unit to 1, or the Control Center's channel to the unit's.     |
| Nothing arrives on Windows                       | Close Axe-Edit and Fractal-Bot, and check that Fractal Audio's USB driver is installed.                                             |
| The tuner key shows no note, only ON             | See [the 5-pin cable](#optional-the-5-pin-midi-cable).                                                                              |
| The beat check stays red with the cable in place | **Send Realtime SysEx** is off on the unit, or the Control Center has another 5-pin input picked.                                   |
| Keys show "?"                                    | Quit the Stream Deck app completely and open it again.                                                                              |

The Control Center's Setup Assistant (tap the Status key) checks the port, the unit's replies
and preset select, and says what to change when a check stays red.

## Help and feedback

- Bugs and ideas: [open an issue](https://github.com/akorobko/riglight/issues/new/choose). Say
  which unit firmware, Stream Deck model, app version and operating system you use.
- Anything else: [support@ratio32.com](mailto:support@ratio32.com), or
  [Help on the website](https://ratio32.com/riglight/#help).
- Security problems: please report them privately, as [SECURITY.md](SECURITY.md) describes.

## Contributing

Pull requests are welcome. How to build Riglight, run it without a unit (a simulator and a
virtual deck in the browser) and test a change is in [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

Riglight is open source under the [MIT licence](LICENSE), © 2026 ratio32.com. The third-party
packages bundled into the plugin keep their own licences, listed in `THIRD-PARTY-NOTICES.txt`
inside it, and the Fira Sans Condensed font is under the
[SIL Open Font License](packages/render/fonts/OFL.txt).

## Trademarks

Riglight is made by [ratio32](https://ratio32.com) and is not affiliated with Fractal Audio
Systems or Elgato. "Fractal Audio", "Axe-Fx", "Axe-Edit", "Elgato" and "Stream Deck" are
trademarks of their respective owners.
