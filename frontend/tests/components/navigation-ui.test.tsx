// T228: the navigation components and destructive text buttons (docs/design/README.md
// "Navigation"; bundle.css `.so-header`, `.so-tabbar`, `.so-group`, `.so-row-item`,
// `.so-callout`, `.so-btn--destructive`). Roles, labels, touch targets, states, both themes and
// RTL; every value comes from the theme.
import { fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet, Text as RNText } from 'react-native';
import {
  Button,
  ScreenHeader,
  SettingsCallout,
  SettingsGroup,
  SettingsRow,
  TabBar,
  type Tab,
} from '../../src/ui/index.ts';
import { colors, size, space } from '../../src/ui/theme.generated.ts';
import { expectAccessible } from '../helpers/a11y.ts';
import { renderWithProviders } from '../helpers/render.tsx';
import { pseudo, renderRtl } from '../helpers/render-rtl.tsx';
import { IPHONE_15 } from '../helpers/safe-area.tsx';

const flat = (style: unknown) =>
  (StyleSheet.flatten(style as never) ?? {}) as Record<string, unknown>;
/** Icons are hidden from screen readers (they sit beside words), so queries must include them. */
const hidden = { includeHiddenElements: true } as const;
/** The tab bar container: a `tablist` that is not itself focusable, so tabs stay reachable. */
const tablist = () => {
  const bar = screen.getByTestId('tab-bar');
  expect(bar.props.accessibilityRole).toBe('tablist');
  return bar;
};
const THEMES = ['light', 'dark'] as const;

/** The resolved style of a host node, including a Pressable's style function. */
const styleOf = (node: { props: { style?: unknown } }) =>
  flat(
    typeof node.props.style === 'function'
      ? node.props.style({ pressed: false })
      : node.props.style,
  );

const TABS: Tab[] = [
  { key: 'course', label: 'Learn', icon: 'learn' },
  { key: 'settings', label: 'Settings', icon: 'settings' },
];

describe('TabBar', () => {
  it('shows every tab with an icon and a label, as tabs with the active one selected', async () => {
    const onSelect = jest.fn();
    await renderWithProviders(<TabBar tabs={TABS} active="course" onSelect={onSelect} />);
    tablist();
    const learn = screen.getByRole('tab', { name: 'Learn' });
    const settings = screen.getByRole('tab', { name: 'Settings' });
    expect(learn.props.accessibilityState).toEqual({ selected: true });
    expect(settings.props.accessibilityState).toEqual({ selected: false });
    expect(screen.getByText('Learn')).toBeTruthy();
    expect(screen.getByTestId('tab-course-icon', hidden)).toBeTruthy();
    expect(screen.getByTestId('tab-settings-icon', hidden)).toBeTruthy();
    expect(styleOf(learn).minHeight).toBeGreaterThanOrEqual(size.touch);
    await fireEvent.press(settings);
    expect(onSelect).toHaveBeenCalledWith('settings');
    expectAccessible(screen);
  });

  it.each(THEMES)(
    'sits on surface with a hairline, the active tab a primary-subtle pill (%s)',
    async (scheme) => {
      const c = colors[scheme];
      await renderWithProviders(<TabBar tabs={TABS} active="settings" onSelect={() => {}} />, {
        scheme,
      });
      const bar = flat(tablist().props.style);
      expect(bar.backgroundColor).toBe(c.surface);
      expect(bar.borderTopColor).toBe(c.border);
      expect(bar.borderTopWidth).toBe(1);
      expect(styleOf(screen.getByRole('tab', { name: 'Settings' })).backgroundColor).toBe(
        c.primarySubtle,
      );
      expect(styleOf(screen.getByRole('tab', { name: 'Learn' })).backgroundColor).toBe(
        'transparent',
      );
      expect(flat(screen.getByText('Settings').props.style).color).toBe(c.onPrimarySubtle);
      expect(flat(screen.getByText('Learn').props.style).color).toBe(c.textMuted);
    },
  );

  it('pads by the home-indicator inset', async () => {
    await renderWithProviders(<TabBar tabs={TABS} active="course" onSelect={() => {}} />);
    const bar = flat(tablist().props.style);
    expect(bar.paddingBottom).toBe(space[2] + IPHONE_15.insets.bottom);
  });

  it('renders in the RTL pseudo-locale', async () => {
    await renderRtl(
      <TabBar
        tabs={TABS.map((t) => ({ ...t, label: pseudo(t.label) }))}
        active="course"
        onSelect={() => {}}
      />,
    );
    expect(screen.getByRole('tab', { name: pseudo('Learn') })).toBeTruthy();
  });
});

describe('ScreenHeader', () => {
  it('has a back button with the word "Back", at least size-touch, and a title heading', async () => {
    const onBack = jest.fn();
    await renderWithProviders(<ScreenHeader title="Downloads" onBack={onBack} />);
    const back = screen.getByRole('button', { name: 'Back' });
    expect(screen.getByText('Back')).toBeTruthy();
    expect(styleOf(back).minHeight).toBeGreaterThanOrEqual(size.touch);
    expect(styleOf(back).minWidth).toBeGreaterThanOrEqual(size.touch);
    expect(screen.getByRole('header', { name: 'Downloads' })).toBeTruthy();
    await fireEvent.press(back);
    expect(onBack).toHaveBeenCalledTimes(1);
    expectAccessible(screen);
  });

  it('can name the previous screen instead of "Back", and hold one action at the end', async () => {
    await renderWithProviders(
      <ScreenHeader
        title="Account"
        backLabel="Settings"
        onBack={() => {}}
        action={<RNText testID="header-action">Edit</RNText>}
      />,
    );
    expect(screen.getByRole('button', { name: 'Settings' })).toBeTruthy();
    expect(screen.getByTestId('header-action')).toBeTruthy();
  });

  it('may have no title, when the page has its own heading', async () => {
    await renderWithProviders(<ScreenHeader onBack={() => {}} />);
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
    expect(screen.queryByRole('header')).toBeNull();
  });

  it.each(THEMES)('uses link for the back button and text for the title (%s)', async (scheme) => {
    const c = colors[scheme];
    await renderWithProviders(<ScreenHeader title="Downloads" onBack={() => {}} />, { scheme });
    expect(flat(screen.getByText('Back').props.style).color).toBe(c.link);
    expect(screen.getByTestId('screen-header-back-icon', hidden)).toBeTruthy();
    expect(flat(screen.getByText('Downloads').props.style).color).toBe(c.text);
  });

  it('renders in the RTL pseudo-locale', async () => {
    await renderRtl(<ScreenHeader title={pseudo('Downloads')} onBack={() => {}} />);
    expect(screen.getByRole('button', { name: pseudo('Back') })).toBeTruthy();
    expect(screen.getByRole('header', { name: pseudo('Downloads') })).toBeTruthy();
  });
});

describe('SettingsGroup', () => {
  it('titles a card of rows; pushed rows are buttons with a chevron, switches keep their label', async () => {
    const onPress = jest.fn();
    await renderWithProviders(
      <SettingsGroup title="Lessons" testID="group">
        <SettingsRow label="Downloads" sub="Lessons on this phone" onPress={onPress} />
        <SettingsRow label="Plain row" />
      </SettingsGroup>,
    );
    expect(screen.getByRole('header', { name: 'Lessons' })).toBeTruthy();
    const row = screen.getByRole('button', { name: 'Downloads, Lessons on this phone' });
    expect(styleOf(row).minHeight).toBeGreaterThanOrEqual(64);
    expect(screen.getAllByTestId('settings-row-chevron', hidden)).toHaveLength(1);
    await fireEvent.press(row);
    expect(onPress).toHaveBeenCalledTimes(1);
    expectAccessible(screen);
  });

  it.each(THEMES)(
    'puts the card on surface with a hairline, and hairlines between rows only (%s)',
    async (scheme) => {
      const c = colors[scheme];
      await renderWithProviders(
        <SettingsGroup title="Lessons">
          <SettingsRow label="One" />
          <SettingsRow label="Two" />
          <SettingsRow label="Three" />
        </SettingsGroup>,
        { scheme },
      );
      const card = flat(screen.getByTestId('settings-group-card').props.style);
      expect(card.backgroundColor).toBe(c.surface);
      expect(card.borderColor).toBe(c.border);
      expect(card.borderWidth).toBe(1);
      const cells = screen.getAllByTestId('settings-group-cell').map((n) => flat(n.props.style));
      expect(cells.map((s) => s.borderBottomWidth ?? 0)).toEqual([1, 1, 0]);
      expect(cells[0]!.borderBottomColor).toBe(c.border);
      expect(flat(screen.getByText('Lessons').props.style).color).toBe(c.textMuted);
    },
  );

  it.each(THEMES)(
    'holds a call to action on surface with a primary button, never brand-field (%s)',
    async (scheme) => {
      const c = colors[scheme];
      await renderWithProviders(
        <SettingsGroup title="Account">
          <SettingsCallout title="Keep your progress safe" body="Create an account.">
            <Button label="Create an account" onPress={() => {}} />
          </SettingsCallout>
        </SettingsGroup>,
        { scheme },
      );
      expect(flat(screen.getByTestId('settings-group-card').props.style).backgroundColor).toBe(
        c.surface,
      );
      expect(flat(screen.getByText('Keep your progress safe').props.style).color).toBe(c.text);
      expect(flat(screen.getByText('Create an account.').props.style).color).toBe(c.textMuted);
      expect(
        styleOf(screen.getByRole('button', { name: 'Create an account' })).backgroundColor,
      ).toBe(c.primary);
    },
  );

  it('renders in the RTL pseudo-locale', async () => {
    await renderRtl(
      <SettingsGroup title={pseudo('Lessons')}>
        <SettingsRow label={pseudo('Downloads')} onPress={() => {}} />
      </SettingsGroup>,
    );
    expect(screen.getByRole('button', { name: pseudo('Downloads') })).toBeTruthy();
    expect(screen.getByRole('header', { name: pseudo('Lessons') })).toBeTruthy();
  });
});

describe('destructive text button', () => {
  it.each(THEMES)(
    'is transparent with incorrect text, at least size-touch (%s)',
    async (scheme) => {
      const c = colors[scheme];
      await renderWithProviders(
        <Button label="Delete my data" variant="destructive" onPress={() => {}} />,
        { scheme },
      );
      const button = screen.getByRole('button', { name: 'Delete my data' });
      expect(styleOf(button).backgroundColor).toBe('transparent');
      expect(styleOf(button).minHeight).toBeGreaterThanOrEqual(size.touch);
      expect(flat(screen.getByText('Delete my data').props.style).color).toBe(c.incorrect);
    },
  );
});
