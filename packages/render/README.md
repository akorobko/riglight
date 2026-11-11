# Render

Pure key renderers: a key's view model, a theme and a size in, an SVG string out. The plugin
sends the string to a key (`setImage` with `svgDataUrl(svg)`); tests rasterise it into golden
images. The engine (TrueType reader, text fitting, SVG subset, goldens, contact sheet) comes
from Faderlight; the key kinds are Riglight's own.

```ts
import { DARK, renderKey, svgDataUrl } from '@riglight/render';

const svg = renderKey(
  { kind: 'block', type: 'amp', label: 'Amp 1', bypassed: false, channel: 1, channels: 4 },
  DARK,
  96,
);
```

View models carry what a key shows, already decided: names, numbers, switch states, `pending`
and `offline` flags. Turning store state into a view model is the controllers' job (M4).

## Sizes and models

All keys are drawn on a 144 x 144 canvas inside a 14 px margin, and the whole 172 x 172 key is
scaled to `size`: **72** on the 15- and 6-key models and the Neo, **96** on an XL, **120** on
the Stream Deck +, and **144** for high-resolution images. Keys under 90 px use the theme's
`compactSmall` type for small text (24 px on the canvas, 12 px on a 72 px key) instead of 20 px,
which would be 10 px there. `renderKey(view, theme, size, keySize)` draws a key laid out for a
`keySize` key at `size` pixels (a 144 px PNG of a 72 px key).

Keycaps bend the edge of the display, so text and icons stay on the canvas (a test checks every
filled path) and the margin keeps the plain background. A state's colour goes on the `PAD`:
the canvas and 3 px of the margin, with round corners. Every key can be `offline` (grey,
hatched, values shown as `––`) and most can be `pending` (dashed frame along the pad: sent, not
confirmed).

## Keys

| `kind`         | Shows                                                                      | States                                                       |
| -------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `preset`       | number chip and name (one big line or two), or the number big without one  | loaded (blue pad), loading (pending), current, offline       |
| `presetStep`   | ▲ or ▼, the preset it goes to and its name                                 | held                                                         |
| `scene`        | "SCENE n" and the name, or the number big for a default name               | active (green pad), pending, offline                         |
| `block`        | block-type icon, lamp, name ("AMP 1"), channel chips A to D or the state   | engaged (category pad), bypassed, unknown, not in preset     |
| `blockChannel` | icon and name, the channel letter big, a dot per channel                   | pending, not in preset, offline                              |
| `tuner`        | note (with a drawn ♯), cents scale and needle, cents, string               | in tune (green pad), close (amber), far (red), off, no 5-pin |
| `tempo`        | BPM, a beat lamp with a 5-pin input                                        | on the beat (amber pad), pending, offline                    |
| `looper`       | one button: record, play, undo, once, reverse, half; the looper's activity | recording (red), overdub (amber), playing (green), modes     |
| `status`       | link dot and word, model, firmware, Polling or Real time                   | idle, probing, syncing, live (beat), stale                   |
| `bank`, `page` | navigation: the preset bank page, deck pages                               | at the end                                                   |

Block colours by category (`theme.blocks`): amp orange-red, drive amber, cab tan, dynamics lime,
EQ and filters green, modulation purple, pitch and synth pink, delay blue, reverb teal, looper
red, utility grey. `src/block-icons.ts` maps every block type of the device profiles
(`packages/model`) to one of 25 icons drawn in code; a type it doesn't know gets the generic
icon. Every state also has a shape (the lamp filled or outlined, chips filled or outlined, the
dashed frame), so colour is never the only cue. `test/cases.ts` has an example of each.

## Theme

`src/theme.ts` holds every token: colours per state and category, accents, the tuner's zones
(in tune within 3 cents, close within 15, the scale ±50), the type scale (20, 24, 36 and 52 px
on the canvas, 24 for small text on compact keys; the tuner note 80), the pending frame. `DARK` is the default,
`HIGH_CONTRAST` the high-contrast theme. Tests keep text at WCAG 4.5:1 or better on every
theme, including on every category's lit pad.

## Text

Keys draw text as outlines, not `<text>`, so the deck shows exactly the pixels the goldens show
whatever fonts a computer has, and text can be measured: `fitText` picks the largest allowed
size, narrows the letters down to 80 % before going smaller, and only then cuts with `…`.

The font is Fira Sans Condensed SemiBold and Bold (`fonts/`, SIL Open Font License 1.1, see
`fonts/OFL.txt`), the unmodified TrueType files Google Fonts distributes (version 4.203). It
covers Latin, Greek and Cyrillic; other scripts draw as boxes. It has no ♯, so the tuner draws
the sharp sign as a path. `src/font.ts` is a small TrueType reader (character map, advances,
outlines, GPOS pair kerning), so rendering has no dependencies. In Node the files load on first
use from `../fonts` next to the module (the plugin build copies them into the plugin folder);
elsewhere pass their bytes to `useFonts()`.

## SVG subset

Keys use `<svg>`, `<path>`, `<rect>`, `<circle>` and `<line>` with solid fills and strokes,
and path commands M, L, Q, C and Z only: no `<text>`, CSS, opacity, clip paths, masks,
gradients, filters, transforms or arcs, which some renderers (SVG Tiny) lack. Colours are mixed
in code instead. `test/svg-subset.test.ts` checks every case against this list.

## Goldens and the contact sheet

```sh
npm run render:goldens   # rewrites test/goldens/*.png and renders/contact-sheet.png
```

`test/goldens.test.ts` renders every case in `test/cases.ts` at 72, 96 and 144 px with
[resvg](https://github.com/linebender/resvg) (its WebAssembly build, so every platform produces
the same pixels) and compares it with the golden: a pixel differs when a channel is more than 16
off, and at most 0.05 % of pixels may differ. A mismatch writes the new render to
`renders/failures/` (gitignored). The same test checks that `renders/contact-sheet.png` is
current: all cases at 144 px, then mockup pages for an XL (96 px keys), a 15-key and a 6-key
deck (72 px keys), drawn at the device's key size.

After any renderer change, run `npm run render:goldens`, look at the contact sheet, commit the
images, and attach the sheet to the PR.

## On a real deck

A development build of the plugin has the **Test Images** action (`packages/plugin/src/debug.ts`)
and the **Riglight Render Test** profile, which puts it on every key of an XL. It shows the
contact sheet's pages key by key on any deck: first the mockup page for that model, then every
case, as many to a page as the deck has keys. Tap for the next page; hold a key for the PNG
resvg draws (the goldens) instead of the SVG the plugin sends, to compare the Stream Deck app's
SVG renderer with the goldens. On other models, drag Test Images onto the keys.

## Open questions

- **Tuner cents.** The vendor document gives the tuner's cents byte as "offset binary, 63 = 0"
  without a unit; the scale assumes the reading is in cents. A 5-pin capture settles it.
- **Stream Deck + and + XL key sizes.** 120 px for the + is the SDK's documented key image
  size; the + XL is drawn as a 72 px key until someone checks one.
- **The Stream Deck app's SVG renderer.** Dashed strokes, cubic curves and `rx` worked for
  Faderlight on an XL; the visual review through Test Images checks them for these keys and on
  the smaller models.
