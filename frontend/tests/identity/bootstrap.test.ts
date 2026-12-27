// T092: the identity bootstrap (FR-040, FR-041; research A9, R-07; US5 scenarios 1 and 2).
import { migrate } from '../../src/db/index.ts';
import { saveAgeResult } from '../../src/identity/age.ts';
import {
  bootstrapIdentity,
  platformReinstallSafe,
  readIdentity,
  type RegisterIdentity,
} from '../../src/identity/bootstrap.ts';
import { deviceId } from '../../src/sync/outbox.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';
import { fakeAuth, session } from './fake-auth.ts';

async function admittedDb(band: '13-17' | 'adult' = 'adult') {
  const db = memoryDb();
  await migrate(db);
  await saveAgeResult(db, { admitted: true, band, policyVersion: '1.0.0', country: 'GB' });
  return db;
}

function recorder() {
  const calls: Parameters<RegisterIdentity>[] = [];
  const register: RegisterIdentity = async (...args) => void calls.push(args);
  return { calls, register };
}

describe('bootstrapIdentity', () => {
  it('does nothing until the age screen has admitted the learner', async () => {
    const db = memoryDb();
    await migrate(db);
    const auth = fakeAuth();
    expect(
      await bootstrapIdentity({ db, auth, register: recorder().register, reinstallSafe: true }),
    ).toEqual({ state: 'notAdmitted' });
    await saveAgeResult(db, { admitted: false, band: null, policyVersion: '1.0.0', country: 'GB' });
    expect(
      (await bootstrapIdentity({ db, auth, register: recorder().register, reinstallSafe: true }))
        .state,
    ).toBe('notAdmitted');
    expect(auth.calls).toEqual([]);
  });

  it('first launch: signs in anonymously, registers the result, and writes the identity row', async () => {
    const db = await admittedDb('13-17');
    const auth = fakeAuth();
    const { calls, register } = recorder();
    const r = await bootstrapIdentity({ db, auth, register, reinstallSafe: true });
    expect(r.state).toBe('ready');
    expect(auth.calls).toEqual(['currentSession', 'signInAnonymously']);
    const dev = await deviceId(db);
    expect(calls).toEqual([
      [
        auth.stored,
        {
          ageBand: '13-17',
          agePolicyVersion: '1.0.0',
          country: 'GB',
          deviceId: dev,
          reinstallSafe: true,
        },
      ],
    ]);
    expect(await readIdentity(db)).toEqual({
      identityId: auth.stored!.userId,
      isAnonymous: true,
      ageBand: '13-17',
      reinstallSafe: true,
      email: null,
    });
    const row = await db.getFirstAsync<{ device_id: string }>('SELECT device_id FROM identity');
    expect(row!.device_id).toBe(dev);
  });

  it('after a reinstall, restores the stored identity instead of creating a new one (iOS Keychain)', async () => {
    const kept = session();
    const auth = fakeAuth(kept); // the Keychain still holds the session; SQLite is new
    const db = await admittedDb();
    const r = await bootstrapIdentity({
      db,
      auth,
      register: recorder().register,
      reinstallSafe: true,
    });
    expect(r).toMatchObject({ state: 'ready', session: kept });
    expect(auth.calls).not.toContain('signInAnonymously');
    expect((await readIdentity(db))!.identityId).toBe(kept.userId);
  });

  it('restores a signed-in account too, keeping its email', async () => {
    const account = session({ isAnonymous: false, email: 'me@example.com' });
    const db = await admittedDb();
    await bootstrapIdentity({
      db,
      auth: fakeAuth(account),
      register: recorder().register,
      reinstallSafe: false,
    });
    expect(await readIdentity(db)).toMatchObject({
      isAnonymous: false,
      email: 'me@example.com',
      reinstallSafe: false,
    });
  });

  it('offline with no stored session: the learner keeps learning; nothing is registered', async () => {
    const db = await admittedDb();
    const auth = fakeAuth();
    auth.online = false;
    const { calls, register } = recorder();
    expect(await bootstrapIdentity({ db, auth, register, reinstallSafe: true })).toEqual({
      state: 'offline',
    });
    expect(calls).toEqual([]);
    expect(await readIdentity(db)).toBeNull();
  });

  it('a failed registration still gives a usable identity, marked not registered', async () => {
    const db = await admittedDb();
    const r = await bootstrapIdentity({
      db,
      auth: fakeAuth(),
      register: async () => {
        throw new Error('NETWORK');
      },
      reinstallSafe: true,
    });
    expect(r).toMatchObject({ state: 'ready', registered: false });
    expect(await readIdentity(db)).not.toBeNull();
  });

  it('never sends a date of birth: registration carries only the screen result', async () => {
    const db = await admittedDb();
    const { calls, register } = recorder();
    await bootstrapIdentity({ db, auth: fakeAuth(), register, reinstallSafe: true });
    expect(Object.keys(calls[0]![1]).sort()).toEqual(
      ['ageBand', 'agePolicyVersion', 'country', 'deviceId', 'reinstallSafe'].sort(),
    );
  });

  it('only iOS counts as reinstall-safe for now (R-07)', () => {
    expect(platformReinstallSafe('ios')).toBe(true);
    expect(platformReinstallSafe('android')).toBe(false);
    expect(platformReinstallSafe('web')).toBe(false);
  });
});
