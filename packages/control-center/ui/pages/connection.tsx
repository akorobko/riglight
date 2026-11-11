// Connection (docs/design/03-ux.md, Settings): which MIDI ports reach the unit (USB, and a
// 5-pin input for the tuner and the beat), its MIDI channel and Updates; the Setup Assistant,
// which checks the unit's MIDI settings against what arrives; the MIDI log; and the unit's
// state as the plugin holds it.

import type { JSX } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ConnectionSettings, UpdatesSetting } from '@riglight/deck';
import type { ConnectionReport, PacketEntry } from '../../src/diagnostics.ts';
import type { Notifications, StoreEntryJson } from '../../src/protocol.ts';
import type { SetupCheck } from '../../src/setup.ts';
import type { PageProps } from '../app.tsx';
import {
  Button,
  Card,
  Check,
  Dot,
  Field,
  Page,
  Segmented,
  Select,
  TextInput,
  type Choice,
  type DotState,
} from '../components.tsx';
import { clockTime, formatAgo, formatValue } from '../format.ts';
import { useLive, useTopic } from '../live.ts';
import type { Rpc } from '../rpc.ts';

/** The unit's own ports, as packages/midi finds them. */
const isUnitPort = (name: string): boolean => /axe-fx|fm3|fm9/i.test(name);

const BY_NAME = '';
const NONE = '';

const UPDATES: readonly Choice<UpdatesSetting>[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'polling', label: 'Polling' },
  { value: 'realtime', label: 'Real time' },
];

const CHANNELS: readonly Choice<string>[] = Array.from({ length: 16 }, (_, i) => ({
  value: String(i + 1),
  label: String(i + 1),
}));

/** Choices for a port: the system's ports, and the one set even when it is not there now. */
function portChoices(
  first: Choice<string>,
  names: readonly string[],
  set: string | undefined,
): Choice<string>[] {
  const out: Choice<string>[] = [first, ...names.map((n) => ({ value: n, label: n }))];
  if (set !== undefined && !names.includes(set)) {
    out.push({ value: set, label: `${set} (not connected)` });
  }
  return out;
}

function updatesHelp(r: ConnectionReport | undefined, c: ConnectionSettings): string {
  const now =
    r?.link === 'live'
      ? `Now: ${r.mode === 'realtime' ? 'Real time' : 'Polling, every 250 ms'}. `
      : '';
  if (c.pushInput === undefined && r?.pushInput === undefined)
    return `${now}Real time needs a 5-pin input.`;
  return `${now}Auto switches to Real time while the tempo beat arrives on the 5-pin input.`;
}

export function ConnectionPage(props: PageProps): JSX.Element {
  const state = useLive(props.settings.state);
  const connection = useTopic(props.rpc, 'connection');
  if (!state) return <></>;
  const c = state.draft.connection;
  const edit = (change: Partial<ConnectionSettings>): void => {
    props.settings.edit((d) => ({ ...d, connection: { ...d.connection, ...change } }));
  };
  const report = connection?.report;
  const outputs = report?.ports.outputs ?? [];
  const inputs = report?.ports.inputs ?? [];
  const unitName = outputs.find(isUnitPort);
  return (
    <Page
      title="Connection"
      intro="Which MIDI ports reach the unit, and whether it answers. The Setup Assistant checks the unit's MIDI settings by what actually arrives."
    >
      <div class="grid">
        <Card
          title={report?.model ?? 'Axe-Fx III'}
          actions={
            <Button
              onClick={() => void props.rpc.call('unit.resync')}
              disabled={report?.link !== 'live' && report?.link !== 'stale'}
              title="Ask the unit for everything again"
            >
              Read the unit again
            </Button>
          }
        >
          <div class="form">
            <Field
              label="USB port"
              help='Leave it on "find by name" unless more than one unit is connected.'
            >
              <Select
                value={c.output ?? BY_NAME}
                label="USB port"
                choices={portChoices(
                  {
                    value: BY_NAME,
                    label: `Find the unit by name${unitName === undefined ? '' : ` (${unitName})`}`,
                  },
                  outputs,
                  c.output,
                )}
                onChange={(name) => {
                  edit(
                    name === BY_NAME
                      ? { output: undefined, input: undefined }
                      : { output: name, input: inputs.includes(name) ? name : undefined },
                  );
                }}
              />
            </Field>
            <Field
              label="5-pin MIDI input"
              help="A MIDI interface wired to the unit's MIDI Out: the live tuner and the beat flash."
            >
              <Select
                value={c.pushInput ?? NONE}
                label="5-pin MIDI input"
                choices={portChoices(
                  { value: NONE, label: 'None (USB only)' },
                  inputs.filter((n) => !isUnitPort(n)),
                  c.pushInput,
                )}
                onChange={(name) => {
                  edit({ pushInput: name === NONE ? undefined : name });
                }}
              />
            </Field>
            <Field
              label="MIDI channel"
              help="The unit's Setup → MIDI/Remote → MIDI Channel. Preset keys send on it."
            >
              <Select
                value={String(c.midiChannel)}
                label="MIDI channel"
                choices={CHANNELS}
                onChange={(v) => {
                  edit({ midiChannel: Number(v) });
                }}
              />
            </Field>
            <Field label="Updates" help={updatesHelp(report, c)}>
              <Segmented
                value={c.updates}
                choices={UPDATES}
                label="Updates"
                onChange={(updates) => {
                  edit({ updates });
                }}
              />
            </Field>
          </div>
          {report && <Facts report={report} />}
        </Card>
        <SetupAssistant rpc={props.rpc} checks={connection?.checks} />
      </div>
      <PacketLog rpc={props.rpc} />
      <UnitState rpc={props.rpc} />
    </Page>
  );
}

function Facts(props: { readonly report: ConnectionReport }): JSX.Element {
  const r = props.report;
  return (
    <dl class="facts" data-testid="facts">
      <dt>Ports open</dt>
      <dd class="mono">{r.open ? `${r.open.output} → ${r.open.inputs.join(', ')}` : '–'}</dd>
      <dt>Unit</dt>
      <dd>
        {r.link === 'live' || r.link === 'syncing'
          ? `${r.model}${r.firmware === undefined ? '' : `, firmware ${r.firmware}`}`
          : (r.problem ?? 'not answering')}
      </dd>
      <dt>Sent</dt>
      <dd>
        {r.tx.messages} messages
        {r.failed > 0 && `, ${String(r.failed)} changes not confirmed`}
      </dd>
      <dt>Received</dt>
      <dd>
        {r.rx.used} used
        {r.reply && `, reply in ${String(r.reply.median)} ms (slowest ${String(r.reply.max)} ms)`}
        {r.rx.lastAgoMs !== undefined && `, last ${formatAgo(r.rx.lastAgoMs)}`}
      </dd>
      {r.rx.ignored > 0 && (
        <>
          <dt>Ignored</dt>
          <dd>{r.rx.ignored} (Axe-Edit's traffic and late replies)</dd>
        </>
      )}
      {r.pushInput !== undefined && (
        <>
          <dt>5-pin input</dt>
          <dd>
            {r.push.beats} beats, {r.push.tuner} tuner readings, {r.push.programChanges} program
            changes
          </dd>
        </>
      )}
    </dl>
  );
}

const CHECK_DOT: Readonly<Record<SetupCheck['state'], DotState>> = {
  ok: 'ok',
  fail: 'fail',
  wait: 'busy',
  info: 'info',
  skip: 'off',
};

function SetupAssistant(props: {
  readonly rpc: Rpc;
  readonly checks: readonly SetupCheck[] | undefined;
}): JSX.Element {
  const [trying, setTrying] = useState(false);
  return (
    <Card title="Setup Assistant" id="setup">
      {props.checks === undefined ? (
        <p class="muted">Checking…</p>
      ) : (
        <ol class="checks">
          {props.checks.map((check) => (
            <li key={check.id} class={`check-${check.state}`} data-check={check.id}>
              <Dot state={CHECK_DOT[check.state]} label={check.state} />
              <div>
                <div class="check-title">
                  {check.title}
                  {check.tag !== undefined && <span class="tag">{check.tag}</span>}
                </div>
                <div class="check-detail">{check.detail}</div>
                {check.hint && check.state !== 'ok' && (
                  <ul class="hint">
                    {check.hint.map((h) => (
                      <li key={h}>{h}</li>
                    ))}
                  </ul>
                )}
                {check.action === 'trySelect' && (
                  <div class="check-action">
                    <Button
                      disabled={trying}
                      title="Loads the next preset, then the loaded one again"
                      onClick={() => {
                        setTrying(true);
                        void props.rpc.call('setup.trySelect').finally(() => {
                          setTimeout(() => {
                            setTrying(false);
                          }, 1500);
                        });
                      }}
                    >
                      {trying ? 'Trying…' : 'Try it'}
                    </Button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

const MAX_ROWS = 500;

function PacketLog(props: { readonly rpc: Rpc }): JSX.Element {
  const [entries, setEntries] = useState<readonly PacketEntry[]>([]);
  const [filter, setFilter] = useState('');
  const [showIn, setShowIn] = useState(true);
  const [showOut, setShowOut] = useState(true);
  // Off by default: the polls are four messages every 250 ms and bury everything else.
  const [polls, setPolls] = useState(false);
  const [ignored, setIgnored] = useState(false);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(
    () =>
      props.rpc.on('packets', (p: Notifications['packets']) => {
        if (pausedRef.current && !p.reset) return;
        setEntries((old) => (p.reset ? p.entries : [...old, ...p.entries].slice(-MAX_ROWS)));
      }),
    [props.rpc],
  );

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return entries.filter(
      (e) =>
        (e.dir === 'in' ? showIn : showOut) &&
        (polls || !e.poll) &&
        (ignored || !e.ignored) &&
        (f === '' || `${e.name} ${e.bytes} ${e.note}`.toLowerCase().includes(f)),
    );
  }, [entries, filter, showIn, showOut, polls, ignored]);

  // Follow the newest message unless the reader scrolled up.
  useEffect(() => {
    const el = scroller.current;
    if (el && !paused && el.scrollHeight - el.scrollTop - el.clientHeight < 80) {
      el.scrollTop = el.scrollHeight;
    }
  }, [shown, paused]);

  return (
    <Card
      title="MIDI log"
      id="packets"
      wide
      actions={
        <>
          <Button
            onClick={() => {
              setPaused(!paused);
            }}
          >
            {paused ? 'Resume' : 'Pause'}
          </Button>
          <Button onClick={() => void props.rpc.call('packets.clear')}>Clear</Button>
        </>
      }
    >
      <div class="toolbar">
        <TextInput
          value={filter}
          onChange={setFilter}
          placeholder="Filter, e.g. scene or 0C"
          label="Filter"
        />
        <Check checked={showIn} onChange={setShowIn}>
          From the unit
        </Check>
        <Check checked={showOut} onChange={setShowOut}>
          To the unit
        </Check>
        <Check
          checked={polls}
          onChange={setPolls}
          title="The preset, scene and blocks the plugin asks for every 250 ms, and the answers"
        >
          Polls
        </Check>
        <Check
          checked={ignored}
          onChange={setIgnored}
          title="Messages the plugin did not ask for: Axe-Edit's traffic, late replies"
        >
          Ignored
        </Check>
        <span class="muted count">
          {shown.length} of the last {entries.length} messages
        </span>
      </div>
      <div class="log" ref={scroller} role="log" aria-live="off">
        <table>
          <tbody>
            {shown.map((e) => (
              <tr key={e.n} class={`${e.dir}${e.ignored ? ' ignored' : ''}`}>
                <td class="time">{clockTime(e.at)}</td>
                <td
                  class="dir"
                  title={
                    e.dir === 'in'
                      ? e.push
                        ? 'from the 5-pin input'
                        : 'from the unit'
                      : 'to the unit'
                  }
                >
                  {e.dir === 'in' ? (e.push ? '⇠' : '←') : '→'}
                </td>
                <td class="address">{e.name}</td>
                <td class="args">{e.bytes}</td>
                <td class="note">
                  {e.ignored ? `ignored${e.note ? ` · ${e.note}` : ''}` : e.note}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <p class="muted empty">No messages yet.</p>}
      </div>
    </Card>
  );
}

function UnitState(props: { readonly rpc: Rpc }): JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <Card
      title="Unit state"
      id="state"
      wide
      actions={
        <Button
          onClick={() => {
            setOpen(!open);
          }}
        >
          {open ? 'Hide' : 'Show'}
        </Button>
      }
    >
      {open ? (
        <StoreTable rpc={props.rpc} />
      ) : (
        <p class="muted">Every value the plugin holds, as the unit reported it, live.</p>
      )}
    </Card>
  );
}

function StoreTable(props: { readonly rpc: Rpc }): JSX.Element {
  const [entries, setEntries] = useState<ReadonlyMap<string, StoreEntryJson>>(new Map());
  const [filter, setFilter] = useState('');
  useEffect(
    () =>
      props.rpc.on('store', (p: Notifications['store']) => {
        setEntries((old) => {
          const next = new Map(p.reset ? [] : old);
          for (const e of p.set) next.set(e.key, e);
          for (const k of p.removed) next.delete(k);
          return next;
        });
      }),
    [props.rpc],
  );
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return [...entries.values()]
      .filter((e) => f === '' || e.key.toLowerCase().includes(f))
      .sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }));
  }, [entries, filter]);
  return (
    <>
      <div class="toolbar">
        <TextInput
          value={filter}
          onChange={setFilter}
          placeholder="Filter, e.g. block/58"
          label="Filter"
        />
        <span class="muted count">
          {shown.length} of {entries.size} values
        </span>
      </div>
      <div class="log tall">
        <table>
          <tbody>
            {shown.map((e) => (
              <tr key={e.key} class={e.state}>
                <td class="address">{e.key}</td>
                <td class="args">{formatValue(e.value)}</td>
                <td class="note">{e.state === 'pending' ? 'pending' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
