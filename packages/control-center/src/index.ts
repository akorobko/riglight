// The Control Center: the server inside the plugin (server.ts), its JSON-RPC protocol
// (protocol.ts), what it reports about the connection (diagnostics.ts), and the Setup
// Assistant (setup.ts, select.ts). The page itself lives in ui/ and is built by
// scripts/build-ui.ts.
export * from './diagnostics.ts';
export * from './setup.ts';
export * from './select.ts';
export * from './protocol.ts';
export * from './server.ts';
