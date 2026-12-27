// T093, T095, T097, T098, T101: the device side of accounts. Linking keeps the identity; signing
// in merges the anonymous progress into the account before switching (FR-045); signing out wipes
// the account's data but keeps device-only state (FR-047); deletion needs a connection, deletes on
// the server first, then wipes everything (FR-048, FR-049).
import { BackendError, type Backend } from '../../src/api/client.ts';
import { migrate, type Db } from '../../src/db/index.ts';
import { saveAgeResult } from '../../src/identity/age.ts';
import {
  deleteIdentity,
  finishEmailLink,
  finishEmailSignIn,
  signOut,
  withProvider,
  wipeAccountData,
  type AccountDeps,
} from '../../src/identity/account.ts';
import { bootstrapIdentity, readIdentity } from '../../src/identity/bootstrap.ts';
import { setSetting } from '../../src/settings/store.ts';
import { unsyncedCount } from '../../src/sync/client.ts';
import { appendOp } from '../../src/sync/outbox.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';
import { expectSession, fakeAuth, session, type FakeAuth } from './fake-auth.ts';

type Invoked = { token: string; fn: string; body: unknown };

function fakeBackend(log: Invoked[], fail: Record<string, BackendError> = {}) {
  return (token: string): Backend => ({
    async rpc<T>(name: string) {
      log.push({ token, fn: `rpc:${name}`, body: null });
      if (fail[`rpc:${name}`]) throw fail[`rpc:${name}`];
      if (name === 'sync_push')
        return { appliedOpIds: [], serverHlc: '000000000000099.00000.server' } as T;
      return {
        completions: [],
        unlocks: [],
        attempts: [],
        settings: [],
        itemOutcomes: [],
        serverHlc: '000000000000099.00000.server',
      } as T;
    },
    async invoke<T>(fn: string, body: unknown) {
      log.push({ token, fn, body });
      if (fail[fn]) throw fail[fn];
      return { ok: true } as T;
    },
  });
}

async function setup(fail: Record<string, BackendError> = {}) {
  const db = memoryDb();
  await migrate(db);
  await saveAgeResult(db, { admitted: true, band: 'adult', policyVersion: '1.0.0', country: 'GB' });
  const auth = fakeAuth();
  const log: Invoked[] = [];
  const deps: AccountDeps = {
    db,
    auth,
    backendFor: fakeBackend(log, fail),
    register: async () => {},
    reinstallSafe: true,
    online: async () => true,
  };
  await bootstrapIdentity({ db, auth, register: deps.register, reinstallSafe: true });
  return { db, auth, log, deps };
}

async function someProgress(db: Db) {
  await db.withTransactionAsync(async () => {
    const hlc = await appendOp(db, { kind: 'completeLesson', lessonId: 'l1' });
    await db.runAsync('INSERT INTO completions (lesson_id, hlc) VALUES (?, ?)', 'l1', hlc);
  });
  await setSetting(db, 'theme', 'dark');
  await setSetting(db, 'micConsent', true);
}

const count = async (db: Db, table: string) =>
  (await db.getFirstAsync<{ n: number }>(`SELECT count(*) AS n FROM ${table}`))!.n;

describe('linking an email', () => {
  it('keeps the identity and stores the email; nothing is merged', async () => {
    const { db, auth, log, deps } = await setup();
    const anonId = auth.stored!.userId;
    expectSession(auth, session({ userId: anonId, isAnonymous: false, email: 'me@example.com' }));
    const r = await finishEmailLink(deps, {
      accessToken: 'a2',
      refreshToken: 'r2',
      expiresIn: 3600,
      userId: anonId,
    });
    expect(r.ok).toBe(true);
    expect(await readIdentity(db)).toMatchObject({
      identityId: anonId,
      isAnonymous: false,
      email: 'me@example.com',
    });
    expect(log.some((l) => l.fn === 'merge-anonymous')).toBe(false);
  });
});

describe('signing in to an existing account', () => {
  it('syncs as the anonymous identity, merges with the account token, then switches', async () => {
    const { db, auth, log, deps } = await setup();
    await someProgress(db);
    const anon = auth.stored!;
    const account = session({ isAnonymous: false, email: 'me@example.com' });
    expectSession(auth, account);
    const r = await finishEmailSignIn(deps, {
      accessToken: account.accessToken,
      refreshToken: account.refreshToken,
      expiresIn: 3600,
      userId: account.userId,
    });
    expect(r.ok).toBe(true);
    const merge = log.find((l) => l.fn === 'merge-anonymous')!;
    expect(merge.token).toBe(account.accessToken);
    expect(merge.body).toMatchObject({ anonymousAccessToken: anon.accessToken });
    // The anonymous push came first, with the anonymous token.
    expect(
      log.findIndex((l) => l.fn === 'rpc:sync_push' && l.token === anon.accessToken),
    ).toBeLessThan(log.indexOf(merge));
    expect(await readIdentity(db)).toMatchObject({
      identityId: account.userId,
      isAnonymous: false,
    });
    expect(await unsyncedCount(db)).toBe(0);
    expect(await count(db, 'completions')).toBe(1);
    const cursor = await db.getFirstAsync<{ pull_cursor: string | null }>(
      'SELECT pull_cursor FROM sync_state',
    );
    expect(cursor!.pull_cursor).toBe('000000000000099.00000.server'); // pulled the whole account
  });

  it('stays anonymous, with its progress, if the merge fails', async () => {
    const { db, auth, deps } = await setup({ 'merge-anonymous': new BackendError('NETWORK') });
    await someProgress(db);
    const anon = auth.stored!;
    const r = await finishEmailSignIn(deps, {
      accessToken: 'acc',
      refreshToken: 'r',
      expiresIn: 1,
      userId: 'other',
    });
    expect(r).toEqual({ ok: false, error: 'OFFLINE' });
    expect(auth.stored).toBe(anon);
    expect((await readIdentity(db))!.identityId).toBe(anon.userId);
    expect(await count(db, 'completions')).toBe(1);
  });

  it('an anonymous identity that never reached the server syncs its changes to the account', async () => {
    const { db, auth, deps } = await setup({ 'merge-anonymous': new BackendError('NOT_FOUND') });
    await someProgress(db);
    const account = session({ isAnonymous: false });
    expectSession(auth, account);
    const r = await finishEmailSignIn(deps, {
      accessToken: account.accessToken,
      refreshToken: 'r',
      expiresIn: 1,
      userId: account.userId,
    });
    expect(r.ok).toBe(true);
    expect(await unsyncedCount(db)).toBeGreaterThan(0); // still queued, for the account
  });

  it('with a provider: puts the anonymous session back if the merge fails', async () => {
    const { auth, deps } = await setup({ 'merge-anonymous': new BackendError('VALIDATION') });
    const anon = auth.stored!;
    (auth as FakeAuth).oauthResult = session({ isAnonymous: false });
    expectSession(auth, anon);
    const r = await withProvider(deps, 'google', 'signIn');
    expect(r).toEqual({ ok: false, error: 'FAILED' });
    expect(auth.calls).toContain(`setSession ${anon.accessToken}`);
  });

  it("with a provider: linking one that already has an account is 'TAKEN'", async () => {
    const { auth, deps } = await setup();
    (auth as FakeAuth).oauthResult = 'exists';
    expect(await withProvider(deps, 'google', 'link')).toEqual({ ok: false, error: 'TAKEN' });
  });
});

describe('signing out (FR-047)', () => {
  it("removes the account's data but keeps content, the age result and device-only settings", async () => {
    const { db, auth, deps } = await setup();
    await someProgress(db);
    await db.runAsync(
      "INSERT INTO item_outcomes (outcome_id, attempt_id, course_id, lesson_id, exercise_id, learning_item_id, outcome, input_kind) VALUES ('o1','a1','c','l1','e1','li','correct','typed')",
    );
    await db.runAsync(
      "INSERT INTO packs (pack_id, pack_version, path, bytes, installed_at) VALUES ('p', 1, 'x', 1, 'now')",
    );
    await signOut(deps);
    expect(auth.stored).toBeNull();
    for (const t of [
      'completions',
      'unlocks',
      'attempts',
      'sync_outbox',
      'item_outcomes',
      'identity',
    ]) {
      expect([t, await count(db, t)]).toEqual([t, 0]);
    }
    const settings = await db.getAllAsync<{ key: string }>('SELECT key FROM settings');
    expect(settings.map((s) => s.key)).toEqual(['micConsent']);
    expect(await count(db, 'age_screen')).toBe(1);
    expect(await count(db, 'packs')).toBe(1);
    // The per-item history is append-only again afterwards.
    await db.runAsync(
      "INSERT INTO item_outcomes (outcome_id, attempt_id, course_id, lesson_id, exercise_id, learning_item_id, outcome, input_kind) VALUES ('o2','a2','c','l1','e1','li','correct','typed')",
    );
    await expect(db.runAsync('DELETE FROM item_outcomes')).rejects.toThrow(/append-only/);
  });
});

describe('deleting (FR-048, FR-049)', () => {
  it('offline: tells the learner, and deletes nothing', async () => {
    const { db, log, deps } = await setup();
    await someProgress(db);
    const r = await deleteIdentity({ ...deps, online: async () => false });
    expect(r).toEqual({ ok: false, error: 'OFFLINE_REQUIRED' });
    expect(log.some((l) => l.fn === 'delete-identity')).toBe(false);
    expect(await count(db, 'completions')).toBe(1);
  });

  it('deletes on the server first, then wipes the device back to first launch', async () => {
    const { db, auth, log, deps } = await setup();
    await someProgress(db);
    const token = auth.stored!.accessToken;
    expect(await deleteIdentity(deps)).toEqual({ ok: true });
    expect(log.find((l) => l.fn === 'delete-identity')).toEqual({
      token,
      fn: 'delete-identity',
      body: { confirm: true },
    });
    expect(auth.stored).toBeNull();
    for (const t of ['completions', 'settings', 'age_screen', 'identity', 'sync_outbox']) {
      expect([t, await count(db, t)]).toEqual([t, 0]);
    }
  });

  it('a server failure leaves everything in place', async () => {
    const { db, auth, deps } = await setup({ 'delete-identity': new BackendError('FORBIDDEN') });
    await someProgress(db);
    expect(await deleteIdentity(deps)).toEqual({ ok: false, error: 'FAILED' });
    expect(auth.stored).not.toBeNull();
    expect(await count(db, 'completions')).toBe(1);
  });

  it('wipeAccountData is all-or-nothing', async () => {
    const { db } = await setup();
    await someProgress(db);
    await db.execAsync(
      'CREATE TRIGGER boom BEFORE DELETE ON identity BEGIN SELECT RAISE(ABORT, "boom"); END;',
    );
    await expect(wipeAccountData(db)).rejects.toThrow(/boom/);
    expect(await count(db, 'completions')).toBe(1);
    expect(await count(db, 'wipe_guard')).toBe(0);
  });
});
