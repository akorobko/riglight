// Command line: run the simulator behind the dev bridge, or replay a capture.
//
//   npm run sim [-- options]
//   npm run sim -- replay <capture.jsonl> [options]
//
// Clients reach it through the bridge transport: `RIGLIGHT_MIDI_BRIDGE=1 npm run capture -- watch`,
// or a plugin built with `npm run plugin:build -- --bridge`. While it runs, commands typed on
// stdin make front-panel changes, plug and power it, open Axe-Edit or change faults.

import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { BRIDGE_DEFAULT_PORT, MODEL, parseBridgeAddress, type LooperButton } from '@riglight/midi';
import { BridgeServer } from './bridge.ts';
import { readCapture, stateFromCapture } from './capture.ts';
import { replay } from './replay.ts';
import { demoState } from './rigs.ts';
import { DIN_PORT, Simulator } from './sim.ts';
import { TUNER_SIGNALS, type TunerSignal } from './signals.ts';
import { LATENCY, type Faults, type LatencyName } from './timing.ts';

export const USAGE = `A fake Axe-Fx III behind the Riglight dev bridge (TCP on localhost).

Usage:
  npm run sim [-- options]
  npm run sim -- replay <capture.jsonl> [options]

Options:
  --listen <host:port>  where the bridge listens (default 127.0.0.1:${String(BRIDGE_DEFAULT_PORT)})
  --model <name>        axe-fx-3 (default), fm3 or fm9 (inferred port names)
  --state <file>        the unit's state from a capture, at its end, instead of the demo rig
  --din                 wire the 5-pin MIDI Out to a MIDI interface input
  --din-port <name>     that input's name (default "${DIN_PORT}")
  --realtime            Send Realtime SysEx on (tuner and tempo beat on the 5-pin Out)
  --send-pc             Send MIDI PC on (program change on the 5-pin Out on preset loads)
  --echo                answer writes with the new value (the open echo question)
  --latency <name>      reply times: ${Object.keys(LATENCY).join(', ')} (default usb, as measured)
  --boot <ms>           boot time after power on (default 2000)
  --editor              start with Axe-Edit connected
  --seed <n>            seed latency and faults, for repeatable runs

Options for replay:
  --listen              as above
  --speed <x>           playback speed (default 1)
  --steps <a,b,...>     only the messages of these capture steps

  -h, --help            show this text
`;

export const COMMANDS = `Commands (front panel, cable, power, faults):
  preset <n> | scene <1-8> | bypass <block id> | channel <block id> <A-D>
  tempo <bpm> | tap | tuner on|off | signal ${TUNER_SIGNALS.join('|')} | looper <button>
  rename <name>                 rename the loaded preset (unsaved)
  realtime on|off | send-pc on|off
  unplug | plug | off | on | restart [ms]
  editor on|off                 Axe-Edit III opens or quits on the computer
  faults [key=value ...]        dropRequests, dropReplies (0-1), extraLatencyMs, silent (0/1)
  status | help | exit
`;

const MODELS: Record<string, number> = { 'axe-fx-3': MODEL.axeFx3, fm3: MODEL.fm3, fm9: MODEL.fm9 };
const LOOPER: readonly LooperButton[] = ['record', 'play', 'undo', 'once', 'reverse', 'halfSpeed'];
const onOff = (v: string | undefined): boolean | undefined =>
  v === 'on' || v === '1' ? true : v === 'off' || v === '0' ? false : undefined;

/** Runs one typed command; returns the line to print. */
export function runCommand(sim: Simulator, line: string): string {
  const [word = '', ...args] = line.trim().split(/\s+/);
  const [a, b] = args;
  const n = Number(a);
  const s = sim.state;
  switch (word) {
    case '':
    case 'help':
      return COMMANDS;
    case 'preset':
      if (!(Number.isInteger(n) && n >= 0 && n < s.presetCount)) return 'preset <0-1023>';
      sim.front.loadPreset(n);
      return `loaded preset ${String(n)} "${s.loaded.name}"`;
    case 'scene':
      if (!(Number.isInteger(n) && n >= 1 && n <= 8)) return 'scene <1-8>';
      sim.front.scene(n - 1);
      return `scene ${String(n)} "${s.loaded.sceneNames[n - 1] ?? ''}"`;
    case 'bypass': {
      const blk = s.loaded.blocks.find((x) => x.block === n);
      if (!blk) return `no block ${String(a)} in this preset`;
      sim.front.bypass(n);
      return `block ${String(n)} ${blk.bypassed[s.scene] === true ? 'bypassed' : 'engaged'}`;
    }
    case 'channel': {
      const ch = 'ABCD'.indexOf((b ?? '').toUpperCase());
      if (ch < 0) return 'channel <block id> <A-D>';
      sim.front.channel(n, ch);
      return `block ${String(n)} channel ${String(b)}`;
    }
    case 'tempo':
      sim.front.tempo(n);
      return `tempo ${String(s.loaded.tempo)} BPM`;
    case 'tap':
      sim.front.tap();
      return `tempo ${String(s.loaded.tempo)} BPM`;
    case 'tuner': {
      const on = onOff(a);
      if (on === undefined) return 'tuner on|off';
      sim.front.tuner(on);
      return `tuner ${on ? 'on' : 'off'}`;
    }
    case 'signal':
      if (!TUNER_SIGNALS.includes(a as TunerSignal)) return `signal ${TUNER_SIGNALS.join('|')}`;
      sim.tunerSignal = a as TunerSignal;
      return `tuner signal ${String(a)}`;
    case 'looper':
      if (!LOOPER.includes(a as LooperButton)) return `looper ${LOOPER.join('|')}`;
      sim.front.looper(a as LooperButton);
      return `looper bits ${s.looper.toString(2).padStart(6, '0')}`;
    case 'rename':
      sim.front.renamePreset(args.join(' '));
      return `preset ${String(s.preset)} is now "${s.loaded.name}"`;
    case 'realtime':
    case 'send-pc': {
      const on = onOff(a);
      if (on === undefined) return `${word} on|off`;
      if (word === 'realtime') s.settings.sendRealtimeSysex = on;
      else s.settings.sendMidiPc = on;
      return `${word === 'realtime' ? 'Send Realtime SysEx' : 'Send MIDI PC'} ${on ? 'on' : 'off'}`;
    }
    case 'unplug':
      sim.unplug();
      return 'USB cable pulled';
    case 'plug':
      sim.plug();
      return 'USB cable in';
    case 'off':
      sim.powerOff();
      return 'switched off';
    case 'on':
      sim.powerOn();
      return 'switched on, booting';
    case 'restart':
      sim.restart(a === undefined ? 1000 : n);
      return 'power cycle';
    case 'editor': {
      const on = onOff(a);
      if (on === undefined) return 'editor on|off';
      sim.editor(on);
      return `Axe-Edit ${on ? 'connected' : 'quit'}`;
    }
    case 'faults': {
      const change: Partial<Faults> = {};
      for (const kv of args) {
        const [k, v] = kv.split('=');
        if (k === 'silent') change.silent = v === '1' || v === 'true';
        else if (k === 'dropRequests' || k === 'dropReplies' || k === 'extraLatencyMs') {
          change[k] = Number(v);
        } else return `unknown fault ${String(k)}`;
      }
      try {
        sim.setFaults(change);
      } catch (error) {
        return String(error);
      }
      return `faults ${JSON.stringify(sim.faults)}`;
    }
    case 'status':
      return status(sim);
    default:
      return `unknown command ${word}; type help`;
  }
}

export function status(sim: Simulator): string {
  const s = sim.state;
  const power = !sim.powered
    ? 'off'
    : sim.booting
      ? 'booting'
      : sim.plugged
        ? 'on'
        : 'on, unplugged';
  return [
    `unit ${power}; preset ${String(s.preset)} "${s.loaded.name}", scene ${String(s.scene + 1)}, ${String(s.loaded.tempo)} BPM, tuner ${s.tuner ? 'on' : 'off'}`,
    `5-pin ${sim.din ?? 'not wired'}; Send Realtime SysEx ${s.settings.sendRealtimeSysex ? 'on' : 'off'}, Send MIDI PC ${s.settings.sendMidiPc ? 'on' : 'off'}; Axe-Edit ${sim.editorOpen ? 'connected' : 'closed'}`,
    `received ${String(sim.stats.received)} (${String(sim.stats.ignored)} ignored), sent ${String(sim.stats.sent)}${sim.globalsWereReset ? '; MIDI settings were reset by a boot-time flood' : ''}`,
  ].join('\n');
}

async function main(argv: readonly string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      listen: { type: 'string' },
      model: { type: 'string', default: 'axe-fx-3' },
      state: { type: 'string' },
      din: { type: 'boolean', default: false },
      'din-port': { type: 'string', default: DIN_PORT },
      realtime: { type: 'boolean', default: false },
      'send-pc': { type: 'boolean', default: false },
      echo: { type: 'boolean', default: false },
      latency: { type: 'string', default: 'usb' },
      boot: { type: 'string', default: '2000' },
      editor: { type: 'boolean', default: false },
      seed: { type: 'string', default: '1' },
      speed: { type: 'string', default: '1' },
      steps: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const address = parseBridgeAddress(values.listen ?? '1');
  const server = new BridgeServer(address);
  const port = await server.listen();
  const where = `${address.host}:${String(port)}`;
  const [command = 'run', file] = positionals;

  if (command === 'replay') {
    if (file === undefined) throw new Error('replay needs a capture file');
    const capture = readCapture(file);
    console.log(`Bridge on ${where}. Connect a client within 3 s; the replay starts then.`);
    await new Promise((r) => setTimeout(r, 3000));
    const r = replay(server, capture, {
      speed: Number(values.speed),
      ...(values.steps !== undefined && { steps: values.steps.split(',') }),
    });
    console.log(`Replaying ${String(r.length)} messages from ${capture.file}.`);
    await r.done;
    console.log('Done.');
    await server.close();
    return;
  }
  if (command !== 'run') throw new Error(`unknown command ${command}\n\n${USAGE}`);

  const model = MODELS[values.model];
  if (model === undefined) throw new Error(`--model is one of ${Object.keys(MODELS).join(', ')}`);
  if (!(values.latency in LATENCY))
    throw new Error(`--latency is one of ${Object.keys(LATENCY).join(', ')}`);
  const state =
    values.state !== undefined ? stateFromCapture(readCapture(values.state)) : demoState({ model });
  state.settings.sendRealtimeSysex = values.realtime;
  state.settings.sendMidiPc = values['send-pc'];
  const din = values.din ? values['din-port'] : undefined;
  const sim = new Simulator(server, {
    state,
    unit: { echoWrites: values.echo },
    latency: values.latency as LatencyName,
    bootMs: Number(values.boot),
    seed: Number(values.seed),
    ...(din !== undefined && { din }),
  });
  if (values.editor) sim.editor(true);
  server.onClients = (clients) => {
    const open = clients.filter((c) => c.opened).length;
    console.log(`[bridge] ${String(clients.length)} client(s), ${String(open)} with the port open`);
  };
  sim.on('globalsReset', () => {
    console.log('[unit] flooded while booting: MIDI settings reset (the forum-reported quirk)');
  });
  sim.on('ready', () => {
    console.log('[unit] booted');
  });
  console.log(`Simulated ${sim.usbPort} on the bridge at ${where}.`);
  console.log(`Point a client at it: RIGLIGHT_MIDI_BRIDGE=${where} npm run capture -- watch`);
  console.log(status(sim));
  console.log('Type help for commands.');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const stop = async () => {
    rl.close();
    sim.dispose();
    await server.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void stop());
  rl.on('line', (line) => {
    if (line.trim() === 'exit' || line.trim() === 'q') void stop();
    else console.log(runCommand(sim, line));
  });
  rl.on('close', () => void stop());
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
