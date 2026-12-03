// DeckRuntime: the keys on the decks, without the Stream Deck SDK. The plugin (or a test) tells
// it which keys appeared where and when they are pressed; it answers with images through a
// DeckHost. In between: each key's spec (what it is), its controller (what it shows and does),
// a gesture recogniser per key, and one frame scheduler for all images
// (docs/design/02-architecture.md). Riglight Slots get their spec from their deck's layout, by
// their coordinates and the page, banks and overlay their device shows now.

import { T } from '@riglight/model';
import { DARK, renderKey, svgDataUrl, THEMES, type KeyView, type Theme } from '@riglight/render';
import type { Clock } from '@riglight/midi';
import type { ActionKind } from './actions.ts';
import { hasBlock, presetChain } from './chain.ts';
import { controllerFor, type BankState, type KeyContext, type Navigator } from './controllers.ts';
import { detailKeyAt } from './detail.ts';
import { GestureRecogniser, type Gesture } from './gestures.ts';
import {
  changeBlockLook,
  changeGlobal,
  changeSetting,
  inspectorView,
  type InspectorValue,
  type InspectorView,
} from './inspector.ts';
import {
  bankSize,
  gridKey,
  hasBankKey,
  homeOf,
  keyAt,
  layoutFor,
  type Coordinates,
  type Layout,
} from './layout.ts';
import { SILENT, type Logger } from './log.ts';
import type { RigControl } from './rig.ts';
import { FrameScheduler, type FrameStats } from './scheduler.ts';
import { DEFAULT_SETTINGS, toJson, type GlobalSettings, type JsonObject } from './settings.ts';
import { EMPTY, specFromAction, type BankRow, type Direction, type KeySpec } from './specs.ts';

/** What the runtime needs from the app that shows the keys. */
export interface DeckHost {
  /** Shows an image (a data URL) on a key. */
  setImage(id: string, image: string): void;
  /** Shows the app's "did not work" mark on a key. */
  showAlert(id: string): void;
  /** Shows the app's "done" mark on a key. */
  showOk(id: string): void;
  /** Switches a device back to the profile it showed before the current one. */
  switchBack(device: string): void;
  /** Switches a device to its Riglight profile; false when there is none for its model. */
  openRiglight(device: string): boolean;
  /** Stores new global settings (the Status key switched Updates). */
  saveSettings(settings: JsonObject): void;
  /** Opens the Control Center on a section (the Status key's tap); absent: none to open. */
  openControlCenter?(section?: string): void;
}

/** A deck as the Stream Deck app describes it. */
export interface DeckGeometry {
  readonly columns: number;
  readonly rows: number;
  /** Key size in px on the device: 72, 96 (XL) or 120 (Stream Deck +). */
  readonly keySize: number;
}

/** A key that appeared on a deck. */
export interface KeyPlacement {
  /** The app's id for this instance of the action. */
  readonly id: string;
  /** The device it is on. */
  readonly device: string;
  readonly deck: DeckGeometry;
  readonly kind: ActionKind;
  /** Where it is; undefined inside a multi action. */
  readonly coordinates?: Coordinates | undefined;
  /** The action's own settings. */
  readonly settings: JsonObject;
}

/**
 * A device that shows Riglight Slots (the Riglight profile, as a rule) and which of its keys
 * hold something else: an action the user put there in the app, which a layout cannot reach.
 */
export interface DeckSlots {
  readonly device: string;
  readonly columns: number;
  readonly rows: number;
  /** Keys without a Riglight Slot, by index (row by row from the top left). */
  readonly missing: readonly number[];
}

/** Draws a view as an image; `keySize` is the key's size on its device. */
export type KeyRenderer = (
  view: KeyView,
  theme: Theme,
  size: number,
  keySize: number,
  id: string,
) => string;

const renderSvg: KeyRenderer = (view, theme, size, keySize) =>
  svgDataUrl(renderKey(view, theme, size, keySize));

export interface DeckRuntimeOptions {
  readonly rig: RigControl;
  readonly host: DeckHost;
  /** The clock the live data (tuner, beat) is stamped with. */
  readonly clock: Clock;
  readonly settings?: GlobalSettings;
  readonly log?: Logger;
  /** Image size in pixels (default 144, sharp on every model). */
  readonly imageSize?: number;
  /** Turns a view into an image (default: renderKey as an SVG data URL). */
  readonly render?: KeyRenderer;
}

/** Key size in px from the SDK's device type: the XL 96, the + 120, the others 72. */
export function keySizeOf(deviceType: number): number {
  // DeviceType in the SDK: 2 = Stream Deck XL, 7 = Stream Deck +.
  if (deviceType === 2) return 96;
  if (deviceType === 7) return 120;
  return 72;
}

interface DeckKey {
  placement: KeyPlacement;
  readonly gestures: GestureRecogniser;
  /** Controller state kept across gestures (the preset a held step key went to). */
  readonly memo: Record<string, unknown>;
  /** The spec of the press in progress (or the last one): gestures go to the key that was
   * pressed, even if the layout changed under the finger. */
  pressed: KeySpec | undefined;
  /** View and image last drawn, to skip rendering a view that did not change. */
  lastView: string | undefined;
  lastImage: string | undefined;
}

/** What a device's navigation needs from the runtime. */
interface DeviceHost {
  readonly clock: Clock;
  layout(): Layout;
  bank(page: number, row: BankRow, offsets: ReadonlyMap<string, number>): BankState | undefined;
  redraw(): void;
  /** The device shows Riglight Slots. */
  showsSlots(): boolean;
  switchBack(): void;
  openRiglight(): boolean;
  /** Closes the overlay after this long without a press; 0: never. */
  detailTimeoutMs(): number;
}

/** Navigation state of one device: the page it shows, its banks and the overlay. */
class DeckDevice implements Navigator {
  readonly id: string;
  page = 0;
  /** Bank offsets by page and row ("0/blocks"). */
  readonly offsets = new Map<string, number>();
  private readonly host: DeviceHost;
  private overlay: number | undefined;
  private timer: unknown;

  constructor(id: string, host: DeviceHost) {
    this.id = id;
    this.host = host;
  }

  get pages(): readonly string[] {
    return this.host.layout().pages.map((p) => p.name);
  }

  get home(): number {
    return homeOf(this.host.layout());
  }

  /** The Riglight profile came up on the device: it starts on the Home page, banks at the start. */
  opened(): void {
    this.closeDetail();
    this.page = this.home;
    this.offsets.clear();
  }

  get layout(): boolean {
    return this.host.showsSlots();
  }

  goToPage(index: number): void {
    if (index === this.page || index < 0 || index >= this.pages.length) return;
    this.page = index;
    this.host.redraw();
  }

  leave(): void {
    this.closeDetail();
    this.host.switchBack();
  }

  openRiglight(): boolean {
    return this.host.openRiglight();
  }

  bank(row: BankRow): BankState | undefined {
    return this.host.bank(this.page, row, this.offsets);
  }

  moveBank(row: BankRow, direction: Direction): void {
    const b = this.bank(row);
    if (!b || b.total <= b.size) return;
    const last = Math.floor((b.total - 1) / b.size) * b.size;
    const offset =
      direction === 'next'
        ? b.offset >= last
          ? 0
          : b.offset + b.size
        : b.offset <= 0
          ? last
          : b.offset - b.size;
    this.offsets.set(`${String(this.page)}/${row}`, offset);
    this.host.redraw();
  }

  /** The loaded preset changed: block banks start again. */
  resetBlocks(): void {
    for (const key of [...this.offsets.keys()]) {
      if (key.endsWith('/blocks')) this.offsets.delete(key);
    }
  }

  /** The layout changed (another deck size): the first page, banks at their start. */
  relayout(): void {
    this.page = Math.min(this.page, Math.max(0, this.pages.length - 1));
    this.offsets.clear();
  }

  openDetail(block: number): boolean {
    if (!this.host.showsSlots()) return false;
    this.overlay = block;
    this.touch();
    this.host.redraw();
    return true;
  }

  detail(): number | undefined {
    return this.overlay;
  }

  closeDetail(): void {
    if (this.overlay === undefined) return;
    this.overlay = undefined;
    this.host.clock.clearTimeout(this.timer);
    this.timer = undefined;
    this.host.redraw();
  }

  /** A key of the device was pressed: the overlay stays open a while longer. */
  touch(): void {
    this.host.clock.clearTimeout(this.timer);
    this.timer = undefined;
    const ms = this.host.detailTimeoutMs();
    if (this.overlay === undefined || ms <= 0) return;
    this.timer = this.host.clock.setTimeout(() => {
      this.timer = undefined;
      this.closeDetail();
    }, ms);
  }

  dispose(): void {
    this.host.clock.clearTimeout(this.timer);
    this.timer = undefined;
  }
}

/** A black key. */
export function blankImage(): string {
  return svgDataUrl(
    '<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" fill="#000000"/></svg>',
  );
}

export class DeckRuntime {
  private readonly rig: RigControl;
  private readonly host: DeckHost;
  private readonly clock: Clock;
  private readonly log: Logger;
  private readonly imageSize: number;
  private readonly render: KeyRenderer;
  private readonly blank = blankImage();
  private settings: GlobalSettings;
  private scheduler: FrameScheduler;
  private readonly keys = new Map<string, DeckKey>();
  /** What MIDI message toggles last sent (controllers.ts, toggleId). */
  private readonly toggles = new Map<string, boolean>();
  private readonly devices = new Map<string, DeckDevice>();
  /** Deck geometry by device, from its keys. */
  private readonly geometry = new Map<string, DeckGeometry>();
  /** The loaded preset's chain, until the store changes. */
  private chain: number[] | undefined;
  /** The preset the block banks were laid out for. */
  private preset: number | undefined;
  private readonly unsubscribe: () => void;

  constructor(options: DeckRuntimeOptions) {
    this.rig = options.rig;
    this.host = options.host;
    this.clock = options.clock;
    this.log = options.log ?? SILENT;
    this.imageSize = options.imageSize ?? 144;
    this.render = options.render ?? renderSvg;
    this.settings = options.settings ?? DEFAULT_SETTINGS;
    this.scheduler = this.makeScheduler();
    // Any change may show on any key (a name, a bypass, the connection): draw them all again.
    // The scheduler coalesces this per key, and images that did not change are not sent.
    this.unsubscribe = this.rig.subscribe(() => {
      this.storeChanged();
    });
  }

  /** Counters of the frame scheduler since the last configure(). */
  get frames(): FrameStats {
    return this.scheduler.stats;
  }

  // --- keys ---------------------------------------------------------------------------------

  appear(placement: KeyPlacement): void {
    this.disappear(placement.id);
    const known = this.geometry.get(placement.device);
    this.geometry.set(placement.device, placement.deck);
    if (known && (known.columns !== placement.deck.columns || known.rows !== placement.deck.rows))
      this.devices.get(placement.device)?.relayout();
    // The first Riglight Slot on a device: the Riglight profile opened there.
    if (placement.kind === 'slot' && !this.hasSlots(placement.device)) {
      this.device(placement.device).opened();
    }
    const key: DeckKey = {
      placement,
      gestures: new GestureRecogniser((g) => {
        this.onGesture(key, g);
      }, this.clock),
      memo: {},
      pressed: undefined,
      lastView: undefined,
      lastImage: undefined,
    };
    this.keys.set(placement.id, key);
    this.addFrames(key);
  }

  disappear(id: string): void {
    const key = this.keys.get(id);
    if (!key) return;
    key.gestures.cancel();
    this.keys.delete(id);
    this.scheduler.remove(id);
  }

  /** The action's own settings changed (in its Property Inspector, or the profile). */
  settingsChanged(id: string, settings: JsonObject): void {
    const key = this.keys.get(id);
    if (!key) return;
    key.placement = { ...key.placement, settings };
    this.scheduler.invalidate(id);
  }

  /** What the key's Property Inspector shows now, or undefined for a key that is not here. */
  inspect(id: string): InspectorView | undefined {
    const key = this.keys.get(id);
    if (!key) return undefined;
    const { kind, settings } = key.placement;
    return inspectorView({
      kind,
      settings,
      rig: this.rig,
      global: this.settings,
      slot: kind === 'slot' ? this.slotSpec(key) : undefined,
      pages: this.layoutOf(key.placement.device).pages.map((p) => p.name),
    });
  }

  /**
   * One change from the key's Property Inspector: the key follows at once. Returns the
   * action's settings for the host to store (unchanged when the change was to the global
   * settings, which the runtime stores itself), or undefined when the change was refused.
   */
  changeSetting(id: string, name: string, value: InspectorValue): JsonObject | undefined {
    const key = this.keys.get(id);
    if (!key) return undefined;
    const { kind, settings } = key.placement;
    const global =
      changeBlockLook(kind, settings, this.rig, this.settings, name, value) ??
      changeGlobal(kind, this.settings, name, value);
    if (global) {
      this.configure(global);
      this.host.saveSettings(toJson(global));
      return key.placement.settings;
    }
    const next = changeSetting(key.placement.kind, key.placement.settings, name, value);
    if (next) this.settingsChanged(id, next);
    return next;
  }

  down(id: string): void {
    const key = this.keys.get(id);
    if (!key) return;
    if (key.gestures.idle) {
      // A new gesture: it belongs to what the key is now.
      const spec = this.specOf(key);
      key.pressed = spec;
      key.gestures.configure(controllerFor(spec).options(spec, this.context(key)));
    }
    key.gestures.down();
  }

  up(id: string): void {
    this.keys.get(id)?.gestures.up();
  }

  /** New global settings: timings apply from the next press, everything else now. */
  configure(settings: GlobalSettings): void {
    const frames = JSON.stringify(settings.frames) !== JSON.stringify(this.settings.frames);
    const layouts = JSON.stringify(settings.layouts) !== JSON.stringify(this.settings.layouts);
    this.settings = settings;
    // Another layout: each deck goes back to its first page that still exists, banks at the start.
    if (layouts) for (const d of this.devices.values()) d.relayout();
    if (frames) {
      this.scheduler.dispose();
      this.scheduler = this.makeScheduler();
      for (const key of this.keys.values()) this.addFrames(key);
    } else {
      this.scheduler.invalidateAll();
    }
  }

  /**
   * A page of a layout as a deck of this size would show it now, with its banks at the start
   * (the layout builder's live preview): one image per key, row by row.
   */
  preview(layout: Layout, page: number, keySize: number): string[] {
    const d = new DeckDevice('preview', {
      clock: this.clock,
      layout: () => layout,
      bank: (p, row, offsets) => this.bankIn(layout, p, row, offsets),
      redraw: () => undefined,
      showsSlots: () => true,
      switchBack: () => undefined,
      openRiglight: () => false,
      detailTimeoutMs: () => 0,
    });
    d.page = Math.max(0, Math.min(page, layout.pages.length - 1));
    const keys = layout.pages[d.page]?.keys ?? [];
    const theme = THEMES[this.settings.theme] ?? DARK;
    return keys.map((k, i) => {
      const id = `preview:${String(i)}`;
      try {
        const spec = this.resolve(k, d);
        const view = controllerFor(spec).view(spec, this.contextFor(id, d, false, {}));
        return view === undefined
          ? this.blank
          : this.render(view, theme, this.imageSize, keySize, id);
      } catch (error) {
        this.log.error(`preview of key ${String(i)} failed:`, error);
        return this.blank;
      }
    });
  }

  /**
   * Block keys as the deck would show them now, each with the names and colours of `blocks`
   * (the Blocks section's draft) instead of the saved ones: one image per block ID.
   */
  previewBlocks(
    ids: readonly number[],
    blocks: GlobalSettings['blocks'],
    keySize: number,
  ): string[] {
    const saved = this.settings;
    this.settings = { ...saved, blocks };
    try {
      const layout: Layout = {
        columns: ids.length,
        rows: 1,
        pages: [
          { name: 'Blocks', keys: ids.map((id): KeySpec => ({ type: 'block', block: { id } })) },
        ],
      };
      return this.preview(layout, 0, keySize);
    } finally {
      this.settings = saved;
    }
  }

  dispose(): void {
    for (const d of this.devices.values()) d.dispose();
    this.unsubscribe();
    this.scheduler.dispose();
    for (const key of this.keys.values()) key.gestures.cancel();
    this.keys.clear();
  }

  /** The page a device shows, from 0, and whether the block detail overlay is open. */
  private hasSlots(device: string): boolean {
    for (const key of this.keys.values()) {
      if (key.placement.device === device && key.placement.kind === 'slot') return true;
    }
    return false;
  }

  /** The devices that show Riglight Slots now, and the keys on them that have none. */
  decks(): DeckSlots[] {
    const slots = new Map<string, { deck: DeckGeometry; at: Set<number> }>();
    for (const { placement: p } of this.keys.values()) {
      if (p.kind !== 'slot' || p.coordinates === undefined) continue;
      const d = slots.get(p.device) ?? { deck: p.deck, at: new Set<number>() };
      d.at.add(p.coordinates.row * p.deck.columns + p.coordinates.column);
      slots.set(p.device, d);
    }
    return [...slots].map(([device, { deck, at }]) => ({
      device,
      columns: deck.columns,
      rows: deck.rows,
      missing: Array.from({ length: deck.columns * deck.rows }, (_, i) => i).filter(
        (i) => !at.has(i),
      ),
    }));
  }

  pageOf(device: string): { page: number; name: string; detail: number | undefined } {
    const d = this.device(device);
    return { page: d.page, name: d.pages[d.page] ?? '', detail: d.detail() };
  }

  /** What a key shows now (for tests and the virtual deck); undefined: blank. */
  viewOf(id: string): KeyView | undefined {
    const key = this.keys.get(id);
    if (!key) return undefined;
    const spec = this.specOf(key);
    return controllerFor(spec).view(spec, this.context(key));
  }

  /** What a key is now (for tests). */
  specAt(id: string): KeySpec | undefined {
    const key = this.keys.get(id);
    return key && this.specOf(key);
  }

  // --- navigation ---------------------------------------------------------------------------

  private layoutOf(device: string): Layout {
    const g = this.geometry.get(device);
    return this.layoutForSize(g?.columns ?? 8, g?.rows ?? 4);
  }

  /** The layout a deck of this size uses: the one made in the layout builder, or the built-in. */
  layoutForSize(columns: number, rows: number): Layout {
    return this.settings.layouts[gridKey(columns, rows)] ?? layoutFor(columns, rows);
  }

  private device(id: string): DeckDevice {
    let d = this.devices.get(id);
    if (!d) {
      d = new DeckDevice(id, {
        clock: this.clock,
        layout: () => this.layoutOf(id),
        bank: (page, row, offsets) => this.bankOf(id, page, row, offsets),
        redraw: () => {
          this.redraw(id);
        },
        showsSlots: () => {
          for (const key of this.keys.values()) {
            if (key.placement.device === id && key.placement.kind === 'slot') return true;
          }
          return false;
        },
        switchBack: () => {
          this.host.switchBack(id);
        },
        openRiglight: () => this.host.openRiglight(id),
        detailTimeoutMs: () => this.settings.detail.timeoutSec * 1000,
      });
      this.devices.set(id, d);
    }
    return d;
  }

  private chainIds(): number[] {
    this.chain ??= presetChain(this.rig.store, this.rig.profile).map((b) => b.id);
    return this.chain;
  }

  private rowTotal(row: BankRow): number {
    switch (row) {
      case 'presets':
        return this.rig.profile.presetCount;
      case 'scenes':
        return this.rig.profile.sceneCount;
      case 'blocks':
        return this.chainIds().length;
    }
  }

  /**
   * A bank of a page. With a bank key, when everything fits on the slots and the bank key, the
   * bank key shows the last item and the bank does not move. The presets bank starts on the
   * bank that holds the loaded preset.
   */
  private bankOf(
    device: string,
    page: number,
    row: BankRow,
    offsets: ReadonlyMap<string, number>,
  ): BankState | undefined {
    return this.bankIn(this.layoutOf(device), page, row, offsets);
  }

  private bankIn(
    layout: Layout,
    page: number,
    row: BankRow,
    offsets: ReadonlyMap<string, number>,
  ): BankState | undefined {
    const p = layout.pages[page];
    const size = bankSize(p, row);
    if (size === 0) return undefined;
    const total = this.rowTotal(row);
    const fits = total <= size + (hasBankKey(p, row) ? 1 : 0);
    const last = total <= size ? 0 : Math.floor((total - 1) / size) * size;
    let offset = offsets.get(`${String(page)}/${row}`);
    if (offset === undefined && row === 'presets') {
      const loaded = this.rig.store.deviceValue(T.presetNumber);
      offset = typeof loaded === 'number' ? Math.floor(loaded / size) * size : 0;
    }
    return { row, offset: fits ? 0 : Math.min(offset ?? 0, last), size, total };
  }

  /** The key a bank row shows at item `index`; empty past the end. */
  private item(row: BankRow, index: number): KeySpec {
    if (index < 0 || index >= this.rowTotal(row)) return EMPTY;
    switch (row) {
      case 'presets':
        return { type: 'preset', preset: index };
      case 'scenes':
        return { type: 'scene', n: index + 1 };
      case 'blocks': {
        const id = this.chainIds()[index];
        return id === undefined ? EMPTY : { type: 'block', block: { id } };
      }
    }
  }

  /** Draws every key of a device again (its page, a bank or the overlay changed). */
  private redraw(device: string): void {
    for (const key of this.keys.values()) {
      if (key.placement.device === device) this.scheduler.invalidate(key.placement.id);
    }
  }

  /** What a Riglight Slot is now. */
  private slotSpec(key: DeckKey): KeySpec {
    const { device, deck, coordinates: at } = key.placement;
    const d = this.device(device);
    const block = d.detail();
    if (block !== undefined) {
      const channels = this.rig.store.value(T.channels(block));
      const spec = detailKeyAt(
        deck.columns,
        deck.rows,
        at,
        typeof channels === 'number' ? channels : 1,
      );
      if (spec.type !== 'detail' || spec.control === 'back') return spec;
      if (spec.control === 'block') return { type: 'block', block: { id: block } };
      return { type: 'blockChannel', block: { id: block }, channel: spec.channel };
    }
    return this.resolve(keyAt(this.layoutOf(device), d.page, at), d);
  }

  /** What a layout key is now: a bank's slot becomes the preset, block or scene it shows. */
  private resolve(spec: KeySpec, d: Navigator): KeySpec {
    if (spec.type === 'slot') {
      const b = d.bank(spec.row);
      return b ? this.item(spec.row, b.offset + spec.n) : EMPTY;
    }
    if (spec.type === 'bank') {
      const b = d.bank(spec.row);
      if (!b) return EMPTY;
      // Everything fits: the bank key is one more slot.
      if (b.total <= b.size + 1) return this.item(spec.row, b.size);
    }
    return spec;
  }

  // --- internals ----------------------------------------------------------------------------

  private storeChanged(): void {
    this.chain = undefined;
    const store = this.rig.store;
    const preset = store.deviceValue(T.presetNumber);
    const presetNumber = typeof preset === 'number' ? preset : undefined;
    if (presetNumber !== this.preset) {
      this.preset = presetNumber;
      for (const d of this.devices.values()) d.resetBlocks();
    }
    // The overlay's block left the preset: close it.
    if (store.connection === 'live') {
      for (const d of this.devices.values()) {
        const block = d.detail();
        if (block !== undefined && !hasBlock(store, block)) d.closeDetail();
      }
    }
    this.scheduler.invalidateAll();
  }

  private makeScheduler(): FrameScheduler {
    const f = this.settings.frames;
    return new FrameScheduler(
      (id, image) => {
        this.host.setImage(id, image);
      },
      this.clock,
      {
        budgetPerSecond: f.budgetPerSecond,
        maxKeyFps: f.maxKeyFps,
        // A whole XL page at once, so a page change is not drawn in pieces.
        burst: Math.max(32, Math.round(f.budgetPerSecond / 10)),
      },
    );
  }

  private addFrames(key: DeckKey): void {
    key.lastView = undefined;
    key.lastImage = undefined;
    this.scheduler.add(key.placement.id, () => this.draw(key));
  }

  /** What the key is now. */
  private specOf(key: DeckKey): KeySpec {
    const { kind, settings } = key.placement;
    return kind === 'slot' ? this.slotSpec(key) : specFromAction(kind, settings);
  }

  private context(key: DeckKey): KeyContext {
    return this.contextFor(
      key.placement.id,
      this.device(key.placement.device),
      key.gestures.held,
      key.memo,
    );
  }

  private contextFor(
    id: string,
    nav: Navigator,
    held: boolean,
    memo: Record<string, unknown>,
  ): KeyContext {
    return {
      rig: this.rig,
      now: this.clock.now(),
      settings: this.settings,
      held,
      memo,
      toggles: this.toggles,
      nav,
      alert: () => {
        this.host.showAlert(id);
      },
      ok: () => {
        this.host.showOk(id);
      },
      saveSettings: (settings) => {
        this.configure(settings);
        this.host.saveSettings(toJson(settings));
      },
      openControlCenter: () => {
        if (!this.host.openControlCenter) return false;
        this.host.openControlCenter('connection');
        return true;
      },
    };
  }

  private draw(key: DeckKey): string {
    const id = key.placement.id;
    let view: KeyView | undefined;
    let animated = false;
    try {
      const spec = this.specOf(key);
      const controller = controllerFor(spec);
      const ctx = this.context(key);
      view = controller.view(spec, ctx);
      animated = controller.animated?.(spec, ctx) === true;
    } catch (error) {
      this.log.error(`drawing key ${id} failed:`, error);
      view = undefined;
    }
    this.scheduler.setRate(id, view !== undefined && animated ? this.settings.frames.liveFps : 0);
    if (view === undefined) return this.blank;
    const text = this.settings.theme + JSON.stringify(view);
    if (text === key.lastView && key.lastImage !== undefined) return key.lastImage;
    const image = this.render(
      view,
      THEMES[this.settings.theme] ?? DARK,
      this.imageSize,
      key.placement.deck.keySize,
      id,
    );
    key.lastView = text;
    key.lastImage = image;
    return image;
  }

  private onGesture(key: DeckKey, gesture: Gesture): void {
    const spec = key.pressed ?? this.specOf(key);
    if (gesture.type === 'press') this.device(key.placement.device).touch();
    try {
      controllerFor(spec).gesture(spec, gesture, this.context(key));
    } catch (error) {
      this.log.error(`key ${key.placement.id}: ${gesture.type} failed:`, error);
      this.host.showAlert(key.placement.id);
    }
    // Every key that toggles the same control change shows what was sent.
    if (spec.type === 'midi' && gesture.type === 'tap') this.scheduler.invalidateAll();
    // Keys that look different while held (the step keys) draw again.
    if (gesture.type === 'press' || gesture.type === 'release' || gesture.type === 'repeat') {
      this.scheduler.invalidate(key.placement.id);
    }
  }
}
