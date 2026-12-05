// T060: type a translation, both directions; typed answers are lenient by default (FR-017).
import { fireEvent, screen } from '@testing-library/react-native';
import { TypeTranslation } from '../../../src/exercises/TypeTranslation.tsx';
import { expectAccessible } from '../../helpers/a11y.ts';
import { exercise, grade, lastAnswer, props, text } from '../../helpers/exercise-ctx.tsx';
import { renderWithProviders } from '../../helpers/render.tsx';
import { pseudo, renderRtl } from '../../helpers/render-rtl.tsx';

describe('TypeTranslation', () => {
  it('base to target: shows the prompt, submits the typed answer, grades it leniently', async () => {
    const e = exercise('l1.e03'); // "test word A" -> z\u1ECD\u0301k\u1EB9\u0300
    const p = props(e);
    await renderWithProviders(<TypeTranslation {...p} />);
    expect(screen.getByText('test word A')).toBeTruthy();
    const check = screen.getByRole('button', { name: 'Check' });
    expect(check.props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByLabelText('Your answer'), 'zoke');
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    expect(lastAnswer(p)).toEqual({ kind: 'typed', value: 'zoke' });
    // Missing tones and underdots are accepted, with differences (FR-017 typed default).
    expect(grade(e, lastAnswer(p)).outcome).toBe('acceptedWithDifferences');
  });

  it('target to base: the answer is graded with the base profile, and announced in English', async () => {
    const e = exercise('l1.e04'); // v\u00E0\u1E63\u00ED -> "test word B"
    const p = props(e);
    await renderWithProviders(<TypeTranslation {...p} />);
    expect(screen.getByText(text(e.promptItemIds[0]!)).props.accessibilityLanguage).toBe('yo');
    expect(screen.getByLabelText('Your answer').props.accessibilityLanguage).toBe('en');
    await fireEvent.changeText(screen.getByLabelText('Your answer'), 'Test word b.');
    await fireEvent(screen.getByLabelText('Your answer'), 'submitEditing');
    expect(grade(e, lastAnswer(p))).toMatchObject({
      outcome: 'correct',
      profile: { languageCode: 'en' },
    });
  });

  // Constitution v3.0.0 Principle III (2026-12-04): typed answers never require marks.
  it('a typed answer with missing or wrong tones is accepted, with tone differences only (quickstart 3)', () => {
    const missing = grade(exercise('l2.e04'), { kind: 'typed', value: 'nza' }); // \u0144z\u00E0
    expect(missing.outcome).toBe('acceptedWithDifferences');
    expect(new Set(missing.differences.map((d) => d.dimensionId))).toEqual(new Set(['tone']));
    const wrong = grade(exercise('l2.e04'), { kind: 'typed', value: '\u01F9z\u00E1' });
    expect(wrong.outcome).toBe('acceptedWithDifferences');
    expect(new Set(wrong.differences.map((d) => d.dimensionId))).toEqual(new Set(['tone']));
  });

  it('locks the input once answered', async () => {
    await renderWithProviders(
      <TypeTranslation {...props(exercise('l1.e03'), { disabled: true })} />,
    );
    expect(screen.getByLabelText('Your answer').props.editable).toBe(false);
    expect(screen.queryByRole('button', { name: 'Check' })).toBeNull();
  });

  it('is accessible and renders in RTL', async () => {
    const s = await renderRtl(<TypeTranslation {...props(exercise('l1.e03'))} />);
    expect(screen.getByRole('header', { name: pseudo('Type the translation') })).toBeTruthy();
    expectAccessible(s);
  });
});
