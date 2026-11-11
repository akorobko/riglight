# Axe-Fx III SysEx protocol

Our own description of the MIDI protocol Riglight speaks with Fractal Audio units, derived from
the vendor's third-party document ("Axe-Fx III MIDI for 3rd Party Devices", revision 1.4,
firmware 1.13 or later; kept in the gitignored `docs/vendor/`) and from captures in
`fixtures/captures/`.

Every row says where it comes from:

- **doc**: the vendor document says so; no capture has confirmed it yet.
- **seen**: a capture shows it (the step id is named).
- **inferred**: neither says so; our guess, to be settled by the capture step named.

Captures so far:

| File                                                 | Unit                       | Connection         | Notes                                                                                                                                             |
| ---------------------------------------------------- | -------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `axe-fx-iii-fw33.01-2026-11-11.jsonl`                | Axe-Fx III, firmware 33.01 | USB, macOS (arm64) | writes declined; Axe-Edit III opened and closed during the run                                                                                    |
| `axe-fx-iii-fw33.01-2026-11-11-send-pc-listen.jsonl` | Axe-Fx III, firmware 33.01 | USB, macOS (arm64) | 60 s `listen` with **Send MIDI PC** on (channel 1) and **Send Realtime SysEx** on, presets changed and tuner opened on the unit: nothing received |

The capture script `tools/capture/src/steps.ts` has a step for every question; section 7 lists
which are answered.

## 1. Transport

| Fact                                                                                                                                                                                                                                                                                                                                                                                 | Source                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| The unit is a class-compliant USB MIDI device on macOS; Windows needs Fractal's USB driver (installed with Fractal-Bot).                                                                                                                                                                                                                                                             | doc (Fractal wiki)                                                     |
| It also has 5-pin MIDI In, Out and Thru jacks.                                                                                                                                                                                                                                                                                                                                       | doc                                                                    |
| Port names on macOS: input and output are both `Axe-Fx III`. Riglight matches `axe-fx iii`, `fm3`, `fm9` anywhere in the name. Windows: not captured yet.                                                                                                                                                                                                                            | seen (meta record); Windows open                                       |
| Requests and replies work over USB; every documented query answered within 1 to 3 ms, also in a burst of 10 requests 20 ms apart.                                                                                                                                                                                                                                                    | seen, `preset-name` to `stored-preset-names`                           |
| Push data (tuner, tempo beat, section 4) goes **only** to the 5-pin MIDI Out jack, and only with **Send Realtime SysEx** on. Over USB nothing arrived while the tuner was open or tempo was tapped.                                                                                                                                                                                  | doc; seen for USB, `front-tuner`, `front-tempo`                        |
| The unit handles MIDI on a separate USB processor, so traffic costs no DSP.                                                                                                                                                                                                                                                                                                          | doc (Fractal wiki)                                                     |
| On macOS the USB port can be shared with Axe-Edit III: our queries were answered while the editor was connected. **Our input also receives every reply the unit sends to the editor** (its private function `01` traffic, about 110 messages per second while the editor is open, plus `08`, `47`, `64`). The adaptor must ignore what it didn't ask for. Windows: not captured yet. | seen, `editor-open`, `editor-open-query`, `editor-close`; Windows open |
| **Send MIDI PC** (Setup → MIDI/Remote: off, channel 1 to 16, omni) sends a Program Change when a preset loads, and Scene MIDI blocks and Control Switches send PC/CC, all to the 5-pin MIDI Out only. With Send MIDI PC on, nothing arrived over USB on a front-panel preset change.                                                                                                 | doc (Fractal wiki); seen for USB, `send-pc-listen` capture             |
| The unit sends nothing on its own while idle: no heartbeat, no active sensing. Liveness needs a poll.                                                                                                                                                                                                                                                                                | seen, `idle`                                                           |
| Flooding the unit with MIDI while it boots has been reported to reset its global settings. Riglight stays quiet for 3 s after a port appears.                                                                                                                                                                                                                                        | inferred (forum report)                                                |

## 2. Framing

```
F0 00 01 74 <model> <function> <data ...> <checksum> F7
```

| Field         | Meaning                                                                     | Source                                                                             |
| ------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `00 01 74`    | Fractal Audio's manufacturer ID                                             | doc                                                                                |
| model         | `10` Axe-Fx III; `11` FM3 and `12` FM9                                      | doc for `10`; inferred (community code) for `11`, `12`                             |
| checksum      | XOR of every byte from `F0` through the last data byte, `& 0x7F`            | doc; the byte range seen: every reply in `preset-name` to `after-front` checks out |
| 14-bit values | two 7-bit bytes, least significant first (block IDs, preset numbers, tempo) | doc                                                                                |
| Push messages | carry **no** checksum                                                       | doc                                                                                |

`packages/midi/src/sysex.ts` implements this; its tests check the checksum against hand-worked
values.

## 3. Functions

`7F` (or `7F 7F` for 14-bit fields) in a set command turns it into a query. Scenes and channels
count from 0 (scene `00` is Scene 1, channel `00` is A).

| Fn   | Name                                                                                                                       | Request data                                                                       | Reply data                                                                                                                                | Source                     | Capture step                         |
| ---- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- | ------------------------------------ |
| `0A` | Block bypass                                                                                                               | `id id dd`: 0 engaged, 1 bypassed, `7F` query                                      | `id id dd`                                                                                                                                | seen (query)               | `block-queries`; set: `write-bypass` |
| `0B` | Block channel                                                                                                              | `id id dd`: 0 to 3, `7F` query                                                     | `id id dd`                                                                                                                                | seen (query)               | `block-queries`                      |
| `0C` | Scene                                                                                                                      | `dd`: 0 to 7, `7F` query                                                           | `dd`, 0-based                                                                                                                             | seen (query)               | `scene`; set: `write-scene`          |
| `0D` | Preset name                                                                                                                | `nn nn` preset number, `7F 7F` current                                             | `nn nn` + 32 bytes of name                                                                                                                | seen, also by number       | `preset-name`, `stored-preset-names` |
| `0E` | Scene name                                                                                                                 | `dd` scene, `7F` current                                                           | `dd` + 32 bytes of name (`dd` is the scene number also for `7F`)                                                                          | seen, all eight by number  | `scene`, `scene-names`               |
| `0F` | Looper                                                                                                                     | `dd` button: 0 record, 1 play, 2 undo, 3 once, 4 reverse, 5 half speed; `7F` query | `dd` state bits: 0 record, 1 play, 2 overdub, 3 once, 4 reverse, 5 half speed                                                             | seen (query, idle = 00)    | `looper`                             |
| `10` | Tap tempo                                                                                                                  | none                                                                               | none                                                                                                                                      | doc                        | —                                    |
| `11` | Tuner on/off                                                                                                               | `dd`: 0 off, 1 on                                                                  | none                                                                                                                                      | doc                        | `write-tuner`                        |
| `13` | Status dump                                                                                                                | none                                                                               | 3 bytes per block in the current preset: `id id dd` (below)                                                                               | seen (21 blocks, 63 bytes) | `status-dump`                        |
| `14` | Tempo                                                                                                                      | `dd dd` BPM, `7F 7F` query                                                         | `dd dd`                                                                                                                                   | seen (query)               | `tempo`, `write-tempo`               |
| `08` | Firmware version (not in the document)                                                                                     | none                                                                               | `major minor` then 5 bytes not yet understood (`10 01 11 00 00` on 33.01), then a 32-byte build date (`Oct 31 2026 05:57:22`, NUL-padded) | seen                       | `firmware`                           |
| `64` | Not documented: `F0 00 01 74 10 64 00 00 71 F7` arrived when Axe-Edit connected (a reply to the editor)                    | —                                                                                  | `00 00`                                                                                                                                   | seen, meaning unknown      | `editor-open`                        |
| `47` | Not documented: arrived when Axe-Edit connected (a reply to the editor), 11 bytes                                          | —                                                                                  | —                                                                                                                                         | seen, meaning unknown      | `editor-open`                        |
| `01` | Fractal's private editor protocol (parameters, meters). Riglight doesn't use it, but sees the replies meant for the editor | —                                                                                  | —                                                                                                                                         | seen                       | `editor-open`                        |

Status dump packet byte `dd`: bit 0 bypassed; bits 1 to 3 the current channel; bits 4 to 6 the
number of channels the block has (doc; seen: `0x42` is engaged on channel B of 4, `0x10` engaged
with a single channel). The capture's 21 blocks agree with the per-block queries, include the
input and output blocks, and include ID 201, which is not in the document's appendix (newer
firmware has more block types). A front-panel channel change on the amp showed up in the next
dump (`after-front`).

Names are 32 bytes: the name, padded with spaces, and a NUL in the last byte, so at most 31
characters (seen, `preset-name`, `scene-names`). Names may contain `*`, `'`, `"`, `=`, `/` and
`\`.

Whether a set command answers with the new value (an echo), or only a later query shows it, is
not in the document: `write-scene`, `write-bypass`, `write-tempo`.

### Preset select

Standard MIDI: bank select CC 0 with `preset >> 7`, then program change `preset & 0x7F`, on the
unit's MIDI channel. 1024 presets, numbered from 0. Source: inferred (the document says only
"PC, CC, etc."); seen working on the unit over USB, channel 1, 2026-11-11.

The two are sent as two separate messages. The native MIDI library sends one message per call
and silently drops a non-SysEx buffer longer than 3 bytes on macOS and Windows, so the first
plugin build, which sent both in one buffer, never changed the preset (seen on the unit,
2026-11-11).

## 4. Unsolicited messages

| Message                                                      | Bytes                                                                                                          | When                    | Source                                                             |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------ |
| Tempo beat                                                   | `F0 00 01 74 10 10 F7`                                                                                         | on every tempo downbeat | doc; 5-pin only                                                    |
| Tuner                                                        | `F0 00 01 74 10 11 nn ss cc F7`: note 0 to 11 (0 = C), string 0 to 5 (0 = low E), cents offset binary (63 = 0) | while the tuner is on   | doc; 5-pin only                                                    |
| Front-panel preset, scene, bypass, channel and tempo changes | **nothing** over USB                                                                                           | —                       | seen, `front-preset`, `front-scene`, `front-bypass`, `front-tempo` |
| Idle traffic (heartbeat, active sensing)                     | nothing                                                                                                        | —                       | seen, `idle`                                                       |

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

Source: doc; IDs 37, 42 to 44, 46, 50, 53, 58, 59, 62, 63, 66, 71, 114, 118, 120, 166, 182, 186
and 200 seen in a status dump. ID 201 was seen too and is not in this table yet. Which blocks
the FM3 and FM9 have is a device-profile question (M1).

## 6. What this means for the adaptor

- **Poll, the unit pushes nothing over USB**, even with Send MIDI PC and Send Realtime SysEx on. Front-panel changes to the preset, scene, block
  bypass, channel and tempo are not announced, and there is no heartbeat. The adaptor polls:
  `0D 7F 7F` (preset), `0C 7F` (scene) and `13` (blocks) about every 250 ms while live, which costs
  under 1 % of the link at 1 to 3 ms per reply; `14` (tempo) and `0F` (looper) less often. A poll
  that goes unanswered three times marks the connection stale.
- **Sync on connect and on every preset change**: `08`, `0D 7F 7F`, `0C 7F`, `0E` for all eight
  scenes, `13`, `14 7F 7F`, `0F 7F`, one at a time. That fills every key.
- **Firmware** comes from `08`; record it in the device profile and the Status key.
- **Preset browser**: `0D nn nn` for any number answers in about a millisecond, so a paced
  background sweep of 1024 presets takes seconds.
- **Ignore other clients' traffic.** With Axe-Edit open, the input carries the replies meant for
  the editor (function `01` and others). Decode only the functions Riglight asked for, and match
  replies to the request in flight (which also handles the forum's stale preset replies).
- **USB only**: no tuner and no beat flash; tempo by polling `14`. **USB plus 5-pin**: tuner
  and beat from the 5-pin input, everything else over USB.
- **Not possible with this protocol**: block parameters (gain, mix), amp and cab model names.

`packages/axefx` implements this section; docs/design/02-architecture.md ("The adaptor as
built") lists its timings. The decode/encode tests read every capture: every message the unit
sent decodes and encodes back to the same bytes (`packages/midi/test/roundtrip.test.ts`), every
message the tools sent parses and encodes back (`packages/axefx/test/functions.test.ts`), and
every query finds its answer while the editor's replies are dropped.

`packages/simulator` answers like this spec: its conformance test replays every capture
(`packages/simulator/test/conformance.test.ts`), and its README lists the behaviours it takes
from the rows marked inferred (no echo on writes, preset select, scenes storing bypass and
channel, the boot period).

## 7. Research questions

| Question                                               | Capture step                                                 | Answer                                                                |
| ------------------------------------------------------ | ------------------------------------------------------------ | --------------------------------------------------------------------- |
| Port names on macOS                                    | meta record                                                  | `Axe-Fx III` in and out (fw 33.01 capture)                            |
| Port names on Windows                                  | meta record                                                  | open                                                                  |
| Idle traffic, heartbeat                                | `idle`                                                       | none                                                                  |
| Checksum byte range                                    | `preset-name`                                                | `F0` through the last data byte, as implemented                       |
| Firmware query                                         | `firmware`                                                   | `08` works: major, minor, build date                                  |
| Scene numbering, names of all scenes                   | `scene`, `scene-names`                                       | 0-based; all eight readable by number                                 |
| Status dump size and bits on a real preset             | `status-dump`, `block-queries`                               | as documented; 21 blocks, includes I/O blocks and ID 201              |
| Stored preset names, reply latency, burst behaviour    | `stored-preset-names`                                        | readable by number; 1 to 3 ms; a 20 ms-paced burst of 10 all answered |
| Front-panel changes pushed or not                      | `front-preset`, `front-scene`, `front-bypass`, `front-tempo` | not pushed over USB: poll                                             |
| Send MIDI PC or Send Realtime SysEx over USB           | `listen` with both on                                        | neither reaches USB (`send-pc-listen` capture): poll                  |
| Tuner data over USB                                    | `front-tuner`                                                | none over USB (`write-tuner` not run)                                 |
| Do set commands echo                                   | `write-scene`, `write-bypass`, `write-tempo`                 | open (writes declined in the first capture)                           |
| PC + CC 0 preset select, traffic after a preset change | `write-preset`                                               | open (writes declined)                                                |
| Sharing the port with Axe-Edit III on macOS            | `editor-open`, `editor-open-query`, `editor-close`           | works; we also receive the editor's replies                           |
| Sharing on Windows                                     | same steps                                                   | open                                                                  |
| Tuner and beat over 5-pin                              | a 5-pin capture with `--input`                               | open (needs the cable)                                                |
