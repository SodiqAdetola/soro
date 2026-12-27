// T062: the feedback panel. Outcome as text and icon (FR-015, FR-031), a heading per dimension
// (FR-016), affected words and characters marked with a shape and an icon, the correct form
// always shown (FR-018), and spoken-style descriptions (FR-030).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { validateAnswer, type LanguageProfile } from '@soro/engine';
import { MESSAGES } from '../../src/i18n/index.ts';
import { Feedback } from '../../src/lesson/Feedback.tsx';
import type { Graded } from '../../src/lesson/grade.ts';
import { expectAccessible } from '../helpers/a11y.ts';
import { profile } from '../helpers/profiles.ts';
import { renderWithProviders } from '../helpers/render.tsx';
import { colors } from '../../src/ui/theme.generated.ts';
import { pseudo, renderRtl } from '../helpers/render-rtl.tsx';

const yo = profile('yo');
const en = profile('en');
const LENIENT = { tone: 'lenient', underdot: 'lenient' } as const;

function graded(
  input: string,
  accepted: string[],
  p: LanguageProfile = yo,
  strictness: Record<string, 'strict' | 'lenient' | 'ignore'> = LENIENT,
  asBaseLanguage = false,
): Graded {
  const r = validateAnswer({ input, accepted, profile: p, strictness, asBaseLanguage });
  if (!('outcome' in r)) throw new Error('engine unavailable');
  return { ...r, profile: p, input: { kind: 'typed', value: input } };
}

describe('Feedback', () => {
  it('a correct answer shows the outcome and the correct form', async () => {
    const onContinue = jest.fn();
    await renderWithProviders(
      <Feedback graded={graded('\u1ECDm\u1ECD', ['\u1ECDm\u1ECD'])} onContinue={onContinue} />,
    );
    expect(screen.getByText('Correct')).toBeTruthy();
    expect(screen.getByTestId('feedback-correct-form').props.accessibilityLabel).toBe(
      '\u1ECDm\u1ECD',
    );
    expect(screen.queryAllByRole('header')).toHaveLength(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    expect(onContinue).toHaveBeenCalled();
  });

  it('accepted with differences: one heading per dimension, words and characters marked', async () => {
    // "omo mi dara" for "ọmọ mi dára": underdots on word 1, tone on word 3.
    await renderWithProviders(
      <Feedback
        graded={graded('omo mi dara', ['\u1ECDm\u1ECD mi d\u00E1ra'])}
        onContinue={() => {}}
      />,
    );
    // T293: accepted with mark differences is correct, with the marked form as a teaching note.
    expect(screen.getByText('Correct')).toBeTruthy();
    expect(screen.queryByText(/check the marks/)).toBeNull();
    expect(screen.getByText('Written with its marks:')).toBeTruthy();
    const hidden = { includeHiddenElements: true };
    expect(screen.getByTestId('feedback-icon-check', hidden)).toBeTruthy();
    expect(screen.queryByTestId('feedback-icon-alert', hidden)).toBeNull();
    expect(screen.getAllByRole('header').map((h) => h.props.children)).toEqual([
      'Tone',
      'Underdots and spelling',
    ]);
    expect(screen.getByTestId('feedback-word-0')).toBeTruthy();
    expect(screen.queryByTestId('feedback-word-1')).toBeNull();
    expect(screen.getByTestId('feedback-word-2')).toBeTruthy();
    expect(screen.getByTestId('feedback-char-0-0')).toBeTruthy();
    expect(screen.getByTestId('feedback-char-0-2')).toBeTruthy();
    expect(screen.getByTestId('feedback-char-2-1')).toBeTruthy();
    // Marked with a shape (underline), not colour alone.
    expect(StyleSheet.flatten(screen.getByTestId('feedback-word-0').props.style)).toMatchObject({
      textDecorationLine: 'underline',
    });
  });

  it.each(['light', 'dark'] as const)(
    'accepted with mark differences uses the correct sheet and colours, not the alert, in %s (T293)',
    async (scheme) => {
      await renderWithProviders(
        <Feedback
          graded={graded('omo mi dara', ['\u1ECDm\u1ECD mi d\u00E1ra'])}
          onContinue={() => {}}
        />,
        { scheme },
      );
      expect(StyleSheet.flatten(screen.getByTestId('feedback').props.style).backgroundColor).toBe(
        colors[scheme].correctSubtle,
      );
      expect(StyleSheet.flatten(screen.getByTestId('feedback-verdict').props.style).color).toBe(
        colors[scheme].correct,
      );
      // Screen readers hear the same verdict and the marked form (FR-030).
      expect(
        screen.getByLabelText('Correct. Written with its marks: \u1ECDm\u1ECD mi d\u00E1ra'),
      ).toBeTruthy();
    },
  );

  it('a correct answer keeps the plain "Correct answer" label', async () => {
    await renderWithProviders(
      <Feedback graded={graded('\u1ECDm\u1ECD', ['\u1ECDm\u1ECD'])} onContinue={() => {}} />,
    );
    expect(screen.getByText('Correct answer')).toBeTruthy();
    expect(screen.queryByText('Written with its marks:')).toBeNull();
  });

  it('describes each difference in words for screen readers (FR-030)', async () => {
    await renderWithProviders(
      <Feedback
        graded={graded('omo mi dara', ['\u1ECDm\u1ECD mi d\u00E1ra'])}
        onContinue={() => {}}
      />,
    );
    expect(
      screen.getByText('Missing high tone on the 1st vowel of word 3', { exact: false }),
    ).toBeTruthy();
    expect(
      screen.getByText('Missing underdot on the 1st letter of word 1', { exact: false }),
    ).toBeTruthy();
    expect(
      screen.getByText('Missing underdot on the 3rd letter of word 1', { exact: false }),
    ).toBeTruthy();
  });

  it('names wrong tones by value, and counts syllabic nasals', async () => {
    // ọkọ̀ (low on the 2nd vowel) typed with high; ńlá typed with low on the nasal.
    await renderWithProviders(
      <Feedback
        graded={graded('\u1ECDk\u1ECD\u0301 \u01F9l\u00E1', ['\u1ECDk\u1ECD\u0300 \u0144l\u00E1'])}
        onContinue={() => {}}
      />,
    );
    expect(screen.getByText('Not quite')).toBeTruthy();
    expect(
      screen.getByText('Should be low tone, not high tone, on the 2nd vowel of word 1', {
        exact: false,
      }),
    ).toBeTruthy();
    expect(
      screen.getByText('Should be high tone, not low tone, on the 1st syllabic nasal of word 2', {
        exact: false,
      }),
    ).toBeTruthy();
  });

  it('an added mark on an unmarked syllable names the unmarked value', async () => {
    await renderWithProviders(
      <Feedback
        graded={graded('\u1ECD\u0300k\u1ECD\u0300', ['\u1ECDk\u1ECD\u0300'])}
        onContinue={() => {}}
      />,
    );
    expect(
      screen.getByText('Should be mid tone, not low tone, on the 1st vowel of word 1', {
        exact: false,
      }),
    ).toBeTruthy();
  });

  it('a spelling difference and a missing word are described without dimension marks', async () => {
    await renderWithProviders(
      <Feedback graded={graded('\u1ECDk\u1ECD', ['\u1ECDm\u1ECD mi'])} onContinue={() => {}} />,
    );
    expect(screen.getByText('Word 1 is spelled differently', { exact: false })).toBeTruthy();
    expect(screen.getByText('Word 2 is missing', { exact: false })).toBeTruthy();
  });

  it('a base-language answer with no dimensions lists the words to check', async () => {
    await renderWithProviders(
      <Feedback graded={graded('test word c', ['test word B'], en, {})} onContinue={() => {}} />,
    );
    expect(screen.getAllByRole('header').map((h) => h.props.children)).toEqual(['Words to check']);
    expect(screen.getByText('Word 3 is different', { exact: false })).toBeTruthy();
    expect(screen.getByTestId('feedback-correct-form').props.accessibilityLanguage).toBe('en');
  });

  it('a base-language typo is accepted, says to check the spelling, and shows the correct form (T192)', async () => {
    await renderWithProviders(
      <Feedback
        graded={graded('the elephnt is big', ['The elephant is big.'], en, {}, true)}
        onContinue={() => {}}
      />,
    );
    expect(screen.getByText('Correct, but check the spelling')).toBeTruthy();
    expect(screen.getAllByRole('header').map((h) => h.props.children)).toEqual([
      'Check the spelling',
    ]);
    expect(screen.getByText('Word 2 is spelled elephant', { exact: false })).toBeTruthy();
    expect(screen.getByTestId('feedback-correct-form').props.accessibilityLabel).toBe(
      'The elephant is big.',
    );
    expect(screen.getByTestId('feedback-word-1')).toBeTruthy();
  });

  it('a base-language spelling variant is simply correct (T191)', async () => {
    await renderWithProviders(
      <Feedback
        graded={graded('my favorite color', ['my favourite colour'], en, {}, true)}
        onContinue={() => {}}
      />,
    );
    expect(screen.getByText('Correct')).toBeTruthy();
    expect(screen.getByTestId('feedback-correct-form').props.accessibilityLabel).toBe(
      'my favourite colour',
    );
  });

  it('the correct form keeps every diacritic and sets the screen-reader language', async () => {
    await renderWithProviders(
      <Feedback graded={graded('omo', ['\u1ECCm\u1ECD\u0300'])} onContinue={() => {}} />,
    );
    const form = screen.getByTestId('feedback-correct-form');
    expect(form.props.accessibilityLanguage).toBe('yo');
    expect(form.props.accessibilityLabel).toBe('\u1ECCm\u1ECD\u0300');
  });

  it('match pairs show every correct pair', async () => {
    const g: Graded = {
      outcome: 'incorrect',
      matched: 'a, b',
      differences: [],
      wordsWithDifferences: [],
      profile: yo,
      pairs: [
        { prompt: 'test word A', answer: 'z\u1ECD\u0301k\u1EB9\u0300' },
        { prompt: 'test word B', answer: 'v\u00E0\u1E63\u00ED' },
      ],
      input: { kind: 'selected' },
    };
    await renderWithProviders(<Feedback graded={g} onContinue={() => {}} />);
    expect(screen.getByRole('header', { name: 'Correct pairs' })).toBeTruthy();
    expect(screen.getByLabelText('test word A: z\u1ECD\u0301k\u1EB9\u0300')).toBeTruthy();
  });

  it('is accessible and renders in RTL', async () => {
    const s = await renderRtl(
      <Feedback graded={graded('omo', ['\u1ECDm\u1ECD'])} onContinue={() => {}} />,
    );
    expect(screen.getByText(pseudo('Continue'))).toBeTruthy();
    expectAccessible(s);
  });
});

describe('profile locale keys (Principle V)', () => {
  it('every labelKey, valueLabelKey and unmarkedLabelKey in content/languages/*/profile.json has English copy', () => {
    const dir = path.resolve(__dirname, '../../../content/languages');
    const missing: string[] = [];
    for (const f of readdirSync(dir).filter((x) => existsSync(path.join(dir, x, 'profile.json')))) {
      const p = JSON.parse(readFileSync(path.join(dir, f, 'profile.json'), 'utf8')) as {
        dimensions: {
          labelKey: string;
          marks: { valueLabelKeys?: Record<string, string>; unmarkedLabelKey?: string };
        }[];
      };
      for (const d of p.dimensions) {
        for (const key of [
          d.labelKey,
          ...Object.values(d.marks.valueLabelKeys ?? {}),
          d.marks.unmarkedLabelKey,
        ]) {
          if (key && !(key in MESSAGES.en)) missing.push(`${f}: ${key}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
