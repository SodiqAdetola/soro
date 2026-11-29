// The command shape the `soro` CLI routes to (contracts/tools-cli.md).
import type { ParseArgsOptionsConfig } from 'node:util';
import type { Issue } from './issues.ts';

export type Context = {
  repoRoot: string;
  env: Record<string, string | undefined>;
  homeDir: string;
};

export type Outcome = { ok: boolean; data?: unknown; errors: Issue[]; warnings: Issue[] };

export type Values = Record<string, string | boolean | undefined>;

export type Command = {
  /** Space-separated words, e.g. "pack build". */
  name: string;
  summary: string;
  usage: string;
  options: ParseArgsOptionsConfig;
  /** Names for positional arguments, in order; each is passed to `run` as `values[name]`.
   * A command without this takes no positional arguments. */
  positionals?: readonly string[];
  run(values: Values, ctx: Context): Promise<Outcome>;
};

export class UsageError extends Error {}

export const failed = (code: string, message: string): Outcome => ({
  ok: false,
  errors: [{ code, message }],
  warnings: [],
});
