// Identifiers the Stream Deck app knows the plugin by. The plugin UUID is also the name of the
// .sdPlugin folder; every action UUID is the plugin UUID plus the action's kind (the action
// registry lives in packages/deck).

import { ACTION_KINDS, isActionKind, type ActionKind } from '@riglight/deck';

export { ACTION_KINDS, type ActionKind };

export const PLUGIN_UUID = 'com.ratio32.riglight';

export const actionUuid = (kind: ActionKind): string => `${PLUGIN_UUID}.${kind}`;

/** The action kind of a manifest action UUID; undefined for anything else. */
export function kindOfAction(uuid: string): ActionKind | undefined {
  const prefix = `${PLUGIN_UUID}.`;
  if (!uuid.startsWith(prefix)) return undefined;
  const kind = uuid.slice(prefix.length);
  return isActionKind(kind) ? kind : undefined;
}

/**
 * The bundled Riglight profile of each device type (the SDK's DeviceType numbers), as the
 * manifest names it: the Open Riglight action switches a device to its one.
 */
export const RIGLIGHT_PROFILE_BY_TYPE: Readonly<Record<number, string>> = {
  0: 'profiles/Riglight-15',
  1: 'profiles/Riglight-Mini',
  2: 'profiles/Riglight-XL',
  7: 'profiles/Riglight-Plus',
  9: 'profiles/Riglight-Neo',
};

/** The bundled Render Test profile (Test Images on every key of an XL), as the manifest names it. */
export const RENDER_TEST_PROFILE = 'profiles/RenderTest';
