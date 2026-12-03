// The Control Center's JSON-RPC 2.0 protocol over its WebSocket (`/rpc`): the methods the page
// calls and the notifications the server pushes for the topics it subscribed to. Shared by the
// server (server.ts) and the page (ui/), so both sides agree on the shapes. Types only, apart
// from a few constants: the page must not pull Node code into its bundle.

import type { GlobalSettings, JsonObject, Layout } from '@riglight/deck';
import type { EntryState, Target } from '@riglight/model';
import type { ConnectionReport, PacketEntry } from './diagnostics.ts';
import type { SetupCheck } from './setup.ts';

export const RPC_PATH = '/rpc';

/** What can be followed live. */
export type Topic = 'settings' | 'connection' | 'packets' | 'store';

export const TOPICS: readonly Topic[] = ['settings', 'connection', 'packets', 'store'];

export interface HelloResult {
  /** The plugin's version. */
  readonly version: string;
  readonly settings: GlobalSettings;
  readonly defaults: GlobalSettings;
  /** The built-in layout of each deck size the layout builder offers, by size ("8x4"). */
  readonly builtInLayouts: Readonly<Record<string, Layout>>;
}

export interface PreviewResult {
  /** One image (a data URL) per key of the page, row by row. */
  readonly images: readonly string[];
}

export interface BlockChoice {
  readonly id: number;
  /** As the keys call it: "Amp 1". */
  readonly label: string;
}

/** The unit's blocks, for the Blocks section. */
export interface BlockListResult {
  /** The loaded preset's blocks in chain order. */
  readonly loaded: readonly BlockChoice[];
  /** Every block the unit has, by type ("Amp": Amp 1, Amp 2…). */
  readonly types: readonly { readonly name: string; readonly blocks: readonly BlockChoice[] }[];
}

export interface SaveResult {
  /** The settings as kept: checked, clamped and completed. */
  readonly settings: GlobalSettings;
  /** Fields that had no valid value, e.g. "gestures.longPressMs: 5 is below 200". */
  readonly problems: readonly string[];
}

/** A deck that shows Riglight Slots, and its keys that hold other actions instead. */
export interface DeckSlotsJson {
  readonly device: string;
  /** Its size, as the layouts are keyed ("8x4"). */
  readonly grid: string;
  /** Keys without a Riglight Slot, by index (row by row). */
  readonly missing: readonly number[];
}

export interface TrySelectResult {
  /** False when nothing was sent: the unit is not live. */
  readonly sent: boolean;
}

export interface StoreEntryJson {
  readonly key: string;
  readonly target: Target;
  readonly value: number | boolean | string;
  readonly state: EntryState;
}

export interface Methods {
  hello: { params: undefined; result: HelloResult };
  'settings.save': { params: { readonly settings: JsonObject }; result: SaveResult };
  /** Checks settings (an imported file, say) as a save would, without saving them. */
  'settings.check': { params: { readonly settings: JsonObject }; result: SaveResult };
  subscribe: { params: { readonly topics: readonly Topic[] }; result: null };
  unsubscribe: { params: { readonly topics: readonly Topic[] }; result: null };
  /** Reads everything from the unit again. */
  'unit.resync': { params: undefined; result: null };
  /** The Setup Assistant's preset select check: the next preset, then the loaded one again. */
  'setup.trySelect': { params: undefined; result: TrySelectResult };
  'packets.clear': { params: undefined; result: null };
  /** A page of a layout (the builder's draft) drawn as the deck would show it now. */
  'layout.preview': {
    params: { readonly layout: JsonObject; readonly page: number };
    result: PreviewResult;
  };
  /** The loaded preset's blocks in chain order, for the builder's block keys. */
  'layout.blocks': { params: undefined; result: { readonly blocks: readonly BlockChoice[] } };
  /** The loaded preset's blocks and every block the unit has. */
  'blocks.list': { params: undefined; result: BlockListResult };
  /**
   * Block keys drawn as the deck would show them now, with the names and colours of a draft
   * (`blocks`, as in the settings): one image per block ID.
   */
  'blocks.preview': {
    params: { readonly ids: readonly number[]; readonly blocks: JsonObject };
    result: PreviewResult;
  };
  /** The decks that show Riglight Slots now, with their keys that hold other actions. */
  'decks.list': { params: undefined; result: { readonly decks: readonly DeckSlotsJson[] } };
  /** Switches a deck to its Riglight profile; the app offers to add it when it is missing. */
  'decks.openRiglight': {
    params: { readonly device: string };
    result: { readonly opened: boolean };
  };
}

export type Method = keyof Methods;

export interface Notifications {
  settings: GlobalSettings;
  connection: { readonly report: ConnectionReport; readonly checks: readonly SetupCheck[] };
  /** reset: the entries replace what the page has (the first message, or after a clear). */
  packets: { readonly reset: boolean; readonly entries: readonly PacketEntry[] };
  /** reset: `set` is the whole store. */
  store: {
    readonly reset: boolean;
    readonly set: readonly StoreEntryJson[];
    readonly removed: readonly string[];
  };
}

export interface RpcRequest {
  readonly jsonrpc: '2.0';
  readonly id: number | string;
  readonly method: string;
  readonly params?: unknown;
}

export interface RpcResponse {
  readonly jsonrpc: '2.0';
  readonly id: number | string | null;
  readonly result?: unknown;
  readonly error?: { readonly code: number; readonly message: string };
}

export interface RpcNotification {
  readonly jsonrpc: '2.0';
  readonly method: string;
  readonly params: unknown;
}

/** JSON-RPC error codes. */
export const RPC_ERRORS = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  server: -32000,
} as const;
