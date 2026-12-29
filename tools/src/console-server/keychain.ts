// The provider key, from the macOS Keychain (spec 002 T067; research D7; FR-014, SC-006). Read
// only when the maintainer has confirmed a paid job (jobs.ts), never for an estimate and never
// sent to the browser. `security` is run with fixed arguments and no shell; its output (the key)
// is returned to the caller only, never logged. Without a key, paid jobs are refused with
// KEY_UNAVAILABLE and every review operation still works.
import { execFile } from 'node:child_process';
import { userInfo } from 'node:os';

export const KEYCHAIN_SERVICE = 'soro-gemini-api-key';

export type KeyResult = { ok: true; key: string } | { ok: false; code: 'KEY_UNAVAILABLE' };
export type KeyReader = () => Promise<KeyResult>;

type ExecFile = (
  file: string,
  args: readonly string[],
  opts: { timeout: number; shell: false },
  cb: (error: Error | null, stdout: string) => void,
) => void;

/** The Keychain item (`soro-gemini-api-key` unless `service` names another) for this macOS user. */
export function macKeychain(
  deps: { execFile?: ExecFile; user?: string; service?: string } = {},
): KeyReader {
  const run = deps.execFile ?? (execFile as unknown as ExecFile);
  const user = deps.user ?? userInfo().username;
  const service = deps.service ?? KEYCHAIN_SERVICE;
  return () =>
    new Promise((resolve) => {
      run(
        'security',
        ['find-generic-password', '-a', user, '-s', service, '-w'],
        { timeout: 10_000, shell: false },
        (error, stdout) => {
          const key = typeof stdout === 'string' ? stdout.trim() : '';
          resolve(error || !key ? { ok: false, code: 'KEY_UNAVAILABLE' } : { ok: true, key });
        },
      );
    });
}
