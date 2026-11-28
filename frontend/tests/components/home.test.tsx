// T038: the placeholder home screen (replaced by the course screen in T059).
import { fireEvent, screen } from '@testing-library/react-native';
import Home from '../../app/index.tsx';
import { expectAccessible } from '../helpers/a11y.ts';
import { renderWithProviders } from '../helpers/render.tsx';
import { pseudo, renderRtl } from '../helpers/render-rtl.tsx';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

describe('Home', () => {
  it('shows the app name and opens settings', async () => {
    await renderWithProviders(<Home />);
    expect(screen.getByRole('header', { name: 'Soro' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Settings' }));
    expect(mockPush).toHaveBeenCalledWith('/settings');
    expectAccessible(screen);
  });

  it('renders in the RTL pseudo-locale', async () => {
    await renderRtl(<Home />);
    expect(screen.getByRole('button', { name: pseudo('Settings') })).toBeTruthy();
  });
});
