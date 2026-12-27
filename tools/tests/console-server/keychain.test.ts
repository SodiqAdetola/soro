// Spec 002 T067: the Keychain read runs `security` with fixed arguments and no shell, and a
// missing item is KEY_UNAVAILABLE.
import { describe, expect, it, vi } from 'vitest';
import { KEYCHAIN_SERVICE, macKeychain } from '../../src/console-server/keychain.ts';

describe('macKeychain', () => {
  it('runs security find-generic-password with fixed arguments and no shell', async () => {
    const execFile = vi.fn((_f, _a, _o, cb: (e: Error | null, out: string) => void) =>
      cb(null, 'AIza-key\n'),
    );
    const read = macKeychain({ execFile, user: 'maintainer' });
    expect(await read()).toEqual({ ok: true, key: 'AIza-key' });
    expect(execFile).toHaveBeenCalledWith(
      'security',
      ['find-generic-password', '-a', 'maintainer', '-s', KEYCHAIN_SERVICE, '-w'],
      { timeout: 10_000, shell: false },
      expect.any(Function),
    );
  });

  it('a missing item or an empty answer is KEY_UNAVAILABLE', async () => {
    const missing = macKeychain({
      execFile: (_f, _a, _o, cb) => cb(new Error('not found'), ''),
      user: 'm',
    });
    expect(await missing()).toEqual({ ok: false, code: 'KEY_UNAVAILABLE' });
    const empty = macKeychain({ execFile: (_f, _a, _o, cb) => cb(null, '  \n'), user: 'm' });
    expect(await empty()).toEqual({ ok: false, code: 'KEY_UNAVAILABLE' });
  });
});
