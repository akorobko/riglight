# Virtual deck

The Riglight keys on a web page, with a simulated Axe-Fx III in the same process: the deck
runtime, the Property Inspector and the Control Center exactly as the plugin runs them, without
a Stream Deck or a unit.

```sh
npm run deck                       # an XL on http://127.0.0.1:8080/
npm run deck -- --deck mini        # xl, 15, mini, neo or plus
npm run deck -- --profile own      # start on My page
npm run deck -- --no-din           # USB only: no tuner note, no beat
```

The page shows two profiles: **Riglight** (a Riglight Slot on every key, as the bundled
profile) and **My page** (standalone actions and Open Riglight, as a user would set them up).
Click a key to tap it, hold the mouse button to hold it. **Key settings** turns clicks into
selecting keys and shows the plugin's Property Inspector beside the deck. **Control Center**
opens it in a new tab; a tap on the Status key offers a link too.

The **Unit** field (and the terminal) takes the simulator's commands, as if someone used the
unit's front panel or its cable: `scene 3`, `preset 2`, `bypass 58`, `tuner on`, `unplug`,
`plug`, `restart`, `editor on` (Axe-Edit sharing the port), `realtime off`, `help`.

By default the unit's 5-pin MIDI Out is wired to a simulated interface (`USB MIDI Interface`)
with Send Realtime SysEx on, so Updates goes to Real time and the tuner shows the note.

## HTTP API

| Request                            | Does                                                          |
| ---------------------------------- | ------------------------------------------------------------- |
| `GET /events`                      | server-sent events: key images, profile switches, alerts      |
| `POST /api/key`                    | `{"id", "action": "down" \| "up"}`                            |
| `POST /api/profile`                | `{"profile": "riglight" \| "own"}`                            |
| `POST /api/unit`                   | `{"command": "scene 3"}`: a simulator command, and its answer |
| `GET /api/state`, `GET /api/views` | the keys and their images; what each key shows, as views      |
| `GET /api/control-center`          | a one-time link to the Control Center (`?section=`)           |

## Tests

`test/server.test.ts` (in `npm test`) drives the HTTP API. `npm run e2e` runs the browser tests
in `e2e/` with Playwright and saves screenshots to `renders/virtual-deck/`,
`renders/property-inspector/` and `renders/control-center/`. Where Playwright's own Chromium is
not installed, `PLAYWRIGHT_CHROMIUM=<path to chrome> npm run e2e` uses another.
