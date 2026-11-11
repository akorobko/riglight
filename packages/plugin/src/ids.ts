// Identifiers the Stream Deck app knows the plugin by. The plugin UUID is also the name of the
// .sdPlugin folder; every action UUID is the plugin UUID plus the action's kind.

export const PLUGIN_UUID = 'com.ratio32.riglight';

/** Action kinds the manifest declares: the MIDI spike (M0) and Test Images (M3, dev only). */
export const ACTION_KINDS = ['spike', 'test-image'] as const;

export type ActionKind = (typeof ACTION_KINDS)[number];

export const actionUuid = (kind: ActionKind): string => `${PLUGIN_UUID}.${kind}`;

/** The bundled Render Test profile (Test Images on every key of an XL), as the manifest names it. */
export const RENDER_TEST_PROFILE = 'profiles/RenderTest';
