// T219: bundled fonts (FR-077). Glyph coverage of the target fonts is checked against the
// language profiles in tools/tests/font-coverage.test.ts.
import { render, screen } from '@testing-library/react-native';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { Text } from 'react-native';
import { FONT_MODULES, FontGate } from '../../src/ui/fonts.tsx';
import { fonts, typography } from '../../src/ui/theme.generated.ts';

jest.mock('expo-font', () => ({ useFonts: jest.fn() }));
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(async () => {}),
  hideAsync: jest.fn(async () => {}),
}));
const mockUseFonts = useFonts as jest.MockedFunction<typeof useFonts>;

describe('font registry', () => {
  it('registers exactly the fonts the type styles use', () => {
    expect(Object.keys(FONT_MODULES).sort()).toEqual([...fonts].sort());
    for (const style of Object.values(typography)) {
      expect(Object.keys(FONT_MODULES)).toContain(style.fontFamily);
    }
  });

  it('sets every target style in the target or display family, never the interface family', () => {
    const target = Object.entries(typography).filter(([name]) => name.startsWith('target'));
    expect(target.length).toBeGreaterThanOrEqual(4);
    for (const [, style] of target)
      expect(style.fontFamily).toMatch(/^(NotoSans|NotoSerifDisplay)_/);
  });

  it('bundles every font as a module, never a URL', () => {
    for (const m of Object.values(FONT_MODULES)) {
      expect(typeof m === 'string' && /^(https?:)?\/\//.test(m)).toBe(false);
    }
  });
});

describe('FontGate', () => {
  const ui = (
    <FontGate>
      <Text>ready</Text>
    </FontGate>
  );

  it('renders nothing and keeps the splash screen while fonts load', async () => {
    mockUseFonts.mockReturnValue([false, null]);
    await render(ui);
    expect(screen.queryByText('ready')).toBeNull();
    expect(SplashScreen.hideAsync).not.toHaveBeenCalled();
  });

  it('renders the app and hides the splash screen once fonts load', async () => {
    mockUseFonts.mockReturnValue([true, null]);
    await render(ui);
    expect(screen.getByText('ready')).toBeTruthy();
    expect(SplashScreen.hideAsync).toHaveBeenCalled();
  });

  it('goes on with system fonts if loading fails', async () => {
    mockUseFonts.mockReturnValue([false, new Error('disk')]);
    await render(ui);
    expect(screen.getByText('ready')).toBeTruthy();
  });
});
