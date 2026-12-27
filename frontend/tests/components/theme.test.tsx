// T216: ThemeProvider, useTheme() and resolveScheme (FR-075, SC-028; research A21).
import { act, render, screen, fireEvent } from '@testing-library/react-native';
import { useState } from 'react';
import { Pressable, Text, useColorScheme } from 'react-native';
import { colors, typography } from '../../src/ui/theme.generated.ts';
import {
  ThemeProvider,
  parsePreference,
  resolveScheme,
  useTheme,
  useThemePreference,
} from '../../src/ui/theme.tsx';

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: jest.fn(() => 'light'),
}));
const deviceScheme = useColorScheme as jest.MockedFunction<typeof useColorScheme>;

beforeEach(() => deviceScheme.mockReturnValue('light'));

describe('resolveScheme', () => {
  it('follows the device on system', () => {
    expect(resolveScheme('system', 'dark')).toBe('dark');
    expect(resolveScheme('system', 'light')).toBe('light');
  });
  it('reads an unknown device scheme as light', () => {
    expect(resolveScheme('system', null)).toBe('light');
    expect(resolveScheme('system', undefined)).toBe('light');
    expect(resolveScheme('system', 'unspecified' as never)).toBe('light');
  });
  it('lets light and dark override the device', () => {
    expect(resolveScheme('light', 'dark')).toBe('light');
    expect(resolveScheme('dark', 'light')).toBe('dark');
  });
});

describe('parsePreference', () => {
  it('accepts the three preferences and reads anything else as system', () => {
    expect(parsePreference('light')).toBe('light');
    expect(parsePreference('dark')).toBe('dark');
    expect(parsePreference('system')).toBe('system');
    expect(parsePreference('sepia')).toBe('system');
    expect(parsePreference(null)).toBe('system');
    expect(parsePreference(3)).toBe('system');
  });
});

function Probe() {
  const theme = useTheme();
  return (
    <Text testID="probe" style={{ color: theme.color.text, ...theme.type.body }}>
      {theme.scheme}
    </Text>
  );
}

/** A stateful child: its count must survive a theme change (no remount). */
function Counter() {
  const theme = useTheme();
  const [n, setN] = useState(0);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="count" onPress={() => setN(n + 1)}>
      <Text testID="count" style={{ color: theme.color.primary }}>
        {String(n)}
      </Text>
    </Pressable>
  );
}

describe('ThemeProvider', () => {
  it('gives the generated values for the resolved scheme', async () => {
    deviceScheme.mockReturnValue('dark');
    await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    const probe = screen.getByTestId('probe');
    expect(probe.props.children).toBe('dark');
    expect(probe.props.style).toMatchObject({ color: colors.dark.text, ...typography.body });
  });

  it('defaults to the light theme outside a provider', async () => {
    await render(<Probe />);
    expect(screen.getByTestId('probe').props.style.color).toBe(colors.light.text);
  });

  it('restyles in place when the device scheme changes, keeping state', async () => {
    // A fresh element each time, as a device appearance change re-renders the provider.
    const ui = () => (
      <ThemeProvider>
        <Counter />
      </ThemeProvider>
    );
    const { rerender } = await render(ui());
    await fireEvent.press(screen.getByRole('button', { name: 'count' }));
    await fireEvent.press(screen.getByRole('button', { name: 'count' }));
    expect(screen.getByTestId('count').props.style.color).toBe(colors.light.primary);

    deviceScheme.mockReturnValue('dark');
    await rerender(ui());
    expect(screen.getByTestId('count').props.children).toBe('2');
    expect(screen.getByTestId('count').props.style.color).toBe(colors.dark.primary);
  });

  it('applies a learner preference immediately, over the device setting', async () => {
    let setPref: ((p: 'system' | 'light' | 'dark') => void) | undefined;
    function Grab() {
      setPref = useThemePreference().setPreference;
      return null;
    }
    await render(
      <ThemeProvider>
        <Grab />
        <Counter />
      </ThemeProvider>,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'count' }));
    await act(async () => setPref!('dark'));
    expect(screen.getByTestId('count').props.style.color).toBe(colors.dark.primary);
    expect(screen.getByTestId('count').props.children).toBe('1');
    await act(async () => setPref!('system'));
    expect(screen.getByTestId('count').props.style.color).toBe(colors.light.primary);
  });

  it('starts from an initial preference', async () => {
    await render(
      <ThemeProvider initialPreference="dark">
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('probe').props.children).toBe('dark');
  });
});
