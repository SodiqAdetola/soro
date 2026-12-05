// T229: the navigation rules (docs/design/README.md "Navigation"). Every route file in
// `frontend/app/` is classified; top-level screens are the tabs (Learn, Settings); every pushed
// screen renders a back control that goes back; lessons are modal; and the stack options keep the
// iOS swipe-back gesture on pushed screens and off where leaving must go through a button.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import type { ComponentType, ReactNode } from 'react';
import { DbProvider } from '../../src/db/context.tsx';
import { I18nProvider } from '../../src/i18n/index.ts';
import { saveAgeResult } from '../../src/identity/age.ts';
import { IdentityProvider, type IdentityServices } from '../../src/identity/IdentityProvider.tsx';
import { ROUTES, TABS, routesOfKind, stackScreenOptions } from '../../src/navigation/routes.ts';
import { ContentProvider } from '../../src/packs/context.tsx';
import { TestShell } from '../helpers/safe-area.tsx';
import { installedContent } from '../helpers/screen.tsx';
import { fakeAuth, session } from '../identity/fake-auth.ts';

const mockRouter = {
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
  push: jest.fn(),
  replace: jest.fn(),
  navigate: jest.fn(),
  dismissTo: jest.fn(),
};
jest.mock('expo-router', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react') as typeof import('react');
  return {
    useRouter: () => mockRouter,
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
    Redirect: () => null,
  };
});
beforeEach(() => jest.clearAllMocks());

const APP = path.resolve(__dirname, '../../app');

/** Route names as expo-router sees them: paths under app/ without the extension. */
function routeFiles(dir = APP): string[] {
  return readdirSync(dir).flatMap((f) => {
    const full = path.join(dir, f);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return /\.tsx?$/.test(f) ? [path.relative(APP, full).replace(/\.tsx?$/, '')] : [];
  });
}

describe('the route table', () => {
  it('classifies every route file in app/, and names no file that is gone', () => {
    expect(new Set(Object.keys(ROUTES))).toEqual(new Set(routeFiles()));
  });

  it('has two tabs, Learn then Settings, and they are the only top-level screens', () => {
    expect(TABS.map((t) => t.name)).toEqual(['course', 'settings']);
    expect(routesOfKind('tab')).toEqual(['(tabs)/course', '(tabs)/settings']);
  });

  it('keeps lessons modal: no swipe-back, full screen, left only by their close button', () => {
    expect(routesOfKind('modal')).toEqual([
      'lesson/[lessonId]',
      'lesson/complete',
      'lesson/jump-result',
    ]);
    for (const name of routesOfKind('modal'))
      expect(stackScreenOptions(name)).toMatchObject({
        presentation: 'fullScreenModal',
        gestureEnabled: false,
      });
  });

  it('keeps the iOS swipe-back gesture on every pushed screen', () => {
    expect(routesOfKind('pushed').length).toBeGreaterThan(0);
    for (const name of routesOfKind('pushed'))
      expect(stackScreenOptions(name)).toMatchObject({
        presentation: 'card',
        gestureEnabled: true,
      });
  });

  it('does not let a gate be swiped away', () => {
    for (const name of routesOfKind('gate'))
      expect(stackScreenOptions(name)).toMatchObject({ gestureEnabled: false });
  });
});

/** Renders a route's default export with everything the root layout provides. */
async function renderRoute(name: string, signedIn: boolean) {
  const { db, env } = await installedContent();
  await saveAgeResult(db, { admitted: true, band: 'adult', policyVersion: '1.0.0', country: 'GB' });
  const services: IdentityServices = {
    auth: fakeAuth(signedIn ? session({ isAnonymous: false, email: 'ada@example.com' }) : null),
    backendFor: () => ({
      rpc: async () => ({}) as never,
      invoke: async () => ({}) as never,
    }),
    register: async () => {},
    reinstallSafe: true,
    online: async () => false,
    oauthProviders: [],
    supportEmail: null,
    onReconnect: () => () => {},
  };
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Route = (require(path.join(APP, name)) as { default: ComponentType }).default;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TestShell>
      <DbProvider db={db}>
        <ContentProvider env={env}>
          <I18nProvider locale="en">
            <IdentityProvider services={services} country={() => 'GB'}>
              {children}
            </IdentityProvider>
          </I18nProvider>
        </ContentProvider>
      </DbProvider>
    </TestShell>
  );
  return render(<Route />, { wrapper });
}

describe.each([
  ['anonymous', false],
  ['signed in', true],
])('every pushed route, %s', (_, signedIn) => {
  it.each(routesOfKind('pushed'))('%s renders a back control that goes back', async (name) => {
    await renderRoute(name, signedIn);
    const back = await screen.findByRole('button', { name: 'Back' });
    await fireEvent.press(back);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });
});

it('a pushed screen opened with nothing to go back to goes to the course instead', async () => {
  mockRouter.canGoBack.mockReturnValueOnce(false);
  await renderRoute('downloads/index', false);
  await fireEvent.press(await screen.findByRole('button', { name: 'Back' }));
  expect(mockRouter.back).not.toHaveBeenCalled();
  expect(mockRouter.replace).toHaveBeenCalledWith('/course');
});

describe('top-level screens', () => {
  it.each(routesOfKind('tab'))(
    '%s has no back control (the tab bar is the way around)',
    async (name) => {
      await renderRoute(name, false);
      await waitFor(() => expect(screen.getAllByRole('header').length).toBeGreaterThan(0));
      expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    },
  );
});
