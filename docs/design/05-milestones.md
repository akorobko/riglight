# 05 — Milestones

Seven milestones, each ending at a gate the maintainer checks. 👤 marks the maintainer's steps
on the real unit, 15 minutes or less each. Small PRs, one task each; every PR says how to test
it.

## M0 Foundations

| Task | Acceptance |
|---|---|
| M0.1 Design pack | this folder, approved by the maintainer |
| M0.2 Repo scaffold | tooling copied from Faderlight, two workflows, AGENTS.md, templates; `npm run check` green |
| M0.3 Vendor docs | the vendor PDF in the Library's `vendor/fractal/` and the gitignored `docs/vendor/`; the vendor guard keeps it out of git |
| M0.4 MIDI spike | a plugin with one MIDI Spike key that opens the unit's USB port with `@julusian/midi`, asks for the state and logs all traffic; packed on Linux into one file with the macOS and Windows binaries |
| M0.5 Capture tool | `tools/capture` with `check`, `run`, `listen`, `summary`, `redact`; the guided script asks every open protocol question |
| 👤 M0.6 Spike on the Mac | install the packed file; the key shows the current preset; the log shows the replies |
| 👤 M0.7 First capture | `check`, then `run` with Axe-Edit closed and then open |
| M0.8 Protocol spec | docs/protocol/axe-fx-sysex.md updated from the capture: seen vs doc vs inferred |

**Gate:** plan approved; the spike loads on macOS; the first capture is in fixtures/captures/;
push vs poll answered.

## M1 Protocol core

SysEx codec completed with round-trip property tests; the transport interface plus a loopback;
`packages/axefx` with the function table, connection state machine, paced queue, preset-change
resync and stale-reply filter; the store with pending/confirmed; device profiles (Axe-Fx III
first, FM3/FM9 stubs).

**Gate:** decode/encode tests from every capture pass.

## M2 Simulator

A fake unit answering like the captures; tuner and tempo push scenarios; faults (unplug, boot
flood, slow replies); replay; conformance test; a dev-bridge transport so the real plugin can
run against `npm run sim`.

**Gate:** the conformance test replays every capture.

## M3 Rendering

Copy the render engine; preset, scene, block (block-type icons drawn in code), tuner, tempo,
looper and status keys at every model's key size (72, 96, 120 px); goldens and contact sheet;
the Test Images action (any deck) and the Render Test profile (XL). 👤 visual review on the
XL, and on a smaller deck if one is at hand, through the Test Images action.

**Gate:** contact sheet approved from the real deck.

## M4 Plugin

Copy gestures, FrameScheduler, settings, runtime, Slot layout with pages for every model (XL,
15-key, 6-key, Neo, +), including the Preset Blocks page filled from the loaded preset in chain
order; standalone actions; the Updates setting (Auto, Polling, Real time); the bundled profiles;
block detail overlay; boot test. The virtual deck moved to M5. 👤 hardware checkpoint 1: a
10-minute script on the Mac.

**Gate:** presets, scenes, bypass and tap tempo work on the real unit, and front-panel
changes show on the deck within 300 ms while polling (200 ms in Real time). The tuner moves to
the M5 checkpoint: it needs the 5-pin cable. Passed on the real XL, 2026-11-11.

## M5 Settings

Property Inspector; virtual deck; Control Center with port choice, Setup Assistant (Realtime SysEx and PC
checks), packet log, appearance, layout builder, backup. 👤 hardware checkpoint 2, with Axe-Edit
running alongside, an unplug/replug, and the tuner over the 5-pin cable.

**Gate:** the Setup Assistant guides a fresh setup to green.

In two pull requests. The first has the Property Inspector (with Updates on the Status key),
the Control Center's Connection (USB port, 5-pin input, MIDI channel, Updates, the Setup
Assistant with a Try it for the preset select, the MIDI log with Axe-Edit's traffic counted as
ignored, the unit state), Behaviour, Appearance and Backup, the virtual deck (`npm run deck`,
any model) with browser tests, the hold-strip label on block keys, and a fix found on the way:
blocks are read right after a scene change, not at the next poll. Hardware checkpoint 2 passed,
2026-11-11. The second has the layout builder: a Layout section with a tab per model and page,
the keys drawn live as the deck draws them, a key editor, a palette to drag from, pages to add,
rename, move and delete, and reset to the built-in layout; layouts stored per grid in the global
settings, which the deck follows at once.

## M6 Release

Pack and release workflow, README with screenshots, setup guide, SECURITY, notices, the
ratio32.com/riglight/ page (mockup first), the first GitHub release. Riglight ships through GitHub Releases only; it is not going to the
Stream Deck Marketplace (decided 2026-11-30).

**Gate:** the draft release installed on the real deck, then published.

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| The port can't be shared with Axe-Edit on Windows | users must close the editor | M0 capture; Windows MIDI Services; a release-port command; 5-pin fallback |
| Unsigned `.node` blocked on macOS or refused by the Marketplace review | no MIDI on macOS | M0 spike installed from a downloaded file; ask Elgato early |
| Front-panel changes not pushed | the deck shows stale state | slow poll of `0C` / `13` while live |
| Tuner and tempo push only over 5-pin | no live tuner or beat flash over USB alone | support USB-only and USB + 5-pin setups |
| Firmware differences (Mark I vs Mark II, FM3/FM9) | odd replies | firmware in every capture; device profiles |
