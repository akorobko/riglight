// Layout (docs/design/03-ux.md, Settings): what the Riglight Slots show, page by page, for each
// deck model, as a grid of live key images. Keys are dragged from the list on the right onto the
// grid, or picked there for the selected key; a key dragged onto another swaps with it. Below the
// grid: the page's name, order and the reset to the built-in layout. Everything is a draft until
// Save, like the other sections.

import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { BankRow, BlockRef, JsonObject, KeySpec, Layout } from '@riglight/deck';
import type { BlockChoice, DeckSlotsJson } from '../../src/protocol.ts';
import type { PageProps } from '../app.tsx';
import {
  Button,
  Card,
  ColorPicker,
  Field,
  Page,
  Select,
  TextInput,
  type Choice,
} from '../components.tsx';
import {
  addPage,
  clearPage,
  EMPTY_KEY,
  gridKey,
  isPageKeySlot,
  layoutIn,
  MAX_PAGES,
  movePage,
  removePage,
  renamePage,
  setHome,
  setKey,
  swapKeys,
  withLayout,
} from '../edits.ts';
import { useLive, useTopic } from '../live.ts';
import type { Rpc } from '../rpc.ts';

const DRAG_KEY = 'application/x-riglight-key';
const DRAG_CELL = 'application/x-riglight-cell';
/** How often the key images are drawn again (names, bypass, the tuner). */
const PREVIEW_MS = 1000;
/** The widest a key cell gets, in px (about the XL's in a wide window). */
const KEY_CELL_MAX = 140;

/** The deck models the builder offers (as LAYOUT_MODELS in packages/deck). */
const MODELS: readonly {
  readonly name: string;
  /** In a sentence: "3 keys on the XL". */
  readonly deck: string;
  readonly columns: number;
  readonly rows: number;
}[] = [
  { name: 'XL', deck: 'the XL', columns: 8, rows: 4 },
  { name: '15 keys', deck: 'the 15-key deck', columns: 5, rows: 3 },
  { name: 'Neo and +', deck: 'the Neo or +', columns: 4, rows: 2 },
  { name: 'Mini', deck: 'the Mini', columns: 3, rows: 2 },
];

export function LayoutPage(props: PageProps): JSX.Element {
  const state = useLive(props.settings.state);
  const [model, setModel] = useState(0);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<number | undefined>(0);
  const blocks = useBlocks(props.rpc);
  const m = MODELS[model] ?? MODELS[0];
  const key = m ? gridKey(m.columns, m.rows) : '8x4';
  const layout = state ? layoutIn(state.draft, state.builtInLayouts, key) : undefined;
  const shown = layout ? Math.min(page, layout.pages.length - 1) : 0;
  const images = usePreviews(props.rpc, layout, shown);
  const decks = useDecks(props.rpc);
  const outputs = useTopic(props.rpc, 'connection')?.report.ports.outputs ?? [];
  if (!state || !layout || !m) return <></>;
  const current = layout.pages[shown];
  if (!current) return <></>;
  const builtIn = state.builtInLayouts[key];
  const custom = state.draft.layouts[key] !== undefined;
  const change = (next: Layout | undefined): void => {
    props.settings.edit((d) => withLayout(d, key, next, builtIn));
  };
  const place = (index: number, spec: KeySpec): void => {
    change(setKey(layout, shown, index, spec));
  };
  const pageNames = layout.pages.map((p) => p.name);
  const spec = selected === undefined ? undefined : current.keys[selected];
  // A deck of this size that shows the Riglight profile with keys given other actions.
  const outside = decks.find((d) => d.grid === key && d.missing.length > 0);
  const missing = new Set(outside?.missing ?? []);

  return (
    <Page
      title="Layout"
      intro="What the Riglight Slots show, page by page, for each deck model. The keys are drawn live from the unit. Changes go to the deck when you save."
    >
      {outside && (
        <OutsideNote
          rpc={props.rpc}
          deck={outside}
          name={m.deck}
          pageKey={missing.has(layout.columns * layout.rows - 1)}
        />
      )}
      <div class="toolbar layout-bar">
        <div class="tabs" role="tablist" aria-label="Deck">
          {MODELS.map((x, i) => (
            <button
              key={x.name}
              type="button"
              role="tab"
              aria-selected={i === model}
              class={i === model ? 'tab on' : 'tab'}
              onClick={() => {
                setModel(i);
                setPage(0);
                setSelected(0);
              }}
            >
              {x.name} · {x.columns} × {x.rows}
            </button>
          ))}
        </div>
        <div class="tabs" role="tablist" aria-label="Pages">
          {layout.pages.map((p, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === shown}
              class={i === shown ? 'tab on' : 'tab'}
              onClick={() => {
                setPage(i);
              }}
            >
              {i === (layout.home ?? 0) ? `⌂ ${p.name}` : p.name}
            </button>
          ))}
          <Button
            kind="quiet"
            disabled={layout.pages.length >= MAX_PAGES}
            onClick={() => {
              change(addPage(layout, `Page ${String(layout.pages.length + 1)}`));
              setPage(layout.pages.length);
              setSelected(0);
            }}
          >
            + Add page
          </Button>
        </div>
      </div>
      <div class="builder">
        <div>
          <section class="card deck-card" aria-label={`Page ${current.name}`}>
            <div
              class="deck-grid"
              style={{
                gridTemplateColumns: `repeat(${String(layout.columns)}, minmax(0, 1fr))`,
                // Keys no bigger than on the XL: a Mini's 3 columns don't fill a wide window.
                maxWidth: `${String(layout.columns * KEY_CELL_MAX + (layout.columns - 1) * 10)}px`,
              }}
            >
              {current.keys.map((k, i) => (
                <KeyCell
                  key={i}
                  index={i}
                  spec={k}
                  image={images[i]}
                  label={keyLabel(k, pageNames, blocks)}
                  at={keyAt(i, layout.columns)}
                  fixed={isPageKeySlot(layout, i)}
                  outside={missing.has(i)}
                  selected={i === selected}
                  onSelect={() => {
                    setSelected(i);
                  }}
                  onClear={() => {
                    place(i, EMPTY_KEY);
                  }}
                  onDropKey={(dropped) => {
                    place(i, dropped);
                    setSelected(i);
                  }}
                  onDropCell={(from) => {
                    change(swapKeys(layout, shown, from, i));
                    setSelected(i);
                  }}
                />
              ))}
            </div>
          </section>
          <Card
            title="Page"
            id="page"
            actions={
              <>
                <Button
                  kind="quiet"
                  disabled={shown === 0}
                  onClick={() => {
                    change(movePage(layout, shown, shown - 1));
                    setPage(shown - 1);
                  }}
                >
                  ◀ Move left
                </Button>
                <Button
                  kind="quiet"
                  disabled={shown === layout.pages.length - 1}
                  onClick={() => {
                    change(movePage(layout, shown, shown + 1));
                    setPage(shown + 1);
                  }}
                >
                  Move right ▶
                </Button>
                <Button
                  kind="quiet"
                  onClick={() => {
                    change(clearPage(layout, shown));
                  }}
                >
                  Clear page
                </Button>
                <Button
                  kind="danger"
                  disabled={layout.pages.length <= 1}
                  onClick={() => {
                    change(removePage(layout, shown));
                    setPage(Math.max(0, shown - 1));
                  }}
                >
                  Delete page
                </Button>
              </>
            }
          >
            <div class="form">
              <Field label="Name" help="Shown on the page keys that go here.">
                <TextInput
                  value={current.name}
                  label="Page name"
                  onChange={(name) => {
                    change(renamePage(layout, shown, name.slice(0, 20)));
                  }}
                />
              </Field>
              <Field label="Home" help="The deck opens on it, and Home keys go to it.">
                <label class="check">
                  <input
                    type="checkbox"
                    checked={shown === (layout.home ?? 0)}
                    disabled={shown === (layout.home ?? 0)}
                    onChange={() => {
                      change(setHome(layout, shown));
                    }}
                  />{' '}
                  This is the Home page
                </label>
              </Field>
              {/* Not a <label>: a button inside one takes the label's text as its name. */}
              <div class="field">
                <span class="field-label">Built-in</span>
                <span class="field-control">
                  <Button
                    disabled={!custom}
                    onClick={() => {
                      change(undefined);
                      setPage(0);
                    }}
                  >
                    Reset the {m.name} to the built-in layout
                  </Button>
                </span>
                <span class="field-help">
                  {custom
                    ? 'Then Save puts it on the deck. '
                    : 'The deck already shows the built-in layout. '}
                  The layout fills only the keys that hold a Riglight Slot: a key you gave another
                  action in the Stream Deck app keeps that action. The page key stays bottom right
                  on every page, so you can always get back.
                </span>
              </div>
            </div>
          </Card>
        </div>
        <div class="side">
          <Card
            title={selected === undefined ? 'Key' : `Key ${keyAt(selected, layout.columns)}`}
            id="key"
          >
            {spec === undefined || selected === undefined ? (
              <p class="muted">Select a key on the grid.</p>
            ) : isPageKeySlot(layout, selected) ? (
              <p class="muted">
                The page key: a tap goes to the next page, a hold goes back a page (from the first
                page, it leaves the Riglight profile). It stays here on every page.
              </p>
            ) : (
              <KeySettings
                spec={spec}
                pages={pageNames}
                blocks={blocks}
                outputs={outputs}
                onChange={(next) => {
                  place(selected, next);
                }}
              />
            )}
          </Card>
          <Palette
            pages={pageNames}
            onPick={(picked) => {
              if (selected !== undefined) place(selected, picked);
            }}
          />
        </div>
      </div>
    </Page>
  );
}

/** The key images of a page, drawn by the plugin from the draft, again every second. */
function usePreviews(rpc: Rpc, layout: Layout | undefined, page: number): readonly string[] {
  const [images, setImages] = useState<readonly string[]>([]);
  const text = JSON.stringify(layout);
  useEffect(() => {
    if (layout === undefined) return undefined;
    let stopped = false;
    let busy = false;
    const load = async (): Promise<void> => {
      if (busy) return;
      busy = true;
      try {
        const r = await rpc.call('layout.preview', {
          layout: layout as unknown as JsonObject,
          page,
        });
        if (!stopped) setImages(r.images);
      } catch {
        // Not connected: keep the last images; the page says so at the top.
      } finally {
        busy = false;
      }
    };
    void load();
    const timer = setInterval(() => void load(), PREVIEW_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [rpc, text, page]);
  return images;
}

/** The decks that show the Riglight profile, and their keys without a slot, every 2 s. */
function useDecks(rpc: Rpc): readonly DeckSlotsJson[] {
  const [decks, setDecks] = useState<readonly DeckSlotsJson[]>([]);
  useEffect(() => {
    let stopped = false;
    const load = (): void => {
      rpc
        .call('decks.list')
        .then((r) => {
          if (!stopped) setDecks(r.decks);
        })
        .catch(() => undefined);
    };
    load();
    const timer = setInterval(load, 2000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [rpc]);
  return decks;
}

/**
 * Says which keys of a deck's Riglight profile hold other actions (put there in the Stream Deck
 * app), which a layout does not reach, and how to get slots or the whole profile back. A plugin
 * cannot change a profile itself, so both are steps for the user.
 */
function OutsideNote(props: {
  readonly rpc: Rpc;
  readonly deck: DeckSlotsJson;
  readonly name: string;
  readonly pageKey: boolean;
}): JSX.Element {
  const [help, setHelp] = useState<'slots' | 'profile' | undefined>(undefined);
  const [result, setResult] = useState<string | undefined>(undefined);
  const n = props.deck.missing.length;
  const toggle = (which: 'slots' | 'profile'): void => {
    setHelp(help === which ? undefined : which);
    setResult(undefined);
  };
  return (
    <section class="card outside-note" aria-label="Keys not in the layout">
      <div class="outside-row">
        <span class="outside-icon" aria-hidden="true">
          ⓘ
        </span>
        <p>
          <strong>
            {n === 1 ? '1 key' : `${String(n)} keys`} on {props.name}{' '}
            {n === 1 ? 'holds another action' : 'hold other actions'}
          </strong>
          <span class="muted">
            , so the layout doesn't reach {n === 1 ? 'it' : 'them'} (marked below).
            {props.pageKey ? ' That includes the page key, so this deck stays on one page.' : ''}
          </span>
        </p>
        <Button
          kind="quiet"
          onClick={() => {
            toggle('slots');
          }}
        >
          Put slots back…
        </Button>
        <Button
          kind="quiet"
          onClick={() => {
            toggle('profile');
          }}
        >
          Restore the whole profile…
        </Button>
      </div>
      {help === 'slots' && (
        <p class="outside-help">
          In the Stream Deck app, drag <strong>Riglight Slot</strong> from the Riglight actions onto
          each marked key. The marks go away as the slots arrive.
        </p>
      )}
      {help === 'profile' && (
        <div class="outside-help">
          <ol>
            <li>In the Stream Deck app, delete the Riglight profile of this deck.</li>
            <li>
              Press <strong>Add the Riglight profile</strong>: the app offers to install a fresh
              copy.
            </li>
          </ol>
          <Button
            onClick={() => {
              props.rpc
                .call('decks.openRiglight', { device: props.deck.device })
                .then((r) => {
                  setResult(
                    r.opened
                      ? 'Sent to the Stream Deck app.'
                      : 'Riglight has no profile for this deck.',
                  );
                })
                .catch(() => {
                  setResult('Not connected to the plugin.');
                });
            }}
          >
            Add the Riglight profile
          </Button>
          {result !== undefined && <span class="muted outside-result">{result}</span>}
        </div>
      )}
    </section>
  );
}

/** The loaded preset's blocks, again every few seconds (a preset loaded meanwhile). */
function useBlocks(rpc: Rpc): readonly BlockChoice[] {
  const [blocks, setBlocks] = useState<readonly BlockChoice[]>([]);
  useEffect(() => {
    let stopped = false;
    const load = (): void => {
      rpc
        .call('layout.blocks')
        .then((r) => {
          if (!stopped) setBlocks(r.blocks);
        })
        .catch(() => undefined);
    };
    load();
    const timer = setInterval(load, 3000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [rpc]);
  return blocks;
}

const keyAt = (i: number, columns: number): string =>
  `${String((i % columns) + 1)}, row ${String(Math.floor(i / columns) + 1)}`;

function KeyCell(props: {
  readonly index: number;
  readonly spec: KeySpec;
  readonly image: string | undefined;
  readonly label: string;
  readonly at: string;
  readonly fixed: boolean;
  /** The deck has another action on this key: the layout does not reach it. */
  readonly outside: boolean;
  readonly selected: boolean;
  readonly onSelect: () => void;
  readonly onClear: () => void;
  readonly onDropKey: (spec: KeySpec) => void;
  readonly onDropCell: (from: number) => void;
}): JSX.Element {
  const [over, setOver] = useState(false);
  const empty = props.spec.type === 'empty';
  return (
    <button
      type="button"
      class={`cell${props.selected ? ' selected' : ''}${over ? ' over' : ''}${empty ? ' empty' : ''}`}
      data-key={props.index}
      aria-label={`Key ${props.at}: ${props.label}${props.outside ? ' (not in layout)' : ''}`}
      aria-pressed={props.selected}
      draggable={!empty && !props.fixed}
      onClick={props.onSelect}
      onKeyDown={(e) => {
        if (!props.fixed && (e.key === 'Delete' || e.key === 'Backspace')) props.onClear();
      }}
      onDragStart={(e) => {
        e.dataTransfer?.setData(DRAG_CELL, String(props.index));
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={(e) => {
        if (props.fixed) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => {
        setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (props.fixed) return;
        const cell = e.dataTransfer?.getData(DRAG_CELL) ?? '';
        if (cell !== '') {
          props.onDropCell(Number(cell));
          return;
        }
        const spec = parseSpec(e.dataTransfer?.getData(DRAG_KEY));
        if (spec) props.onDropKey(spec);
      }}
    >
      <span class="cell-key">
        {empty ? (
          <span class="cell-plus" aria-hidden="true">
            +
          </span>
        ) : props.image !== undefined ? (
          <img src={props.image} alt="" draggable={false} />
        ) : null}
        {props.outside && <span class="cell-outside">Not in layout</span>}
      </span>
      <span class="cell-label">{empty ? ' ' : props.label}</span>
    </button>
  );
}

function parseSpec(text: string | undefined): KeySpec | undefined {
  if (text === undefined || text === '') return undefined;
  try {
    const v = JSON.parse(text) as { type?: unknown };
    return typeof v.type === 'string' ? (v as KeySpec) : undefined;
  } catch {
    return undefined;
  }
}

// --- what a key is ------------------------------------------------------------------------

const ROW_WORD: Readonly<Record<BankRow, string>> = {
  presets: 'Preset',
  blocks: 'Block',
  scenes: 'Scene',
};

const LOOPER: readonly Choice<Extract<KeySpec, { type: 'looper' }>['button']>[] = [
  { value: 'record', label: 'Record' },
  { value: 'play', label: 'Play' },
  { value: 'undo', label: 'Undo' },
  { value: 'once', label: 'Once' },
  { value: 'reverse', label: 'Reverse' },
  { value: 'half', label: 'Half speed' },
];

const preset3 = (n: number): string => String(n).padStart(3, '0');

function blockText(ref: BlockRef, blocks: readonly BlockChoice[]): string {
  if ('id' in ref) return blocks.find((b) => b.id === ref.id)?.label ?? `Block ${String(ref.id)}`;
  return `Block ${String(ref.chain + 1)}`;
}

/** What a key is, in a few words: under its image. */
export function keyLabel(
  spec: KeySpec,
  pages: readonly string[],
  blocks: readonly BlockChoice[],
): string {
  const base = baseLabel(spec, pages, blocks);
  const custom = hasCustom(spec) ? spec.label : undefined;
  return custom === undefined ? base : `${base}: “${custom}”`;
}

function baseLabel(
  spec: KeySpec,
  pages: readonly string[],
  blocks: readonly BlockChoice[],
): string {
  switch (spec.type) {
    case 'empty':
      return 'Empty';
    case 'preset':
      return spec.preset === undefined ? 'Loaded preset' : `Preset ${preset3(spec.preset)}`;
    case 'presetStep':
      return spec.direction === 'up' ? 'Preset up' : 'Preset down';
    case 'scene':
      return `Scene ${String(spec.n)}`;
    case 'block':
      return blockText(spec.block, blocks);
    case 'blockChannel':
      return `${blockText(spec.block, blocks)} channel${spec.channel === undefined ? '' : ` ${'ABCD'[spec.channel] ?? ''}`}`;
    case 'tuner':
      return 'Tuner';
    case 'tempo':
      return 'Tap tempo';
    case 'looper':
      return `Looper ${(LOOPER.find((l) => l.value === spec.button)?.label ?? spec.button).toLowerCase()}`;
    case 'status':
      return 'Status';
    case 'open':
      return 'Open Riglight';
    case 'midi':
      return `${spec.message === 'pc' ? 'PC' : 'CC'} ${String(spec.number)}${spec.message === 'toggle' ? ' toggle' : ''}, ch ${String(spec.channel)}`;
    case 'slot':
      return `${ROW_WORD[spec.row]} ${String(spec.n + 1)}`;
    case 'bank':
      return `${ROW_WORD[spec.row]}s bank`;
    case 'page':
      if (spec.to === undefined) return 'Page';
      if (spec.to === 'home') return 'Home';
      if (spec.to === 'previous') return 'Previous page';
      return `To ${pages[spec.to] ?? `page ${String(spec.to + 1)}`}`;
    case 'detail':
      return 'Block detail';
  }
}

// --- the list of keys to add --------------------------------------------------------------

interface PaletteItem {
  readonly label: string;
  readonly spec: KeySpec;
}

function paletteGroups(
  pages: readonly string[],
): readonly { readonly title: string; readonly items: readonly PaletteItem[] }[] {
  return [
    {
      title: 'Unit',
      items: [
        { label: 'Loaded preset', spec: { type: 'preset' } },
        { label: 'Preset', spec: { type: 'preset', preset: 0 } },
        { label: 'Preset up', spec: { type: 'presetStep', direction: 'up' } },
        { label: 'Preset down', spec: { type: 'presetStep', direction: 'down' } },
        { label: 'Scene', spec: { type: 'scene', n: 1 } },
        { label: 'Block', spec: { type: 'block', block: { chain: 0 } } },
        { label: 'Block channel', spec: { type: 'blockChannel', block: { chain: 0 } } },
        { label: 'Tuner', spec: { type: 'tuner' } },
        { label: 'Tap tempo', spec: { type: 'tempo' } },
        { label: 'Looper', spec: { type: 'looper', button: 'record' } },
        { label: 'Status', spec: { type: 'status' } },
      ],
    },
    {
      title: 'Other gear',
      items: [{ label: 'MIDI message', spec: MIDI_KEY }],
    },
    {
      title: 'Banks',
      items: [
        { label: 'Preset slot', spec: { type: 'slot', row: 'presets', n: 0 } },
        { label: 'Block slot', spec: { type: 'slot', row: 'blocks', n: 0 } },
        { label: 'Scene slot', spec: { type: 'slot', row: 'scenes', n: 0 } },
        { label: 'Presets bank key', spec: { type: 'bank', row: 'presets' } },
        { label: 'Blocks bank key', spec: { type: 'bank', row: 'blocks' } },
        { label: 'Scenes bank key', spec: { type: 'bank', row: 'scenes' } },
      ],
    },
    {
      title: 'Pages',
      items: [
        { label: 'Next page', spec: { type: 'page' } },
        { label: 'Previous page', spec: { type: 'page', to: 'previous' } },
        { label: 'Home', spec: { type: 'page', to: 'home' } },
        ...pages.map((name, to): PaletteItem => ({
          label: `To ${name}`,
          spec: { type: 'page', to },
        })),
        { label: 'Empty', spec: EMPTY_KEY },
      ],
    },
  ];
}

function Palette(props: {
  readonly pages: readonly string[];
  readonly onPick: (spec: KeySpec) => void;
}): JSX.Element {
  return (
    <aside class="card palette" aria-label="Keys to add">
      <div class="card-header">
        <h2>Keys</h2>
      </div>
      <p class="muted">
        Drag onto the grid, or click to put on the selected key. Drag one key onto another to swap
        them.
      </p>
      <div class="palette-list">
        {paletteGroups(props.pages).map((g) => (
          <section key={g.title} class="palette-group">
            <h3>{g.title}</h3>
            {g.items.map((item) => (
              <button
                key={item.label}
                type="button"
                class="chip"
                draggable
                title="Drag onto a key, or click to put it on the selected key"
                onDragStart={(e) => {
                  e.dataTransfer?.setData(DRAG_KEY, JSON.stringify(item.spec));
                  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
                }}
                onClick={() => {
                  props.onPick(item.spec);
                }}
              >
                {item.label}
              </button>
            ))}
          </section>
        ))}
      </div>
    </aside>
  );
}

// --- the selected key's settings ----------------------------------------------------------

type Kind = KeySpec['type'];

const KINDS: readonly Choice<Kind>[] = [
  { value: 'empty', label: 'Empty' },
  { value: 'slot', label: 'Bank slot (preset, block or scene)' },
  { value: 'bank', label: 'Bank key' },
  { value: 'preset', label: 'Preset' },
  { value: 'presetStep', label: 'Preset up / down' },
  { value: 'scene', label: 'Scene' },
  { value: 'block', label: 'Block' },
  { value: 'blockChannel', label: 'Block channel' },
  { value: 'tuner', label: 'Tuner' },
  { value: 'tempo', label: 'Tap tempo' },
  { value: 'looper', label: 'Looper' },
  { value: 'status', label: 'Status' },
  { value: 'page', label: 'Page key' },
  { value: 'midi', label: 'MIDI message' },
];

/** A new MIDI message key: program change 0 on channel 1, to the unit's port. */
const MIDI_KEY: KeySpec = {
  type: 'midi',
  channel: 1,
  message: 'pc',
  number: 0,
  value: 127,
  off: 0,
};

/** What a key becomes when its kind is picked. */
function specOfKind(kind: Kind): KeySpec {
  switch (kind) {
    case 'slot':
      return { type: 'slot', row: 'presets', n: 0 };
    case 'bank':
      return { type: 'bank', row: 'presets' };
    case 'preset':
      return { type: 'preset' };
    case 'presetStep':
      return { type: 'presetStep', direction: 'up' };
    case 'scene':
      return { type: 'scene', n: 1 };
    case 'block':
      return { type: 'block', block: { chain: 0 } };
    case 'blockChannel':
      return { type: 'blockChannel', block: { chain: 0 } };
    case 'looper':
      return { type: 'looper', button: 'record' };
    case 'tuner':
    case 'tempo':
    case 'status':
    case 'empty':
      return { type: kind };
    case 'page':
      return { type: 'page' };
    case 'midi':
      return MIDI_KEY;
    case 'open':
    case 'detail':
      return EMPTY_KEY;
  }
}

const ROWS: readonly Choice<BankRow>[] = [
  { value: 'presets', label: 'Presets' },
  { value: 'blocks', label: "The loaded preset's blocks" },
  { value: 'scenes', label: 'Scenes' },
];

const KIND_HELP: Partial<Record<Kind, string>> = {
  slot: 'Shows the next item of its bank: the slots of a row are numbered in reading order, and its bank key moves them on.',
  bank: 'Tap for the next bank, hold for the previous one. When everything fits, it shows one more item instead.',
  preset: 'Loads a preset and shows its name.',
  presetStep: 'Hold to scroll; the preset loads on release.',
  block: 'A tap bypasses or engages it, a hold opens its channels.',
  blockChannel: 'Picks one channel, or steps to the next one.',
  midi: 'Sends a MIDI message to other gear, or to the unit. A toggle shows what it last sent: Riglight can’t read the other gear.',
};

type MidiSpec = Extract<KeySpec, { type: 'midi' }>;

const SEVEN_BIT: readonly Choice<string>[] = Array.from({ length: 128 }, (_, i) => ({
  value: String(i),
  label: String(i),
}));

/** Where a MIDI message key sends, and what. */
function MidiFields(props: {
  readonly spec: MidiSpec;
  readonly outputs: readonly string[];
  readonly onChange: (spec: KeySpec) => void;
}): JSX.Element {
  const { spec, onChange } = props;
  const ports: Choice<string>[] = [
    { value: '', label: 'The unit (its own port)' },
    ...props.outputs.map((p) => ({ value: p, label: p })),
  ];
  if (spec.port !== undefined && !props.outputs.includes(spec.port)) {
    ports.push({ value: spec.port, label: `${spec.port} (not connected)` });
  }
  const number = (key: 'number' | 'value' | 'off', label: string, help?: string) => (
    <Field label={label} help={help}>
      <Select
        label={label}
        value={String(spec[key])}
        choices={SEVEN_BIT}
        onChange={(v) => {
          onChange({ ...spec, [key]: Number(v) });
        }}
      />
    </Field>
  );
  return (
    <>
      <Field label="Port" help="Any MIDI output this computer has.">
        <Select
          label="Port"
          value={spec.port ?? ''}
          choices={ports}
          onChange={(v) => {
            const rest = Object.fromEntries(Object.entries(spec).filter(([k]) => k !== 'port'));
            onChange((v === '' ? rest : { ...rest, port: v }) as KeySpec);
          }}
        />
      </Field>
      <Field label="Channel">
        <Select
          label="Channel"
          value={String(spec.channel)}
          choices={Array.from({ length: 16 }, (_, i) => ({
            value: String(i + 1),
            label: String(i + 1),
          }))}
          onChange={(v) => {
            onChange({ ...spec, channel: Number(v) });
          }}
        />
      </Field>
      <Field label="Message">
        <Select
          label="Message"
          value={spec.message}
          choices={[
            { value: 'pc', label: 'Program change' },
            { value: 'cc', label: 'Control change' },
            { value: 'toggle', label: 'Control change, on and off' },
          ]}
          onChange={(message) => {
            onChange({ ...spec, message });
          }}
        />
      </Field>
      {spec.message === 'pc'
        ? number(
            'number',
            'Program',
            'As it goes out: 0 to 127. Gear that counts from 1 shows one more.',
          )
        : number('number', 'Controller')}
      {spec.message === 'cc' && number('value', 'Value')}
      {spec.message === 'toggle' && (
        <>
          {number('value', 'On value')}
          {number('off', 'Off value')}
        </>
      )}
    </>
  );
}

function BlockFields(props: {
  readonly block: BlockRef;
  readonly blocks: readonly BlockChoice[];
  readonly onChange: (block: BlockRef) => void;
}): JSX.Element {
  const chain = 'chain' in props.block ? props.block.chain : undefined;
  const id = 'id' in props.block ? props.block.id : undefined;
  const places = Math.max(12, props.blocks.length);
  const fixed: Choice<string>[] = [
    { value: '', label: '— follow the place —' },
    ...props.blocks.map((b) => ({ value: String(b.id), label: b.label })),
  ];
  if (id !== undefined && !props.blocks.some((b) => b.id === id)) {
    fixed.push({ value: String(id), label: `Block ${String(id)} (not in this preset)` });
  }
  return (
    <>
      <Field label="Place" help="Whatever block is there in each preset (the Blocks page's order).">
        <Select
          label="Place"
          value={chain === undefined ? '' : String(chain)}
          choices={[
            ...(chain === undefined ? [{ value: '', label: '—' }] : []),
            ...Array.from({ length: places }, (_, i) => ({
              value: String(i),
              label: `${String(i + 1)} in the chain${props.blocks[i] ? ` (now ${props.blocks[i].label})` : ''}`,
            })),
          ]}
          onChange={(v) => {
            if (v !== '') props.onChange({ chain: Number(v) });
          }}
        />
      </Field>
      <Field label="Or always" help="Keeps that block on this key in every preset.">
        <Select
          label="Or always"
          value={id === undefined ? '' : String(id)}
          choices={fixed}
          onChange={(v) => {
            props.onChange(v === '' ? { chain: chain ?? 0 } : { id: Number(v) });
          }}
        />
      </Field>
    </>
  );
}

/** The longest custom name (LABEL_MAX in packages/deck). */
const LABEL_MAX = 16;

type CustomSpec = Extract<KeySpec, { type: 'preset' | 'scene' | 'midi' }>;

/**
 * Preset, scene and MIDI message keys take a name and colour of their own; blocks keep theirs
 * in Blocks.
 */
function hasCustom(spec: KeySpec): spec is CustomSpec {
  return spec.type === 'preset' || spec.type === 'scene' || spec.type === 'midi';
}

/** The key's name and colour of its own: a text box and a row of swatches. */
function CustomFields(props: {
  readonly spec: CustomSpec;
  readonly onChange: (spec: KeySpec) => void;
}): JSX.Element {
  const { spec, onChange } = props;
  const set = (key: 'label' | 'color', value: string | undefined): void => {
    const rest = Object.fromEntries(Object.entries(spec).filter(([k]) => k !== key));
    onChange((value === undefined ? rest : { ...rest, [key]: value }) as KeySpec);
  };
  return (
    <>
      <Field label="Key name" help="Shown on the key instead of its own name.">
        <TextInput
          label="Key name"
          value={spec.label ?? ''}
          placeholder="Its own name"
          onChange={(v) => {
            const t = v.slice(0, LABEL_MAX);
            set('label', t.trim() === '' ? undefined : t);
          }}
        />
      </Field>
      <div class="field">
        <span class="field-label">Key colour</span>
        <span class="field-control">
          <ColorPicker
            label="Key colour"
            value={spec.color}
            onChange={(color) => {
              set('color', color);
            }}
          />
        </span>
      </div>
    </>
  );
}

function KeySettings(props: {
  readonly spec: KeySpec;
  readonly pages: readonly string[];
  readonly blocks: readonly BlockChoice[];
  readonly outputs: readonly string[];
  readonly onChange: (spec: KeySpec) => void;
}): JSX.Element {
  const { spec } = props;
  // A change that keeps the kind of key keeps its name and colour.
  const onChange = (next: KeySpec): void => {
    if (hasCustom(spec) && next.type === spec.type) {
      const { label, color } = spec;
      props.onChange({
        ...(label === undefined ? {} : { label }),
        ...(color === undefined ? {} : { color }),
        ...next,
      });
    } else props.onChange(next);
  };
  const help = KIND_HELP[spec.type];
  return (
    <div class="form stacked">
      <Field label="Key" help={help}>
        <Select
          label="Key"
          value={spec.type}
          choices={KINDS}
          onChange={(kind) => {
            if (kind !== spec.type) onChange(specOfKind(kind));
          }}
        />
      </Field>
      {(spec.type === 'slot' || spec.type === 'bank') && (
        <Field label="Row">
          <Select
            label="Row"
            value={spec.row}
            choices={ROWS}
            onChange={(row) => {
              onChange(spec.type === 'slot' ? { ...spec, row } : { type: 'bank', row });
            }}
          />
        </Field>
      )}
      {spec.type === 'preset' && (
        <Field label="Preset" help="Names show on the key.">
          <Select
            label="Preset"
            value={spec.preset === undefined ? '' : String(spec.preset)}
            choices={[
              { value: '', label: 'The loaded preset' },
              ...Array.from({ length: 1024 }, (_, n) => ({ value: String(n), label: preset3(n) })),
            ]}
            onChange={(v) => {
              onChange(v === '' ? { type: 'preset' } : { type: 'preset', preset: Number(v) });
            }}
          />
        </Field>
      )}
      {spec.type === 'presetStep' && (
        <Field label="Direction">
          <Select
            label="Direction"
            value={spec.direction}
            choices={[
              { value: 'up', label: 'Up: the next preset' },
              { value: 'down', label: 'Down: the previous preset' },
            ]}
            onChange={(direction) => {
              onChange({ type: 'presetStep', direction });
            }}
          />
        </Field>
      )}
      {spec.type === 'scene' && (
        <Field label="Scene">
          <Select
            label="Scene"
            value={String(spec.n)}
            choices={Array.from({ length: 8 }, (_, i) => ({
              value: String(i + 1),
              label: `Scene ${String(i + 1)}`,
            }))}
            onChange={(v) => {
              onChange({ type: 'scene', n: Number(v) });
            }}
          />
        </Field>
      )}
      {(spec.type === 'block' || spec.type === 'blockChannel') && (
        <BlockFields
          block={spec.block}
          blocks={props.blocks}
          onChange={(block) => {
            onChange({ ...spec, block });
          }}
        />
      )}
      {spec.type === 'blockChannel' && (
        <Field label="Channel">
          <Select
            label="Channel"
            value={spec.channel === undefined ? '' : String(spec.channel)}
            choices={[
              { value: '', label: 'The next channel, each tap' },
              ...['A', 'B', 'C', 'D'].map((c, i) => ({ value: String(i), label: c })),
            ]}
            onChange={(v) => {
              onChange(
                v === ''
                  ? { type: 'blockChannel', block: spec.block }
                  : { type: 'blockChannel', block: spec.block, channel: Number(v) },
              );
            }}
          />
        </Field>
      )}
      {spec.type === 'looper' && (
        <Field label="Button">
          <Select
            label="Button"
            value={spec.button}
            choices={LOOPER}
            onChange={(button) => {
              onChange({ type: 'looper', button });
            }}
          />
        </Field>
      )}
      {spec.type === 'page' && (
        <Field
          label="Goes to"
          help={
            spec.to === undefined
              ? 'A hold goes back a page; from the first page it leaves the Riglight profile.'
              : undefined
          }
        >
          <Select
            label="Goes to"
            value={spec.to === undefined ? '' : String(spec.to)}
            choices={[
              { value: '', label: 'The next page' },
              { value: 'previous', label: 'The previous page' },
              { value: 'home', label: 'Home' },
              ...props.pages.map((name, i) => ({ value: String(i), label: name })),
            ]}
            onChange={(v) => {
              onChange(
                v === ''
                  ? { type: 'page' }
                  : v === 'home' || v === 'previous'
                    ? { type: 'page', to: v }
                    : { type: 'page', to: Number(v) },
              );
            }}
          />
        </Field>
      )}
      {spec.type === 'midi' && (
        <MidiFields spec={spec} outputs={props.outputs} onChange={onChange} />
      )}
      {hasCustom(spec) && <CustomFields spec={spec} onChange={props.onChange} />}
      {(spec.type === 'block' || spec.type === 'blockChannel') && (
        <p class="field-help">
          A block’s name and colour are the same on every key: set them in{' '}
          <a href="#blocks">Blocks</a>.
        </p>
      )}
    </div>
  );
}
