// Scene keys (docs/design/03-ux.md): select scene 1 to 8 of the loaded preset. The scene's
// name big, "SCENE n" above it; lit green while it is the active scene. A scene without a name
// of its own (the unit reports "Scene 3" or nothing) shows its number big.

import type { KeyState } from '../parts.ts';
import type { Theme } from '../theme.ts';
import { caption, chrome, functionLook, title, word } from './function.ts';
import { nameLines } from './preset.ts';

export interface SceneKey extends KeyState {
  readonly kind: 'scene';
  /** 1-8. */
  readonly n: number;
  readonly name?: string | undefined;
  readonly active?: boolean | undefined;
}

/** True when a scene name says nothing more than its number ("Scene 3", "SCENE 3", "3"). */
export function isDefaultSceneName(name: string, n: number): boolean {
  const s = name.trim().toLowerCase().replace(/\s+/g, ' ');
  return s === '' || s === String(n) || s === `scene ${String(n)}`;
}

export function renderScene(theme: Theme, k: SceneKey): string {
  const offline = k.offline === true;
  const active = k.active === true && !offline;
  const l = functionLook(theme, { ...k, lit: active, color: theme.accent.scene });
  const c = chrome(theme, l, '', k);
  const name = offline ? '' : (k.name ?? '').trim();
  const n = String(k.n);
  let out = c.under;
  if (isDefaultSceneName(name, k.n)) {
    out += title(theme, 'SCENE', l, 30);
    out += word(theme, n, l, 100, [theme.type.display]);
  } else {
    out += title(theme, `SCENE ${n}`, l, 26);
    out += nameLines(theme, name, l, 36, 116);
  }
  if (offline) out += caption(theme, 'OFFLINE', l, 134);
  return out + c.over;
}
