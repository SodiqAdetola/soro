// Spec 002 T032: sign-in by email code; the "open the printed link", "not a reviewer" and
// "session ended" states; every bridge request carries both tokens.
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Guard } from '../src/auth/Guard.tsx';
import { useAuth } from '../src/auth/AuthProvider.tsx';
import {
  CONFIG,
  fakeAuthClient,
  fakeBridge,
  ok,
  refused,
  renderWith,
  REVIEWER,
  withConsoleToken,
} from './helpers.tsx';

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

function Probe() {
  const auth = useAuth();
  return (
    <button
      type="button"
      onClick={() =>
        void auth.review.decide({
          courseId: 'c',
          target: { item: 'zz.w1' },
          pass: 'text',
          decision: 'approve',
        })
      }
    >
      signed in
    </button>
  );
}

describe('sign-in', () => {
  it('without the startup link, says to open the link soro console printed, and calls nothing', async () => {
    const bridge = fakeBridge({});
    renderWith(
      <Guard>
        <Probe />
      </Guard>,
      { fetch: bridge.fetch, makeAuthClient: () => fakeAuthClient() },
    );
    expect(await screen.findByText('Open the link printed by soro console')).toBeTruthy();
    expect(bridge.calls).toEqual([]);
  });

  it('a refused console token is forgotten and shows the same screen', async () => {
    withConsoleToken('old');
    const bridge = fakeBridge({ 'GET /config': refused(401, 'CONSOLE_TOKEN') });
    renderWith(
      <Guard>
        <Probe />
      </Guard>,
      { fetch: bridge.fetch, makeAuthClient: () => fakeAuthClient() },
    );
    expect(await screen.findByTestId('no-console-token')).toBeTruthy();
    expect(window.sessionStorage.getItem('soro.consoleToken')).toBeNull();
  });

  it('signs in with an email code, then shows the console; requests carry both tokens', async () => {
    withConsoleToken();
    const bridge = fakeBridge({ 'GET /config': CONFIG, 'GET /session': ok(REVIEWER) });
    const client = fakeAuthClient(false);
    renderWith(
      <Guard>
        <Probe />
      </Guard>,
      { fetch: bridge.fetch, makeAuthClient: () => client },
    );
    fireEvent.change(await screen.findByLabelText('Email address'), {
      target: { value: 'reviewer@example.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    expect(await screen.findByText(/We sent a code to reviewer@example.test/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Code from the email'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('signed in')).toBeTruthy();
    expect(client.sent).toEqual(['reviewer@example.test']);
    const session = bridge.calls.find((c) => c.path === '/session')!;
    expect(session.headers).toMatchObject({
      'X-Soro-Console-Token': 'console-token-1',
      Authorization: 'Bearer access-2',
    });
  });

  it('a wrong code says so and stays on sign-in', async () => {
    withConsoleToken();
    const bridge = fakeBridge({ 'GET /config': CONFIG });
    renderWith(
      <Guard>
        <Probe />
      </Guard>,
      { fetch: bridge.fetch, makeAuthClient: () => fakeAuthClient(false) },
    );
    fireEvent.change(await screen.findByLabelText('Email address'), {
      target: { value: 'a@b.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    fireEvent.change(await screen.findByLabelText('Code from the email'), {
      target: { value: '000000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText(/That didn’t work/)).toBeTruthy();
    expect(screen.queryByText('signed in')).toBeNull();
  });

  it('a signed-in account that is not a reviewer is told so', async () => {
    withConsoleToken();
    const bridge = fakeBridge({
      'GET /config': CONFIG,
      'GET /session': refused(403, 'NOT_A_REVIEWER'),
    });
    renderWith(
      <Guard>
        <Probe />
      </Guard>,
      { fetch: bridge.fetch, makeAuthClient: () => fakeAuthClient() },
    );
    expect(await screen.findByText('This account isn’t a Soro reviewer')).toBeTruthy();
  });

  it('a session that ends under an action says the action was not recorded, then signs in in place', async () => {
    withConsoleToken();
    const bridge = fakeBridge({
      'GET /config': CONFIG,
      'GET /session': ok(REVIEWER),
      'POST /decisions': refused(401, 'SIGN_IN'),
    });
    renderWith(
      <Guard>
        <Probe />
      </Guard>,
      { fetch: bridge.fetch, makeAuthClient: () => fakeAuthClient() },
    );
    fireEvent.click(await screen.findByText('signed in'));
    expect(await screen.findByTestId('session-ended')).toBeTruthy();
    expect(screen.getByText(/so it was not recorded/)).toBeTruthy();
  });

  it('an unreachable bridge says to start it', async () => {
    withConsoleToken();
    const failing = jest.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    renderWith(
      <Guard>
        <Probe />
      </Guard>,
      { fetch: failing, makeAuthClient: () => fakeAuthClient() },
    );
    await waitFor(() => expect(screen.getByTestId('bridge-unreachable')).toBeTruthy());
  });
});
