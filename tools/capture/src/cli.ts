// The capture tool (tools/capture/README.md). Runs from TypeScript source on Node 24 on the
// computer the unit is plugged into:
//
//   npm run capture -- ports                 the MIDI ports, with the unit's marked
//   npm run capture -- check                 opens the unit's port and asks for the preset name
//   npm run capture -- run                   the guided script, about 5 minutes
//   npm run capture -- listen [--seconds 30] [--send "F0 ... F7"]...
//   npm run capture -- watch [--push-input <port>] [--updates auto|polling|realtime]
//                                            runs the adaptor and prints the unit's state live
//   npm run capture -- summary <file> [--json]
//   npm run capture -- redact <file> [--mask <text>]...
//   npm run capture -- scripts               the scripts and their steps
//
// With RIGLIGHT_MIDI_BRIDGE=1 (or host:port), ports, check and watch talk to the simulator
// (`npm run sim`) instead of the unit; run and listen refuse, so no capture records it.
//
// Options for check, run and listen: --output <port> and --input <port> (repeatable, for a
// 5-pin MIDI interface next to USB) pick ports by name; --quiet <ms> (default 3000) is the
// silence after opening; --firmware <version> and --note <text> go into the file;
// --mask <text> masks more text than the computer's and the user's names.

import { readFileSync, writeFileSync } from 'node:fs';
import { release } from 'node:os';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import {
  BRIDGE_ENV,
  bridgeFromEnv,
  createBridgeTransport,
  findUnitPorts,
  fromHex,
  type MidiTransport,
} from '@riglight/midi';
import { CAPTURES_DIR, CaptureFile, captureName } from './files.ts';
import { Masker, maskTexts } from './mask.ts';
import { FORMAT_VERSION, parseCapture, type CaptureRecord } from './records.ts';
import { Recorder, Runner, type Io } from './runner.ts';
import { SCRIPTS } from './steps.ts';
import { formatSummary, summarize } from './summary.ts';

const TOOL_VERSION = '0.1.0';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    output: { type: 'string' },
    input: { type: 'string', multiple: true },
    quiet: { type: 'string', default: '3000' },
    seconds: { type: 'string', default: '30' },
    send: { type: 'string', multiple: true },
    script: { type: 'string', default: SCRIPTS[0]?.id },
    firmware: { type: 'string', default: '' },
    note: { type: 'string', default: '' },
    mask: { type: 'string', multiple: true },
    json: { type: 'boolean', default: false },
    'push-input': { type: 'string' },
    updates: { type: 'string', default: 'auto' },
  },
});

const [command = 'help', file] = positionals;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const now = () => performance.now();

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

async function nativeTransport(): Promise<MidiTransport> {
  // RIGLIGHT_MIDI_BRIDGE=host:port: the simulator (`npm run sim`) instead of the real unit.
  const bridge = bridgeFromEnv(process.env);
  if (bridge) {
    const transport = createBridgeTransport(bridge);
    const ready = await Promise.race([
      transport.ready().then(() => true),
      sleep(3000).then(() => false),
    ]);
    if (!ready)
      fail(`No simulator at ${bridge.host}:${String(bridge.port)}. Start it: npm run sim`);
    console.log(`Using the simulator at ${bridge.host}:${String(bridge.port)} (${BRIDGE_ENV}).`);
    return transport;
  }
  try {
    const { loadNativeTransport } = await import('@riglight/midi-native');
    const transport = await loadNativeTransport();
    transport.listPorts();
    return transport;
  } catch (error) {
    fail(`The MIDI addon did not load or found no MIDI system: ${String(error)}`);
  }
}

/** The ports to open: the ones named with --output/--input, or the unit's USB port. */
function pickPorts(transport: MidiTransport): { output: string; inputs: string[] } {
  const ports = transport.listPorts();
  const unit = findUnitPorts(ports);
  const output = values.output ?? unit.output;
  const inputs = values.input ?? (unit.input === undefined ? [] : [unit.input]);
  if (output === undefined || inputs.length === 0) {
    fail(
      [
        'No Axe-Fx port found. Is the unit on and connected by USB?',
        `Outputs: ${ports.outputs.join(', ') || 'none'}`,
        `Inputs: ${ports.inputs.join(', ') || 'none'}`,
        'Name the ports with --output and --input if they have other names.',
      ].join('\n'),
    );
  }
  return { output, inputs };
}

function terminalIo(): Io & { close(): void } {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return {
    print: (line) => {
      console.log(line);
    },
    ask: async (prompt) => {
      const answer = (await rl.question(prompt)).trim().toLowerCase();
      return answer === 's' ? 'skip' : answer === 'q' ? 'quit' : 'enter';
    },
    confirm: async (question) => /^y(es)?$/i.test((await rl.question(`${question} [y/N] `)).trim()),
    close: () => {
      rl.close();
    },
  };
}

async function record(kind: 'run' | 'listen'): Promise<void> {
  const script = SCRIPTS.find((s) => s.id === values.script);
  if (kind === 'run' && !script) fail(`No script "${values.script ?? ''}". See: scripts`);
  // Captures are the ground truth for the simulator: never record the simulator itself.
  if (bridgeFromEnv(process.env)) fail(`${kind} records the real unit; unset ${BRIDGE_ENV} first.`);
  const transport = await nativeTransport();
  const ports = transport.listPorts();
  const { output, inputs } = pickPorts(transport);
  const masker = new Masker(maskTexts(values.mask));
  const out = new CaptureFile(
    CAPTURES_DIR,
    captureName('axe-fx-iii', values.firmware, new Date()),
    masker,
  );
  const meta: CaptureRecord = {
    k: 'meta',
    t: 0,
    format: FORMAT_VERSION,
    tool: '@riglight/capture',
    toolVersion: TOOL_VERSION,
    command: kind,
    ...(kind === 'run' && script && { script: script.id }),
    startedAt: new Date().toISOString(),
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    osRelease: release(),
    host: 'masked',
    ports,
    output,
    inputs,
    firmware: values.firmware,
    note: values.note,
  };
  out.write(meta);

  transport.open({ output, inputs });
  console.log(`Recording "${output}" into ${out.partial}`);
  const recorder = new Recorder(transport, out.write, now);
  const controller = new AbortController();
  let presses = 0;
  process.on('SIGINT', () => {
    presses++;
    if (presses > 1) process.exit(130);
    console.log('\nStopping (Ctrl+C again to quit at once)...');
    controller.abort();
  });

  let interrupted: boolean;
  const io = terminalIo();
  try {
    if (kind === 'run' && script) {
      const runner = new Runner(
        { transport, io, write: out.write, sleep, now, signal: controller.signal },
        recorder,
        output,
      );
      const result = await runner.run(script, { quietMs: Number(values.quiet) });
      interrupted = result !== 'done';
    } else {
      await sleep(Number(values.quiet));
      for (const text of values.send ?? []) {
        recorder.send(fromHex(text), output);
        await sleep(50);
      }
      const end = now() + Number(values.seconds) * 1000;
      while (now() < end && !controller.signal.aborted) await sleep(100);
      interrupted = controller.signal.aborted;
    }
  } finally {
    io.close();
    recorder.stop();
    transport.close();
  }
  const path = out.finish(interrupted);
  for (const line of masker.report()) console.log(line);
  console.log(`\n${String(recorder.rxCount)} messages received. Saved ${path}`);
  console.log(`Summary: npm run capture -- summary ${path}`);
  process.exit(0);
}

async function check(): Promise<void> {
  const transport = await nativeTransport();
  const { output, inputs } = pickPorts(transport);
  transport.open({ output, inputs });
  const { requests, decodeMessage, describeMessage } = await import('@riglight/midi');
  const replies: string[] = [];
  transport.onMessage(({ bytes }) => {
    const m = decodeMessage(bytes);
    if (m) replies.push(describeMessage(m));
  });
  console.log(`Opened "${output}". Waiting ${values.quiet} ms before asking...`);
  await sleep(Number(values.quiet));
  transport.send(requests().queryPresetName());
  await sleep(1000);
  transport.close();
  if (replies.length === 0)
    fail('No reply. Check the USB cable and that the unit has finished starting.');
  console.log(`The unit answered: ${replies.join('; ')}`);
  process.exit(0);
}

async function watch(): Promise<void> {
  const transport = await nativeTransport();
  const { AxeFxConnection } = await import('@riglight/axefx');
  const { formatEntry, runCommand, TrafficStats } = await import('./watch.ts');
  const updates = values.updates;
  if (updates !== 'auto' && updates !== 'polling' && updates !== 'realtime') {
    fail('--updates is auto, polling or realtime');
  }
  const connection = new AxeFxConnection(transport, {
    ...(values.output !== undefined && { output: values.output }),
    ...(values.input?.[0] !== undefined && { input: values.input[0] }),
    ...(values['push-input'] !== undefined && { pushInput: values['push-input'] }),
    updates,
    quietStartMs: Number(values.quiet),
  });
  const start = now();
  const stamp = () => `[${((now() - start) / 1000).toFixed(3).padStart(8)} s]`;
  const log = (line: string) => {
    console.log(`${stamp()} ${line}`);
  };
  const stats = new TrafficStats();
  connection.on('open', (output, inputs) => {
    log(`opened ${output} (inputs: ${inputs.join(', ')}); quiet for ${values.quiet} ms`);
  });
  connection.on('close', () => {
    log('ports closed');
  });
  connection.on('error', (error) => {
    log(`error: ${String(error)}`);
  });
  connection.on('state', (state) => {
    log(`connection ${state}`);
  });
  connection.on('mode', (mode) => {
    log(`updates: ${mode}`);
  });
  connection.on('presetChanged', (preset) => {
    log(`preset changed to ${String(preset)}: reading it`);
  });
  connection.on('commandFailed', (target, value, reason) => {
    log(`write failed: ${target.scope} ${String(value)} (${reason})`);
  });
  connection.on('traffic', (t) => {
    if (t.dir === 'out') stats.out(now());
    else stats.in(now(), t.used === true);
  });
  connection.store.subscribe((change) => {
    for (const key of change.keys) {
      const entry = connection.store.getKey(key);
      const profile = connection.client?.profile;
      log(entry ? formatEntry(entry, profile) : `${key} gone`);
    }
  });
  console.log('Watching. Change things on the unit; type help for commands, q or Ctrl+C to stop.');
  connection.start();
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const stop = () => {
    rl.close();
    connection.stop();
    console.log(`\n${stats.summary()}`);
    process.exit(0);
  };
  process.on('SIGINT', stop);
  rl.on('line', (line) => {
    if (line.trim() === 'q') stop();
    else log(runCommand(connection, line));
  });
  rl.on('close', stop);
  await new Promise(() => undefined);
}

switch (command) {
  case 'watch':
    await watch();
    break;
  case 'ports': {
    const transport = await nativeTransport();
    const ports = transport.listPorts();
    const unit = findUnitPorts(ports);
    const mark = (name: string, found: string | undefined) => (name === found ? '  <- unit' : '');
    console.log('Inputs:');
    for (const p of ports.inputs) console.log(`  ${p}${mark(p, unit.input)}`);
    console.log('Outputs:');
    for (const p of ports.outputs) console.log(`  ${p}${mark(p, unit.output)}`);
    break;
  }
  case 'check':
    await check();
    break;
  case 'run':
  case 'listen':
    await record(command);
    break;
  case 'summary': {
    if (file === undefined) fail('summary <file>');
    const s = summarize(parseCapture(readFileSync(file, 'utf8')));
    console.log(values.json ? JSON.stringify(s, null, 2) : formatSummary(s));
    break;
  }
  case 'redact': {
    if (file === undefined) fail('redact <file>');
    const masker = new Masker(maskTexts(values.mask));
    const records = parseCapture(readFileSync(file, 'utf8')).map((r) => masker.record(r));
    writeFileSync(file, records.map((r) => `${JSON.stringify(r)}\n`).join(''));
    for (const line of masker.report()) console.log(line);
    console.log(masker.counts.size === 0 ? `Nothing to mask in ${file}` : `Redacted ${file}`);
    break;
  }
  case 'scripts':
    for (const script of SCRIPTS) {
      console.log(`${script.id}: ${script.title}`);
      for (const step of script.steps) console.log(`  ${step.id} (${step.kind}): ${step.why}`);
    }
    break;
  default:
    console.log(
      readFileSync(import.meta.filename, 'utf8')
        .split('\n\n')[0]
        ?.replace(/^\/\/ ?/gm, ''),
    );
}
