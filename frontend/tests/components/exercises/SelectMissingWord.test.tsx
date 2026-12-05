// T060: select the missing word. Marks are shown, so strictness defaults to strict (FR-017).
import { fireEvent, screen } from '@testing-library/react-native';
import { SelectMissingWord } from '../../../src/exercises/SelectMissingWord.tsx';
import { expectAccessible } from '../../helpers/a11y.ts';
import { exercise, grade, lastAnswer, props, text } from '../../helpers/exercise-ctx.tsx';
import { renderWithProviders } from '../../helpers/render.tsx';
import { renderRtl } from '../../helpers/render-rtl.tsx';

describe('SelectMissingWord', () => {
  it('offers the options as radios and submits the chosen one', async () => {
    const e = exercise('l1.e06');
    const p = props(e);
    await renderWithProviders(<SelectMissingWord {...p} />);
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(3);
    const right = e.optionItemIds.find((id) => text(id) === e.accepted[0]!.text)!;
    await fireEvent.press(screen.getByTestId(`option-${right}`));
    expect(screen.getByTestId(`option-${right}`).props.accessibilityState.checked).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    expect(lastAnswer(p)).toEqual({ kind: 'selected', optionItemId: right });
    expect(grade(e, lastAnswer(p)).outcome).toBe('correct');
  });

  it('a wrong option is incorrect', async () => {
    const e = exercise('l1.e06');
    const wrong = e.optionItemIds.find((id) => text(id) !== e.accepted[0]!.text)!;
    expect(grade(e, { kind: 'selected', optionItemId: wrong }).outcome).toBe('incorrect');
  });

  it('is accessible and renders in RTL', async () => {
    expectAccessible(await renderRtl(<SelectMissingWord {...props(exercise('l1.e06'))} />));
  });
});
