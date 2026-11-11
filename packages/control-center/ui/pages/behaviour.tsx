// Behaviour (docs/design/03-ux.md, Settings): how long a press is long, how held Preset Up/Down
// keys step, and when the block detail overlay closes by itself.

import type { JSX } from 'preact';
import type { DetailSettings, GestureSettings } from '@riglight/deck';
import type { PageProps } from '../app.tsx';
import { Button, Card, Field, NumberInput, Page } from '../components.tsx';
import { useLive } from '../live.ts';

export function BehaviourPage(props: PageProps): JSX.Element {
  const state = useLive(props.settings.state);
  if (!state) return <></>;
  const g = state.draft.gestures;
  const d = state.draft.detail;
  const defaults = state.defaults;
  const gestures = (change: Partial<GestureSettings>): void => {
    props.settings.edit((s) => ({ ...s, gestures: { ...s.gestures, ...change } }));
  };
  const detail = (change: Partial<DetailSettings>): void => {
    props.settings.edit((s) => ({ ...s, detail: { ...s.detail, ...change } }));
  };
  const same = (a: object, b: object): boolean => JSON.stringify(a) === JSON.stringify(b);
  return (
    <Page
      title="Behaviour"
      intro="How the keys tell a tap from a long press, and how long things stay open."
    >
      <div class="grid">
        <Card
          title="Presses"
          id="gestures"
          actions={
            <Button
              kind="quiet"
              disabled={same(g, defaults.gestures)}
              onClick={() => {
                gestures(defaults.gestures);
              }}
            >
              Use the defaults
            </Button>
          }
        >
          <div class="form">
            <Field
              label="Long press"
              help={`Held this long, a key does what its hold strip says: a block's detail, the previous bank, leaving Riglight, Updates. Default ${String(defaults.gestures.longPressMs)} ms.`}
            >
              <NumberInput
                value={g.longPressMs}
                min={200}
                max={2000}
                step={10}
                unit="ms"
                label="Long press"
                onChange={(longPressMs) => {
                  gestures({ longPressMs });
                }}
              />
            </Field>
            <Field
              label="Repeat after"
              help={`A held Preset Up/Down key starts stepping after this; it loads the preset shown on release. Default ${String(defaults.gestures.repeatDelayMs)} ms.`}
            >
              <NumberInput
                value={g.repeatDelayMs}
                min={150}
                max={1500}
                step={10}
                unit="ms"
                label="Repeat after"
                onChange={(repeatDelayMs) => {
                  gestures({ repeatDelayMs });
                }}
              />
            </Field>
            <Field
              label="Repeat every"
              help={`Then steps again this often. Default ${String(defaults.gestures.repeatIntervalMs)} ms.`}
            >
              <NumberInput
                value={g.repeatIntervalMs}
                min={30}
                max={500}
                step={10}
                unit="ms"
                label="Repeat every"
                onChange={(repeatIntervalMs) => {
                  gestures({ repeatIntervalMs });
                }}
              />
            </Field>
          </div>
        </Card>
        <Card title="Block detail" id="detail">
          <div class="form">
            <Field
              label="Close after"
              help={`The overlay a long press on a block key opens closes by itself when no key was pressed for this long; 0 keeps it open until Back. Default ${String(defaults.detail.timeoutSec)} s.`}
            >
              <NumberInput
                value={d.timeoutSec}
                min={0}
                max={600}
                unit="s"
                label="Close after"
                onChange={(timeoutSec) => {
                  detail({ timeoutSec });
                }}
              />
            </Field>
          </div>
        </Card>
      </div>
    </Page>
  );
}
