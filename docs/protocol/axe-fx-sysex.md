# Axe-Fx III SysEx protocol

Our own description of the MIDI protocol Riglight speaks with Fractal Audio units, derived from
the vendor's third-party document ("Axe-Fx III MIDI for 3rd Party Devices", revision 1.4,
firmware 1.13 or later; kept in the gitignored `docs/vendor/`) and from captures in
`fixtures/captures/`.

Every row says where it comes from:

- **doc**: the vendor document says so; no capture has confirmed it yet.
- **seen**: a capture shows it (the step id is named).
- **inferred**: neither says so; our guess, to be settled by the capture step named.

No capture exists yet (M0). The capture script `tools/capture/src/steps.ts` has a step for
every open question below.

## 1. Transport

| Fact                                                                                                                                               | Source                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| The unit is a class-compliant USB MIDI device on macOS; Windows needs Fractal's USB driver (installed with Fractal-Bot).                           | doc (Fractal wiki)                                         |
| It also has 5-pin MIDI In, Out and Thru jacks.                                                                                                     | doc                                                        |
| Port names: something with "Axe-Fx III" on both OSes. Riglight matches `axe-fx iii`, `fm3`, `fm9` anywhere in the name.                            | inferred, `check` and the meta record of every capture     |
| Requests and replies work over USB and 5-pin alike.                                                                                                | doc                                                        |
| Push data (tuner, tempo beat, section 4) goes **only** to the 5-pin MIDI Out jack, never to USB, and only with **Send Realtime SysEx** on.         | doc; `front-tuner`, `write-tuner`, `front-tempo` check USB |
| The unit handles MIDI on a separate USB processor, so traffic costs no DSP.                                                                        | doc (Fractal wiki)                                         |
| Whether another app (Axe-Edit III) can use the USB port at the same time. CoreMIDI allows several clients per port; classic Windows MIDI does not. | inferred, `editor-open`, `editor-open-query`               |
| Flooding the unit with MIDI while it boots has been reported to reset its global settings. Riglight stays quiet for 3 s after a port appears.      | inferred (forum report)                                    |

## 2. Framing

```
F0 00 01 74 <model> <function> <data ...> <checksum> F7
```

| Field         | Meaning                                                                     | Source                                                                              |
| ------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `00 01 74`    | Fractal Audio's manufacturer ID                                             | doc                                                                                 |
| model         | `10` Axe-Fx III; `11` FM3 and `12` FM9                                      | doc for `10`; inferred (community code) for `11`, `12`                              |
| checksum      | XOR of every byte from `F0` through the last data byte, `& 0x7F`            | doc ("XOR checksum"); the byte range is inferred from community code, `preset-name` |
| 14-bit values | two 7-bit bytes, least significant first (block IDs, preset numbers, tempo) | doc                                                                                 |
| Push messages | carry **no** checksum                                                       | doc                                                                                 |

`packages/midi/src/sysex.ts` implements this; its tests check the checksum against hand-worked
values.

## 3. Functions

`7F` (or `7F 7F` for 14-bit fields) in a set command turns it into a query. Scenes and channels
count from 0 (scene `00` is Scene 1, channel `00` is A).

| Fn   | Name                                         | Request data                                                                       | Reply data                                                                    | Source               | Capture step                         |
| ---- | -------------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | -------------------- | ------------------------------------ |
| `0A` | Block bypass                                 | `id id dd`: 0 engaged, 1 bypassed, `7F` query                                      | `id id dd`                                                                    | doc                  | `block-queries`, `write-bypass`      |
| `0B` | Block channel                                | `id id dd`: 0 to 3, `7F` query                                                     | `id id dd`                                                                    | doc                  | `block-queries`                      |
| `0C` | Scene                                        | `dd`: 0 to 7, `7F` query                                                           | `dd`                                                                          | doc                  | `scene`, `write-scene`               |
| `0D` | Preset name                                  | `nn nn` preset number, `7F 7F` current                                             | `nn nn` + 32 characters                                                       | doc                  | `preset-name`, `stored-preset-names` |
| `0E` | Scene name                                   | `dd` scene, `7F` current                                                           | `dd` + 32 characters                                                          | doc                  | `scene`, `scene-names`               |
| `0F` | Looper                                       | `dd` button: 0 record, 1 play, 2 undo, 3 once, 4 reverse, 5 half speed; `7F` query | `dd` state bits: 0 record, 1 play, 2 overdub, 3 once, 4 reverse, 5 half speed | doc                  | `looper`                             |
| `10` | Tap tempo                                    | none                                                                               | none                                                                          | doc                  | —                                    |
| `11` | Tuner on/off                                 | `dd`: 0 off, 1 on                                                                  | none                                                                          | doc                  | `write-tuner`                        |
| `13` | Status dump                                  | none                                                                               | 3 bytes per block in the current preset: `id id dd` (below)                   | doc                  | `status-dump`                        |
| `14` | Tempo                                        | `dd dd` BPM, `7F 7F` query                                                         | `dd dd`                                                                       | doc                  | `tempo`, `write-tempo`               |
| `08` | Firmware version (Axe-Fx II)                 | none                                                                               | unknown for the III                                                           | inferred, `firmware` |
| `64` | Error or acknowledgement seen by forum users | —                                                                                  | unknown                                                                       | inferred             |

Status dump packet byte `dd`: bit 0 bypassed; bits 1 to 3 the current channel; bits 4 to 6 the
number of channels the block has (doc).

Names are 32 ASCII characters padded with spaces (doc says "32 characters"; padding is
inferred, `preset-name`).

Whether a set command answers with the new value (an echo), or only a later query shows it, is
not in the document: `write-scene`, `write-bypass`, `write-tempo`.

### Preset select

Standard MIDI: bank select CC 0 with `preset >> 7`, then program change `preset & 0x7F`, on the
unit's MIDI channel. 1024 presets, numbered from 0. Source: inferred (the document says only
"PC, CC, etc."), `write-preset`.

## 4. Unsolicited messages

| Message                                            | Bytes                                                                                                          | When                    | Source                                                  |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------- |
| Tempo beat                                         | `F0 00 01 74 10 10 F7`                                                                                         | on every tempo downbeat | doc; 5-pin only                                         |
| Tuner                                              | `F0 00 01 74 10 11 nn ss cc F7`: note 0 to 11 (0 = C), string 0 to 5 (0 = low E), cents offset binary (63 = 0) | while the tuner is on   | doc; 5-pin only                                         |
| Front-panel preset, scene, bypass, channel changes | unknown                                                                                                        | —                       | inferred, `front-preset`, `front-scene`, `front-bypass` |
| Idle traffic (heartbeat, active sensing)           | unknown                                                                                                        | —                       | inferred, `idle`                                        |

## 5. Block IDs

Block IDs are the effect IDs of the document's appendix. Most block types have four instances
with consecutive IDs; amps are the "distortion" family and drives the "fuzz" family. Ranges
(first ID, count):

| Block               | IDs   | Block          | IDs     | Block           | IDs     |
| ------------------- | ----- | -------------- | ------- | --------------- | ------- |
| Control             | 2     | Wah            | 94–97   | Gate            | 146–149 |
| Tuner               | 35    | Formant        | 98–101  | Ring modulator  | 150–153 |
| IR capture          | 36    | Volume/pan     | 102–105 | Multiband comp  | 154–157 |
| Input 1–5 (5 = USB) | 37–41 | Tremolo/panner | 106–109 | Ten-tap delay   | 158–161 |
| Output 1–4          | 42–45 | Pitch          | 110–113 | Resonator       | 162–165 |
| Compressor          | 46–49 | Filter         | 114–117 | Looper          | 166–169 |
| Graphic EQ          | 50–53 | Drive          | 118–121 | Tone match      | 170–173 |
| Parametric EQ       | 54–57 | Enhancer       | 122–125 | RTA             | 174–177 |
| Amp                 | 58–61 | Mixer          | 126–129 | Plex delay      | 178–181 |
| Cab                 | 62–65 | Synth          | 130–133 | Feedback send   | 182–185 |
| Reverb              | 66–69 | Vocoder        | 134–137 | Feedback return | 186–189 |
| Delay               | 70–73 | Megatap delay  | 138–141 | MIDI block      | 190     |
| Multitap delay      | 74–77 | Crossover      | 142–145 | Multiplexer     | 191–194 |
| Chorus              | 78–81 |                |         | IR player       | 195–198 |
| Flanger             | 82–85 |                |         | Foot controller | 199     |
| Rotary              | 86–89 |                |         | Preset FC       | 200     |
| Phaser              | 90–93 |                |         |                 |         |

Source: doc. Which blocks the FM3 and FM9 have is a device-profile question (M1).

## 6. What this means for the adaptor

- **Sync on connect and on every preset change**: `0D 7F 7F`, `0C 7F`, `0E` for all eight scenes,
  `13`, `14 7F 7F`, `0F 7F`, one at a time, paced. That fills every key.
- **Preset browser**: `0D nn nn` for any number; a paced background sweep of 1024 presets.
- **Stale replies**: forum users report preset-name replies for presets already left when
  scrolling fast. Drop a reply that doesn't match the latest request.
- **USB only**: no tuner and no beat flash; tempo by polling `14`. **USB plus 5-pin**: tuner
  and beat from the 5-pin input, everything else over USB.
- **Push or poll** for front-panel changes waits for the first capture.
- **Not possible with this protocol**: block parameters (gain, mix), amp and cab model names.

## 7. Research questions

| Question                                               | Capture step                                                 | Answer         |
| ------------------------------------------------------ | ------------------------------------------------------------ | -------------- |
| Port names on macOS and Windows                        | meta record                                                  | open           |
| Idle traffic, heartbeat                                | `idle`                                                       | open           |
| Checksum byte range                                    | `preset-name`                                                | open           |
| Firmware query                                         | `firmware`                                                   | open           |
| Scene numbering, names of all scenes                   | `scene`, `scene-names`                                       | open           |
| Status dump size and bits on a real preset             | `status-dump`, `block-queries`                               | open           |
| Stored preset names, reply latency, burst behaviour    | `stored-preset-names`                                        | open           |
| Front-panel changes pushed or not                      | `front-preset`, `front-scene`, `front-bypass`, `front-tempo` | open           |
| Tuner data over USB                                    | `front-tuner`, `write-tuner`                                 | open (doc: no) |
| Do set commands echo                                   | `write-scene`, `write-bypass`, `write-tempo`                 | open           |
| PC + CC 0 preset select, traffic after a preset change | `write-preset`                                               | open           |
| Sharing the port with Axe-Edit III                     | `editor-open`, `editor-open-query`, `editor-close`           | open           |
