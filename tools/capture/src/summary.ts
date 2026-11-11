// A readable summary of a capture file: what each step sent and what came back, and the
// messages nobody asked for (the push-vs-poll question). `npm run capture -- summary <file>`.

import type { CaptureRecord, MetaRecord, RxRecord, StepRecord } from './records.ts';

export interface StepSummary {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
  readonly why: string;
  readonly result: string;
  readonly sent: number;
  /** Received messages, by description, with counts, in order of first arrival. */
  readonly received: readonly { readonly text: string; readonly count: number }[];
  /** Milliseconds from the step's first send to its first reply, for request steps. */
  readonly firstReplyMs: number | null;
}

export interface Summary {
  readonly meta?: MetaRecord;
  readonly steps: readonly StepSummary[];
  readonly rx: number;
  readonly tx: number;
  /** Fractal messages received during listen and manual steps, by step and description. */
  readonly unprompted: readonly {
    readonly step: string;
    readonly text: string;
    readonly count: number;
  }[];
}

export function summarize(records: readonly CaptureRecord[]): Summary {
  const meta = records.find((r): r is MetaRecord => r.k === 'meta');
  const steps: StepSummary[] = [];
  const unprompted: { step: string; text: string; count: number }[] = [];
  const begins = records.filter((r): r is StepRecord => r.k === 'step' && r.phase === 'begin');
  for (const begin of begins) {
    const end = records.find(
      (r): r is StepRecord => r.k === 'step' && r.phase === 'end' && r.id === begin.id,
    );
    const own = records.filter((r) => (r.k === 'rx' || r.k === 'tx') && r.step === begin.id);
    const rx = own.filter((r): r is RxRecord => r.k === 'rx');
    const received = new Map<string, number>();
    for (const r of rx) received.set(r.text, (received.get(r.text) ?? 0) + 1);
    const firstTx = own.find((r) => r.k === 'tx');
    const firstRx = rx[0];
    steps.push({
      id: begin.id,
      kind: begin.kind ?? '',
      title: begin.title ?? '',
      why: begin.why ?? '',
      result: end?.result ?? 'unfinished',
      sent: own.length - rx.length,
      received: [...received].map(([text, count]) => ({ text, count })),
      firstReplyMs: begin.kind === 'request' && firstTx && firstRx ? firstRx.t - firstTx.t : null,
    });
    if (begin.kind === 'listen' || begin.kind === 'manual') {
      for (const r of rx) {
        if (!r.msg) continue;
        const seen = unprompted.find((u) => u.step === begin.id && u.text === r.text);
        if (seen) seen.count++;
        else unprompted.push({ step: begin.id, text: r.text, count: 1 });
      }
    }
  }
  return {
    ...(meta && { meta }),
    steps,
    rx: records.filter((r) => r.k === 'rx').length,
    tx: records.filter((r) => r.k === 'tx').length,
    unprompted,
  };
}

export function formatSummary(s: Summary): string {
  const lines: string[] = [];
  if (s.meta) {
    const m = s.meta;
    lines.push(
      `${m.command}${m.script ? ` ${m.script}` : ''} on ${m.platform}-${m.arch}, Node ${m.node}, started ${m.startedAt}`,
      `output "${m.output}", inputs ${m.inputs.map((i) => `"${i}"`).join(', ')}, firmware ${m.firmware || 'not given'}`,
    );
    if (m.note) lines.push(`note: ${m.note}`);
  }
  lines.push(`${String(s.tx)} sent, ${String(s.rx)} received`, '');
  for (const step of s.steps) {
    const latency =
      step.firstReplyMs === null ? '' : `, first reply ${String(step.firstReplyMs)} ms`;
    lines.push(`${step.id} (${step.kind}): ${step.result}, ${String(step.sent)} sent${latency}`);
    for (const r of step.received) {
      lines.push(`    ${r.count > 1 ? `${String(r.count)} x ` : ''}${r.text}`);
    }
  }
  lines.push('', 'Sent by the unit without a request (listen and manual steps):');
  if (s.unprompted.length === 0) lines.push('    nothing');
  for (const u of s.unprompted) {
    lines.push(`    ${u.step}: ${u.count > 1 ? `${String(u.count)} x ` : ''}${u.text}`);
  }
  return lines.join('\n');
}
