// T097 (with T088 and T092 at app start): the account screens. The age screen comes before the
// app and the identity bootstrap runs once admitted; the Account settings section is the entry
// point; email-code sign-up keeps the identity, and an address that already has an account offers
// sign-in instead; rate limits show the wait (FR-043); signing out warns about unsynced changes
// and offers to sync (FR-047); deleting needs explicit confirmation and a connection (FR-048,
// FR-049); support is reachable for recovery (FR-043).
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet, Text } from 'react-native';
import { AccountMethodsScreen } from '../../app/account/index.tsx';
import { DeleteAccountScreen } from '../../app/account/delete.tsx';
import { AccountManageScreen } from '../../app/account/manage.tsx';
import { EmailCodeScreen } from '../../app/account/email.tsx';
import { SignOutScreen } from '../../app/account/sign-out.tsx';
import { SettingsScreen } from '../../app/(tabs)/settings.tsx';
import { BackendError, type Backend } from '../../src/api/client.ts';
import { DbProvider } from '../../src/db/context.tsx';
import { migrate } from '../../src/db/index.ts';
import { I18nProvider } from '../../src/i18n/index.ts';
import { saveAgeResult, type AgeBand } from '../../src/identity/age.ts';
import { readIdentity } from '../../src/identity/bootstrap.ts';
import { IdentityProvider, type IdentityServices } from '../../src/identity/IdentityProvider.tsx';
import type { OAuthProvider } from '../../src/identity/session.ts';
import { ACCOUNT_SECTION } from '../../src/settings/Account.tsx';
import { SETTINGS_SECTIONS } from '../../src/settings/registry.ts';
import { appendOp } from '../../src/sync/outbox.ts';
import { colors } from '../../src/ui/theme.generated.ts';
import { expectAccessible } from '../helpers/a11y.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';
import { TestShell } from '../helpers/safe-area.tsx';
import { expectSession, fakeAuth, session } from '../identity/fake-auth.ts';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({}),
  useFocusEffect: () => {},
}));
beforeEach(() => jest.clearAllMocks());

type Call = { token: string; fn: string; body: unknown };
const PULL = {
  completions: [],
  unlocks: [],
  attempts: [],
  settings: [],
  itemOutcomes: [],
  serverHlc: '000000000000099.00000.server',
};

/** A backend whose Edge Function answers are set per test; RPCs are a quiet sync server. */
function fakeBackend(calls: Call[], answer: (fn: string, body: unknown) => unknown) {
  return (token: string): Backend => ({
    async rpc<T>(name: string) {
      calls.push({ token, fn: `rpc:${name}`, body: null });
      if (name === 'sync_push') return { appliedOpIds: [], serverHlc: PULL.serverHlc } as T;
      return PULL as T;
    },
    async invoke<T>(fn: string, body: unknown) {
      calls.push({ token, fn, body });
      return answer(fn, body) as T;
    },
  });
}

async function setup({
  admitted = true,
  band = 'adult' as AgeBand,
  stored = null as ReturnType<typeof session> | null,
  online = true,
  oauthProviders = [] as OAuthProvider[],
  supportEmail = null as string | null,
  answer = (() => ({ sent: true })) as (fn: string, body: unknown) => unknown,
} = {}) {
  const db = memoryDb();
  await migrate(db);
  if (admitted)
    await saveAgeResult(db, { admitted: true, band, policyVersion: '1.0.0', country: 'GB' });
  const auth = fakeAuth(stored);
  const calls: Call[] = [];
  const net = { online };
  const services: IdentityServices = {
    auth,
    backendFor: fakeBackend(calls, answer),
    register: async () => {},
    reinstallSafe: true,
    online: async () => net.online,
    oauthProviders,
    supportEmail,
    onReconnect: () => () => {},
  };
  return { db, auth, calls, services, net };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

async function show(c: Ctx, ui: ReactNode) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TestShell>
      <DbProvider db={c.db}>
        <I18nProvider locale="en">
          <IdentityProvider services={c.services} country={() => 'GB'}>
            {children}
          </IdentityProvider>
        </I18nProvider>
      </DbProvider>
    </TestShell>
  );
  const r = await render(<>{ui}</>, { wrapper });
  // The bootstrap has written the device identity.
  await waitFor(async () => expect(await readIdentity(c.db)).not.toBeNull());
  return r;
}

const typeInto = (label: string, value: string) =>
  fireEvent.changeText(screen.getByLabelText(label), value);
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

describe('at app start (T088, T092)', () => {
  it('shows the age screen first, then the app once admitted, with an anonymous identity', async () => {
    const c = await setup({ admitted: false });
    await render(
      <TestShell>
        <DbProvider db={c.db}>
          <I18nProvider locale="en">
            <IdentityProvider services={c.services} country={() => 'GB'}>
              <Text>the app</Text>
            </IdentityProvider>
          </I18nProvider>
        </DbProvider>
      </TestShell>,
    );
    expect(await screen.findByTestId('age-screen')).toBeTruthy();
    expect(screen.queryByText('the app')).toBeNull();
    await typeInto('Day', '1');
    await typeInto('Month', '1');
    await typeInto('Year', '1990');
    await press('Continue');
    expect(await screen.findByText('the app')).toBeTruthy();
    await waitFor(() => expect(c.auth.calls).toContain('signInAnonymously'));
    expect((await readIdentity(c.db))?.isAnonymous).toBe(true);
  });

  it('with no backend configured, the app still opens (offline from installed packs)', async () => {
    const c = await setup();
    await render(
      <TestShell>
        <DbProvider db={c.db}>
          <I18nProvider locale="en">
            <IdentityProvider services={null}>
              <Text>the app</Text>
            </IdentityProvider>
          </I18nProvider>
        </DbProvider>
      </TestShell>,
    );
    expect(await screen.findByText('the app')).toBeTruthy();
  });
});

describe('the Account settings section', () => {
  it('is registered last, after Lessons', () => {
    expect(SETTINGS_SECTIONS.at(-1)).toBe(ACCOUNT_SECTION);
  });

  it('anonymous: invites to create an account or sign in, and offers "Delete my data"', async () => {
    const c = await setup();
    await show(c, <SettingsScreen sections={[ACCOUNT_SECTION]} />);
    expect(await screen.findByText('Keep your progress safe')).toBeTruthy();
    expectAccessible(screen as never);
    // On surface like every settings group, never brand-field (README "Colour", T230).
    const card = StyleSheet.flatten(screen.getByTestId('settings-group-card').props.style);
    expect(card.backgroundColor).toBe(colors.light.surface);
    expect(card.backgroundColor).not.toBe(colors.light.brandField);
    const create = screen.getByRole('button', { name: 'Create an account' });
    expect(StyleSheet.flatten(create.props.style).backgroundColor).toBe(colors.light.primary);
    await press('Create an account');
    expect(mockRouter.push).toHaveBeenLastCalledWith({
      pathname: '/account',
      params: { mode: 'create' },
    });
    await press('I already have an account');
    expect(mockRouter.push).toHaveBeenLastCalledWith({
      pathname: '/account',
      params: { mode: 'signIn' },
    });
    await press('Delete my data');
    expect(mockRouter.push).toHaveBeenLastCalledWith('/account/delete');
  });

  it('uses the neutral teen wording for 13-17s', async () => {
    const c = await setup({ band: '13-17' });
    await show(c, <SettingsScreen sections={[ACCOUNT_SECTION]} />);
    expect(await screen.findByText('Learn on any device')).toBeTruthy();
    expect(screen.queryByText('Keep your progress safe')).toBeNull();
  });

  it('signed in: a row with the email pushes the Account screen; no "Delete my data"', async () => {
    const c = await setup({ stored: session({ isAnonymous: false, email: 'ada@example.com' }) });
    await show(c, <SettingsScreen sections={[ACCOUNT_SECTION]} />);
    await press('Signed in as ada@example.com');
    expect(mockRouter.push).toHaveBeenLastCalledWith('/account/manage');
    expect(screen.queryByRole('button', { name: 'Delete my data' })).toBeNull();
  });

  it('the Account screen: the email, Sign out (pushed), and Delete account as a destructive button', async () => {
    const c = await setup({ stored: session({ isAnonymous: false, email: 'ada@example.com' }) });
    const onSignOut = jest.fn();
    const onDelete = jest.fn();
    await show(c, <AccountManageScreen onSignOut={onSignOut} onDelete={onDelete} />);
    expect(await screen.findByText('ada@example.com')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Account' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
    expectAccessible(screen as never);
    await press('Sign out');
    expect(onSignOut).toHaveBeenCalled();
    const del = screen.getByRole('button', { name: 'Delete account' });
    const look = StyleSheet.flatten(del.props.style);
    expect(look.backgroundColor).toBe('transparent');
    expect(StyleSheet.flatten(screen.getByText('Delete account').props.style).color).toBe(
      colors.light.incorrect,
    );
    await fireEvent.press(del);
    expect(onDelete).toHaveBeenCalled();
  });
});

describe('sign up and sign in with an email code', () => {
  it('create: email, then code; the identity keeps its ID and gains the email', async () => {
    const c = await setup({
      answer: (fn, body) =>
        (body as { action: string }).action === 'verify'
          ? {
              session: {
                accessToken: 'at-link',
                refreshToken: 'rt-link',
                expiresIn: 3600,
                userId: 'x',
              },
            }
          : { sent: true },
    });
    const onDone = jest.fn();
    await show(c, <EmailCodeScreen mode="create" onDone={onDone} />);
    const before = (await readIdentity(c.db))!;
    expectSession(c.auth, { ...c.auth.stored!, isAnonymous: false, email: 'ada@example.com' });

    await typeInto('Email address', 'not an email');
    await press('Send code');
    expect(await screen.findByText('Please enter a valid email address.')).toBeTruthy();

    await typeInto('Email address', ' Ada@Example.com ');
    await press('Send code');
    expect(await screen.findByText(/We sent a code to Ada@Example.com/)).toBeTruthy();
    expect(c.calls.find((x) => x.fn === 'email-code')?.body).toEqual({
      action: 'request',
      purpose: 'link',
      email: 'ada@example.com',
    });
    expectAccessible(screen as never);

    await typeInto('Code', '12345678');
    await press('Continue');
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const after = (await readIdentity(c.db))!;
    expect(after.identityId).toBe(before.identityId);
    expect(after).toMatchObject({ isAnonymous: false, email: 'ada@example.com' });
  });

  it('an address that already has an account offers sign-in instead', async () => {
    const c = await setup({
      answer: (_fn, body) => {
        if ((body as { purpose: string }).purpose === 'link') throw new BackendError('CONFLICT');
        return { sent: true };
      },
    });
    await show(c, <EmailCodeScreen mode="create" onDone={jest.fn()} />);
    await typeInto('Email address', 'ada@example.com');
    await press('Send code');
    expect(await screen.findByText(/already has an account/)).toBeTruthy();
    await press('Sign in instead');
    expect(await screen.findByText('Sign in')).toBeTruthy();
    await press('Send code');
    expect(await screen.findByText('Check your email')).toBeTruthy();
    expect(c.calls.filter((x) => x.fn === 'email-code').at(-1)?.body).toMatchObject({
      purpose: 'signIn',
    });
  });

  it('rate limits show how long to wait; a wrong code says so', async () => {
    let limited = true;
    const c = await setup({
      answer: (_fn, body) => {
        if ((body as { action: string }).action === 'request') {
          if (limited) throw new BackendError('RATE_LIMITED', 90);
          return { sent: true };
        }
        throw new BackendError('VALIDATION', undefined, [{ path: ['code'], code: 'invalid_code' }]);
      },
    });
    await show(c, <EmailCodeScreen mode="signIn" onDone={jest.fn()} />);
    await typeInto('Email address', 'ada@example.com');
    await press('Send code');
    expect(await screen.findByText('Please wait 2 minutes and try again.')).toBeTruthy();
    limited = false;
    await press('Send code');
    await typeInto('Code', '000000');
    await press('Continue');
    expect(await screen.findByText("That code isn't right, or it has expired.")).toBeTruthy();
  });

  it('offline: says a connection is needed', async () => {
    const c = await setup({
      answer: () => {
        throw new BackendError('NETWORK');
      },
    });
    await show(c, <EmailCodeScreen mode="create" onDone={jest.fn()} />);
    await typeInto('Email address', 'ada@example.com');
    await press('Send code');
    expect(await screen.findByText('You need to be online to do this.')).toBeTruthy();
  });
});

describe('the sign-up methods screen', () => {
  it('offers email always; Google and Apple only when enabled; support for recovery', async () => {
    const c = await setup({ supportEmail: 'help@soro.example' });
    const onEmail = jest.fn();
    await show(c, <AccountMethodsScreen mode="signIn" onEmail={onEmail} onDone={jest.fn()} />);
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Continue with Apple' })).toBeNull();
    await press('Continue with email');
    expect(onEmail).toHaveBeenCalledWith('signIn');
    await press("Can't sign in? Contact support");
    expect(screen.getByTestId('account-support-body').props.children).toMatch(/help@soro\.example/);
    expectAccessible(screen as never);
  });

  it('Google linking keeps the identity; a Google account that exists switches to sign-in', async () => {
    const c = await setup({ oauthProviders: ['google'] });
    await show(c, <AccountMethodsScreen mode="create" onEmail={jest.fn()} onDone={jest.fn()} />);
    c.auth.oauthResult = 'exists';
    await press('Continue with Google');
    expect(await screen.findByText(/already has an account/)).toBeTruthy();
    expect(c.auth.calls).toContain('oauth google link');
    expect(screen.getByText('Sign in')).toBeTruthy();
  });
});

describe('signing out (FR-047)', () => {
  async function signedInWithUnsynced() {
    const c = await setup({ stored: session({ isAnonymous: false, email: 'ada@example.com' }) });
    await show(c, <Text>.</Text>);
    await c.db.withTransactionAsync(async () => {
      const hlc = await appendOp(c.db, { kind: 'completeLesson', lessonId: 'l1' });
      await c.db.runAsync('INSERT INTO completions (lesson_id, hlc) VALUES (?, ?)', 'l1', hlc);
    });
    await screen.unmount();
    return c;
  }

  it('warns about unsynced changes and offers to sync first', async () => {
    const c = await signedInWithUnsynced();
    const onDone = jest.fn();
    await show(c, <SignOutScreen onDone={onDone} onCancel={jest.fn()} />);
    expect(
      await screen.findByText(
        "1 change hasn't reached your account yet. Sync now so nothing is lost.",
      ),
    ).toBeTruthy();
    expectAccessible(screen as never);
    await press('Sync now');
    // The quiet fake server acknowledges nothing, so the change is still unsynced: the warning
    // stays, and "Sign out anyway" remains the way out.
    await waitFor(() => expect(c.calls.some((x) => x.fn === 'rpc:sync_push')).toBe(true));
    await press('Sign out anyway');
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(c.auth.calls).toContain('signOutLocal');
    expect(await c.db.getFirstAsync('SELECT 1 FROM completions')).toBeNull();
    // A new anonymous identity starts.
    await waitFor(async () => expect((await readIdentity(c.db))?.isAnonymous).toBe(true));
  });

  it('with nothing unsynced, just confirms', async () => {
    const c = await setup({ stored: session({ isAnonymous: false, email: 'ada@example.com' }) });
    await show(c, <SignOutScreen onDone={jest.fn()} onCancel={jest.fn()} />);
    expect(await screen.findByText('Sign out?')).toBeTruthy();
    expect(screen.queryByTestId('sign-out-unsynced')).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });
});

describe('deleting (FR-048, FR-049)', () => {
  it('needs a connection: offline, nothing is deleted', async () => {
    const c = await setup({ online: false });
    await show(c, <DeleteAccountScreen onCancel={jest.fn()} />);
    expect(screen.getByText('Delete your data?')).toBeTruthy();
    await press('Delete permanently');
    expect(await screen.findByText('You need to be online to do this.')).toBeTruthy();
    expect(c.calls.some((x) => x.fn === 'delete-identity')).toBe(false);
    expect(await readIdentity(c.db)).not.toBeNull();
  });

  it('after explicit confirmation, deletes on the server, wipes the phone and starts again', async () => {
    const c = await setup({ stored: session({ isAnonymous: false, email: 'ada@example.com' }) });
    await show(c, <DeleteAccountScreen onCancel={jest.fn()} />);
    expect(screen.getByText('Delete your account?')).toBeTruthy();
    expectAccessible(screen as never);
    await press('Delete permanently');
    expect(await screen.findByTestId('age-screen')).toBeTruthy();
    expect(c.calls.find((x) => x.fn === 'delete-identity')?.body).toEqual({ confirm: true });
    expect(await c.db.getFirstAsync('SELECT 1 FROM age_screen')).toBeNull();
    expect(await readIdentity(c.db)).toBeNull();
  });
});
