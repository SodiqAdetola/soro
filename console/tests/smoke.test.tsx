// Spec 002 T012: the console's root layout renders a route with the learner app's theme and the
// console's strings, through react-native-web into the DOM. The router's <Slot /> stands in for
// the route.
import { render, screen } from '@testing-library/react';
import RootLayout from '../app/_layout.tsx';

jest.mock('expo-router', () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Slot: () => require('../app/index.tsx').default(),
}));

describe('console root layout', () => {
  it('renders the route inside the theme and the console strings', async () => {
    render(<RootLayout />);
    expect(await screen.findByRole('heading', { name: 'Soro Review Console' })).toBeTruthy();
  });
});
