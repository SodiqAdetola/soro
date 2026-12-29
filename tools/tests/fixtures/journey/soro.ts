// `soro` inside the unit journey's world: `tsx soro.ts <base> <command…>`. The real command line and
// the real console; only the AI and voice providers, and the Keychain, are fake (providers.ts).
import { realpathSync } from 'node:fs';
import { COMMANDS, main } from '../../../src/cli.ts';
import { consoleCommand, defaultConsoleDeps } from '../../../src/commands/console.ts';
import { defaultDraftDeps, draftCommand, draftSubmitCommand } from '../../../src/commands/draft.ts';
import { defaultSynthesizeDeps, synthesizeCommand } from '../../../src/commands/synthesize.ts';
import type { Command } from '../../../src/lib/command.ts';
import { fakeWorld } from './providers.ts';
import { paths } from './world.ts';

const [base, ...argv] = process.argv.slice(2);
const at = realpathSync(base!);
const p = paths(at);
const fake = fakeWorld(at);
const swap: Command[] = [
  draftCommand({ ...defaultDraftDeps(), fetchFn: fake.fetchFn, providers: () => fake.text }),
  draftSubmitCommand(fake.fetchFn),
  synthesizeCommand({
    ...defaultSynthesizeDeps(),
    fetchFn: fake.fetchFn,
    providers: () => fake.voice,
  }),
  consoleCommand({
    ...defaultConsoleDeps(() => commands),
    keychain: () => Promise.resolve({ ok: true, key: 'journey-not-a-key' }),
  }),
];
const commands = COMMANDS.map((c) => swap.find((s) => s.name === c.name) ?? c);

process.exitCode = await main(
  argv,
  {
    repoRoot: p.repo,
    homeDir: at,
    env: {
      ...process.env,
      SORO_COURSES_ROOT: p.courses,
      SORO_DRAFTS_ROOT: p.drafts,
      SORO_AUDIO_CACHE: p.cache,
      SORO_COST_LOG: p.costLog,
      AI_LIVE: '0',
    },
  },
  undefined,
  commands,
);
// A held provider call would keep the process open.
if (argv[0] === 'console') process.exit();
