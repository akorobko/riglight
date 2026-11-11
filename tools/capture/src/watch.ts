// `npm run capture -- watch`: runs the real adaptor (packages/axefx) against the unit and prints
// what the store holds as it changes, so the maintainer can check M1 on hardware: front-panel
// changes show within a poll, Axe-Edit can stay open, unplugging and replugging recovers.
// Typed commands write to the unit (scene, bypass, channel, preset, tempo, tap); nothing is
// written unless typed.

import type { AxeFxConnection } from '@riglight/axefx';
import { AXE_FX_III, type DeviceProfile, type Entry } from '@riglight/model';

/** One line for a store entry, with block IDs named by the profile. */
export function formatEntry(e: Entry, profile: DeviceProfile = AXE_FX_III): string {
  const t = e.target;
  const pending = e.state === 'pending' ? ' (pending)' : '';
  const v = e.value;
  switch (t.scope) {
    case 'preset':
      return t.field === 'number'
        ? `preset ${String(v)}${pending}`
        : `preset name "${String(v)}"${pending}`;
    case 'storedPresetName':
      return `stored preset ${String(t.preset)} "${String(v)}"`;
    case 'scene':
      return `scene ${String(Number(v) + 1)}${pending}`;
    case 'sceneName':
      return `scene ${String(t.scene + 1)} name "${String(v)}"`;
    case 'block': {
      const label = `${profile.block(t.block).label} (${String(t.block)})`;
      if (t.field === 'bypassed')
        return `${label} ${v === true ? 'bypassed' : 'engaged'}${pending}`;
      if (t.field === 'channel')
        return `${label} channel ${'ABCDEFGH'.charAt(Number(v))}${pending}`;
      return `${label} has ${String(v)} channel${v === 1 ? '' : 's'}`;
    }
    case 'tempo':
      return `tempo ${String(v)} BPM${pending}`;
    case 'looper':
      return `looper bits ${Number(v).toString(2).padStart(6, '0')}`;
    case 'firmware':
      return `firmware ${String(v)}`;
  }
}

/** Runs one typed command; returns a line to print. */
export function runCommand(connection: AxeFxConnection, line: string): string {
  const client = connection.client;
  const [word = '', a, b] = line.trim().split(/\s+/);
  if (word === '' || word === 'help') {
    return 'Commands: scene <1-8>, bypass <block id>, channel <block id> <A-D>, preset <number>, tempo <bpm>, tap, names <from> <to>, resync, q';
  }
  if (!client) return 'Not connected.';
  const n = Number(a);
  try {
    let ok: boolean;
    switch (word) {
      case 'scene':
        ok = client.setScene(n - 1);
        break;
      case 'bypass':
        ok = client.toggleBypass(n);
        break;
      case 'channel':
        ok = client.setChannel(n, 'ABCD'.indexOf((b ?? '').toUpperCase()));
        break;
      case 'preset':
        ok = client.selectPreset(n);
        break;
      case 'tempo':
        ok = client.setTempo(n);
        break;
      case 'tap':
        ok = client.tapTempo();
        break;
      case 'names': {
        const to = Number(b ?? a);
        for (let p = n; p <= to; p++) client.readPresetName(p);
        ok = client.state === 'live';
        break;
      }
      case 'resync':
        client.resync();
        ok = true;
        break;
      default:
        return `Unknown command "${word}". Type help.`;
    }
    return ok ? 'sent' : `not sent: the connection is ${client.state}`;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** Reply latency and how much traffic was used or ignored. */
export class TrafficStats {
  sent = 0;
  used = 0;
  ignored = 0;
  readonly #latencies: number[] = [];
  #lastSent: number | undefined;

  out(now: number): void {
    this.sent++;
    this.#lastSent = now;
  }

  in(now: number, used: boolean): void {
    if (!used) {
      this.ignored++;
      return;
    }
    this.used++;
    if (this.#lastSent !== undefined) this.#latencies.push(now - this.#lastSent);
    this.#lastSent = undefined;
  }

  summary(): string {
    const l = [...this.#latencies].sort((x, y) => x - y);
    const at = (q: number) => (l[Math.min(l.length - 1, Math.floor(q * l.length))] ?? 0).toFixed(1);
    return [
      `${String(this.sent)} sent, ${String(this.used)} used, ${String(this.ignored)} ignored (other clients' traffic)`,
      l.length > 0
        ? `reply time: median ${at(0.5)} ms, 99th percentile ${at(0.99)} ms, max ${at(1)} ms`
        : 'no replies',
    ].join('\n');
  }
}
