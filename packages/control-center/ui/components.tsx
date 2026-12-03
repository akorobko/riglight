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

const HUES = [0, 20, 35, 50, 75, 120, 155, 180, 200, 220, 265, 300, 330];

/** The palette: each hue light, bright and deep, then greys. */
export const PALETTE: readonly (readonly string[])[] = [
  HUES.map((h) => hsl(h, 0.9, 0.78)),
  HUES.map((h) => hsl(h, 0.9, 0.6)),
  HUES.map((h) => hsl(h, 0.75, 0.42)),
  [0.95, 0.85, 0.72, 0.6, 0.5, 0.4].map((l) => hsl(215, 0.12, l)),
];

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * A colour or none (the thing's own colour): a chip that opens the palette, a full colour
 * picker and a hex box, with a way back to its own colour.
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
          <div class="color-grid" role="radiogroup" aria-label="Colours">
            {PALETTE.flat().map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                class="swatch"
                aria-checked={c === current}
                aria-label={c}
                title={c}
                style={{ background: c }}
                onClick={() => {
                  pick(c);
                }}
              />
            ))}
          </div>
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
