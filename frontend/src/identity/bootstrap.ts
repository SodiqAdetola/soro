// The identity bootstrap (T092; FR-040, FR-041; research A9, R-07; data-model.md device table
// `identity`). Once the age screen has admitted the learner:
//   1. restore the stored session from secure storage. On iOS the Keychain normally keeps it
//      across an uninstall and reinstall, so a reinstalled app finds its anonymous identity again
//      and the first sync pulls its progress back (US5 scenario 2);
//   2. otherwise sign in anonymously: no sign-up step (US5 scenario 1);
//   3. register the identity with its age band, policy version, country and reinstall flag
//      (`register_identity`; no date of birth, FR-044);
//   4. write the device `identity` row, reusing `sync_state.device_id` as its device ID.
// Offline, steps 1 and 4 still give a usable identity when one was stored; the learner can always
// learn offline, and registration and sync wait for a connection.
import type { Db } from '../db/index.ts';
import { deviceId } from '../sync/outbox.ts';
import { loadAgeResult } from './age.ts';
import type { AuthApi, AuthSession } from './session.ts';

export type RegisterIdentity = (
  session: AuthSession,
  body: {
    ageBand: '13-17' | 'adult';
    agePolicyVersion: string;
    country: string;
    deviceId: string;
    reinstallSafe: boolean;
  },
) => Promise<void>;

export type BootstrapDeps = {
  db: Db;
  auth: AuthApi;
  register: RegisterIdentity;
  /** Whether this platform keeps the credential across reinstall (R-07). */
  reinstallSafe: boolean;
};

export type BootstrapResult =
  | { state: 'notAdmitted' }
  /** No stored session and no connection: learn offline; try again on reconnect. */
  | { state: 'offline' }
  | { state: 'ready'; session: AuthSession; registered: boolean };

/** R-07 (provisional, research.md): the iOS Keychain normally survives reinstall; Android's
 * Keystore-backed secure store does not, so Android learners see the at-risk notice. */
export function platformReinstallSafe(os: string): boolean {
  return os === 'ios';
}

export type IdentityRow = {
  identityId: string;
  isAnonymous: boolean;
  ageBand: '13-17' | 'adult' | null;
  reinstallSafe: boolean;
  email: string | null;
};

export async function readIdentity(db: Db): Promise<IdentityRow | null> {
  const r = await db.getFirstAsync<{
    identity_id: string;
    is_anonymous: number;
    age_band: '13-17' | 'adult' | null;
    reinstall_safe: number;
    email: string | null;
  }>(
    'SELECT identity_id, is_anonymous, age_band, reinstall_safe, email FROM identity WHERE id = 1',
  );
  return r
    ? {
        identityId: r.identity_id,
        isAnonymous: r.is_anonymous === 1,
        ageBand: r.age_band,
        reinstallSafe: r.reinstall_safe === 1,
        email: r.email,
      }
    : null;
}

/** Writes the device identity row for a session (also used after linking or signing in). */
export async function writeIdentity(
  db: Db,
  session: AuthSession,
  ageBand: '13-17' | 'adult' | null,
  reinstallSafe: boolean,
): Promise<void> {
  const dev = await deviceId(db);
  await db.runAsync(
    'INSERT INTO identity (id, identity_id, is_anonymous, age_band, reinstall_safe, device_id, email) ' +
      'VALUES (1, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET identity_id = excluded.identity_id, ' +
      'is_anonymous = excluded.is_anonymous, age_band = excluded.age_band, ' +
      'reinstall_safe = excluded.reinstall_safe, device_id = excluded.device_id, email = excluded.email',
    session.userId,
    session.isAnonymous ? 1 : 0,
    ageBand,
    reinstallSafe ? 1 : 0,
    dev,
    session.email,
  );
}

export async function bootstrapIdentity(deps: BootstrapDeps): Promise<BootstrapResult> {
  const { db, auth } = deps;
  const age = await loadAgeResult(db);
  if (!age?.admitted || !age.band || !age.country) return { state: 'notAdmitted' };

  let session = await auth.currentSession().catch(() => null);
  if (!session) {
    try {
      session = await auth.signInAnonymously();
    } catch {
      return { state: 'offline' };
    }
  }

  let registered = true;
  try {
    await deps.register(session, {
      ageBand: age.band,
      agePolicyVersion: age.policyVersion,
      country: age.country,
      deviceId: await deviceId(db),
      reinstallSafe: deps.reinstallSafe,
    });
  } catch {
    registered = false;
  }
  await writeIdentity(db, session, age.band, deps.reinstallSafe);
  return { state: 'ready', session, registered };
}
