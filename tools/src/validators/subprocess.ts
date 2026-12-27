// The subprocess adapter (contracts/language-bundle.md; T177). It runs a pinned tool from
// `tools/python/` as `python -I -m <module>`, with JSON on stdin and stdout and a timeout. The child
// gets a minimal environment with no proxy settings and `SORO_NO_NETWORK=1`; the tools must honour
// it. Python never ships in the app, and CI uses recorded outputs, so CI needs no Python.
import { spawn } from 'node:child_process';
import { parseAdapterOutput, type AdapterOutput, type Validator } from './interface.ts';

export type SubprocessOptions = {
  adapter: string;
  version: string;
  /** The Python module, run with `-m`. */
  module: string;
  /** The interpreter; default `python3` (tools/python/README.md). */
  python?: string;
  timeoutMs?: number;
};

const KEEP_ENV = ['PATH', 'HOME', 'LANG', 'LC_ALL', 'PYTHONPATH', 'VIRTUAL_ENV', 'SYSTEMROOT'];

export function subprocessValidator(o: SubprocessOptions): Validator {
  const error = (message: string): AdapterOutput => ({
    verdict: 'error',
    score: 0,
    details: [{ message }],
  });
  return {
    adapter: o.adapter,
    version: o.version,
    validate(req) {
      const env: Record<string, string> = { SORO_NO_NETWORK: '1' };
      for (const k of KEEP_ENV) if (process.env[k] !== undefined) env[k] = process.env[k]!;
      return new Promise<AdapterOutput>((resolve) => {
        const child = spawn(o.python ?? 'python3', ['-I', '-m', o.module], {
          env,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
        let out = '';
        let settled = false;
        const done = (r: AdapterOutput) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve({ ...r, adapter: o.adapter, adapterVersion: o.version } as AdapterOutput);
        };
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          done(error('timeout'));
        }, o.timeoutMs ?? 30_000);
        child.stdout.on('data', (d: Buffer) => (out += d.toString('utf8')));
        child.on('error', (e) => done(error(e.message)));
        child.on('close', (code) => {
          if (code !== 0) return done(error(`exit ${code}`));
          try {
            done(parseAdapterOutput(JSON.parse(out)) ?? error('malformed output'));
          } catch {
            done(error('malformed output'));
          }
        });
        child.stdin.end(JSON.stringify(req));
      });
    },
  };
}
