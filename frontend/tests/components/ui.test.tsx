// T043: shared UI components: roles, labels, touch targets and RTL.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Pressable, StyleSheet } from 'react-native';
import { Button, ProgressBar, StatusBadge, TargetText, Text } from '../../src/ui/index.ts';
import { minTouchTarget } from '../../src/ui/tokens.ts';
import { expectAccessible } from '../helpers/a11y.ts';
import { renderWithProviders } from '../helpers/render.tsx';
import { pseudo, renderRtl } from '../helpers/render-rtl.tsx';

const flat = (style: unknown) => StyleSheet.flatten(style as never) as Record<string, unknown>;

describe('Button', () => {
  it('has a button role, its label, and a 44\u00D744 pt minimum', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<Button label="Continue" onPress={onPress} />);
    const button = screen.getByRole('button', { name: 'Continue' });
    const style = flat(button.props.style);
    expect(style.minHeight).toBeGreaterThanOrEqual(minTouchTarget);
    expect(style.minWidth).toBeGreaterThanOrEqual(minTouchTarget);
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
    expectAccessible(screen);
  });

  it('uses a separate accessibility label when given, and reports disabled', async () => {
    await renderWithProviders(
      <Button label="Go" accessibilityLabel="Go to lesson 2" disabled onPress={() => {}} />,
    );
    const button = screen.getByRole('button', { name: 'Go to lesson 2' });
    expect(button.props.accessibilityState).toEqual({ disabled: true });
  });
});

describe('Text', () => {
  it('scales with the system text size (dynamic type)', async () => {
    await render(<Text>hello</Text>);
    expect(screen.getByText('hello').props.allowFontScaling).toBe(true);
  });
});

describe('TargetText (FR-011, FR-030)', () => {
  const profile = { screenReaderLang: 'yo', direction: 'ltr' as const };
  // A test word with tone marks and an underdot, in NFC and with a combining mark.
  const word = '\u1ECD\u0300k\u1ECD\u0301';

  it('sets the screen-reader language from the profile', async () => {
    await render(<TargetText text={word} profile={profile} />);
    expect(screen.getByText(word).props.accessibilityLanguage).toBe('yo');
  });

  it('renders the text exactly, never stripping diacritics', async () => {
    await render(<TargetText text={word} profile={profile} />);
    const node = screen.getByText(word);
    expect(node.props.children).toBe(word);
    expect(screen.queryByText('oko')).toBeNull();
  });

  it('uses the profile writing direction', async () => {
    await render(
      <TargetText text={'\u05D1\u05BC'} profile={{ screenReaderLang: 'und', direction: 'rtl' }} />,
    );
    expect(flat(screen.getByText('\u05D1\u05BC').props.style).writingDirection).toBe('rtl');
  });
});

describe('StatusBadge (FR-031)', () => {
  it.each([
    ['correct', 'Correct'],
    ['acceptedWithDifferences', 'Accepted, with differences'],
    ['incorrect', 'Incorrect'],
    ['locked', 'Locked'],
  ] as const)('%s shows a text label as well as an icon', async (status, label) => {
    await renderWithProviders(<StatusBadge status={status} />);
    expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByLabelText(label)).toBeTruthy();
  });

  it('distinguishes states by text, not only by colour', async () => {
    const { rerender } = await renderWithProviders(<StatusBadge status="correct" />);
    const a = screen.getByLabelText('Correct');
    expect(a).toBeTruthy();
    await rerender(<StatusBadge status="incorrect" />);
    expect(screen.queryByLabelText('Correct')).toBeNull();
  });
});

describe('ProgressBar', () => {
  it('exposes a progressbar role with a text value', async () => {
    await renderWithProviders(
      <ProgressBar done={3} total={12} accessibilityLabel="Lesson progress" />,
    );
    const bar = screen.getByRole('progressbar', { name: 'Lesson progress' });
    expect(bar.props.accessibilityValue).toEqual({ text: '3 of 12' });
  });

  it('clamps out-of-range values', async () => {
    await renderWithProviders(<ProgressBar done={20} total={12} accessibilityLabel="p" />);
    expect(screen.getByRole('progressbar').props.accessibilityValue).toEqual({ text: '12 of 12' });
  });
});

describe('RTL pseudo-locale (T041)', () => {
  it('renders components with pseudo-RTL copy inside an RTL layout', async () => {
    await renderRtl(<StatusBadge status="correct" />);
    expect(screen.getByText(pseudo('Correct'))).toBeTruthy();
    expect(flat(screen.getByTestId('rtl-root').props.style).direction).toBe('rtl');
  });
});

describe('expectAccessible (T044)', () => {
  it('fails for a pressable with no role or label', async () => {
    // eslint-disable-next-line react-native-a11y/has-valid-accessibility-descriptors -- deliberately inaccessible
    await render(<Pressable testID="bare" onPress={() => {}} />);
    expect(() => expectAccessible(screen)).toThrow(
      /#bare has no accessibility role[\s\S]*#bare has no accessibility label/,
    );
  });
});
