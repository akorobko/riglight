# Contributing to Riglight

Thanks for helping. Bug reports, hardware findings and pull requests are all welcome.

## Reporting a bug

Open an [issue](https://github.com/akorobko/riglight/issues/new/choose) with the bug report
form. The most useful things to include:

- Your unit and its firmware version, how it is connected (USB only, or USB plus 5-pin), deck
  model, Stream Deck app version and operating system.
- For a protocol problem, a capture from [tools/capture](tools/capture/README.md). Its `run`
  and `listen` commands mask computer names, user names and home folders; check an older file
  with `npm run capture -- redact <file>` first.

Please don't attach Fractal Audio or Elgato documents, tables or software.

## Other units

Riglight is built against an Axe-Fx III. If you have an FM3 or FM9, a run of the guided capture
(`npm run capture -- run`, about five minutes) tells us how it answers. It's the quickest way to
get it supported.

## Development

Requires Node.js 24 (see `.nvmrc`). No unit needed for the tests: they run against fakes.

```sh
npm ci
npm run check            # vendor guard, format, lint, typecheck, tests: must pass
npm run plugin:build     # the Stream Deck plugin into packages/plugin/com.ratio32.riglight.sdPlugin
npm run plugin:pack      # the release file dist/Riglight-<version>.streamDeckPlugin
npm run plugin:icons     # redraws the committed icons
npm run capture -- help  # the capture tool (needs the unit)
npm run sim              # a fake unit behind the dev bridge (packages/simulator/README.md)
```

To try a build on a real deck on macOS, run `npm run deck:reload`. It builds the plugin, links
it if `streamdeck list` doesn't show it, quits the Stream Deck app and waits until it has gone,
starts it and waits until it runs, then imports the XL profile (`-- --profile Riglight15` or
`Riglight6` for the other decks, `-- --no-profile` to skip it, `-- --bridge` for the simulator).
Each run imports the profile again, so delete the older copy in the app. By hand:
`npm run plugin:build`, then once
`npx streamdeck link packages/plugin/com.ratio32.riglight.sdPlugin`, and
`npx streamdeck restart com.ratio32.riglight` after each build. When a build adds, removes or
renames an action (the manifest's `Actions`), quit the Stream Deck app completely and open it
again instead: the app reads the action list only when it starts, and until then a key with a
new action shows "?" and "You're missing a plugin for this action". A profile imported while
the app did not know its actions keeps the "?" keys: delete it and import it again by opening
its `.streamDeckProfile` file from the plugin folder's `profiles/`. The plugin logs into the
plugin folder's `logs/`. Without the unit: `npm run sim` in one terminal and
`npm run plugin:build -- --bridge`; that build talks to the simulator until you build again
without the flag.

| Path                   | Contents                                                          |
| ---------------------- | ----------------------------------------------------------------- |
| `packages/midi`        | SysEx codec, port matching, the `MidiTransport` interface         |
| `packages/midi-native` | `MidiTransport` over the native MIDI addon (the only native code) |
| `packages/axefx`       | The adaptor: function table, connection state machine, polling    |
| `packages/model`       | The store and the device profiles                                 |
| `packages/simulator`   | A fake unit, the dev bridge server, `npm run sim`                 |
| `packages/plugin`      | The Stream Deck plugin (SDK wiring, manifest, build, pack)        |
| `tools/capture`        | Records real traffic into `fixtures/captures/`                    |
| `docs/design/`         | Design documents, starting with the README                        |
| `docs/protocol/`       | The SysEx protocol as the unit actually speaks it                 |

Fractal Audio reference documents are not in the repository; put local copies in `docs/vendor/`,
which git ignores.

## Making a change

The rules for the code are in [AGENTS.md](AGENTS.md). They're written for coding agents, and
they apply to people too. The ones that most often matter:

- Read [docs/design](docs/design/README.md) and
  [docs/protocol/axe-fx-sysex.md](docs/protocol/axe-fx-sysex.md) before changing behaviour.
- A protocol change updates the spec and adds decode and encode tests from a fixture.
- If you don't know how the hardware behaves, ask in the PR and add a step to
  `tools/capture/src/steps.ts`. Don't guess.
- Never commit Fractal Audio or Elgato material, and never use their names or artwork in
  product names, icons or identifiers.

One task per pull request, please. The PR template lists what to check. Every pull request
needs the maintainer's review before it merges.

## Releasing

Only the maintainer creates tags.

1. A PR sets the version in `packages/plugin/package.json` and the manifest, and adds the
   `## x.y.z` section to `CHANGELOG.md`. Merge it.
2. `git switch main && git pull`
3. `git tag vX.Y.Z && git push origin vX.Y.Z`
4. The Release workflow packs the plugin on Linux and opens a draft release with the file and
   the notes.
5. Install the draft's file on a real deck, check it, then **Edit → Publish release**.

## Licence

By contributing, you agree that your contribution is licensed under the project's
[licence](LICENSE).
