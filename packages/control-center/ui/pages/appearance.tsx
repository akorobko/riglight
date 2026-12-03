// Appearance (docs/design/03-ux.md, Settings): the theme, and how often key images are drawn.

import type { JSX } from 'preact';
import type { FrameSettings, ThemeName } from '@riglight/deck';
import type { PageProps } from '../app.tsx';
import { Button, Card, Field, NumberInput, Page, Select, type Choice } from '../components.tsx';
import { useLive } from '../live.ts';

/** MAX_KEY_FPS of @riglight/deck (Elgato's limit); the UI imports only types from there. */
const KEY_FPS_LIMIT = 10;

const THEMES: readonly Choice<ThemeName>[] = [
  { value: 'dark', label: 'Dark' },
  { value: 'high-contrast', label: 'High contrast' },
  { value: 'colourful', label: 'Colourful' },
];

export function AppearancePage(props: PageProps): JSX.Element {
  const state = useLive(props.settings.state);
  if (!state) return <></>;
  const { draft, defaults } = state;
  const frames = (change: Partial<FrameSettings>): void => {
    props.settings.edit((s) => ({ ...s, frames: { ...s.frames, ...change } }));
  };
  const sameFrames = JSON.stringify(draft.frames) === JSON.stringify(defaults.frames);
  return (
    <Page title="Appearance" intro="How the keys look, and how often they are drawn.">
      <div class="grid">
        <Card title="Theme" id="theme">
          <div class="form">
            <Field
              label="Theme"
              help="High contrast: black keys, white text and stronger accents, for a bright stage."
            >
              <Select
                value={draft.theme}
                choices={THEMES}
                label="Theme"
                onChange={(theme) => {
                  props.settings.edit((s) => ({ ...s, theme }));
                }}
              />
            </Field>
          </div>
        </Card>
        <Card
          title="Drawing"
          id="frames"
          actions={
            <Button
              kind="quiet"
              disabled={sameFrames}
              onClick={() => {
                frames(defaults.frames);
              }}
            >
              Use the defaults
            </Button>
          }
        >
          <div class="form">
            <Field
              label="Tuner and beat"
              help={`Images per second for the Tuner and Tap Tempo keys while a 5-pin input is open; 0 draws them only when something else changes. Default ${String(defaults.frames.liveFps)}.`}
            >
              <NumberInput
                value={draft.frames.liveFps}
                min={0}
                max={KEY_FPS_LIMIT}
                unit="per second"
                label="Tuner and beat"
                onChange={(liveFps) => {
                  frames({ liveFps });
                }}
              />
            </Field>
            <Field label="One key at most" help={`Default ${String(defaults.frames.maxKeyFps)}.`}>
              <NumberInput
                value={draft.frames.maxKeyFps}
                min={1}
                max={KEY_FPS_LIMIT}
                unit="per second"
                label="One key at most"
                onChange={(maxKeyFps) => {
                  frames({ maxKeyFps });
                }}
              />
            </Field>
            <Field
              label="All keys at most"
              help={`What the Stream Deck app is sent in all. Lower it if the app lags. Default ${String(defaults.frames.budgetPerSecond)}.`}
            >
              <NumberInput
                value={draft.frames.budgetPerSecond}
                min={10}
                max={500}
                step={10}
                unit="per second"
                label="All keys at most"
                onChange={(budgetPerSecond) => {
                  frames({ budgetPerSecond });
                }}
              />
            </Field>
          </div>
        </Card>
      </div>
    </Page>
  );
}
