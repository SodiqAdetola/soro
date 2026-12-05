// T035: the `soro` CLI router: --json output, exit codes and usage errors.
import { describe, expect, it } from 'vitest';
import { main, type Io } from '../src/cli.ts';
import type { Command } from '../src/lib/command.ts';

const ctx = { repoRoot: '/repo', env: {}, homeDir: '/home' };

function capture(): Io & { stdout: string[]; stderr: string[] } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return { stdout, stderr, out: (s) => stdout.push(s), err: (s) => stderr.push(s) };
}

const fake = (name: string, ok: boolean): Command => ({
  name,
  summary: `the ${name} command`,
  usage: `soro ${name} [--flag <x>]`,
  options: { flag: { type: 'string' } },
  async run(values) {
    return ok
      ? { ok: true, data: { flag: values.flag ?? null }, errors: [], warnings: [{ code: 'W1' }] }
      : { ok: false, errors: [{ code: 'E1', message: 'bad' }], warnings: [] };
  },
});
const commands = [fake('pack build', true), fake('content verify', false), fake('pack', true)];

describe('soro CLI', () => {
  it('routes multi-word commands, preferring the longest match, and exits 0 on success', async () => {
    const io = capture();
    expect(await main(['pack', 'build', '--flag', 'x', '--json'], ctx, io, commands)).toBe(0);
    expect(JSON.parse(io.stdout[0]!)).toEqual({
      command: 'pack build',
      ok: true,
      data: { flag: 'x' },
      errors: [],
      warnings: [{ code: 'W1' }],
    });
  });

  it('exits 1 when the command reports errors, with --json on stdout', async () => {
    const io = capture();
    expect(await main(['content', 'verify', '--json'], ctx, io, commands)).toBe(1);
    expect(JSON.parse(io.stdout[0]!).errors).toEqual([{ code: 'E1', message: 'bad' }]);
  });

  it('prints human-readable output without --json', async () => {
    const io = capture();
    expect(await main(['content', 'verify'], ctx, io, commands)).toBe(1);
    expect(io.stderr).toEqual(['error: E1  bad']);
    expect(io.stdout.at(-1)).toMatch(/content verify failed/);
  });

  it('exits 2 for an unknown command', async () => {
    const io = capture();
    expect(await main(['nope', '--json'], ctx, io, commands)).toBe(2);
    expect(JSON.parse(io.stdout[0]!).errors[0].code).toBe('UNKNOWN_COMMAND');
  });

  it('exits 2 for unknown flags and stray arguments', async () => {
    for (const args of [
      ['pack', 'build', '--nope'],
      ['pack', 'build', 'extra'],
    ]) {
      const io = capture();
      expect(await main([...args, '--json'], ctx, io, commands)).toBe(2);
      expect(JSON.parse(io.stdout[0]!).errors[0].code).toBe('USAGE');
    }
  });

  it('exits 2 and reports CRASH when a command throws', async () => {
    const boom: Command = {
      ...fake('boom', true),
      run: async () => {
        throw new Error('kaput');
      },
    };
    const io = capture();
    expect(await main(['boom', '--json'], ctx, io, [boom])).toBe(2);
    expect(JSON.parse(io.stdout[0]!).errors).toEqual([{ code: 'CRASH', message: 'kaput' }]);
  });

  it('lists commands for --help', async () => {
    const io = capture();
    expect(await main(['--help'], ctx, io, commands)).toBe(0);
    expect(io.stdout[0]).toContain('soro pack build');
    expect(io.stdout[0]).toContain('soro content verify');
  });

  it('registers pack build and content verify', async () => {
    const { COMMANDS } = await import('../src/cli.ts');
    expect(COMMANDS.map((c) => c.name)).toEqual(
      expect.arrayContaining(['pack build', 'content verify']),
    );
  });
});
