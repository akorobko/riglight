# Riglight — agent rules

Harness-neutral instructions for any coding agent working in this repo.

- Keep the repo harness-neutral: rules live in AGENTS.md; no agent-specific files or folders (CLAUDE.md, .claude/, .cursor/, …) and no agent-tool names in code, docs or scripts.
- Read docs/design/*.md (start with docs/design/README.md) and docs/protocol/axe-fx-sysex.md before changing behaviour.
- Never use Fractal Audio/Axe-Fx/FM3/FM9/Elgato/Stream Deck names or artwork in product names, icons or UUIDs.
- Core packages must not import @elgato/streamdeck; only packages/plugin talks to the Stream Deck SDK. Only packages/midi-native imports the native MIDI addon (@julusian/midi); everything else uses the `MidiTransport` interface from packages/midi. ESLint enforces both.
- Every protocol change: update docs/protocol/axe-fx-sysex.md + add decode/encode tests from a fixture. Every row of the spec says whether it was seen in a capture or taken from the vendor document only.
- The simulator (from M2) must keep answering like the captures: its conformance test replays every capture in fixtures/captures. When a new capture disagrees, change the simulator and the spec, not the test.
- Every renderer change (from M3): regenerate goldens and attach renders/contact-sheet.png to the PR.
- UI changes: show a mockup first; attach screenshots of the virtual deck / Control Center.
- Node 24 (`.nvmrc`). Workspaces live in packages/* and tools/*; each is `@riglight/<dir>`, private, `"type": "module"`. Library packages export TypeScript source (`"exports": { ".": "./src/index.ts" }`): no build step, Node runs the source directly.
- Write erasable TypeScript only (no enums, namespaces or parameter properties) and import relative files with their `.ts` extension; `tsc` enforces both.
- Tests are `*.test.ts` files in a workspace's src/ or test/ folder; the root Vitest config picks them up. Tests never open real MIDI ports.
- `npm run check` (vendor guard, Prettier, ESLint, tsc, Vitest) must pass before pushing; `npm run format` fixes formatting.
- Hardware facts unknown? Write a question in the PR and add a step to tools/capture/src/steps.ts, with a `why` that states the question. Do not guess.
- Don't flood the unit: send requests one at a time and paced, and stay quiet for a few seconds after a port appears (a reported boot-time flood resets the unit's settings).
- No personal details in code, docs, commit messages or PR descriptions: no people's names, emails, local paths, machine or runner names, or links to private repos and pages. Say "the maintainer" instead.
- Capture files never reach GitHub with computer names, user names or home folders in them: `run` and `listen` mask them, and older files go through `npm run capture -- redact` first. Pushing is permanent, even on a branch.
- Never commit Fractal Audio/Elgato documents, tables, binaries or artwork; keep them in gitignored docs/vendor/ (see docs/vendor/README.md).
- CI is exactly two workflows (ci.yml, release.yml) on GitHub's ubuntu-latest. Never add macOS, Windows or self-hosted runners.
