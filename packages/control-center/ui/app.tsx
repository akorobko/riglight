// The Control Center app: a navigation column with the sections (docs/design/03-ux.md,
// Settings), the section shown (from the address's #fragment, so the plugin can open one
// directly), the unit's status in the header and a bar to save or discard edits.

import type { JSX } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Button, Dot, type DotState } from './components.tsx';
import { useLive, useTopic } from './live.ts';
import { AppearancePage } from './pages/appearance.tsx';
import { BackupPage } from './pages/backup.tsx';
import { BehaviourPage } from './pages/behaviour.tsx';
import { ConnectionPage } from './pages/connection.tsx';
import { BlocksPage } from './pages/blocks.tsx';
import { LayoutPage } from './pages/layout.tsx';
import type { Rpc } from './rpc.ts';
import { SettingsModel } from './settings.ts';

export interface PageProps {
  readonly rpc: Rpc;
  readonly settings: SettingsModel;
}

interface Section {
  readonly id: string;
  readonly title: string;
  readonly page: (props: PageProps) => JSX.Element;
}

export const SECTIONS: readonly Section[] = [
  { id: 'connection', title: 'Connection', page: ConnectionPage },
  { id: 'behaviour', title: 'Behaviour', page: BehaviourPage },
  { id: 'appearance', title: 'Appearance', page: AppearancePage },
  { id: 'layout', title: 'Layout', page: LayoutPage },
  { id: 'blocks', title: 'Blocks', page: BlocksPage },
  { id: 'backup', title: 'Backup', page: BackupPage },
];

const sectionOf = (hash: string): Section => {
  const id = decodeURIComponent(hash.replace(/^#/, ''));
  const found = SECTIONS.find((s) => s.id === id) ?? SECTIONS[0];
  if (!found) throw new Error('no sections');
  return found;
};

const LINK_DOT: Readonly<Record<string, DotState>> = {
  live: 'ok',
  syncing: 'busy',
  probing: 'busy',
  stale: 'fail',
  idle: 'off',
};

const LINK_WORD: Readonly<Record<string, string>> = {
  live: 'Live',
  syncing: 'Reading the unit',
  probing: 'Waiting for the unit',
  stale: 'The unit stopped answering',
  idle: 'Not connected',
};

/** Riglight's website: the setup guide, help and the releases. Links open a new tab. */
export const WEBSITE = 'https://ratio32.com/riglight/';

export function App(props: { readonly rpc: Rpc }): JSX.Element {
  const { rpc } = props;
  const settings = useMemo(() => new SettingsModel(rpc), [rpc]);
  const state = useLive(settings.state);
  const version = useLive(settings.version);
  const link = useLive(rpc.link);
  const connection = useTopic(rpc, 'connection');
  const report = connection?.report;
  const [section, setSection] = useState(() => sectionOf(location.hash));

  useEffect(() => {
    const follow = (): void => {
      setSection(sectionOf(location.hash));
    };
    addEventListener('hashchange', follow);
    return () => {
      removeEventListener('hashchange', follow);
    };
  }, []);

  useEffect(() => {
    document.title = `${section.title} · Riglight Control Center`;
  }, [section]);

  // Leaving with unsaved edits asks first.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent): void => {
      if (settings.dirty) e.preventDefault();
    };
    addEventListener('beforeunload', warn);
    return () => {
      removeEventListener('beforeunload', warn);
    };
  }, [settings]);

  const dirty = state !== undefined && JSON.stringify(state.draft) !== JSON.stringify(state.saved);
  const Current = section.page;

  return (
    <div class="app">
      <nav class="nav" aria-label="Sections">
        <div class="brand">
          <svg class="brand-mark" viewBox="0 0 256 256" aria-hidden="true">
            <rect width="256" height="256" rx="48" fill="#121519" />
            <path
              d="M128 50C180.8 50 205.4 71.2 205.4 102.9C205.4 145.1 159.7 183.8 128 201.4C96.3 183.8 50.6 145.1 50.6 102.9C50.6 71.2 75.2 50 128 50Z"
              fill="#1e242b"
              stroke="#f2a93b"
              stroke-width="10"
            />
            <circle cx="96" cy="104" r="11" fill="#e3e7ec" />
            <circle cx="128" cy="104" r="11" fill="#f2a93b" />
            <circle cx="160" cy="104" r="11" fill="#e3e7ec" />
          </svg>
          <span>
            <strong>Riglight</strong>
            <small>Control Center</small>
          </span>
        </div>
        <ul>
          {SECTIONS.map((s) => (
            <li key={s.id}>
              <a href={`#${s.id}`} aria-current={s.id === section.id ? 'page' : undefined}>
                {s.title}
              </a>
            </li>
          ))}
        </ul>
        <div class="nav-foot">
          <a href={`${WEBSITE}#start`} target="_blank" rel="noopener">
            Setup guide
          </a>
          <a href={WEBSITE} target="_blank" rel="noopener">
            Riglight website
          </a>
          {version && <span>Plugin {version}</span>}
        </div>
      </nav>
      <main class="main">
        <header class="topbar">
          <span class="mixer-status" data-testid="unit-status">
            <Dot state={link === 'open' ? (LINK_DOT[report?.link ?? 'idle'] ?? 'off') : 'off'} />
            <span>
              {link === 'open' ? (LINK_WORD[report?.link ?? 'idle'] ?? '') : 'Not connected'}
              {link === 'open' && report?.link === 'live' && (
                <>
                  {' · '}
                  {report.mode === 'realtime' ? 'Real time' : 'Polling'}
                  <strong class="device">
                    {' · '}
                    {report.model}
                    {report.firmware !== undefined && ` · ${report.firmware}`}
                  </strong>
                </>
              )}
            </span>
          </span>
        </header>
        {link === 'closed' && (
          <div class="banner fail" role="alert">
            The plugin does not answer. If the Stream Deck app restarted, open the Control Center
            again from the Stream Deck (tap the Status key).
          </div>
        )}
        {state === undefined ? (
          <p class="loading">Connecting to the plugin…</p>
        ) : (
          <Current rpc={rpc} settings={settings} />
        )}
        {state !== undefined &&
          (dirty || state.problems.length > 0 || state.error !== undefined) && (
            <div class="savebar" role="region" aria-label="Unsaved changes">
              <div class="savebar-text">
                {state.error !== undefined ? (
                  <span class="fail-text">Not saved: {state.error}</span>
                ) : dirty ? (
                  'You have unsaved changes.'
                ) : (
                  <span>
                    Saved. The plugin adjusted:{' '}
                    {state.problems.map((p) => (
                      <code key={p}>{p}</code>
                    ))}
                  </span>
                )}
              </div>
              {dirty ? (
                <div class="savebar-actions">
                  <Button
                    kind="quiet"
                    onClick={() => {
                      settings.discard();
                    }}
                    disabled={state.saving}
                  >
                    Discard
                  </Button>
                  <Button
                    kind="primary"
                    onClick={() => void settings.save()}
                    disabled={state.saving}
                  >
                    {state.saving ? 'Saving…' : 'Save'}
                  </Button>
                </div>
              ) : (
                <div class="savebar-actions">
                  <Button
                    kind="quiet"
                    onClick={() => {
                      settings.discard();
                    }}
                  >
                    OK
                  </Button>
                </div>
              )}
            </div>
          )}
      </main>
    </div>
  );
}
