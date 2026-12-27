// Spec 002 T012, T034: the root layout signs the reviewer in through the bridge and renders the
// route in the shell, with the learner app's theme and the console's strings.
import { render, screen } from '@testing-library/react';
import RootLayout from '../app/_layout.tsx';
import { CONFIG, fakeBridge, ok, REVIEWER, withConsoleToken } from './helpers.tsx';

jest.mock('expo-router', () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Slot: () => require('../app/index.tsx').default(),
  usePathname: () => '/',
  useRouter: () => ({ push: jest.fn() }),
  Link: ({ children }: { children: React.ReactNode }) => children,
  Redirect: () => null,
}));
jest.mock('expo-router/head', () => ({ __esModule: true, default: () => null }));
jest.mock('../src/auth/client.ts', () => ({
  supabaseAuthClient: () => ({ accessToken: async () => 'access-1' }),
}));

describe('console root layout', () => {
  it('renders the route inside the shell once signed in', async () => {
    withConsoleToken();
    const bridge = fakeBridge({
      'GET /config': CONFIG,
      'GET /session': ok(REVIEWER),
      'GET /courses/zz-synthetic-dev/status': ok({
        courseId: 'zz-synthetic-dev',
        languageCode: 'zz-synthetic',
        units: [],
      }),
      'GET /courses': ok([
        {
          courseId: 'zz-synthetic-dev',
          targetLanguage: 'zz-synthetic',
          baseLanguage: 'en',
          version: '1.2.0',
        },
      ]),
    });
    global.fetch = bridge.fetch;
    render(<RootLayout />);
    expect(await screen.findByRole('navigation', { name: 'Console' })).toBeTruthy();
    expect(screen.getByTestId('reviewer-id').textContent).toBe('rev-zz-01');
    // The dashboard, in the shell's main region, for the reviewer's one course.
    expect(await screen.findByRole('heading', { name: 'zz-synthetic-dev', level: 1 })).toBeTruthy();
  });
});
