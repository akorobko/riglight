# Control Center

The plugin's settings page (docs/design/03-ux.md, Settings): a local web page in the browser,
served by a small HTTP + WebSocket server inside the plugin. Like the deck runtime, it knows
nothing of the Stream Deck SDK: the plugin (and the virtual deck) start the server with a
`ControlCenterHost` that gives it the `RigConnection`, the settings and the diagnostics. The
server, the access rules and the page's structure come from Faderlight.

| File                 | Contents                                                                    |
| -------------------- | --------------------------------------------------------------------------- |
| `src/server.ts`      | `ControlCenterServer`: one-time links, session cookie, page files, JSON-RPC |
| `src/protocol.ts`    | The JSON-RPC methods and the notifications of each live topic               |
| `src/diagnostics.ts` | MIDI log and connection report (`Diagnostics`, attached to a connection)    |
| `src/setup.ts`       | The Setup Assistant's checks, from the connection report                    |
| `src/select.ts`      | Try it: a preset select and back, to check the MIDI channel                 |
| `ui/`                | The page: Preact components, the JSON-RPC client, styles                    |
| `scripts/`           | `bundle.ts` (Rollup for browser code), `build-ui.ts` (the page's files)     |

## The page

A single-page app in Preact (`ui/`), bundled by Rollup into `app.js`, `app.css` and
`index.html`: `npm run plugin:build` writes them into the plugin folder, and the virtual deck
builds them in memory when it starts. The page loads nothing from elsewhere (the server's
`Content-Security-Policy` allows only its own origin).

| Section    | Shows                                                                                                     |
| ---------- | --------------------------------------------------------------------------------------------------------- |
| Connection | USB port, 5-pin MIDI input, MIDI channel, Updates; the Setup Assistant; the MIDI log; the unit's state    |
| Behaviour  | long press, how held keys repeat, when the block detail overlay closes by itself                          |
| Appearance | the theme, how often key images are drawn                                                                 |
| Layout     | the layout builder: the pages and keys of each model, drawn as the deck draws them                        |
| Backup     | all settings to a file (`riglight-settings.json`) and back (checked by the plugin), reset to the defaults |

The section is the address's fragment (`#connection`, `#behaviour`, `#appearance`, `#layout`, `#backup`),
so the plugin can open one directly: the Status key opens Connection. Edits go into a draft: a
bar at the bottom saves or discards them. When the plugin stops the page says so; a new link
from the Stream Deck opens it again.

## Layout builder

One tab per model (XL 8 x 4, 15 keys 5 x 3, Neo and + 4 x 2, Mini 3 x 2) and one per page. The
grid shows the page as the deck would draw it now, banks at their start (`layout.preview`, once
a second). Click a key to set what it is in the side column, drag a key onto another to swap
them, or drag a chip from the palette onto a key. Pages can be added (up to 12), renamed (20
characters), moved and deleted; page keys that go to a page by number follow it. The bottom-right
key stays the page key. Reset puts the model's built-in layout back.

The edits go into the draft like any other setting; saving stores the layout in the global
settings under its grid (`layouts["3x2"]`), and the deck follows at once, back on its first
page. A layout the same as the built-in one is not stored.

## Setup Assistant

It checks the unit's MIDI settings by what arrives, not by what the plugin sends. Each check
that fails says what to change, on the unit (Setup → MIDI/Remote) or here.

| Check                  | Green when                                                                                      |
| ---------------------- | ----------------------------------------------------------------------------------------------- |
| USB port found         | the unit's USB port is open, in and out                                                         |
| The unit answers       | a reply came (no reply for 6 s: fails, with what to try)                                        |
| Preset read            | the preset, its scenes and blocks have been read                                                |
| Preset select          | a Program Change loaded the preset (Try it loads the next one and goes back): else MIDI Channel |
| 5-pin input            | the input set here is on the computer and open (optional: USB alone works)                      |
| Realtime SysEx arrives | the tempo beat arrives on the 5-pin input; fails when it stops for 5 s (Send Realtime SysEx)    |
| Preset changes at once | a Program Change arrived on the 5-pin input after a front-panel preset change (Send MIDI PC)    |

## Access

The server listens on `127.0.0.1`, on a port the system picks, and only hands the page to a
browser that came through a link from the plugin:

1. `server.link(section)` makes a one-time token, valid for two minutes:
   `http://127.0.0.1:52123/?t=…#connection`.
2. Opening it swaps the token for a session cookie (`HttpOnly`, `SameSite=Strict`) and
   redirects to `/`, so the token leaves the address bar. Every other request needs the
   cookie; a used or expired link says to open the Control Center from the Stream Deck again.
3. Every request must name the server in its `Host` header (`127.0.0.1:<port>` or
   `localhost:<port>`), against DNS rebinding, and the WebSocket (`/rpc`) must come from the
   page itself (`Origin`), so other web pages in the same browser cannot use it.

## Protocol

JSON-RPC 2.0 over the WebSocket at `/rpc` (`src/protocol.ts` has the types):

| Method            | Does                                                                  |
| ----------------- | --------------------------------------------------------------------- |
| `hello`           | the plugin version, the settings, the defaults and built-in layouts   |
| `settings.save`   | checks, applies and stores global settings; returns them and problems |
| `settings.check`  | checks settings like a save (an imported file) without saving them    |
| `subscribe`       | follows topics (below); the first notification of each has it all     |
| `unsubscribe`     | stops following topics                                                |
| `unit.resync`     | reads everything from the unit again                                  |
| `setup.trySelect` | the Setup Assistant's Try it                                          |
| `packets.clear`   | empties the MIDI log                                                  |
| `layout.preview`  | key images of one page of a draft layout (tidied first)               |
| `layout.blocks`   | the loaded preset's blocks, for the builder's block choices           |

| Topic        | Notifications                                                                |
| ------------ | ---------------------------------------------------------------------------- |
| `settings`   | the global settings, whenever they change                                    |
| `connection` | the connection report and the Setup Assistant checks, once a second          |
| `packets`    | new MIDI log entries (the last 500 messages in both directions)              |
| `store`      | the store itself: every entry first, then what changed (the unit state view) |

## Diagnostics

`Diagnostics.attach(rig)` follows a `RigConnection`: every message in and out goes to the MIDI
log, named (`describe`): queries and their answers, commands, Program Change and bank select,
the tempo beat and the tuner from the 5-pin input. Polls are marked, so the page can hide them;
messages the client did not use (Axe-Edit sharing the port, late replies) are counted as
ignored. The report adds the ports, the reply times, the beats, tuner readings and program
changes on the 5-pin input, and the preset selects sent and confirmed.

## Tests

`test/server.test.ts` runs the server with a test host and talks to it like a browser (links,
cookies, `Host` and `Origin` headers, the WebSocket); `test/diagnostics.test.ts` runs the
diagnostics and the Setup Assistant against the simulator (a unit on another MIDI channel,
Send Realtime SysEx off, Axe-Edit). The page itself is tested in Chromium through the virtual
deck (`npm run e2e`), which saves screenshots to `renders/control-center/`.
