# Riglight

A Stream Deck plugin for the Fractal Audio Axe-Fx III: presets and scenes by name, block bypass
and channels, the tuner, tap tempo and the looper, with a layout for every Stream Deck model.
Change something on the unit or in Axe-Edit and the keys follow.

![The Perform page on a Stream Deck XL](docs/images/perform.png)

**[Website](https://ratio32.com/riglight/)** · **[Setup guide](docs/setup.md)** ·
[Changelog](CHANGELOG.md)

## What it does

- **Presets and scenes.** Names and numbers read from the unit, the active one lit. Preset up
  and down scroll while held and load only the preset you let go on.
- **Blocks.** Each block of the loaded preset in its type's colour, with its channel letter. A
  tap bypasses it; a hold opens its channels A to D on the whole deck. The Blocks page fills
  itself with the loaded preset's blocks in chain order, like a foot controller.
- **Tuner, tempo and looper.** Tap tempo with the BPM, the looper's record, play, overdub and
  undo, and the tuner. The live tuner note and the beat flash need a 5-pin MIDI cable as well as
  USB (see [Requirements](#requirements)).
- **Every Stream Deck.** A Riglight profile for the XL, the 15-key MK.2, the Mini, the Neo and
  the +, each with pages made for its size: Perform, Blocks, Scenes and Presets. Every key is also
  an action for your own profiles, and **Open Riglight** jumps to the Riglight profile from any of
  them.
- **The Control Center.** Settings in your browser, opened from the Status key: a Setup
  Assistant that checks the unit's MIDI settings by what actually arrives, a MIDI log, a layout
  builder and a settings backup. It runs inside the plugin and needs no account or internet
  connection.

| The block detail of Amp 1                                       | Perform on a 15-key Stream Deck                                         |
| --------------------------------------------------------------- | ----------------------------------------------------------------------- |
| ![Amp 1 with its channels A to D](docs/images/block-detail.png) | ![The Perform page on a 15-key Stream Deck](docs/images/perform-15.png) |

| Setup Assistant                                                                | Layout builder                                                              |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| ![The Setup Assistant with every check green](docs/images/setup-assistant.png) | ![The layout builder in the Control Center](docs/images/layout-builder.png) |

## Requirements

| What            | Version                                                                                                                 |
| --------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Stream Deck     | Any model with keys: XL, MK.2 (15 keys), Mini, Neo, +. Tested on the XL.                                                |
| Stream Deck app | 7.1 or later                                                                                                            |
| Computer        | macOS 13 or later, or Windows 10 or later (with Fractal Audio's USB driver). Tested on macOS; not tried on Windows yet. |
| Unit            | An Axe-Fx III connected by USB. Tested with firmware 33.01. The FM3 and FM9 are not supported yet.                      |
| Optional        | A 5-pin MIDI cable from the unit's MIDI Out to a MIDI interface, for the live tuner and the tempo beat.                 |

## Install

1. Connect the unit by USB.
2. Install Riglight from the Stream Deck Marketplace, or double-click a
   `Riglight-<version>.streamDeckPlugin` file.
3. Switch the deck to the **Riglight** profile. The Status key shows the Axe-Fx III with a green
   LIVE. [The setup guide](docs/setup.md) has the unit's settings and the 5-pin cable.

## Help

The [setup guide](docs/setup.md) ends with what to change when something does not work. For
anything else, see [Help on the website](https://ratio32.com/riglight/#help) or write to
[support@ratio32.com](mailto:support@ratio32.com). Please report
security problems privately, as [SECURITY.md](SECURITY.md) describes.

How to build Riglight, run it without a unit and test a change is in
[CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

Riglight is closed source: © 2026 ratio32.com, all rights reserved, under the terms in
[LICENSE](LICENSE). The third-party packages bundled into the plugin keep their own licences,
listed in `THIRD-PARTY-NOTICES.txt` inside it, and the Fira Sans Condensed font is under the
[SIL Open Font License](packages/render/fonts/OFL.txt).

## Trademarks

Riglight is made by [ratio32](https://ratio32.com) and is not affiliated with Fractal Audio
Systems or Elgato. "Fractal Audio", "Axe-Fx", "Axe-Edit", "Elgato" and "Stream Deck" are
trademarks of their respective owners.
