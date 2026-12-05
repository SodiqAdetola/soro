// T043, T221: shared UI components. Roles, labels, touch targets and RTL; and every component takes
// its values from the theme for the resolved scheme, in both themes (docs/design/; FR-077).
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Pressable, StyleSheet } from 'react-native';
import {
  AnswerField,
  Button,
  ChoiceOption,
  IconButton,
  LessonNode,
  NewItem,
  ProgressBar,
  SegmentedControl,
  StatusBadge,
  TargetText,
  Text,
  WordTile,
  WordTileGhost,
} from '../../src/ui/index.ts';
import { STATUS_LOOK } from '../../src/ui/StatusBadge.tsx';
import { colors, size, typography } from '../../src/ui/theme.generated.ts';
import { expectAccessible } from '../helpers/a11y.ts';
import { renderWithProviders } from '../helpers/render.tsx';
import { pseudo, renderRtl } from '../helpers/render-rtl.tsx';

const flat = (style: unknown) => StyleSheet.flatten(style as never) as Record<string, unknown>;
const THEMES = ['light', 'dark'] as const;

describe('Button', () => {
  it('has a button role, its label, and a size-touch (48 pt) minimum', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<Button label="Continue" onPress={onPress} />);
    const button = screen.getByRole('button', { name: 'Continue' });
    const style = flat(button.props.style);
    expect(size.touch).toBeGreaterThanOrEqual(44); // the constitution's floor
    expect(style.minHeight).toBeGreaterThanOrEqual(size.touch);
    expect(style.minWidth).toBeGreaterThanOrEqual(size.touch);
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

  it.each(THEMES)(
    'takes primary, secondary and disabled colours from the %s theme',
    async (scheme) => {
      const c = colors[scheme];
      await renderWithProviders(
        <>
          <Button label="P" onPress={() => {}} />
          <Button label="S" variant="secondary" onPress={() => {}} />
          <Button label="D" disabled onPress={() => {}} />
        </>,
        { scheme },
      );
      const p = flat(screen.getByRole('button', { name: 'P' }).props.style);
      expect(p.backgroundColor).toBe(c.primary);
      expect(p.boxShadow).toBe(`0 3px 0 ${c.primaryPressed}`); // the tactile edge
      expect(screen.getByText('P').props.style).toEqual(
        expect.arrayContaining([expect.objectContaining({ color: c.onPrimary })]),
      );
      const s = flat(screen.getByRole('button', { name: 'S' }).props.style);
      expect(s).toMatchObject({ backgroundColor: c.surface, borderColor: c.borderStrong });
      const d = flat(screen.getByRole('button', { name: 'D' }).props.style);
      expect(d.backgroundColor).toBe(c.surfaceSunken);
      expect(d.boxShadow).toBeUndefined();
    },
  );

  it('recolours a primary button by tone, for feedback sheets', async () => {
    await renderWithProviders(<Button label="Got it" tone="incorrect" onPress={() => {}} />, {
      scheme: 'dark',
    });
    expect(flat(screen.getByRole('button').props.style).backgroundColor).toBe(
      colors.dark.incorrect,
    );
  });
});

describe('IconButton', () => {
  it('is a size-touch square with a spoken label', async () => {
    await renderWithProviders(
      <IconButton icon="close" accessibilityLabel="Close" onPress={() => {}} />,
    );
    const b = screen.getByRole('button', { name: 'Close' });
    expect(flat(b.props.style)).toMatchObject({ width: size.touch, height: size.touch });
    expectAccessible(screen);
  });
});

describe('Text', () => {
  it('scales with the system text size (dynamic type)', async () => {
    await render(<Text>hello</Text>);
    expect(screen.getByText('hello').props.allowFontScaling).toBe(true);
  });

  it.each(THEMES)('uses the type scale and %s colours', async (scheme) => {
    await renderWithProviders(
      <Text variant="title" color="textMuted">
        hello
      </Text>,
      { scheme },
    );
    expect(flat(screen.getByText('hello').props.style)).toMatchObject({
      ...typography.title,
      color: colors[scheme].textMuted,
    });
  });
});

describe('TargetText (FR-011, FR-030, FR-077)', () => {
  const profile = { screenReaderLang: 'yo', direction: 'ltr' as const };
  // A test word with tone marks and an underdot, in NFC and with a combining mark.
  const word = 'ọ̀kọ́';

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
    await render(<TargetText text={'בּ'} profile={{ screenReaderLang: 'und', direction: 'rtl' }} />);
    expect(flat(screen.getByText('בּ').props.style).writingDirection).toBe('rtl');
  });

  it('is always set in a target style', async () => {
    await render(<TargetText text={word} profile={profile} />);
    expect(flat(screen.getByText(word).props.style)).toMatchObject(typography.targetL);
    await render(<TargetText text="x" profile={profile} variant="targetHero" />);
    expect(flat(screen.getByText('x').props.style).fontFamily).toBe(
      typography.targetHero.fontFamily,
    );
  });
});

describe('StatusBadge (FR-031)', () => {
  it.each([
    ['correct', 'Correct'],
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

  it.each(THEMES)('uses the status colour on its subtle ground in %s', async (scheme) => {
    await renderWithProviders(<StatusBadge status="incorrect" />, { scheme });
    const badge = screen.getByLabelText('Incorrect');
    expect(flat(badge.props.style).backgroundColor).toBe(colors[scheme].incorrectSubtle);
  });

  it.each(THEMES)(
    'an answer accepted with mark differences shows as correct, not as a warning, in %s (T293)',
    async (scheme) => {
      await renderWithProviders(<StatusBadge status="acceptedWithDifferences" />, { scheme });
      const badge = screen.getByLabelText('Correct');
      expect(flat(badge.props.style).backgroundColor).toBe(colors[scheme].correctSubtle);
      expect(STATUS_LOOK.acceptedWithDifferences.icon).toBe('check');
      expect(STATUS_LOOK.acceptedWithDifferences.fg).toBe('correct');
    },
  );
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

  it('shows the count beside the bar', async () => {
    await renderWithProviders(<ProgressBar done={3} total={12} accessibilityLabel="p" />);
    expect(screen.getByText('3 of 12')).toBeTruthy();
  });
});

describe('WordTile', () => {
  const tile = (selected?: boolean) => (
    <WordTile
      testID="t"
      word="ọmọ"
      label="Add ọmọ"
      languageTag="yo"
      selected={selected}
      disabled={false}
      onPress={() => {}}
    />
  );

  it.each(THEMES)('is a button in the target-tile style, with %s colours', async (scheme) => {
    await renderWithProviders(tile(), { scheme });
    const b = screen.getByRole('button', { name: 'Add ọmọ' });
    expect(flat(b.props.style)).toMatchObject({
      backgroundColor: colors[scheme].surface,
      minHeight: size.touch,
    });
    expect(flat(screen.getByText('ọmọ').props.style).fontFamily).toBe(
      typography.targetTile.fontFamily,
    );
    expect(b.props.accessibilityLanguage).toBe('yo');
  });

  it('exposes the selected state and shows it with a primary outline', async () => {
    await renderWithProviders(tile(true));
    const b = screen.getByRole('button', { name: 'Add ọmọ' });
    expect(b.props.accessibilityState).toMatchObject({ selected: true });
    expect(flat(b.props.style).borderColor).toBe(colors.light.primary);
  });

  it('leaves a ghost the same size that screen readers skip', async () => {
    await renderWithProviders(<WordTileGhost word="ọmọ" />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText('ọmọ')).toBeNull(); // hidden from accessibility queries
  });
});

describe('ChoiceOption', () => {
  const option = (state: 'idle' | 'selected' | 'correct' | 'incorrect') => (
    <ChoiceOption
      testID="o"
      index={2}
      label="ọ̀rẹ́"
      languageTag="yo"
      state={state}
      disabled={false}
      onPress={() => {}}
    />
  );

  it('is a radio whose checked state follows selection', async () => {
    const { rerender } = await renderWithProviders(option('idle'));
    expect(screen.getByRole('radio', { name: 'ọ̀rẹ́' }).props.accessibilityState.checked).toBe(false);
    await rerender(option('selected'));
    expect(screen.getByRole('radio').props.accessibilityState.checked).toBe(true);
    expectAccessible(screen);
  });

  it.each(THEMES)('marks correct and incorrect with their colours in %s', async (scheme) => {
    const { rerender } = await renderWithProviders(option('correct'), { scheme });
    expect(flat(screen.getByRole('radio').props.style).borderColor).toBe(colors[scheme].correct);
    await rerender(option('incorrect'));
    expect(flat(screen.getByRole('radio').props.style).borderColor).toBe(colors[scheme].incorrect);
  });
});

describe('AnswerField', () => {
  it('is a labelled input in the target body style that never autocorrects', async () => {
    await renderWithProviders(
      <AnswerField
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
        disabled={false}
        languageTag="yo"
        direction="ltr"
        accessibilityLabel="Your answer"
      />,
      { scheme: 'dark' },
    );
    const input = screen.getByLabelText('Your answer');
    expect(input.props).toMatchObject({
      autoCorrect: false,
      autoCapitalize: 'none',
      spellCheck: false,
    });
    expect(flat(input.props.style)).toMatchObject({
      fontFamily: typography.targetBody.fontFamily,
      backgroundColor: colors.dark.surfaceSunken,
      borderColor: colors.dark.borderStrong,
    });
  });
});

describe('SegmentedControl', () => {
  it('is a radio group; the chosen segment is checked', async () => {
    const onChange = jest.fn();
    await renderWithProviders(
      <SegmentedControl
        testID="seg"
        accessibilityLabel="Theme"
        segments={[
          { key: 'a', label: 'A' },
          { key: 'b', label: 'B' },
        ]}
        value="a"
        onChange={onChange}
      />,
    );
    expect(screen.getByTestId('seg').props.accessibilityRole).toBe('radiogroup');
    expect(screen.getByRole('radio', { name: 'A' }).props.accessibilityState.checked).toBe(true);
    await fireEvent.press(screen.getByRole('radio', { name: 'B' }));
    expect(onChange).toHaveBeenCalledWith('b');
    expectAccessible(screen);
  });
});

describe('LessonNode', () => {
  it.each([
    ['completed', 'celebrate'],
    ['current', 'primary'],
    ['available', 'surface'],
    ['locked', 'surfaceSunken'],
  ] as const)('%s uses %s', async (state, token) => {
    await renderWithProviders(
      <LessonNode
        testID="n"
        state={state}
        caption="Lesson 1"
        accessibilityLabel="Lesson 1, x"
        disabled={state === 'locked'}
        onPress={() => {}}
      />,
      { scheme: 'dark' },
    );
    const node = screen.getByRole('button', { name: 'Lesson 1, x' });
    expect(flat(node.props.style)).toMatchObject({
      backgroundColor: colors.dark[token],
      width: size.node,
    });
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

describe('NewItem (T204; FR-071)', () => {
  const profile = { screenReaderLang: 'yo', direction: 'ltr' as const };

  it.each(THEMES)('says "New" in words, reads form and meaning together (%s)', async (scheme) => {
    await renderWithProviders(
      <NewItem form={'\u1ECDm\u1ECD'} meaning="test meaning" profile={profile} testID="n" />,
      { scheme },
    );
    const card = screen.getByTestId('n');
    expect(card.props.accessibilityLabel).toBe('New: \u1ECDm\u1ECD, meaning test meaning');
    expect(flat(card.props.style).backgroundColor).toBe(colors[scheme].primarySubtle);
    expect(screen.getByText('New')).toBeTruthy();
    // The form is target text in a target-* style, with its screen-reader language.
    const form = screen.getByText('\u1ECDm\u1ECD');
    expect(form.props.accessibilityLanguage).toBe('yo');
    expect(flat(form.props.style).fontFamily).toBe(typography.targetBody.fontFamily);
    expectAccessible(screen);
  });

  it('shows only the meaning for an item with no forms', async () => {
    await renderWithProviders(
      <NewItem meaning="test grammar point" profile={profile} testID="n" />,
    );
    expect(screen.getByTestId('n').props.accessibilityLabel).toBe('New: test grammar point');
  });

  it('renders in RTL', async () => {
    expectAccessible(await renderRtl(<NewItem meaning="m" form="f" profile={profile} />));
    expect(screen.getByText(pseudo('New'))).toBeTruthy();
  });
});
