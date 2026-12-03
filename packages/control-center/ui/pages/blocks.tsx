// Blocks (docs/design/03-ux.md, Settings): a name and a colour for any block the unit has, kept in
// the global settings by block ID, so every key that shows the block uses them: on every page,
// in every preset, in bank slots and the block detail overlay. The loaded preset's blocks come
// first, with live key images; below, every block by type, to find one that is not loaded.

import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { BlockLook, GlobalSettings, JsonObject } from '@riglight/deck';
import type { BlockChoice, BlockListResult } from '../../src/protocol.ts';
import type { PageProps } from '../app.tsx';
import { Button, Card, ColorPicker, Page, TextInput } from '../components.tsx';
import { useLive } from '../live.ts';
import type { Rpc } from '../rpc.ts';

/** The longest name (LABEL_MAX in packages/deck). */
const LABEL_MAX = 16;
/** How often the loaded preset's blocks and their key images are read again. */
const REFRESH_MS = 1000;

type Blocks = GlobalSettings['blocks'];

/** The blocks with one block's name and colour changed; an empty look drops the entry. */
function withLook(blocks: Blocks, id: number, look: BlockLook): Blocks {
  const rest = Object.fromEntries(Object.entries(blocks).filter(([k]) => k !== String(id)));
  const label = look.label?.slice(0, LABEL_MAX);
  const entry = {
    ...(label === undefined || label.trim() === '' ? {} : { label }),
    ...(look.color === undefined ? {} : { color: look.color }),
  };
  return Object.keys(entry).length === 0 ? rest : { ...rest, [String(id)]: entry };
}

export function BlocksPage(props: PageProps): JSX.Element {
  const state = useLive(props.settings.state);
  const list = useBlockList(props.rpc);
  const blocks = state?.draft.blocks ?? {};
  const images = useBlockImages(
    props.rpc,
    list.loaded.map((b) => b.id),
    blocks,
  );
  const [filter, setFilter] = useState('');
  if (!state) return <></>;
  const set = (id: number, look: BlockLook): void => {
    props.settings.edit((s) => ({ ...s, blocks: withLook(s.blocks, id, look) }));
  };
  const named = Object.keys(blocks).length;
  const query = filter.trim().toLowerCase();
  const matches = (b: BlockChoice): boolean =>
    query === '' ||
    b.label.toLowerCase().includes(query) ||
    (blocks[String(b.id)]?.label ?? '').toLowerCase().includes(query);
  return (
    <Page
      title="Blocks"
      intro="A name and a colour for any block, used by every key that shows it, on every page and in every preset. Leave them empty for the block’s own name and colour."
    >
      <Card
        title="In the loaded preset"
        id="loaded"
        wide
        actions={
          <Button
            kind="quiet"
            disabled={named === 0}
            onClick={() => {
              props.settings.edit((s) => ({ ...s, blocks: {} }));
            }}
          >
            Reset all blocks
          </Button>
        }
      >
        {list.loaded.length === 0 ? (
          <p class="muted">No preset is loaded yet, or the unit is not connected.</p>
        ) : (
          <div class="block-rows">
            {list.loaded.map((b, i) => (
              <BlockRow
                key={b.id}
                block={b}
                look={blocks[String(b.id)] ?? {}}
                image={images[i]}
                onChange={(look) => {
                  set(b.id, look);
                }}
              />
            ))}
          </div>
        )}
      </Card>
      <Card
        title="All blocks"
        id="all"
        wide
        actions={
          <input
            type="search"
            class="block-filter"
            aria-label="Find a block"
            placeholder="Find a block"
            value={filter}
            onInput={(e) => {
              setFilter(e.currentTarget.value);
            }}
          />
        }
      >
        <div class="block-types">
          {list.types.map((t) => {
            const shown = t.name.toLowerCase().includes(query)
              ? t.blocks
              : t.blocks.filter(matches);
            if (shown.length === 0) return null;
            const summary = t.blocks
              .map((b) => {
                const label = blocks[String(b.id)]?.label;
                return label === undefined ? b.label : `${b.label} “${label}”`;
              })
              .join(' · ');
            return (
              <details key={t.name} class="block-type" open={query !== ''}>
                <summary>
                  <strong>{t.name}</strong>
                  <span>{summary}</span>
                </summary>
                <div class="block-rows">
                  {shown.map((b) => (
                    <BlockRow
                      key={b.id}
                      block={b}
                      look={blocks[String(b.id)] ?? {}}
                      onChange={(look) => {
                        set(b.id, look);
                      }}
                    />
                  ))}
                </div>
              </details>
            );
          })}
        </div>
      </Card>
    </Page>
  );
}

function BlockRow(props: {
  readonly block: BlockChoice;
  readonly look: BlockLook;
  readonly image?: string | undefined;
  readonly onChange: (look: BlockLook) => void;
}): JSX.Element {
  const { block, look } = props;
  const custom = look.label !== undefined || look.color !== undefined;
  return (
    <div class={`block-row${props.image === undefined ? '' : ' with-image'}`} data-block={block.id}>
      {props.image !== undefined && <img src={props.image} alt="" width={64} height={64} />}
      <span class="block-name">{block.label}</span>
      <TextInput
        label={`Name of ${block.label}`}
        value={look.label ?? ''}
        placeholder={block.label}
        onChange={(v) => {
          props.onChange({ ...look, label: v.slice(0, LABEL_MAX) });
        }}
      />
      <ColorPicker
        label={`Colour of ${block.label}`}
        value={look.color}
        onChange={(color) => {
          props.onChange({ ...look, color });
        }}
      />
      <Button
        kind="quiet"
        disabled={!custom}
        title={`${block.label}’s own name and colour`}
        onClick={() => {
          props.onChange({});
        }}
      >
        Reset
      </Button>
    </div>
  );
}

const EMPTY_LIST: BlockListResult = { loaded: [], types: [] };

/** The loaded preset's blocks and every block of the unit, read again every second. */
function useBlockList(rpc: Rpc): BlockListResult {
  const [list, setList] = useState<BlockListResult>(EMPTY_LIST);
  useEffect(() => {
    let stopped = false;
    const load = (): void => {
      rpc
        .call('blocks.list')
        .then((r) => {
          if (!stopped) setList(r);
        })
        .catch(() => undefined);
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [rpc]);
  return list;
}

/** Key images of blocks with the draft's names and colours, drawn by the plugin. */
function useBlockImages(rpc: Rpc, ids: readonly number[], blocks: Blocks): readonly string[] {
  const [images, setImages] = useState<readonly string[]>([]);
  const key = JSON.stringify([ids, blocks]);
  useEffect(() => {
    if (ids.length === 0) return undefined;
    let stopped = false;
    const load = (): void => {
      rpc
        .call('blocks.preview', { ids, blocks: blocks as unknown as JsonObject })
        .then((r) => {
          if (!stopped) setImages(r.images);
        })
        .catch(() => undefined);
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [rpc, key]);
  return images;
}
