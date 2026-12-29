// The `soro` command line (contracts/tools-cli.md; T035). Run as `pnpm soro <command>`.
// Every command exits non-zero on failure and prints machine-readable output with `--json`.
//   exit 0: success; 1: the command ran and found problems; 2: usage error or crash.
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { a11yContrastCommand } from './commands/a11y-contrast.ts';
import { checkCommand } from './commands/check.ts';
import { checkLanguageCommand } from './commands/check-language.ts';
import { courseGenerateCommand } from './commands/course-generate.ts';
import { budgetStatusCommand } from './commands/budget.ts';
import { consoleCommand, defaultConsoleDeps } from './commands/console.ts';
import { courseInitCommand } from './commands/course-init.ts';
import { contentLifecycleCommands } from './commands/content-lifecycle.ts';
import { contentMigrateCommand } from './commands/content-migrate.ts';
import { contentPullCommand } from './commands/content-pull.ts';
import { contentSaveCommand } from './commands/content-save.ts';
import { contentVerifyCommand } from './commands/content-verify.ts';
import { doctorCommand } from './commands/doctor.ts';
import { designCommands } from './commands/design.ts';
import {
  defaultDraftDeps,
  draftCommand,
  draftPendingCommand,
  draftSubmitCommand,
  draftSupersedeCommand,
} from './commands/draft.ts';
import { defaultEvalDeps, evalCommands } from './commands/eval.ts';
import { faultCommands } from './commands/faults.ts';
import { languageAddCommand, languageExportCommand } from './commands/language-add.ts';
import { localesLintCommand, localesPseudoCommand } from './commands/locales-lint.ts';
import { packBuildCommand } from './commands/pack-build.ts';
import { packTestCommand } from './commands/pack-test.ts';
import { packPublishCommand } from './commands/pack-publish.ts';
import { policyCommands } from './commands/policy.ts';
import { reportCommands } from './commands/report.ts';
import { reviewAuditCommands, reviewCommands, reviewReportsCommands } from './commands/review.ts';
import { statusCommand } from './commands/status.ts';
import { spotCheckRecordCommand, spotCheckStatusCommand } from './commands/spot-check.ts';
import { supportOpenCommand, supportRecoverCommand } from './commands/support-recover.ts';
import { defaultSynthesizeDeps, synthesizeCommand } from './commands/synthesize.ts';
import { templatesCommands } from './commands/templates.ts';
import { themeGenerateCommand } from './commands/theme-generate.ts';
import { defaultTtsExperimentDeps, ttsExperimentCommand } from './commands/tts-experiment.ts';
import { defaultTtsSmokeDeps, ttsSmokeCommand } from './commands/tts-smoke.ts';
import { unitTextsCommand } from './commands/unit-texts.ts';
import { UsageError, type Command, type Context, type Outcome } from './lib/command.ts';
import type { Issue } from './lib/issues.ts';

export const COMMANDS: Command[] = [
  packBuildCommand,
  packTestCommand,
  courseInitCommand,
  courseGenerateCommand,
  contentVerifyCommand,
  languageAddCommand,
  languageExportCommand,
  localesLintCommand,
  localesPseudoCommand,
  a11yContrastCommand,
  themeGenerateCommand,
  supportOpenCommand(),
  supportRecoverCommand(),
  ...policyCommands(),
  ...designCommands(),
  draftCommand(defaultDraftDeps()),
  draftPendingCommand((u, i) => fetch(u, i)),
  draftSubmitCommand((u, i) => fetch(u, i)),
  draftSupersedeCommand(),
  unitTextsCommand((u, i) => fetch(u, i)),
  ...templatesCommands(),
  synthesizeCommand(defaultSynthesizeDeps()),
  ttsSmokeCommand(defaultTtsSmokeDeps()),
  ttsExperimentCommand(defaultTtsExperimentDeps()),
  ...reviewCommands((u, i) => fetch(u, i)),
  spotCheckRecordCommand,
  spotCheckStatusCommand,
  ...reviewReportsCommands((u, i) => fetch(u, i)),
  checkCommand((u, i) => fetch(u, i)),
  checkLanguageCommand(),
  ...reviewAuditCommands((u, i) => fetch(u, i)),
  ...reportCommands((u, i) => fetch(u, i)),
  ...faultCommands((u, i) => fetch(u, i)),
  ...contentLifecycleCommands((u, i) => fetch(u, i)),
  packPublishCommand((u, i) => fetch(u, i)),
  contentPullCommand((u, i) => fetch(u, i)),
  contentSaveCommand,
  contentMigrateCommand,
  ...evalCommands(defaultEvalDeps()),
  statusCommand((u, i) => fetch(u, i)),
  budgetStatusCommand(),
  doctorCommand(),
  consoleCommand(defaultConsoleDeps(() => COMMANDS)),
];

export type Io = { out: (s: string) => void; err: (s: string) => void };

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export function defaultContext(env = process.env): Context {
  return { repoRoot, env, homeDir: homedir() };
}

function findCommand(
  args: string[],
  commands: Command[],
): { command: Command; rest: string[] } | undefined {
  for (const command of [...commands].sort((a, b) => b.name.length - a.name.length)) {
    const words = command.name.split(' ');
    if (words.every((w, i) => args[i] === w)) return { command, rest: args.slice(words.length) };
  }
  return undefined;
}

function help(commands: Command[]): string {
  return [
    'Usage: soro <command> [options] [--json]',
    '',
    'Commands:',
    ...commands.map((c) => `  ${c.usage}\n      ${c.summary}`),
  ].join('\n');
}

const formatIssue = (i: Issue) =>
  [i.code, i.packId ?? i.lessonId, i.exerciseId, i.itemId, i.path, i.message]
    .filter(Boolean)
    .join('  ');

export async function main(
  argv: string[],
  ctx: Context = defaultContext(),
  io: Io = {
    out: (s) => process.stdout.write(s + '\n'),
    err: (s) => process.stderr.write(s + '\n'),
  },
  commands: Command[] = COMMANDS,
): Promise<number> {
  const json = argv.includes('--json');
  const args = argv.filter((a) => a !== '--json');
  const report = (name: string, outcome: Outcome) => {
    if (json) {
      io.out(JSON.stringify({ command: name, ...outcome }));
    } else {
      for (const w of outcome.warnings) io.err(`warning: ${formatIssue(w)}`);
      for (const e of outcome.errors) io.err(`error: ${formatIssue(e)}`);
      if (outcome.data !== undefined) io.out(JSON.stringify(outcome.data, null, 2));
      io.out(outcome.ok ? `✓ ${name}` : `✗ ${name} failed (${outcome.errors.length} error(s))`);
    }
  };

  if (!args.length || args[0] === '--help' || args[0] === 'help') {
    io.out(help(commands));
    return args.length ? 0 : 2;
  }
  const found = findCommand(args, commands);
  if (!found) {
    report(args.join(' '), {
      ok: false,
      errors: [{ code: 'UNKNOWN_COMMAND', message: args.slice(0, 2).join(' ') }],
      warnings: [],
    });
    if (!json) io.err(help(commands));
    return 2;
  }
  const { command, rest } = found;
  try {
    const { values, positionals } = parseArgs({
      args: rest,
      options: command.options,
      allowPositionals: true,
      strict: true,
    });
    const names = command.positionals ?? [];
    if (positionals.length > names.length) {
      throw new UsageError(`unexpected argument: ${positionals[names.length]}`);
    }
    const named = Object.fromEntries(names.map((n, i) => [n, positionals[i]]));
    const outcome = await command.run(
      { ...(values as Record<string, string | boolean | undefined>), ...named },
      ctx,
    );
    report(command.name, outcome);
    return outcome.ok ? 0 : 1;
  } catch (e) {
    const usage =
      e instanceof UsageError || (e as { code?: string }).code?.startsWith('ERR_PARSE_ARGS');
    report(command.name, {
      ok: false,
      errors: [{ code: usage ? 'USAGE' : 'CRASH', message: (e as Error).message }],
      warnings: [],
    });
    if (usage && !json) io.err(`usage: ${command.usage}`);
    return 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // A reader that has gone away (`soro … | head`, or a stopped `soro console`'s parent) is not a
  // failure of the command.
  process.stdout.on('error', (e: NodeJS.ErrnoException) => {
    if (e.code !== 'EPIPE') throw e;
  });
  process.exitCode = await main(process.argv.slice(2));
}
