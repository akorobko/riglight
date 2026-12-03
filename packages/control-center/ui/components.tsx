// Building blocks shared by the pages: cards, labelled fields, inputs that edit numbers without
// fighting the cursor, a row of choices, and status dots.

import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

export function Page(props: {
  readonly title: string;
  readonly intro?: ComponentChildren;
  readonly children: ComponentChildren;
}): JSX.Element {
  return (
    <section class="page" aria-labelledby="page-title">
      <header class="page-header">
        <h1 id="page-title">{props.title}</h1>
        {props.intro !== undefined && <p class="intro">{props.intro}</p>}
      </header>
      {props.children}
    </section>
  );
}

export function Card(props: {
  readonly title: string;
  readonly id?: string;
  readonly actions?: ComponentChildren;
  readonly children: ComponentChildren;
  readonly wide?: boolean;
}): JSX.Element {
  return (
    <section class={props.wide === true ? 'card wide' : 'card'} id={props.id}>
      <header class="card-header">
        <h2>{props.title}</h2>
        {props.actions !== undefined && <div class="card-actions">{props.actions}</div>}
      </header>
      {props.children}
    </section>
  );
}

/** A label, the control, and an optional line of help below. */
export function Field(props: {
  readonly label: string;
  readonly help?: ComponentChildren;
  readonly children: ComponentChildren;
}): JSX.Element {
  return (
    <label class="field">
      <span class="field-label">{props.label}</span>
      <span class="field-control">{props.children}</span>
      {props.help !== undefined && <span class="field-help">{props.help}</span>}
    </label>
  );
}

/**
 * A number input that keeps what is typed while it is not a number yet ("-" or an empty box)
 * and passes on every valid number.
 */
export function NumberInput(props: {
  readonly value: number;
  readonly onChange: (n: number) => void;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly unit?: string;
  readonly id?: string;
  readonly label?: string;
}): JSX.Element {
  const [text, setText] = useState(String(props.value));
  useEffect(() => {
    if (Number(text) !== props.value) setText(String(props.value));
    // Only follows changes from outside: typing keeps the text as it is.
  }, [props.value]);
  return (
    <span class="number">
      <input
        type="number"
        id={props.id}
        aria-label={props.label}
        value={text}
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        onInput={(e) => {
          const t = e.currentTarget.value;
          setText(t);
          const n = Number(t);
          if (t.trim() !== '' && Number.isFinite(n)) props.onChange(n);
        }}
      />
      {props.unit !== undefined && <span class="unit">{props.unit}</span>}
    </span>
  );
}

export function TextInput(props: {
  readonly value: string;
  readonly onChange: (s: string) => void;
  readonly placeholder?: string;
  readonly label?: string;
  readonly mono?: boolean;
}): JSX.Element {
  return (
    <input
      type="text"
      class={props.mono === true ? 'mono' : undefined}
      value={props.value}
      placeholder={props.placeholder}
      aria-label={props.label}
      spellcheck={false}
      onInput={(e) => {
        props.onChange(e.currentTarget.value);
      }}
    />
  );
}

export interface Choice<T extends string> {
  readonly value: T;
  readonly label: string;
}

export function Select<T extends string>(props: {
  readonly value: T;
  readonly choices: readonly Choice<T>[];
  readonly onChange: (v: T) => void;
  readonly label?: string;
}): JSX.Element {
  return (
    <select
      value={props.value}
      aria-label={props.label}
      onChange={(e) => {
        props.onChange(e.currentTarget.value as T);
      }}
    >
      {props.choices.map((c) => (
        <option key={c.value} value={c.value}>
          {c.label}
        </option>
      ))}
    </select>
  );
}

export function Check(props: {
  readonly checked: boolean;
  readonly onChange: (on: boolean) => void;
  readonly children: ComponentChildren;
  readonly title?: string;
}): JSX.Element {
  return (
    <label class="check" title={props.title}>
      <input
        type="checkbox"
        checked={props.checked}
        onChange={(e) => {
          props.onChange(e.currentTarget.checked);
        }}
      />
      <span>{props.children}</span>
    </label>
  );
}

export type DotState = 'ok' | 'busy' | 'fail' | 'off' | 'info';

export function Dot(props: { readonly state: DotState; readonly label?: string }): JSX.Element {
  return <span class={`dot ${props.state}`} role="img" aria-label={props.label ?? props.state} />;
}

export function Button(props: {
  readonly onClick: () => void;
  readonly children: ComponentChildren;
  readonly kind?: 'primary' | 'danger' | 'quiet';
  readonly disabled?: boolean;
  readonly title?: string;
}): JSX.Element {
  return (
    <button
      type="button"
      class={props.kind ?? ''}
      disabled={props.disabled}
      title={props.title}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

/** A few choices side by side, one of them on (Auto / Polling / Real time). */
export function Segmented<T extends string>(props: {
  readonly value: T;
  readonly choices: readonly Choice<T>[];
  readonly onChange: (v: T) => void;
  readonly label: string;
}): JSX.Element {
  return (
    <span class="segmented" role="radiogroup" aria-label={props.label}>
      {props.choices.map((c) => (
        <button
          key={c.value}
          type="button"
          role="radio"
          aria-checked={c.value === props.value}
          class={c.value === props.value ? 'on' : ''}
          onClick={() => {
            props.onChange(c.value);
          }}
        >
          {c.label}
        </button>
      ))}
    </span>
  );
}

// --- colours -------------------------------------------------------------------------------

/** "#rrggbb" from hue (degrees), saturation and lightness (0 to 1). */
function hsl(h: number, s: number, l: number): string {
  const f = (n: number): string => {
    const k = (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** Hue (degrees), saturation and lightness (0 to 1) of "#rrggbb". */
function toHsl(hex: string): readonly [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

/** The colour field: hue across, lightness from LIGHT at the top to DARK at the bottom. */
const LIGHT = 0.9;
const DARK = 0.2;

/**
 * A field of every hue (across) from light to dark (down), at a saturation set below it: click
 * or drag to pick.
 */
function ColorField(props: {
  readonly value: string | undefined;
  readonly onChange: (color: string) => void;
}): JSX.Element {
  const [h0, s0, l0] = props.value === undefined ? [0, 0.9, 0.55] : toHsl(props.value);
  const [sat, setSat] = useState(props.value === undefined ? 0.9 : s0);
  const field = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    // Painted pixel by pixel, so what shows is exactly what a click picks.
    const c = canvas.current;
    const g = c?.getContext('2d');
    if (!c || !g) return;
    const img = g.createImageData(c.width, c.height);
    for (let y = 0; y < c.height; y++) {
      const l = LIGHT - (y / (c.height - 1)) * (LIGHT - DARK);
      for (let x = 0; x < c.width; x++) {
        const hex = hsl((x / c.width) * 360, sat, l);
        const i = (y * c.width + x) * 4;
        img.data[i] = parseInt(hex.slice(1, 3), 16);
        img.data[i + 1] = parseInt(hex.slice(3, 5), 16);
        img.data[i + 2] = parseInt(hex.slice(5, 7), 16);
        img.data[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  }, [sat]);
  const pickAt = (e: PointerEvent): void => {
    const box = field.current?.getBoundingClientRect();
    if (!box) return;
    const x = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width));
    const y = Math.max(0, Math.min(1, (e.clientY - box.top) / box.height));
    props.onChange(hsl(x * 359.9, sat, LIGHT - y * (LIGHT - DARK)));
  };
  const markerY = Math.max(0, Math.min(1, (LIGHT - l0) / (LIGHT - DARK)));
  return (
    <div class="color-field-wrap">
      <div
        ref={field}
        class="color-field"
        role="slider"
        aria-label="Colour field"
        aria-valuetext={props.value ?? 'its own colour'}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pickAt(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) pickAt(e);
        }}
      >
        <canvas ref={canvas} width={420} height={220} aria-hidden="true" />
        {props.value !== undefined && (
          <span
            class="color-marker"
            style={{
              left: `${String((h0 / 360) * 100)}%`,
              top: `${String(markerY * 100)}%`,
              background: props.value,
            }}
          />
        )}
      </div>
      <label class="color-sat">
        <span>Strength</span>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(sat * 100)}
          aria-label="Colour strength"
          onInput={(e) => {
            const v = Number(e.currentTarget.value) / 100;
            setSat(v);
            if (props.value !== undefined) props.onChange(hsl(h0, v, l0));
          }}
        />
      </label>
    </div>
  );
}

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * A colour or none (the thing's own colour): a chip that opens a colour field to click or drag
 * in, the system's colour picker and a hex box, with a way back to its own colour.
 */
export function ColorPicker(props: {
  readonly value: string | undefined;
  readonly onChange: (color: string | undefined) => void;
  /** What the chip is for, said to screen readers ("Colour of Amp 1"). */
  readonly label: string;
  /** The colour it has without one of its own, shown on the chip. */
  readonly own?: string;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const [hex, setHex] = useState(props.value ?? '');
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    setHex(props.value ?? '');
  }, [props.value]);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e: Event): void => {
      if (
        e instanceof KeyboardEvent ? e.key === 'Escape' : !root.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  const pick = (c: string | undefined): void => {
    props.onChange(c?.toLowerCase());
  };
  const current = props.value?.toLowerCase();
  return (
    <span class="color-picker" ref={root}>
      <button
        type="button"
        class={`color-chip${current === undefined ? ' own' : ''}`}
        aria-label={props.label}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={current ?? 'Its own colour'}
        style={{ '--chip': current ?? props.own ?? 'transparent' }}
        onClick={() => {
          setOpen(!open);
        }}
      />
      {open && (
        <div class="color-pop" role="dialog" aria-label={props.label}>
          <ColorField value={current} onChange={pick} />
          <div class="color-custom">
            <input
              type="color"
              aria-label="Any colour"
              value={current ?? props.own ?? '#808080'}
              onInput={(e) => {
                pick(e.currentTarget.value);
              }}
            />
            <input
              type="text"
              class="mono"
              aria-label="Hex colour"
              placeholder="#rrggbb"
              maxLength={7}
              value={hex}
              spellcheck={false}
              onInput={(e) => {
                const t = e.currentTarget.value.trim();
                setHex(t);
                if (HEX.test(t)) pick(t);
              }}
            />
            <Button
              kind="quiet"
              disabled={current === undefined}
              onClick={() => {
                pick(undefined);
              }}
            >
              Its own colour
            </Button>
          </div>
        </div>
      )}
    </span>
  );
}
