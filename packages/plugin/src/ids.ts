// Identifiers the Stream Deck app knows the plugin by. The plugin UUID is also the name of the
// .sdPlugin folder; every action UUID is the plugin UUID plus the action's kind.

export const PLUGIN_UUID = 'com.ratio32.riglight';

/** Action kinds the manifest declares. M0 has only the MIDI spike. */
export const ACTION_KINDS = ['spike'] as const;

export type ActionKind = (typeof ACTION_KINDS)[number];

export const actionUuid = (kind: ActionKind): string => `${PLUGIN_UUID}.${kind}`;
