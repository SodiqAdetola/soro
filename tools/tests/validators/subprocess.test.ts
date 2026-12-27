// T176 (TDD): the subprocess adapter (contracts/language-bundle.md): JSON on stdin and stdout, a
// timeout, `-I` passed, a non-zero exit is `error`, and no network. The "python" here is a fake
// executable fixture, so CI needs no Python.
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ContentItem, LanguageProfile } from '@soro/content-schema';
import { subprocessValidator } from '../../src/validators/subprocess.ts';

/** A fake interpreter: records its arguments and stdin, then prints `reply` and exits `code`. */
function fakePython(reply: string, code = 0, sleepMs = 0) {
  const dir = mkdtempSync(path.join(tmpdir(), 'soro-fake-py-'));
  const log = path.join(dir, 'log.json');
  const exe = path.join(dir, 'python');
  writeFileSync(
    exe,
    `#!/usr/bin/env node
let input = '';
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => setTimeout(() => {
  require('fs').writeFileSync(${JSON.stringify(log)}, JSON.stringify({ argv: process.argv.slice(2), input, env: process.env }));
  process.stdout.write(${JSON.stringify(reply)});
  process.exit(${code});
}, ${sleepMs}));
`,
  );
  chmodSync(exe, 0o755);
  return { exe, log: () => JSON.parse(readFileSync(log, 'utf8')) };
}

const req = {
  item: { itemId: 'zz.w1', version: 1, kind: 'text', text: 'abc' } as ContentItem,
  profile: { languageCode: 'zz-synthetic' } as LanguageProfile,
  resources: [],
  options: { k: 1 },
};
const ok = JSON.stringify({ verdict: 'flag', score: 0.5, details: [{ message: 'm' }] });

describe('subprocess adapter', () => {
  it('runs python -I -m <module> with JSON on stdin and parses JSON from stdout', async () => {
    const py = fakePython(ok);
    const v = subprocessValidator({
      adapter: 'tool-x',
      version: '2',
      module: 'soro_tool',
      python: py.exe,
    });
    const r = await v.validate(req);
    expect(r).toMatchObject({
      adapter: 'tool-x',
      adapterVersion: '2',
      verdict: 'flag',
      score: 0.5,
    });
    const { argv, input } = py.log();
    expect(argv).toEqual(['-I', '-m', 'soro_tool']);
    expect(JSON.parse(input)).toMatchObject({
      item: { itemId: 'zz.w1', text: 'abc' },
      options: { k: 1 },
    });
  });

  it('a non-zero exit is error', async () => {
    const v = subprocessValidator({
      adapter: 'x',
      version: '1',
      module: 'm',
      python: fakePython(ok, 3).exe,
    });
    expect((await v.validate(req)).verdict).toBe('error');
  });

  it('malformed output is error', async () => {
    const v = subprocessValidator({
      adapter: 'x',
      version: '1',
      module: 'm',
      python: fakePython('not json').exe,
    });
    expect((await v.validate(req)).verdict).toBe('error');
  });

  it('a timeout is error', async () => {
    const py = fakePython(ok, 0, 2000);
    const v = subprocessValidator({
      adapter: 'x',
      version: '1',
      module: 'm',
      python: py.exe,
      timeoutMs: 100,
    });
    expect((await v.validate(req)).verdict).toBe('error');
  });

  it('makes no network calls: the child gets no proxy settings and a network-off flag', async () => {
    const py = fakePython(ok);
    const prev = process.env.HTTPS_PROXY;
    process.env.HTTPS_PROXY = 'http://proxy.example';
    try {
      await subprocessValidator({
        adapter: 'x',
        version: '1',
        module: 'm',
        python: py.exe,
      }).validate(req);
    } finally {
      if (prev === undefined) delete process.env.HTTPS_PROXY;
      else process.env.HTTPS_PROXY = prev;
    }
    const { env } = py.log();
    expect(env.HTTPS_PROXY).toBeUndefined();
    expect(env.SORO_NO_NETWORK).toBe('1');
  });
});
