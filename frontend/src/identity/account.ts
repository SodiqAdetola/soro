// Accounts on the device (T093 to T098, T101; FR-043, FR-045, FR-047 to FR-049). The screens call
// these; each runs under the sync lock (`exclusive`), so a background sync never pushes or pulls
// while the identity on the device is changing.
//
// - Linking (email code `link`, or Google or Apple `link`) keeps the same user ID, so nothing
//   needs merging: the device just stores the new session and email.
// - Signing in to an existing account from anonymous progress (FR-045): first sync as the
//   anonymous identity, then ask `merge-anonymous`, with the account's session, to merge the
//   anonymous identity's server rows and anything still unsynced into the account and erase the
//   anonymous identity. Only after that succeeds does the device switch session. Everything
//   queued is then delivered, and the next pull starts from the beginning, bringing down the
//   whole account.
// - Signing out (FR-047) removes the account's data from the device; the app then starts a new
//   anonymous identity. The age screen result stays: it belongs to the device.
// - Deleting (FR-048, FR-049) needs a connection. Offline, nothing is deleted. Afterwards the device
//   is wiped, age screen included, and the app is back at first launch.
import { NEVER_SYNCED_SETTINGS } from '@soro/engine';
import { BackendError, type Backend } from '../api/client.ts';
import type { Db } from '../db/index.ts';
import { backendSync, exclusive, markAllDelivered, pendingOps, syncOnce } from '../sync/client.ts';
import { readIdentity, writeIdentity, type RegisterIdentity } from './bootstrap.ts';
import type { CodeSession } from './email-code.ts';
import type { AuthApi, AuthSession, OAuthProvider } from './session.ts';

export type AccountDeps = {
  db: Db;
  auth: AuthApi;
  /** A backend client using this access token. */
  backendFor(accessToken: string): Backend;
  register: RegisterIdentity;
  reinstallSafe: boolean;
  online(): Promise<boolean>;
};

export type AccountError = 'OFFLINE' | 'TAKEN' | 'FAILED';
export type AccountResult = { ok: true; session: AuthSession } | { ok: false; error: AccountError };

const failure = (e: unknown): { ok: false; error: AccountError } => ({
  ok: false,
  error:
    e instanceof BackendError && ['NETWORK', 'NOT_SIGNED_IN', 'NOT_CONFIGURED'].includes(e.code)
      ? 'OFFLINE'
      : 'FAILED',
});

async function ageBandOf(db: Db) {
  return (await readIdentity(db))?.ageBand ?? null;
}

async function adopt(deps: AccountDeps, session: AuthSession): Promise<void> {
  await writeIdentity(deps.db, session, await ageBandOf(deps.db), deps.reinstallSafe);
}

/** After a `link` code: same user, now with an email (US5 scenario 7). */
export function finishEmailLink(deps: AccountDeps, code: CodeSession): Promise<AccountResult> {
  return exclusive(async () => {
    try {
      const session = await deps.auth.setSession(code.accessToken, code.refreshToken);
      await adopt(deps, session);
      return { ok: true, session };
    } catch (e) {
      return failure(e);
    }
  });
}

/** Merges the device's anonymous identity into the account whose tokens are given. 'merged':
 * the account now holds everything queued. 'local': the anonymous identity never reached the
 * server (it was never registered), so its queued changes simply sync to the account. */
async function mergeInto(
  deps: AccountDeps,
  anon: AuthSession | null,
  accountToken: string,
): Promise<'merged' | 'local'> {
  if (!anon?.isAnonymous) return 'local';
  // Deliver what the anonymous identity can, so the merge request carries little.
  await syncOnce(deps.db, backendSync(deps.backendFor(anon.accessToken)));
  const ops = await pendingOps(deps.db);
  if (ops === null) throw new Error('too many unsynced changes to merge in one request');
  try {
    await deps.backendFor(accountToken).invoke('merge-anonymous', {
      anonymousAccessToken: anon.accessToken,
      ops,
    });
    return 'merged';
  } catch (e) {
    if (e instanceof BackendError && e.code === 'NOT_FOUND') return 'local';
    throw e;
  }
}

async function afterSignIn(
  deps: AccountDeps,
  session: AuthSession,
  merged: 'merged' | 'local',
): Promise<void> {
  const { db } = deps;
  if (merged === 'merged') await markAllDelivered(db);
  await db.runAsync('UPDATE sync_state SET pull_cursor = NULL WHERE id = 1');
  const age = await db.getFirstAsync<{
    band: '13-17' | 'adult';
    policy_version: string;
    country: string;
  }>('SELECT band, policy_version, country FROM age_screen WHERE id = 1 AND admitted = 1');
  if (age) {
    await deps
      .register(session, {
        ageBand: age.band,
        agePolicyVersion: age.policy_version,
        country: age.country,
        deviceId: (await db.getFirstAsync<{ device_id: string }>(
          'SELECT device_id FROM sync_state',
        ))!.device_id,
        reinstallSafe: deps.reinstallSafe,
      })
      .catch(() => {});
  }
  await adopt(deps, session);
  await syncOnce(db, backendSync(deps.backendFor(session.accessToken)));
}

/** After a `signIn` code: merge the anonymous progress into the account, then switch (US5
 * scenario 10). If the merge fails, the device stays anonymous with its progress. */
export function finishEmailSignIn(deps: AccountDeps, code: CodeSession): Promise<AccountResult> {
  return exclusive(async () => {
    try {
      const anon = await deps.auth.currentSession();
      const merged =
        anon && anon.userId !== code.userId
          ? await mergeInto(deps, anon, code.accessToken)
          : 'local';
      const session = await deps.auth.setSession(code.accessToken, code.refreshToken);
      await afterSignIn(deps, session, merged);
      return { ok: true, session };
    } catch (e) {
      return failure(e);
    }
  });
}

/** Google or Apple. `link` keeps the anonymous user; 'TAKEN' means the provider already has an
 * account, which the learner can sign in to instead. `signIn` merges like the email path; if the
 * merge fails, the anonymous session is put back. Null: the learner cancelled. */
export function withProvider(
  deps: AccountDeps,
  provider: OAuthProvider,
  mode: 'link' | 'signIn',
): Promise<AccountResult | null> {
  return exclusive(async () => {
    const anon = await deps.auth.currentSession();
    let switched: AuthSession | null = null;
    try {
      if (mode === 'signIn' && anon?.isAnonymous) {
        await syncOnce(deps.db, backendSync(deps.backendFor(anon.accessToken)));
      }
      const outcome = await deps.auth.oauth(provider, mode);
      if (outcome === null) return null;
      if (outcome === 'exists') return { ok: false, error: 'TAKEN' };
      if (mode === 'link') {
        await adopt(deps, outcome);
        return { ok: true, session: outcome };
      }
      switched = outcome;
      const merged =
        anon && anon.userId !== outcome.userId
          ? await mergeInto(deps, anon, outcome.accessToken)
          : 'local';
      await afterSignIn(deps, outcome, merged);
      return { ok: true, session: outcome };
    } catch (e) {
      if (switched && anon) {
        await deps.auth.setSession(anon.accessToken, anon.refreshToken).catch(() => {});
      }
      return failure(e);
    }
  });
}

/** Removes the identity's data from the device, keeping content (packs, outlines, revisions),
 * the device ID and, unless `everything`, the age screen result and device-only settings. */
export async function wipeAccountData(db: Db, { everything = false } = {}): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('INSERT OR IGNORE INTO wipe_guard (id) VALUES (1)');
    for (const table of [
      'completions',
      'unlocks',
      'attempts',
      'sync_outbox',
      'event_outbox',
      'item_outcomes',
      'tips_seen',
      'invitation_state',
      // Phase 8e (T280, T285): unsent problem reports and the milestones seen. Pack deletions
      // are the device's, not the identity's, and stay.
      'report_outbox',
      'milestones_seen',
      'identity',
    ]) {
      await db.runAsync(`DELETE FROM ${table}`);
    }
    if (everything) {
      await db.runAsync('DELETE FROM settings');
      await db.runAsync('DELETE FROM age_screen');
    } else {
      const keep = NEVER_SYNCED_SETTINGS.map(() => '?').join(', ');
      await db.runAsync(
        `DELETE FROM settings${keep ? ` WHERE key NOT IN (${keep})` : ''}`,
        ...NEVER_SYNCED_SETTINGS,
      );
    }
    await db.runAsync('UPDATE sync_state SET last_hlc = NULL, pull_cursor = NULL WHERE id = 1');
    await db.runAsync('DELETE FROM wipe_guard');
  });
}

/** Signs out (FR-047). The screen has already warned about unsynced changes and offered to sync. */
export function signOut(deps: AccountDeps): Promise<void> {
  return exclusive(async () => {
    await deps.auth.signOutLocal();
    await wipeAccountData(deps.db);
  });
}

/** Syncs now, for the sign-out warning's "Sync now" (FR-047). */
export function syncNow(deps: AccountDeps): Promise<boolean> {
  return exclusive(async () => {
    const s = await deps.auth.currentSession();
    if (!s) return false;
    return (await syncOnce(deps.db, backendSync(deps.backendFor(s.accessToken)))).ok;
  });
}

export type DeleteResult = { ok: true } | { ok: false; error: 'OFFLINE_REQUIRED' | 'FAILED' };

/** Deletes the account or anonymous identity everywhere (FR-048, FR-049). */
export function deleteIdentity(deps: AccountDeps): Promise<DeleteResult> {
  return exclusive(async () => {
    if (!(await deps.online())) return { ok: false, error: 'OFFLINE_REQUIRED' };
    const s = await deps.auth.currentSession();
    if (s) {
      try {
        await deps.backendFor(s.accessToken).invoke('delete-identity', { confirm: true });
      } catch (e) {
        // A deleted or never-registered identity has nothing left on the server.
        if (!(e instanceof BackendError && e.code === 'NOT_FOUND')) {
          return {
            ok: false,
            error: failure(e).error === 'OFFLINE' ? 'OFFLINE_REQUIRED' : 'FAILED',
          };
        }
      }
    }
    await deps.auth.signOutLocal();
    await wipeAccountData(deps.db, { everything: true });
    return { ok: true };
  });
}
