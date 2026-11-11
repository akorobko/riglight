// Starts the virtual deck: npm run deck [-- options], then open the address it prints. It runs
// its own simulator; commands typed here (or in the page's Unit field) go to it.

import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { DECK_NAMES, VirtualDeck, type DeckName, type ProfileName } from './server.ts';

export const USAGE = `Virtual deck: the Riglight keys on a web page, with a simulated Axe-Fx III.

  --port <n>            HTTP port (default 8080)
  --deck <name>         ${DECK_NAMES.join(', ')} (default xl)
  --profile <name>      profile shown first: riglight, own (default riglight)
  --no-din              no 5-pin MIDI cable: no tuner note, no beat

Type simulator commands while it runs (help lists them).
`;

const { values } = parseArgs({
  options: {
    port: { type: 'string', default: '8080' },
    deck: { type: 'string', default: 'xl' },
    profile: { type: 'string', default: 'riglight' },
    'no-din': { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
});

const oneOf = <T extends string>(v: string, options: readonly T[], what: string): T => {
  if ((options as readonly string[]).includes(v)) return v as T;
  throw new Error(`unknown ${what} "${v}"; expected one of ${options.join(', ')}`);
};

if (values.help) {
  process.stdout.write(USAGE);
} else {
  const deck = new VirtualDeck({
    port: Number(values.port),
    deck: oneOf<DeckName>(values.deck, DECK_NAMES, 'deck'),
    profile: oneOf<ProfileName>(values.profile, ['riglight', 'own'], 'profile'),
    din: !values['no-din'],
  });
  await deck.start();
  process.stdout.write(`virtual deck on ${deck.url}\n`);
  const stop = () => {
    void deck.stop().then(() => process.exit(0));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  if (process.stdin.isTTY) {
    const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
    rl.on('line', (line) => {
      process.stdout.write(`${deck.command(line)}\n`);
      rl.prompt();
    });
    rl.on('close', stop);
    rl.prompt();
  }
}
